"""
Main worker class that orchestrates the processing pipeline.
"""

import asyncio
import json
import logging
import os
from pathlib import Path
from typing import Optional, Dict, Any, List

import httpx

from .config import WorkerConfig
from .pipeline import ProcessingPipeline

logger = logging.getLogger(__name__)


# PID file for tracking active downloads
DOWNLOAD_PID_FILE = "download_pid.json"


class Worker:
    """Main worker that polls for jobs and processes them."""
    
    def __init__(self, config: WorkerConfig):
        self.config = config
        self.pipeline = ProcessingPipeline(config)
        self.running = False
        self.current_job_id: Optional[str] = None
        self._active_downloads: Dict[str, int] = {}  # job_id -> pid
        
    async def run(self):
        """Main run loop."""
        self.running = True
        
        # Ensure directories exist
        self._ensure_directories()
        
        # Recover any interrupted jobs
        await self._recover_interrupted_jobs()
        
        logger.info(f"Worker started, polling {self.config.backend_url}")
        
        while self.running:
            try:
                job = await self._poll_for_job()
                
                if job:
                    await self._process_job(job)
                else:
                    await asyncio.sleep(self.config.poll_interval)
                    
            except Exception as e:
                logger.exception("Error in worker loop")
                await asyncio.sleep(self.config.poll_interval)
    
    def _ensure_directories(self):
        """Create required directories."""
        dirs = [
            self.config.storage.data_dir,
            self.config.storage.library_dir,
            self.config.storage.jobs_dir,
            self.config.storage.cache_dir,
            self.config.storage.temp_dir,
        ]
        for d in dirs:
            d.mkdir(parents=True, exist_ok=True)
    
    async def _recover_interrupted_jobs(self):
        """Recover jobs that were interrupted by restart (DOWNLOADING or HLS_PACKAGE_FAST)."""
        logger.info("Checking for interrupted jobs to recover...")
        
        try:
            async with httpx.AsyncClient(trust_env=False) as client:
                response = await client.get(
                    f"{self.config.backend_url}/api/jobs/active",
                    timeout=10.0
                )
                
                if response.status_code != 200:
                    logger.warning("Failed to fetch active jobs for recovery")
                    return
                
                data = response.json()
                jobs = data.get('data', [])
                
                for job in jobs:
                    state = job.get('state')
                    job_id = job.get('id')
                    
                    # Recover interrupted download jobs
                    if state == 'DOWNLOADING':
                        logger.info(f"Recovering interrupted download job {job_id}")
                        # Reset to RECEIVED to restart download
                        await self._reset_job_for_recovery(job_id, 'RECEIVED', 'Recovering interrupted download')
                    
                    # Recover interrupted HLS packaging jobs
                    elif state == 'HLS_PACKAGE_FAST':
                        logger.info(f"Recovering interrupted HLS job {job_id}")
                        # Reset to SUBS_SYNC to restart HLS packaging
                        await self._reset_job_for_recovery(job_id, 'SUBS_SYNC', 'Recovering interrupted HLS packaging')
                        
        except Exception as e:
            logger.error(f"Error recovering interrupted jobs: {e}")
    
    async def _reset_job_for_recovery(self, job_id: str, target_state: str, message: str):
        """Reset a job to a previous state for recovery."""
        try:
            async with httpx.AsyncClient(trust_env=False) as client:
                response = await client.patch(
                    f"{self.config.backend_url}/api/jobs/{job_id}",
                    json={
                        'state': target_state,
                        'currentStep': message,
                        'lastError': 'Job was interrupted by worker restart'
                    },
                    timeout=5.0
                )
                if response.status_code == 200:
                    logger.info(f"Job {job_id} reset to {target_state} for recovery")
                else:
                    logger.warning(f"Failed to reset job {job_id}: {response.status_code}")
        except Exception as e:
            logger.error(f"Error resetting job {job_id}: {e}")
    
    async def _poll_for_job(self) -> Optional[Dict[str, Any]]:
        """Poll backend for a job to process using atomic checkout."""
        try:
            async with httpx.AsyncClient(trust_env=False) as client:
                # Use atomic checkout endpoint to prevent race conditions
                response = await client.post(
                    f"{self.config.backend_url}/api/jobs/checkout",
                    timeout=10.0
                )
                
                if response.status_code == 204:
                    # No jobs available
                    return None
                
                if response.status_code != 200:
                    return None
                
                data = response.json()
                return data.get('data')
                
        except Exception as e:
            logger.exception("Error polling for jobs")
            return None
    
    async def _process_job(self, job: Dict[str, Any]):
        """Process a single job through the pipeline."""
        job_id = job['id']
        self.current_job_id = job_id
        
        logger.info(f"Processing job {job_id} (state: {job['state']})")
        
        try:
            await self.pipeline.process(job)
        except Exception as e:
            logger.error(f"Job {job_id} failed: {e}")
            await self._report_failure(job_id, str(e))
        finally:
            self.current_job_id = None
    
    async def _report_failure(self, job_id: str, error: str):
        """Report job failure to backend via API (no local file writes)."""
        try:
            async with httpx.AsyncClient(trust_env=False) as client:
                await client.patch(
                    f"{self.config.backend_url}/api/jobs/{job_id}",
                    json={
                        'state': 'FAILED',
                        'lastError': error,
                        'currentStep': f'Failed: {error[:100]}' if error else 'Unknown error'
                    },
                    timeout=5.0
                )
                logger.info(f"Reported failure for job {job_id}")
        except Exception as e:
            logger.exception("Error reporting failure")
    
    def stop(self):
        """Stop the worker."""
        self.running = False

"""
Main worker class that orchestrates the processing pipeline.
"""

import asyncio
import json
import logging
from pathlib import Path
from typing import Optional, Dict, Any, List

import httpx

from .config import WorkerConfig
from .pipeline import ProcessingPipeline

logger = logging.getLogger(__name__)


class Worker:
    """Main worker that polls for jobs and processes them."""
    
    def __init__(self, config: WorkerConfig):
        self.config = config
        self.pipeline = ProcessingPipeline(config)
        self.running = False
        self.current_job_id: Optional[str] = None
        
    async def run(self):
        """Main run loop."""
        self.running = True
        
        # Ensure directories exist
        self._ensure_directories()
        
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
    
    async def _poll_for_job(self) -> Optional[Dict[str, Any]]:
        """Poll backend for a job to process."""
        try:
            async with httpx.AsyncClient(trust_env=False) as client:
                response = await client.get(
                    f"{self.config.backend_url}/api/jobs/active",
                    timeout=10.0
                )
                
                if response.status_code != 200:
                    return None
                
                data = response.json()
                jobs = data.get('data', [])
                
                # Find a job that needs processing
                for job in jobs:
                    state = job.get('state')
                    if state in ['RECEIVED', 'DOWNLOADED', 'PROBE', 'IDENTIFY', 
                                 'ARTWORK', 'SUBS_SCAN_LOCAL', 'SUBS_FETCH_PT',
                                 'SUBS_NORMALIZE', 'SUBS_SYNC', 'HLS_PACKAGE_FAST',
                                 'FINALIZE']:
                        return job
                
                return None
                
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
        """Report job failure to backend."""
        try:
            async with httpx.AsyncClient(trust_env=False) as client:
                # Load job file and update
                job_path = self.config.storage.jobs_dir / f"{job_id}.json"
                if job_path.exists():
                    with open(job_path) as f:
                        job = json.load(f)
                    
                    job['state'] = 'FAILED'
                    job['lastError'] = error
                    
                    with open(job_path, 'w') as f:
                        json.dump(job, f, indent=2)
                
        except Exception as e:
            logger.exception("Error reporting failure")
    
    def stop(self):
        """Stop the worker."""
        self.running = False

"""
Processing pipeline for media files.
Implements the state machine for job processing.
"""

import asyncio
import json
import logging
import shutil
import subprocess
import re
import hashlib
from datetime import datetime
from pathlib import Path
from typing import Dict, Any, Optional, List, Tuple

import httpx
import aiofiles
from guessit import guessit

from .config import (
    WorkerConfig, 
    VIDEO_EXTENSIONS, 
    SUBTITLE_EXTENSIONS,
    normalize_language
)
from .subtitles import SubtitleManager
from .artwork import ArtworkManager
from .torrent import download_torrent

logger = logging.getLogger(__name__)


class ProcessingPipeline:
    """Handles the multi-stage processing of media files."""
    
    def __init__(self, config: WorkerConfig):
        self.config = config
        self.subtitle_manager = SubtitleManager(config)
        self.artwork_manager = ArtworkManager(config)
    
    async def process(self, job: Dict[str, Any]):
        """Process a job based on its current state."""
        state = job['state']
        
        handlers = {
            'RECEIVED': self._handle_received,
            'DOWNLOADING': self._handle_downloading,
            'DOWNLOADED': self._handle_downloaded,
            'PROBE': self._handle_probe,
            'IDENTIFY': self._handle_identify,
            'ARTWORK': self._handle_artwork,
            'SUBS_SCAN_LOCAL': self._handle_subs_scan_local,
            'SUBS_FETCH_PT': self._handle_subs_fetch_pt,
            'SUBS_NORMALIZE': self._handle_subs_normalize,
            'SUBS_SYNC': self._handle_subs_sync,
            'HLS_PACKAGE_FAST': self._handle_hls_package,
            'FINALIZE': self._handle_finalize,
        }
        
        handler = handlers.get(state)
        if handler:
            await handler(job)
        else:
            logger.warning(f"Unknown state: {state}")
    
    async def _update_job(self, job: Dict[str, Any], updates: Dict[str, Any]):
        """Update job state in the file system and notify backend."""
        job.update(updates)
        job['updatedAt'] = datetime.utcnow().isoformat()
        
        job_path = self.config.storage.jobs_dir / f"{job['id']}.json"
        tmp_path = job_path.with_suffix('.json.tmp')
        
        async with aiofiles.open(tmp_path, 'w') as f:
            await f.write(json.dumps(job, indent=2))
        
        tmp_path.replace(job_path)
        
        # Notify backend via HTTP
        await self._notify_backend(job['id'], updates)
    
    async def _notify_backend(self, job_id: str, updates: Dict[str, Any]):
        """Notify backend of job updates via HTTP."""
        try:
            async with httpx.AsyncClient() as client:
                response = await client.patch(
                    f"{self.config.backend_url}/api/jobs/{job_id}",
                    json=updates,
                    timeout=5.0
                )
                if response.status_code != 200:
                    logger.warning(f"Failed to notify backend: {response.status_code}")
        except Exception as e:
            logger.warning(f"Failed to notify backend: {e}")
    
    async def _handle_received(self, job: Dict[str, Any]):
        """Handle RECEIVED state - start download or copy."""
        input_type = job['inputType']
        input_value = job['inputValue']
        
        if input_type == 'upload':
            # File already uploaded, just mark as downloading
            await self._update_job(job, {
                'state': 'DOWNLOADING',
                'currentStep': 'Processing uploaded file',
                'progress': 10
            })
            
            # Immediately transition to DOWNLOADED
            await self._handle_upload(job)
            
        elif input_type == 'magnet' or input_type == 'torrent':
            await self._update_job(job, {
                'state': 'DOWNLOADING',
                'currentStep': 'Starting torrent download',
                'progress': 5
            })
            
            # Download using torrent module
            try:
                async def progress_callback(progress: int, message: str):
                    await self._update_job(job, {
                        'currentStep': message,
                        'progress': progress
                    })
                
                # Resolve the input path to absolute if it's a torrent file
                resolved_input = input_value
                if input_type == 'torrent':
                    torrent_path = Path(input_value)
                    if not torrent_path.is_absolute():
                        # Try relative to config data dir first
                        torrent_path = self.config.storage.data_dir / input_value
                    if not torrent_path.exists():
                        # Also try as-is (might already be absolute)
                        torrent_path = Path(input_value)
                    resolved_input = str(torrent_path.resolve())
                    logger.info(f"Resolved torrent path: {resolved_input}")
                
                download_path, download_info = await download_torrent(
                    input_value=resolved_input,
                    input_type=input_type,
                    download_dir=self.config.storage.temp_dir / 'downloads',
                    temp_dir=self.config.storage.temp_dir,
                    progress_callback=progress_callback
                )
                
                # Find the main video file
                video_file = await self._find_main_video_in_download(download_path, download_info)
                
                if not video_file:
                    raise Exception("No video file found in torrent")
                
                # Parse filename for title/year
                guessed = guessit(video_file.name)
                title = guessed.get('title', video_file.stem)
                year = guessed.get('year')
                
                # Generate movie key
                movie_key = self._generate_movie_key(title, year)
                
                # Create movie directory structure
                movie_dir = self.config.storage.library_dir / movie_key
                source_dir = movie_dir / 'source'
                source_dir.mkdir(parents=True, exist_ok=True)
                
                # Copy/move video file
                dest_path = source_dir / f"original{video_file.suffix}"
                shutil.copy2(video_file, dest_path)
                
                # Also copy any subtitle files found
                for sub_ext in SUBTITLE_EXTENSIONS:
                    for sub_file in download_path.rglob(f'*{sub_ext}'):
                        shutil.copy2(sub_file, source_dir / sub_file.name)
                
                # Write download info
                download_info['origin'] = input_type
                download_info['originalFilename'] = video_file.name
                download_info['fileSize'] = dest_path.stat().st_size
                
                download_json_path = source_dir / 'download.json'
                async with aiofiles.open(download_json_path, 'w') as f:
                    await f.write(json.dumps(download_info, indent=2))
                
                # Update job
                await self._update_job(job, {
                    'state': 'DOWNLOADED',
                    'movieKey': movie_key,
                    'titleGuess': title,
                    'yearGuess': year,
                    'downloadedAt': datetime.utcnow().isoformat(),
                    'currentStep': 'Download complete',
                    'progress': 30
                })
                
                # Create initial library entry
                await self._create_library_entry(job, movie_key, title, year)
                
                logger.info(f"Torrent download complete: {movie_key}")
                
            except Exception as e:
                logger.error(f"Torrent download failed: {e}")
                await self._update_job(job, {
                    'state': 'FAILED',
                    'error': str(e),
                    'currentStep': f'Download failed: {e}'
                })
                raise
    
    async def _find_main_video_in_download(self, download_path: Path, download_info: Dict[str, Any]) -> Optional[Path]:
        """Find the main (largest) video file in a download."""
        video_files = []
        
        # Search for video files
        for ext in VIDEO_EXTENSIONS:
            for video_file in download_path.rglob(f'*{ext}'):
                if video_file.is_file():
                    # Skip sample files
                    if 'sample' in video_file.name.lower():
                        continue
                    video_files.append((video_file, video_file.stat().st_size))
        
        if not video_files:
            return None
        
        # Sort by size (largest first) and return the biggest one
        video_files.sort(key=lambda x: x[1], reverse=True)
        return video_files[0][0]
    
    async def _handle_downloading(self, job: Dict[str, Any]):
        """Handle DOWNLOADING state - monitor download progress."""
        # In a real implementation, this would monitor torrent progress
        # For now, just transition to DOWNLOADED
        pass
    
    async def _handle_upload(self, job: Dict[str, Any]):
        """Handle uploaded file processing."""
        input_path = Path(job['inputValue'])
        
        if not input_path.exists():
            raise Exception(f"Upload file not found: {input_path}")
        
        # Parse filename to guess title/year
        filename = job.get('originalFilename') or input_path.name
        guessed = guessit(filename)
        title = guessed.get('title', input_path.stem)
        year = guessed.get('year')
        
        # Generate movie key
        movie_key = self._generate_movie_key(title, year)
        
        # Create movie directory structure
        movie_dir = self.config.storage.library_dir / movie_key
        source_dir = movie_dir / 'source'
        source_dir.mkdir(parents=True, exist_ok=True)
        
        # Copy file to source directory
        dest_path = source_dir / f"original{input_path.suffix}"
        shutil.copy2(input_path, dest_path)
        
        # Write download info
        download_info = {
            'origin': 'upload',
            'originalFilename': filename,
            'downloadedAt': datetime.utcnow().isoformat(),
            'fileSize': dest_path.stat().st_size,
        }
        
        download_json_path = source_dir / 'download.json'
        async with aiofiles.open(download_json_path, 'w') as f:
            await f.write(json.dumps(download_info, indent=2))
        
        # Update job
        await self._update_job(job, {
            'state': 'DOWNLOADED',
            'movieKey': movie_key,
            'titleGuess': title,
            'yearGuess': year,
            'downloadedAt': datetime.utcnow().isoformat(),
            'currentStep': 'File ready for processing',
            'progress': 30
        })
        
        # Create initial library entry
        await self._create_library_entry(job, movie_key, title, year)
    
    async def _handle_downloaded(self, job: Dict[str, Any]):
        """Handle DOWNLOADED state - select main video if needed."""
        movie_key = job.get('movieKey')
        if not movie_key:
            raise Exception("No movie key set")
        
        movie_dir = self.config.storage.library_dir / movie_key
        source_dir = movie_dir / 'source'
        
        # Find video files
        video_files = []
        for ext in VIDEO_EXTENSIONS:
            video_files.extend(source_dir.glob(f"*{ext}"))
        
        if len(video_files) == 0:
            raise Exception("No video files found")
        
        if len(video_files) == 1:
            # Single video, proceed to PROBE
            await self._update_job(job, {
                'state': 'PROBE',
                'currentStep': 'Analyzing video',
                'progress': 35
            })
        else:
            # Multiple videos, need selection
            # Auto-select largest video file
            largest = max(video_files, key=lambda f: f.stat().st_size)
            
            # For now, auto-select. In full implementation, 
            # would set NEEDS_USER_SELECTION if ambiguous
            await self._update_job(job, {
                'state': 'PROBE',
                'selectedVideoIndex': 0,
                'currentStep': 'Video selected, analyzing',
                'progress': 35
            })
    
    async def _handle_probe(self, job: Dict[str, Any]):
        """Handle PROBE state - run ffprobe."""
        movie_key = job['movieKey']
        movie_dir = self.config.storage.library_dir / movie_key
        source_dir = movie_dir / 'source'
        metadata_dir = movie_dir / 'metadata'
        metadata_dir.mkdir(parents=True, exist_ok=True)
        
        # Find the video file
        video_file = self._find_source_video(source_dir)
        if not video_file:
            raise Exception("Source video not found")
        
        # Run ffprobe
        probe_data = await self._run_ffprobe(video_file)
        
        # Save probe data
        probe_path = metadata_dir / 'probe.json'
        async with aiofiles.open(probe_path, 'w') as f:
            await f.write(json.dumps(probe_data, indent=2))
        
        await self._update_job(job, {
            'state': 'IDENTIFY',
            'currentStep': 'Identifying movie',
            'progress': 40
        })
    
    async def _run_ffprobe(self, video_path: Path) -> Dict[str, Any]:
        """Run ffprobe on a video file."""
        cmd = [
            self.config.ffprobe_path,
            '-v', 'quiet',
            '-print_format', 'json',
            '-show_format',
            '-show_streams',
            str(video_path)
        ]
        
        try:
            result = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=60
            )
            
            if result.returncode != 0:
                logger.error(f"ffprobe error: {result.stderr}")
                return {'format': {}, 'streams': []}
            
            return json.loads(result.stdout)
            
        except subprocess.TimeoutExpired:
            logger.error("ffprobe timed out")
            return {'format': {}, 'streams': []}
        except json.JSONDecodeError as e:
            logger.error(f"ffprobe output parse error: {e}")
            return {'format': {}, 'streams': []}
    
    async def _handle_identify(self, job: Dict[str, Any]):
        """Handle IDENTIFY state - match with TMDb."""
        title = job.get('titleGuess', '')
        year = job.get('yearGuess')
        old_movie_key = job['movieKey']
        movie_key = old_movie_key
        movie_dir = self.config.storage.library_dir / movie_key
        metadata_dir = movie_dir / 'metadata'
        
        # Try to identify via TMDb
        tmdb_data = await self._search_tmdb(title, year)
        
        # Update title/year from TMDb if found
        if tmdb_data:
            title = tmdb_data.get('title', title)
            year = tmdb_data.get('year', year)
        
        # Write movie metadata
        movie_meta = {
            'title': title,
            'year': year,
            'tmdbId': tmdb_data.get('id') if tmdb_data else None,
            'imdbId': tmdb_data.get('imdb_id') if tmdb_data else None,
            'overview': tmdb_data.get('overview') if tmdb_data else None,
            'posterPath': tmdb_data.get('poster_path') if tmdb_data else None,
            'backdropPath': tmdb_data.get('backdrop_path') if tmdb_data else None,
        }
        
        movie_json_path = metadata_dir / 'movie.json'
        async with aiofiles.open(movie_json_path, 'w') as f:
            await f.write(json.dumps(movie_meta, indent=2))
        
        # Update movie key if TMDb ID found
        if tmdb_data and tmdb_data.get('id'):
            new_movie_key = f"tmdb-{tmdb_data['id']}"
            if new_movie_key != movie_key:
                # Rename directory
                new_movie_dir = self.config.storage.library_dir / new_movie_key
                if not new_movie_dir.exists():
                    movie_dir.replace(new_movie_dir)
                    await self._update_job(job, {'movieKey': new_movie_key})
                    movie_key = new_movie_key
                    movie_dir = new_movie_dir
                    
                    # Update library index with new key
                    await self._rename_library_entry(old_movie_key, movie_key, title, year)
                    logger.info(f"Renamed movie from {old_movie_key} to {movie_key}")
        
        await self._update_job(job, {
            'state': 'ARTWORK',
            'currentStep': 'Fetching artwork',
            'progress': 50
        })
    
    async def _search_tmdb(self, title: str, year: Optional[int]) -> Optional[Dict[str, Any]]:
        """Search TMDb for movie metadata."""
        if not self.config.tmdb_api_key:
            logger.warning("TMDb API key not configured")
            return None
        
        try:
            async with httpx.AsyncClient() as client:
                params = {
                    'api_key': self.config.tmdb_api_key,
                    'query': title,
                    'language': 'pt-BR',
                }
                if year:
                    params['year'] = year
                
                response = await client.get(
                    'https://api.themoviedb.org/3/search/movie',
                    params=params,
                    timeout=30.0
                )
                
                if response.status_code != 200:
                    logger.error(f"TMDb search failed: {response.status_code}")
                    return None
                
                data = response.json()
                results = data.get('results', [])
                
                if not results:
                    return None
                
                # Take first result
                result = results[0]
                
                # Get additional details
                movie_id = result['id']
                detail_response = await client.get(
                    f'https://api.themoviedb.org/3/movie/{movie_id}',
                    params={
                        'api_key': self.config.tmdb_api_key,
                        'language': 'pt-BR',
                    },
                    timeout=30.0
                )
                
                if detail_response.status_code == 200:
                    detail = detail_response.json()
                    result.update(detail)
                
                return {
                    'id': result.get('id'),
                    'title': result.get('title'),
                    'year': int(result.get('release_date', '0000')[:4]) if result.get('release_date') else None,
                    'overview': result.get('overview'),
                    'poster_path': result.get('poster_path'),
                    'backdrop_path': result.get('backdrop_path'),
                    'imdb_id': result.get('imdb_id'),
                }
                
        except Exception as e:
            logger.error(f"TMDb search error: {e}")
            return None
    
    async def _handle_artwork(self, job: Dict[str, Any]):
        """Handle ARTWORK state - fetch and convert artwork."""
        movie_key = job['movieKey']
        movie_dir = self.config.storage.library_dir / movie_key
        metadata_dir = movie_dir / 'metadata'
        art_dir = movie_dir / 'art'
        art_dir.mkdir(parents=True, exist_ok=True)
        
        # Read movie metadata
        movie_json_path = metadata_dir / 'movie.json'
        if movie_json_path.exists():
            async with aiofiles.open(movie_json_path) as f:
                movie_meta = json.loads(await f.read())
        else:
            movie_meta = {}
        
        # Fetch artwork
        await self.artwork_manager.fetch_artwork(movie_meta, art_dir)
        
        await self._update_job(job, {
            'state': 'SUBS_SCAN_LOCAL',
            'currentStep': 'Scanning local subtitles',
            'progress': 60
        })
    
    async def _handle_subs_scan_local(self, job: Dict[str, Any]):
        """Handle SUBS_SCAN_LOCAL state - scan for local subtitles."""
        movie_key = job['movieKey']
        movie_dir = self.config.storage.library_dir / movie_key
        source_dir = movie_dir / 'source'
        subs_dir = movie_dir / 'subtitles'
        subs_dir.mkdir(parents=True, exist_ok=True)
        
        # Scan for local subtitle files
        local_subs = await self.subtitle_manager.scan_local_subtitles(source_dir)
        
        # Also scan embedded subtitles from probe data
        metadata_dir = movie_dir / 'metadata'
        probe_path = metadata_dir / 'probe.json'
        if probe_path.exists():
            async with aiofiles.open(probe_path) as f:
                probe_data = json.loads(await f.read())
            embedded_subs = self.subtitle_manager.extract_embedded_subtitles(probe_data)
            local_subs.extend(embedded_subs)
        
        # Save scan results
        sources_path = subs_dir / 'sources.json'
        async with aiofiles.open(sources_path, 'w') as f:
            await f.write(json.dumps({'localScan': local_subs}, indent=2))
        
        await self._update_job(job, {
            'state': 'SUBS_FETCH_PT',
            'currentStep': 'Fetching Portuguese subtitles',
            'progress': 65
        })
    
    async def _handle_subs_fetch_pt(self, job: Dict[str, Any]):
        """Handle SUBS_FETCH_PT state - fetch Portuguese subtitles."""
        movie_key = job['movieKey']
        movie_dir = self.config.storage.library_dir / movie_key
        subs_dir = movie_dir / 'subtitles'
        metadata_dir = movie_dir / 'metadata'
        source_dir = movie_dir / 'source'
        
        # Read movie metadata for IMDb/TMDb IDs
        movie_json_path = metadata_dir / 'movie.json'
        if movie_json_path.exists():
            async with aiofiles.open(movie_json_path) as f:
                movie_meta = json.loads(await f.read())
        else:
            movie_meta = {}
        
        # Read existing sources
        sources_path = subs_dir / 'sources.json'
        if sources_path.exists():
            async with aiofiles.open(sources_path) as f:
                sources_data = json.loads(await f.read())
        else:
            sources_data = {'localScan': []}
        
        # Check what languages we already have
        local_languages = set()
        for sub in sources_data.get('localScan', []):
            local_languages.add(sub.get('language'))
        
        # Fetch missing Portuguese subtitles
        video_file = self._find_source_video(source_dir)
        if video_file:
            fetched = await self.subtitle_manager.fetch_subtitles(
                video_path=video_file,
                movie_meta=movie_meta,
                existing_languages=local_languages,
                output_dir=subs_dir
            )
            sources_data['fetched'] = fetched
        
        # Save updated sources
        async with aiofiles.open(sources_path, 'w') as f:
            await f.write(json.dumps(sources_data, indent=2))
        
        await self._update_job(job, {
            'state': 'SUBS_NORMALIZE',
            'currentStep': 'Normalizing subtitles',
            'progress': 75
        })
    
    async def _handle_subs_normalize(self, job: Dict[str, Any]):
        """Handle SUBS_NORMALIZE state - convert to VTT."""
        movie_key = job['movieKey']
        movie_dir = self.config.storage.library_dir / movie_key
        subs_dir = movie_dir / 'subtitles'
        
        # Convert all subtitles to VTT
        await self.subtitle_manager.normalize_subtitles(subs_dir)
        
        await self._update_job(job, {
            'state': 'SUBS_SYNC',
            'currentStep': 'Syncing subtitles (optional)',
            'progress': 80
        })
    
    async def _handle_subs_sync(self, job: Dict[str, Any]):
        """Handle SUBS_SYNC state - sync subtitles with ffsubsync."""
        # Optional: implement ffsubsync integration
        # For now, just skip to next state
        
        await self._update_job(job, {
            'state': 'HLS_PACKAGE_FAST',
            'currentStep': 'Packaging video for streaming',
            'progress': 85
        })
    
    async def _handle_hls_package(self, job: Dict[str, Any]):
        """Handle HLS_PACKAGE_FAST state - create HLS output."""
        movie_key = job['movieKey']
        movie_dir = self.config.storage.library_dir / movie_key
        source_dir = movie_dir / 'source'
        hls_dir = movie_dir / 'hls'
        hls_dir.mkdir(parents=True, exist_ok=True)
        
        video_file = self._find_source_video(source_dir)
        if not video_file:
            raise Exception("Source video not found")
        
        # Create HLS output
        await self._create_hls(video_file, hls_dir)
        
        await self._update_job(job, {
            'state': 'FINALIZE',
            'currentStep': 'Finalizing',
            'progress': 95
        })
    
    async def _create_hls(self, video_path: Path, output_dir: Path):
        """Create HLS output using FFmpeg."""
        media_playlist = output_dir / 'media.m3u8'
        
        # FFmpeg command for HLS packaging
        # Using stream copy when possible, minimal transcoding
        cmd = [
            self.config.ffmpeg_path,
            '-i', str(video_path),
            '-c:v', 'copy',  # Try to copy video
            '-c:a', 'aac',   # Convert audio to AAC for compatibility
            '-b:a', '192k',
            '-f', 'hls',
            '-hls_time', str(self.config.hls.segment_duration),
            '-hls_playlist_type', self.config.hls.playlist_type,
            '-hls_segment_filename', str(output_dir / 'seg_%05d.ts'),
            '-master_pl_name', 'master.m3u8',
            str(media_playlist),
            '-y'  # Overwrite
        ]
        
        logger.info(f"Running FFmpeg: {' '.join(cmd)}")
        
        try:
            # Use asyncio subprocess for non-blocking execution
            process = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE
            )
            
            stdout, stderr = await asyncio.wait_for(
                process.communicate(),
                timeout=3600  # 1 hour timeout
            )
            
            if process.returncode != 0:
                stderr_text = stderr.decode('utf-8', errors='replace')
                # If copy failed, try with re-encoding
                logger.warning(f"FFmpeg copy failed (code {process.returncode}), trying re-encode: {stderr_text[:500]}")
                await self._create_hls_reencode(video_path, output_dir)
            else:
                logger.info("FFmpeg HLS packaging completed successfully")
                # Verify output files exist and are not empty
                if not media_playlist.exists() or media_playlist.stat().st_size == 0:
                    logger.warning("HLS playlist empty after FFmpeg, trying re-encode")
                    await self._create_hls_reencode(video_path, output_dir)
            
        except subprocess.TimeoutExpired:
            raise Exception("HLS packaging timed out")
    
    async def _create_hls_reencode(self, video_path: Path, output_dir: Path):
        """Create HLS with re-encoding (fallback)."""
        media_playlist = output_dir / 'media.m3u8'
        
        cmd = [
            self.config.ffmpeg_path,
            '-i', str(video_path),
            '-c:v', 'libx264',
            '-preset', 'fast',
            '-crf', '22',
            '-c:a', 'aac',
            '-b:a', '192k',
            '-f', 'hls',
            '-hls_time', str(self.config.hls.segment_duration),
            '-hls_playlist_type', self.config.hls.playlist_type,
            '-hls_segment_filename', str(output_dir / 'seg_%05d.ts'),
            '-master_pl_name', 'master.m3u8',
            str(media_playlist),
            '-y'
        ]
        
        logger.info(f"Running FFmpeg re-encode: {' '.join(cmd)}")
        
        try:
            process = await asyncio.create_subprocess_exec(
                *cmd,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE
            )
            
            # Stream stderr to monitor progress
            stderr_lines = []
            line_count = 0
            
            while True:
                line = await process.stderr.readline()
                if not line:
                    break
                line_text = line.decode('utf-8', errors='replace').strip()
                stderr_lines.append(line_text)
                line_count += 1
                if line_count % 100 == 0:
                    logger.info(f"FFmpeg re-encode progress: {line_count} lines processed")
            
            await asyncio.wait_for(process.wait(), timeout=7200)  # 2 hour timeout
            
            if process.returncode != 0:
                stderr_text = '\n'.join(stderr_lines[-20:])  # Last 20 lines
                raise Exception(f"HLS re-encoding failed: {stderr_text[:500]}")
            
            logger.info("FFmpeg re-encode completed successfully")
            
            # Verify output
            if not media_playlist.exists() or media_playlist.stat().st_size == 0:
                raise Exception("HLS playlist empty after re-encoding")
                
        except asyncio.TimeoutError:
            raise Exception("HLS re-encoding timed out after 2 hours")
    
    async def _handle_finalize(self, job: Dict[str, Any]):
        """Handle FINALIZE state - write manifest and complete."""
        movie_key = job['movieKey']
        movie_dir = self.config.storage.library_dir / movie_key
        metadata_dir = movie_dir / 'metadata'
        
        # Read all metadata
        probe_path = metadata_dir / 'probe.json'
        movie_json_path = metadata_dir / 'movie.json'
        
        probe_data = {}
        movie_meta = {}
        
        if probe_path.exists():
            async with aiofiles.open(probe_path) as f:
                probe_data = json.loads(await f.read())
        
        if movie_json_path.exists():
            async with aiofiles.open(movie_json_path) as f:
                movie_meta = json.loads(await f.read())
        
        # Get video info from probe
        video_stream = None
        audio_tracks = []
        for stream in probe_data.get('streams', []):
            if stream.get('codec_type') == 'video' and not video_stream:
                video_stream = stream
            elif stream.get('codec_type') == 'audio':
                audio_tracks.append({
                    'index': stream.get('index'),
                    'language': stream.get('tags', {}).get('language'),
                    'codec': stream.get('codec_name'),
                    'channels': stream.get('channels', 2),
                })
        
        # Get subtitles
        subs_dir = movie_dir / 'subtitles'
        subtitles = []
        if subs_dir.exists():
            for vtt_file in subs_dir.glob('*.vtt'):
                lang = vtt_file.stem
                subtitles.append({
                    'language': lang,
                    'label': self._get_language_label(lang),
                    'path': f"subtitles/{vtt_file.name}",
                    'source': 'fetched',
                    'synced': False,
                })
        
        # Check art
        art_dir = movie_dir / 'art'
        poster_path = None
        backdrop_path = None
        if (art_dir / 'poster.webp').exists():
            poster_path = 'art/poster.webp'
        if (art_dir / 'backdrop.webp').exists():
            backdrop_path = 'art/backdrop.webp'
        
        # Get duration
        duration = None
        fmt = probe_data.get('format', {})
        if fmt.get('duration'):
            duration = float(fmt['duration'])
        
        # Get resolution
        resolution = None
        if video_stream:
            width = video_stream.get('width')
            height = video_stream.get('height')
            if width and height:
                resolution = f"{width}x{height}"
        
        # Write manifest
        manifest = {
            'movieKey': movie_key,
            'title': movie_meta.get('title', job.get('titleGuess', 'Unknown')),
            'year': movie_meta.get('year', job.get('yearGuess')),
            'tmdbId': movie_meta.get('tmdbId'),
            'imdbId': movie_meta.get('imdbId'),
            'overview': movie_meta.get('overview'),
            'status': 'ready',
            'duration': duration,
            'resolution': resolution,
            'videoCodec': video_stream.get('codec_name') if video_stream else None,
            'audioCodec': audio_tracks[0]['codec'] if audio_tracks else None,
            'audioTracks': audio_tracks,
            'posterPath': poster_path,
            'backdropPath': backdrop_path,
            'hlsPlaylistPath': 'hls/master.m3u8',
            'subtitles': subtitles,
            'addedAt': job.get('createdAt', datetime.utcnow().isoformat()),
            'processedAt': datetime.utcnow().isoformat(),
            'lastError': None,
        }
        
        manifest_path = metadata_dir / 'manifest.json'
        async with aiofiles.open(manifest_path, 'w') as f:
            await f.write(json.dumps(manifest, indent=2))
        
        # Update library index
        await self._update_library_index(movie_key, manifest)
        
        # Complete job
        await self._update_job(job, {
            'state': 'READY',
            'currentStep': 'Complete',
            'progress': 100,
            'completedAt': datetime.utcnow().isoformat()
        })
    
    def _find_source_video(self, source_dir: Path) -> Optional[Path]:
        """Find the source video file."""
        for ext in VIDEO_EXTENSIONS:
            matches = list(source_dir.glob(f"original{ext}"))
            if matches:
                return matches[0]
        
        # Fallback: any video file
        for ext in VIDEO_EXTENSIONS:
            matches = list(source_dir.glob(f"*{ext}"))
            if matches:
                return matches[0]
        
        return None
    
    def _generate_movie_key(self, title: str, year: Optional[int]) -> str:
        """Generate a movie key from title and year."""
        # Slugify title
        slug = re.sub(r'[^a-zA-Z0-9]+', '-', title.lower()).strip('-')
        
        # Add year if available
        if year:
            slug = f"{slug}-{year}"
        
        # Add short hash for uniqueness
        hash_input = f"{title}:{year}:{datetime.utcnow().isoformat()}"
        short_hash = hashlib.md5(hash_input.encode()).hexdigest()[:6]
        
        return f"slug-{slug}-{short_hash}"
    
    def _get_language_label(self, lang: str) -> str:
        """Get display label for language code."""
        labels = {
            'pt-BR': 'Portugues (Brasil)',
            'pt': 'Portugues',
            'pt-PT': 'Portugues (Portugal)',
            'en': 'English',
            'es': 'Espanol',
        }
        return labels.get(lang, lang)
    
    async def _create_library_entry(self, job: Dict[str, Any], movie_key: str, title: str, year: Optional[int]):
        """Create initial library index entry."""
        # Update library index
        index_path = self.config.storage.library_dir / 'index.json'
        
        if index_path.exists():
            async with aiofiles.open(index_path) as f:
                index = json.loads(await f.read())
        else:
            index = {'version': 1, 'movies': {}, 'updatedAt': ''}
        
        index['movies'][movie_key] = {
            'movieKey': movie_key,
            'title': title,
            'year': year,
            'status': 'processing',
            'posterPath': None,
            'addedAt': datetime.utcnow().isoformat(),
        }
        index['updatedAt'] = datetime.utcnow().isoformat()
        
        tmp_path = index_path.with_suffix('.json.tmp')
        async with aiofiles.open(tmp_path, 'w') as f:
            await f.write(json.dumps(index, indent=2))
        tmp_path.replace(index_path)
    
    async def _rename_library_entry(self, old_key: str, new_key: str, title: str, year: Optional[int]):
        """Rename a library entry when movie key changes (e.g., after TMDb identification)."""
        index_path = self.config.storage.library_dir / 'index.json'
        
        if not index_path.exists():
            return
        
        async with aiofiles.open(index_path) as f:
            index = json.loads(await f.read())
        
        # Get the old entry's data if it exists
        old_entry = index['movies'].get(old_key, {})
        added_at = old_entry.get('addedAt', datetime.utcnow().isoformat())
        
        # Remove old key
        if old_key in index['movies']:
            del index['movies'][old_key]
        
        # Add new key with updated info
        index['movies'][new_key] = {
            'movieKey': new_key,
            'title': title,
            'year': year,
            'status': 'processing',
            'posterPath': old_entry.get('posterPath'),
            'addedAt': added_at,
        }
        index['updatedAt'] = datetime.utcnow().isoformat()
        
        tmp_path = index_path.with_suffix('.json.tmp')
        async with aiofiles.open(tmp_path, 'w') as f:
            await f.write(json.dumps(index, indent=2))
        tmp_path.replace(index_path)
    
    async def _update_library_index(self, movie_key: str, manifest: Dict[str, Any]):
        """Update library index with completed movie."""
        index_path = self.config.storage.library_dir / 'index.json'
        
        if index_path.exists():
            async with aiofiles.open(index_path) as f:
                index = json.loads(await f.read())
        else:
            index = {'version': 1, 'movies': {}, 'updatedAt': ''}
        
        index['movies'][movie_key] = {
            'movieKey': movie_key,
            'title': manifest['title'],
            'year': manifest['year'],
            'status': 'ready',
            'posterPath': manifest['posterPath'],
            'addedAt': manifest['addedAt'],
        }
        index['updatedAt'] = datetime.utcnow().isoformat()
        
        tmp_path = index_path.with_suffix('.json.tmp')
        async with aiofiles.open(tmp_path, 'w') as f:
            await f.write(json.dumps(index, indent=2))
        tmp_path.replace(index_path)        
        # Notify backend to reload library index
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    f"{self.config.backend_url}/api/library/reload",
                    timeout=5.0
                )
                if response.status_code == 200:
                    logger.info(f"Backend library index reloaded")
                else:
                    logger.warning(f"Failed to notify backend: {response.status_code}")
        except Exception as e:
            logger.warning(f"Failed to notify backend of library update: {e}")
"""
Subtitle management: scanning, fetching, and normalization.
"""

import asyncio
import json
import logging
import subprocess
import re
from pathlib import Path
from typing import List, Dict, Any, Optional, Set

import httpx
import chardet

from .config import (
    WorkerConfig, 
    SUBTITLE_EXTENSIONS, 
    normalize_language
)

logger = logging.getLogger(__name__)


# Language detection patterns in filenames
LANGUAGE_PATTERNS = [
    # Explicit tags
    (r'\.pt-br\.', 'pt-BR'),
    (r'\.pt_br\.', 'pt-BR'),
    (r'\.ptbr\.', 'pt-BR'),
    (r'\.pob\.', 'pt-BR'),
    (r'[\._-]brazilian[\._-]', 'pt-BR'),
    (r'\.pt-pt\.', 'pt-PT'),
    (r'\.pt_pt\.', 'pt-PT'),
    (r'\.portuguese\.', 'pt'),
    (r'\.por\.', 'pt'),
    (r'\.pt\.', 'pt'),
    (r'\.eng\.', 'en'),
    (r'\.en\.', 'en'),
    (r'\.english\.', 'en'),
    (r'\.spa\.', 'es'),
    (r'\.es\.', 'es'),
    (r'\.spanish\.', 'es'),
    
    # Common subtitle naming
    (r'[\._-]english[\._-]', 'en'),
    (r'[\._-]eng[\._-]', 'en'),
    (r'[\._-]sdh[\._-]', 'en'),  # SDH is usually English
    (r'[\._-]hi[\._-]', 'en'),   # Hearing impaired
    (r'[\._-]portuguese[\._-]', 'pt'),
    (r'[\._-]spanish[\._-]', 'es'),
    (r'[\._-]latin[\._-]', 'es-419'),
]


class SubtitleManager:
    """Handles subtitle scanning, fetching, and normalization."""
    
    def __init__(self, config: WorkerConfig):
        self.config = config
    
    async def scan_local_subtitles(self, source_dir: Path) -> List[Dict[str, Any]]:
        """Scan for local subtitle files in the source directory."""
        results = []
        
        # Scan main directory and common subdirectories
        dirs_to_scan = [source_dir]
        for subdir in ['Subs', 'subs', 'Subtitles', 'subtitles', 'Sub']:
            sub_path = source_dir / subdir
            if sub_path.exists():
                dirs_to_scan.append(sub_path)
        
        for scan_dir in dirs_to_scan:
            for ext in SUBTITLE_EXTENSIONS:
                for sub_file in scan_dir.glob(f'*{ext}'):
                    language = self._detect_language_from_filename(sub_file.name)
                    results.append({
                        'path': str(sub_file),
                        'filename': sub_file.name,
                        'language': language,
                        'source': 'local',
                        'format': ext[1:],  # Remove dot
                    })
        
        return results
    
    def extract_embedded_subtitles(self, probe_data: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Extract embedded subtitle information from ffprobe data."""
        results = []
        
        for stream in probe_data.get('streams', []):
            if stream.get('codec_type') == 'subtitle':
                language = stream.get('tags', {}).get('language', 'und')
                language = normalize_language(language)
                
                results.append({
                    'streamIndex': stream.get('index'),
                    'language': language,
                    'source': 'embedded',
                    'codec': stream.get('codec_name'),
                    'title': stream.get('tags', {}).get('title'),
                })
        
        return results
    
    def _detect_language_from_filename(self, filename: str) -> str:
        """Detect language from subtitle filename."""
        filename_lower = filename.lower()
        
        for pattern, language in LANGUAGE_PATTERNS:
            if re.search(pattern, filename_lower):
                return language
        
        # Default to unknown
        return 'und'
    
    async def fetch_subtitles(
        self,
        video_path: Path,
        movie_meta: Dict[str, Any],
        existing_languages: Set[str],
        output_dir: Path
    ) -> List[Dict[str, Any]]:
        """Fetch subtitles from providers."""
        fetched = []
        
        # Determine what languages we need
        needed_languages = []
        for lang in self.config.subtitles.language_priority:
            # Check if we already have this language
            if lang not in existing_languages:
                # Also check for variants
                if lang == 'pt-BR' and 'pt' not in existing_languages:
                    needed_languages.append(lang)
                elif lang != 'pt-BR':
                    needed_languages.append(lang)
        
        if not needed_languages:
            logger.info("All required subtitles already available")
            return fetched
        
        # Try OpenSubtitles first
        if self.config.opensubtitles_api_key:
            os_results = await self._fetch_from_opensubtitles(
                video_path, movie_meta, needed_languages, output_dir
            )
            fetched.extend(os_results)
            
            # Remove fetched languages from needed
            for result in os_results:
                if result['language'] in needed_languages:
                    needed_languages.remove(result['language'])
        
        # Could add more providers here (Podnapisi, TheSubDB, etc.)
        
        return fetched
    
    async def _fetch_from_opensubtitles(
        self,
        video_path: Path,
        movie_meta: Dict[str, Any],
        languages: List[str],
        output_dir: Path
    ) -> List[Dict[str, Any]]:
        """Fetch subtitles from OpenSubtitles.com API."""
        results = []
        
        if not languages:
            return results
        
        try:
            # OpenSubtitles API requires User-Agent header
            async with httpx.AsyncClient(follow_redirects=True) as client:
                # Map languages to OpenSubtitles codes
                os_languages = []
                for lang in languages:
                    if lang == 'pt-BR':
                        os_languages.append('pt-br')
                    elif lang == 'pt-PT':
                        os_languages.append('pt-pt')
                    else:
                        os_languages.append(lang.lower())
                
                # Search for subtitles
                search_params = {
                    'languages': ','.join(os_languages),
                }
                
                # Add identifiers if available
                # Note: OpenSubtitles API expects imdb_id WITHOUT the 'tt' prefix
                if movie_meta.get('imdbId'):
                    imdb_id = movie_meta['imdbId']
                    # Remove 'tt' prefix if present
                    if imdb_id.startswith('tt'):
                        imdb_id = imdb_id[2:]
                    search_params['imdb_id'] = imdb_id
                elif movie_meta.get('tmdbId'):
                    search_params['tmdb_id'] = movie_meta['tmdbId']
                else:
                    # Search by query
                    title = movie_meta.get('title', video_path.stem)
                    search_params['query'] = title
                    if movie_meta.get('year'):
                        search_params['year'] = movie_meta['year']
                
                headers = {
                    'Api-Key': self.config.opensubtitles_api_key,
                    'Content-Type': 'application/json',
                    'User-Agent': 'TorbwareTheater/1.0',  # Required by OpenSubtitles API
                }
                
                logger.info(f"Searching OpenSubtitles with params: {search_params}")
                
                response = await client.get(
                    'https://api.opensubtitles.com/api/v1/subtitles',
                    params=search_params,
                    headers=headers,
                    timeout=30.0
                )
                
                if response.status_code != 200:
                    logger.error(f"OpenSubtitles search failed: {response.status_code}")
                    return results
                
                data = response.json()
                subtitles = data.get('data', [])
                
                # Process and download subtitles
                for sub_data in subtitles:
                    attributes = sub_data.get('attributes', {})
                    language = attributes.get('language', 'und')
                    
                    # Normalize language
                    if language == 'pt-br':
                        language = 'pt-BR'
                    elif language == 'pt-pt':
                        language = 'pt-PT'
                    
                    # Check if we need this language
                    if language not in languages:
                        continue
                    
                    # Check if we already got this language
                    if any(r['language'] == language for r in results):
                        continue
                    
                    # Skip hearing impaired if configured
                    if self.config.subtitles.skip_hearing_impaired:
                        if attributes.get('hearing_impaired'):
                            continue
                    
                    # Get download info
                    files = attributes.get('files', [])
                    if not files:
                        continue
                    
                    file_id = files[0].get('file_id')
                    if not file_id:
                        continue
                    
                    # Download subtitle
                    downloaded = await self._download_opensubtitles(
                        client, file_id, language, output_dir, headers
                    )
                    
                    if downloaded:
                        results.append(downloaded)
                        languages.remove(language)
                    
                    if not languages:
                        break
                
        except Exception as e:
            logger.error(f"OpenSubtitles fetch error: {e}")
        
        return results
    
    async def _download_opensubtitles(
        self,
        client: httpx.AsyncClient,
        file_id: int,
        language: str,
        output_dir: Path,
        headers: Dict[str, str]
    ) -> Optional[Dict[str, Any]]:
        """Download a subtitle file from OpenSubtitles."""
        try:
            # Request download link
            response = await client.post(
                'https://api.opensubtitles.com/api/v1/download',
                json={'file_id': file_id},
                headers=headers,
                timeout=30.0
            )
            
            if response.status_code != 200:
                logger.error(f"OpenSubtitles download request failed: {response.status_code}")
                return None
            
            download_data = response.json()
            download_url = download_data.get('link')
            
            if not download_url:
                return None
            
            # Download the file
            sub_response = await client.get(download_url, timeout=60.0)
            
            if sub_response.status_code != 200:
                return None
            
            # Save to file
            output_path = output_dir / f"{language}.srt"
            output_path.write_bytes(sub_response.content)
            
            return {
                'language': language,
                'path': str(output_path),
                'provider': 'opensubtitles',
                'fileId': file_id,
                'source': 'fetched',
            }
            
        except Exception as e:
            logger.error(f"Subtitle download error: {e}")
            return None
    
    async def normalize_subtitles(self, subs_dir: Path):
        """Convert all subtitles to VTT format with UTF-8 encoding."""
        for sub_file in subs_dir.iterdir():
            if sub_file.suffix.lower() in SUBTITLE_EXTENSIONS:
                if sub_file.suffix.lower() != '.vtt':
                    await self._convert_to_vtt(sub_file)
                else:
                    await self._normalize_encoding(sub_file)
    
    async def _convert_to_vtt(self, sub_file: Path):
        """Convert subtitle file to VTT format."""
        try:
            # Read with detected encoding
            raw_content = sub_file.read_bytes()
            detected = chardet.detect(raw_content)
            encoding = detected.get('encoding', 'utf-8')
            
            try:
                content = raw_content.decode(encoding)
            except:
                content = raw_content.decode('utf-8', errors='replace')
            
            # Convert based on format
            if sub_file.suffix.lower() == '.srt':
                vtt_content = self._srt_to_vtt(content)
            elif sub_file.suffix.lower() in ['.ass', '.ssa']:
                vtt_content = self._ass_to_vtt(content)
            else:
                # Try SRT conversion as fallback
                vtt_content = self._srt_to_vtt(content)
            
            # Write VTT file
            vtt_path = sub_file.with_suffix('.vtt')
            vtt_path.write_text(vtt_content, encoding='utf-8')
            
            # Optionally remove original
            if sub_file != vtt_path:
                sub_file.unlink()
            
        except Exception as e:
            logger.error(f"Subtitle conversion error for {sub_file}: {e}")
    
    async def _normalize_encoding(self, vtt_file: Path):
        """Ensure VTT file is UTF-8 encoded."""
        try:
            raw_content = vtt_file.read_bytes()
            detected = chardet.detect(raw_content)
            encoding = detected.get('encoding', 'utf-8')
            
            if encoding.lower() != 'utf-8':
                try:
                    content = raw_content.decode(encoding)
                except:
                    content = raw_content.decode('utf-8', errors='replace')
                
                vtt_file.write_text(content, encoding='utf-8')
                
        except Exception as e:
            logger.error(f"Encoding normalization error for {vtt_file}: {e}")
    
    def _srt_to_vtt(self, srt_content: str) -> str:
        """Convert SRT content to VTT format."""
        # Normalize line endings
        content = srt_content.replace('\r\n', '\n').replace('\r', '\n')
        
        # Add VTT header
        vtt_lines = ['WEBVTT', '']
        
        # Process SRT blocks
        blocks = content.strip().split('\n\n')
        
        for block in blocks:
            lines = block.strip().split('\n')
            if len(lines) < 2:
                continue
            
            # Skip sequence number
            if lines[0].strip().isdigit():
                lines = lines[1:]
            
            if not lines:
                continue
            
            # Process timestamp line
            timestamp_line = lines[0]
            timestamp_line = timestamp_line.replace(',', '.')
            
            # Add cue
            vtt_lines.append(timestamp_line)
            vtt_lines.extend(lines[1:])
            vtt_lines.append('')
        
        return '\n'.join(vtt_lines)
    
    def _ass_to_vtt(self, ass_content: str) -> str:
        """Convert ASS/SSA content to VTT format (basic conversion)."""
        vtt_lines = ['WEBVTT', '']
        
        # Find [Events] section
        in_events = False
        format_parts = []
        
        for line in ass_content.split('\n'):
            line = line.strip()
            
            if line.lower() == '[events]':
                in_events = True
                continue
            
            if in_events:
                if line.lower().startswith('format:'):
                    format_str = line[7:].strip()
                    format_parts = [p.strip().lower() for p in format_str.split(',')]
                    continue
                
                if line.lower().startswith('dialogue:'):
                    dialogue = line[9:].strip()
                    parts = dialogue.split(',', len(format_parts) - 1)
                    
                    if len(parts) >= len(format_parts):
                        data = dict(zip(format_parts, parts))
                        
                        start = data.get('start', '0:00:00.00')
                        end = data.get('end', '0:00:00.00')
                        text = data.get('text', '')
                        
                        # Convert timestamps
                        start = self._ass_time_to_vtt(start)
                        end = self._ass_time_to_vtt(end)
                        
                        # Clean text
                        text = re.sub(r'\{[^}]*\}', '', text)  # Remove style tags
                        text = text.replace('\\N', '\n')
                        text = text.replace('\\n', '\n')
                        
                        vtt_lines.append(f"{start} --> {end}")
                        vtt_lines.append(text)
                        vtt_lines.append('')
        
        return '\n'.join(vtt_lines)
    
    def _ass_time_to_vtt(self, ass_time: str) -> str:
        """Convert ASS timestamp to VTT format."""
        # ASS: H:MM:SS.cc
        # VTT: HH:MM:SS.mmm
        parts = ass_time.split(':')
        if len(parts) == 3:
            hours = parts[0].zfill(2)
            minutes = parts[1].zfill(2)
            sec_parts = parts[2].split('.')
            seconds = sec_parts[0].zfill(2)
            centiseconds = sec_parts[1] if len(sec_parts) > 1 else '00'
            milliseconds = centiseconds.ljust(3, '0')[:3]
            return f"{hours}:{minutes}:{seconds}.{milliseconds}"
        return ass_time

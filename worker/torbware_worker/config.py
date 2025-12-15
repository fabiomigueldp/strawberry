"""
Configuration loader for the worker.
"""

import os
from pathlib import Path
from dataclasses import dataclass
from typing import List
from dotenv import load_dotenv


@dataclass
class StorageConfig:
    data_dir: Path
    library_dir: Path
    jobs_dir: Path
    cache_dir: Path
    temp_dir: Path


@dataclass
class HlsConfig:
    segment_duration: int
    playlist_type: str


@dataclass
class SubtitlesConfig:
    language_priority: List[str]
    provider_order: List[str]
    skip_hearing_impaired: bool
    enable_sync: bool


@dataclass
class WorkerConfig:
    storage: StorageConfig
    hls: HlsConfig
    subtitles: SubtitlesConfig
    backend_url: str
    tmdb_api_key: str
    opensubtitles_api_key: str
    opensubtitles_username: str
    opensubtitles_password: str
    ffmpeg_path: str
    ffprobe_path: str
    poll_interval: int


def load_config() -> WorkerConfig:
    """Load configuration from environment variables."""
    # Load .env file from project root
    project_root = Path(__file__).parent.parent.parent
    env_path = project_root / '.env'
    load_dotenv(env_path)
    
    # Use backend's data directory for shared data
    data_dir = Path(os.getenv('DATA_DIR', str(project_root / 'backend' / 'data'))).resolve()
    
    return WorkerConfig(
        storage=StorageConfig(
            data_dir=data_dir,
            library_dir=data_dir / 'library',
            jobs_dir=data_dir / 'jobs',
            cache_dir=data_dir / 'cache',
            temp_dir=data_dir / 'temp',
        ),
        hls=HlsConfig(
            segment_duration=int(os.getenv('HLS_SEGMENT_DURATION', '10')),  # Increased for better keyframe alignment
            playlist_type=os.getenv('HLS_PLAYLIST_TYPE', 'vod'),
        ),
        subtitles=SubtitlesConfig(
            language_priority=['pt-BR', 'pt', 'pt-PT'],
            provider_order=['opensubtitles', 'podnapisi', 'thesubdb'],
            skip_hearing_impaired=True,
            enable_sync=True,
        ),
        backend_url=os.getenv('BACKEND_URL', 'http://127.0.0.1:3001'),
        tmdb_api_key=os.getenv('TMDB_API_KEY', ''),
        opensubtitles_api_key=os.getenv('OPENSUBTITLES_API_KEY', ''),
        opensubtitles_username=os.getenv('OPENSUBTITLES_USERNAME', ''),
        opensubtitles_password=os.getenv('OPENSUBTITLES_PASSWORD', ''),
        ffmpeg_path=os.getenv('FFMPEG_PATH', 'ffmpeg'),
        ffprobe_path=os.getenv('FFPROBE_PATH', 'ffprobe'),
        poll_interval=int(os.getenv('WORKER_POLL_INTERVAL', '5')),
    )


# Language normalization mapping
LANGUAGE_NORMALIZATION_MAP = {
    # Portuguese variants
    'pob': 'pt-BR',
    'pb': 'pt-BR',
    'pt-br': 'pt-BR',
    'ptbr': 'pt-BR',
    'pt_br': 'pt-BR',
    'pt_BR': 'pt-BR',
    'brazilian': 'pt-BR',
    'portuguese-br': 'pt-BR',
    'por': 'pt',
    'pt': 'pt',
    'portuguese': 'pt',
    'pt-pt': 'pt-PT',
    'ptpt': 'pt-PT',
    'pt_pt': 'pt-PT',
    'pt_PT': 'pt-PT',
    
    # English variants
    'eng': 'en',
    'en': 'en',
    'english': 'en',
    'en-us': 'en',
    'en-gb': 'en',
    'en_us': 'en',
    'en_gb': 'en',
    
    # Spanish
    'spa': 'es',
    'es': 'es',
    'spanish': 'es',
    'es-la': 'es-419',
    'latin': 'es-419',
}


def normalize_language(lang: str) -> str:
    """Normalize a language code to BCP-47 format."""
    lang_lower = lang.lower().strip()
    return LANGUAGE_NORMALIZATION_MAP.get(lang_lower, lang_lower)


# Video file extensions
VIDEO_EXTENSIONS = {'.mp4', '.mkv', '.avi', '.mov', '.wmv', '.m4v', '.webm'}

# Subtitle file extensions
SUBTITLE_EXTENSIONS = {'.srt', '.sub', '.ass', '.ssa', '.vtt'}

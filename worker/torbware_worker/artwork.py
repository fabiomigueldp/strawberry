"""
Artwork management: fetching and converting posters/backdrops.
"""

import asyncio
import logging
from pathlib import Path
from typing import Dict, Any, Optional
from io import BytesIO

import httpx

try:
    from PIL import Image
    PILLOW_AVAILABLE = True
except ImportError:
    PILLOW_AVAILABLE = False

from .config import WorkerConfig

logger = logging.getLogger(__name__)

# TMDb image configuration
TMDB_IMAGE_BASE_URL = 'https://image.tmdb.org/t/p/'
POSTER_SIZE = 'w500'
BACKDROP_SIZE = 'w1280'


class ArtworkManager:
    """Handles artwork fetching and conversion."""
    
    def __init__(self, config: WorkerConfig):
        self.config = config
    
    async def fetch_artwork(self, movie_meta: Dict[str, Any], output_dir: Path):
        """Fetch poster and backdrop from TMDb."""
        poster_path = movie_meta.get('posterPath')
        backdrop_path = movie_meta.get('backdropPath')
        
        if not poster_path and not backdrop_path:
            logger.info("No artwork paths in metadata")
            return
        
        async with httpx.AsyncClient() as client:
            # Fetch poster
            if poster_path:
                await self._fetch_and_convert(
                    client,
                    f"{TMDB_IMAGE_BASE_URL}{POSTER_SIZE}{poster_path}",
                    output_dir / 'poster.webp',
                    output_dir / 'poster.original.jpg'
                )
            
            # Fetch backdrop
            if backdrop_path:
                await self._fetch_and_convert(
                    client,
                    f"{TMDB_IMAGE_BASE_URL}{BACKDROP_SIZE}{backdrop_path}",
                    output_dir / 'backdrop.webp',
                    None
                )
    
    async def _fetch_and_convert(
        self,
        client: httpx.AsyncClient,
        url: str,
        output_webp: Path,
        output_original: Optional[Path]
    ):
        """Fetch an image and convert to WebP."""
        try:
            response = await client.get(url, timeout=60.0)
            
            if response.status_code != 200:
                logger.error(f"Failed to fetch artwork: {url} ({response.status_code})")
                return
            
            image_data = response.content
            
            # Save original if requested
            if output_original:
                output_original.write_bytes(image_data)
            
            # Convert to WebP
            if PILLOW_AVAILABLE:
                try:
                    img = Image.open(BytesIO(image_data))
                    img.save(output_webp, 'WEBP', quality=85)
                except Exception as e:
                    logger.error(f"WebP conversion failed: {e}")
                    # Fallback: save as-is with wrong extension
                    output_webp.write_bytes(image_data)
            else:
                # No Pillow, save as-is
                logger.warning("Pillow not available, saving image without conversion")
                output_webp.with_suffix('.jpg').write_bytes(image_data)
            
        except Exception as e:
            logger.error(f"Artwork fetch error: {e}")

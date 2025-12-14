"""
Torbware Theater Media Worker

This worker handles the ingestion and processing pipeline for media files.
"""

import asyncio
import logging
from .worker import Worker
from .config import load_config

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)

logger = logging.getLogger(__name__)


async def main():
    """Main entry point for the worker."""
    logger.info("Starting Torbware Theater Worker...")
    
    config = load_config()
    worker = Worker(config)
    
    try:
        await worker.run()
    except KeyboardInterrupt:
        logger.info("Worker stopped by user")
    except Exception as e:
        logger.error(f"Worker error: {e}")
        raise


if __name__ == "__main__":
    asyncio.run(main())

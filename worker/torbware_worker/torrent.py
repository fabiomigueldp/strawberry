"""
Torrent download module for Torbware Theater.
Supports .torrent files and magnet links using multiple backends:
1. libtorrent (preferred, fastest)
2. aria2c (fallback command-line tool)
3. qbittorrent-api (popular cross-platform client)

Cross-platform compatible: Windows, macOS, Linux
"""

import asyncio
import logging
import os
import sys
import json
import hashlib
import struct
import urllib.parse
import re
from pathlib import Path
from typing import Dict, Any, Optional, Callable, Tuple, List, Union
from datetime import datetime

logger = logging.getLogger(__name__)

# ============================================
# Backend Detection
# ============================================

# Try to import libtorrent
try:
    import libtorrent as lt
    HAS_LIBTORRENT = True
    logger.info("✓ libtorrent available")
except ImportError:
    HAS_LIBTORRENT = False

# Find aria2c path
def find_aria2c() -> Optional[str]:
    """Find aria2c executable."""
    import subprocess
    import shutil
    
    # Check in PATH first (system-installed aria2c)
    system_aria2c = shutil.which('aria2c')
    if system_aria2c:
        # Verify it's executable
        try:
            subprocess.run([system_aria2c, '--version'], capture_output=True, check=True, timeout=5)
            return system_aria2c
        except:
            pass
    
    # Check in project tools directory (fallback for Windows)
    project_root = Path(__file__).parent.parent.parent
    tools_paths = [
        project_root / 'tools' / 'aria2c',
        project_root / 'tools' / 'aria2c.exe',
        project_root / 'tools' / 'aria2-1.37.0-win-64bit-build1' / 'aria2c.exe',
    ]
    
    for p in tools_paths:
        if p.exists() and os.access(p, os.X_OK):
            return str(p)
    
    return None

ARIA2C_PATH = find_aria2c()
HAS_ARIA2C = ARIA2C_PATH is not None
if HAS_ARIA2C:
    logger.info(f"✓ aria2c available at: {ARIA2C_PATH}")

# Try qbittorrent-api
try:
    import qbittorrentapi
    HAS_QBITTORRENT = True
    logger.info("✓ qbittorrent-api available")
except ImportError:
    HAS_QBITTORRENT = False

# Log backend status
if not HAS_LIBTORRENT and not HAS_ARIA2C and not HAS_QBITTORRENT:
    logger.warning("No torrent backends available - install libtorrent, aria2c, or qbittorrent-api")


# ============================================
# Bencode Parser (Pure Python)
# ============================================

def bdecode(data: bytes) -> Any:
    """Decode bencoded data."""
    try:
        import bencodepy
        return bencodepy.decode(data)
    except ImportError:
        pass
    return _bdecode_manual(data, 0)[0]

def _bdecode_manual(data: bytes, index: int) -> Tuple[Any, int]:
    """Manual bencode decoder."""
    if data[index:index+1] == b'i':
        # Integer
        end = data.index(b'e', index)
        return int(data[index+1:end]), end + 1
    elif data[index:index+1] == b'l':
        # List
        result = []
        index += 1
        while data[index:index+1] != b'e':
            item, index = _bdecode_manual(data, index)
            result.append(item)
        return result, index + 1
    elif data[index:index+1] == b'd':
        # Dictionary
        result = {}
        index += 1
        while data[index:index+1] != b'e':
            key, index = _bdecode_manual(data, index)
            value, index = _bdecode_manual(data, index)
            if isinstance(key, bytes):
                key = key.decode('utf-8', errors='replace')
            result[key] = value
        return result, index + 1
    elif data[index:index+1].isdigit():
        # String
        colon = data.index(b':', index)
        length = int(data[index:colon])
        start = colon + 1
        return data[start:start+length], start + length
    else:
        raise ValueError(f"Invalid bencode at index {index}")


def parse_torrent_file(torrent_path: Path) -> Dict[str, Any]:
    """Parse a .torrent file and extract metadata."""
    with open(torrent_path, 'rb') as f:
        data = f.read()
    
    torrent = bdecode(data)
    
    info = torrent.get(b'info') or torrent.get('info', {})
    if isinstance(info, bytes):
        info = bdecode(info)
    
    # Extract info
    result = {
        'name': _decode_str(info.get(b'name') or info.get('name', b'unknown')),
        'piece_length': info.get(b'piece length') or info.get('piece length', 0),
        'files': [],
        'total_size': 0,
        'announce': _decode_str(torrent.get(b'announce') or torrent.get('announce', b'')),
        'announce_list': [],
    }
    
    # Handle announce-list
    announce_list = torrent.get(b'announce-list') or torrent.get('announce-list', [])
    for tier in announce_list:
        for tracker in tier:
            result['announce_list'].append(_decode_str(tracker))
    
    # Single file or multi-file torrent
    if b'files' in info or 'files' in info:
        # Multi-file torrent
        files = info.get(b'files') or info.get('files', [])
        for f in files:
            path_parts = f.get(b'path') or f.get('path', [])
            path = '/'.join(_decode_str(p) for p in path_parts)
            size = f.get(b'length') or f.get('length', 0)
            result['files'].append({'path': path, 'size': size})
            result['total_size'] += size
    else:
        # Single file torrent
        size = info.get(b'length') or info.get('length', 0)
        result['files'].append({'path': result['name'], 'size': size})
        result['total_size'] = size
    
    return result


def _decode_str(value: Union[bytes, str]) -> str:
    """Decode bytes to string."""
    if isinstance(value, bytes):
        return value.decode('utf-8', errors='replace')
    return str(value)


def parse_magnet_link(magnet: str) -> Dict[str, Any]:
    """Parse a magnet link and extract info."""
    if not magnet.startswith('magnet:'):
        raise ValueError("Invalid magnet link")
    
    parsed = urllib.parse.urlparse(magnet)
    params = urllib.parse.parse_qs(parsed.query)
    
    result = {
        'info_hash': '',
        'name': 'Unknown',
        'trackers': [],
    }
    
    # Extract info hash
    xt = params.get('xt', [''])[0]
    if xt.startswith('urn:btih:'):
        result['info_hash'] = xt[9:]
    
    # Extract name
    if 'dn' in params:
        result['name'] = urllib.parse.unquote(params['dn'][0])
    
    # Extract trackers
    result['trackers'] = [urllib.parse.unquote(t) for t in params.get('tr', [])]
    
    return result


# ============================================
# TorrentDownloader Class
# ============================================

class TorrentDownloader:
    """
    Downloads torrents using the best available backend.
    Supports libtorrent, aria2c, qbittorrent-api.
    """
    
    def __init__(self, download_dir: Path, temp_dir: Path):
        self.download_dir = download_dir
        self.temp_dir = temp_dir
        self.download_dir.mkdir(parents=True, exist_ok=True)
        self.temp_dir.mkdir(parents=True, exist_ok=True)
        
        self._session = None
        self._handles: Dict[str, Any] = {}
    
    def _get_session(self):
        """Get or create libtorrent session."""
        if not HAS_LIBTORRENT:
            return None
            
        if self._session is None:
            settings = {
                'listen_interfaces': '0.0.0.0:6881',
                'enable_dht': True,
                'enable_lsd': True,
                'enable_upnp': True,
                'enable_natpmp': True,
                'alert_mask': lt.alert.category_t.error_notification | lt.alert.category_t.status_notification,
            }
            self._session = lt.session(settings)
            
            # Add DHT bootstrap nodes
            self._session.add_dht_router("router.bittorrent.com", 6881)
            self._session.add_dht_router("dht.transmissionbt.com", 6881)
            self._session.add_dht_router("router.utorrent.com", 6881)
            
        return self._session
    
    async def download_torrent_file(
        self,
        torrent_path: Path,
        progress_callback: Optional[Callable[[int, str], None]] = None
    ) -> Tuple[Path, Dict[str, Any]]:
        """
        Download from a .torrent file.
        Returns (download_path, info_dict).
        """
        logger.info(f"Downloading torrent: {torrent_path}")
        
        if HAS_LIBTORRENT:
            return await self._download_with_libtorrent_file(torrent_path, progress_callback)
        elif HAS_ARIA2C:
            return await self._download_with_aria2(str(torrent_path), progress_callback)
        elif HAS_QBITTORRENT:
            return await self._download_with_qbittorrent(str(torrent_path), progress_callback)
        else:
            raise RuntimeError(
                "No torrent backend available.\n"
                "Please install one of:\n"
                "  - libtorrent: pip install libtorrent (or system package)\n"
                "  - aria2c: https://aria2.github.io/\n"
                "  - qBittorrent: https://www.qbittorrent.org/ (+ pip install qbittorrent-api)"
            )
    
    async def download_magnet(
        self,
        magnet_link: str,
        progress_callback: Optional[Callable[[int, str], None]] = None
    ) -> Tuple[Path, Dict[str, Any]]:
        """
        Download from a magnet link.
        Returns (download_path, info_dict).
        """
        logger.info(f"Downloading magnet link")
        
        if HAS_LIBTORRENT:
            return await self._download_with_libtorrent_magnet(magnet_link, progress_callback)
        elif HAS_ARIA2C:
            return await self._download_with_aria2(magnet_link, progress_callback)
        elif HAS_QBITTORRENT:
            return await self._download_with_qbittorrent(magnet_link, progress_callback)
        else:
            raise RuntimeError(
                "No torrent backend available.\n"
                "Please install one of:\n"
                "  - libtorrent: pip install libtorrent (or system package)\n"
                "  - aria2c: https://aria2.github.io/\n"
                "  - qBittorrent: https://www.qbittorrent.org/ (+ pip install qbittorrent-api)"
            )
    
    # ============================================
    # Libtorrent Backend
    # ============================================
    
    async def _download_with_libtorrent_file(
        self,
        torrent_path: Path,
        progress_callback: Optional[Callable[[int, str], None]] = None
    ) -> Tuple[Path, Dict[str, Any]]:
        """Download using libtorrent from .torrent file."""
        session = self._get_session()
        
        # Load torrent info
        info = lt.torrent_info(str(torrent_path))
        
        # Create unique download directory
        download_id = hashlib.md5(info.info_hash().to_bytes()).hexdigest()[:12]
        save_path = self.download_dir / download_id
        save_path.mkdir(parents=True, exist_ok=True)
        
        # Add torrent
        params = {
            'ti': info,
            'save_path': str(save_path),
        }
        handle = session.add_torrent(params)
        
        logger.info(f"Started downloading: {info.name()}")
        if progress_callback:
            if asyncio.iscoroutinefunction(progress_callback):
                await progress_callback(0, f"Starting download: {info.name()}")
            else:
                progress_callback(0, f"Starting download: {info.name()}")
        
        # Wait for download
        return await self._wait_for_download(handle, save_path, progress_callback)
    
    async def _download_with_libtorrent_magnet(
        self,
        magnet_link: str,
        progress_callback: Optional[Callable[[int, str], None]] = None
    ) -> Tuple[Path, Dict[str, Any]]:
        """Download using libtorrent from magnet link."""
        session = self._get_session()
        
        # Parse magnet link
        params = lt.parse_magnet_uri(magnet_link)
        
        # Create unique download directory
        info_hash = str(params.info_hash) if hasattr(params, 'info_hash') else hashlib.md5(magnet_link.encode()).hexdigest()[:12]
        download_id = hashlib.md5(info_hash.encode()).hexdigest()[:12]
        save_path = self.download_dir / download_id
        save_path.mkdir(parents=True, exist_ok=True)
        
        params.save_path = str(save_path)
        
        # Add torrent
        handle = session.add_torrent(params)
        
        logger.info(f"Started downloading from magnet")
        if progress_callback:
            if asyncio.iscoroutinefunction(progress_callback):
                await progress_callback(0, "Fetching metadata from magnet...")
            else:
                progress_callback(0, "Fetching metadata from magnet...")
        
        # Wait for metadata
        while not handle.has_metadata():
            await asyncio.sleep(1)
            if progress_callback:
                if asyncio.iscoroutinefunction(progress_callback):
                    await progress_callback(5, "Fetching metadata...")
                else:
                    progress_callback(5, "Fetching metadata...")
        
        # Wait for download
        return await self._wait_for_download(handle, save_path, progress_callback)
    
    async def _wait_for_download(
        self,
        handle,
        save_path: Path,
        progress_callback: Optional[Callable[[int, str], None]] = None
    ) -> Tuple[Path, Dict[str, Any]]:
        """Wait for libtorrent download to complete."""
        start_time = datetime.now()
        
        while not handle.is_seed():
            status = handle.status()
            progress = int(status.progress * 100)
            
            # Calculate ETA
            if status.download_rate > 0:
                remaining = status.total_wanted - status.total_wanted_done
                eta_seconds = remaining / status.download_rate
                eta_str = f"{int(eta_seconds // 60)}m {int(eta_seconds % 60)}s"
            else:
                eta_str = "calculating..."
            
            state_str = ['queued', 'checking', 'downloading metadata', 
                         'downloading', 'finished', 'seeding', 'allocating',
                         'checking resume data'][status.state]
            
            # Scale progress for job (5-30 range for download phase)
            overall_progress = 5 + int(progress * 0.25)
            
            if progress_callback:
                speed = status.download_rate / 1024 / 1024  # MB/s
                msg = f"{state_str}: {progress}% @ {speed:.1f} MB/s (ETA: {eta_str})"
                if asyncio.iscoroutinefunction(progress_callback):
                    await progress_callback(overall_progress, msg)
                else:
                    progress_callback(overall_progress, msg)
            
            await asyncio.sleep(1)
        
        # Get file info
        torrent_info = handle.torrent_file()
        files_info = []
        
        for i in range(torrent_info.num_files()):
            file_entry = torrent_info.files().file_path(i)
            files_info.append({
                'path': file_entry,
                'size': torrent_info.files().file_size(i)
            })
        
        download_info = {
            'name': torrent_info.name(),
            'total_size': torrent_info.total_size(),
            'files': files_info,
            'downloaded_at': datetime.utcnow().isoformat(),
            'download_time': str(datetime.now() - start_time)
        }
        
        if progress_callback:
            if asyncio.iscoroutinefunction(progress_callback):
                await progress_callback(30, "Download complete")
            else:
                progress_callback(30, "Download complete")
        
        return save_path, download_info
    
    # ============================================
    # aria2c Backend
    # ============================================
    
    async def _download_with_aria2(
        self,
        uri: str,
        progress_callback: Optional[Callable[[int, str], None]] = None
    ) -> Tuple[Path, Dict[str, Any]]:
        """
        Fallback download using aria2c command-line tool.
        Works with both torrent files and magnet links.
        """
        # Create download directory
        download_id = hashlib.md5(uri.encode()).hexdigest()[:12]
        save_path = self.download_dir / download_id
        save_path.mkdir(parents=True, exist_ok=True)
        
        if progress_callback:
            if asyncio.iscoroutinefunction(progress_callback):
                await progress_callback(5, "Starting aria2c download...")
            else:
                progress_callback(5, "Starting aria2c download...")
        
        # Determine if it's a file or magnet
        if uri.startswith('magnet:'):
            input_arg = uri
        else:
            # It's a file path
            input_arg = str(uri)
        
        # Use the found aria2c path
        aria2c_cmd = ARIA2C_PATH or 'aria2c'
        
        # Build aria2c command
        cmd = [
            aria2c_cmd,
            '--dir', str(save_path),
            '--seed-time=0',
            '--max-upload-limit=1K',
            '--bt-stop-timeout=600',
            '--bt-tracker-connect-timeout=60',
            '--summary-interval=5',
            '--enable-dht=true',
            '--enable-peer-exchange=true',
            '--bt-enable-lpd=true',
            '--console-log-level=notice',
            '--allow-overwrite=true',
            '--auto-file-renaming=false',
            '--continue=true',
            input_arg
        ]
        
        logger.info(f"Running aria2c: {aria2c_cmd}...")
        
        process = await asyncio.create_subprocess_exec(
            *cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT
        )
        
        start_time = datetime.now()
        last_progress = 5
        torrent_name = "downloading"
        
        while True:
            line = await process.stdout.readline()
            if not line:
                break
                
            line = line.decode('utf-8', errors='replace').strip()
            logger.debug(f"aria2c: {line}")
            
            # Parse progress from aria2c output
            if '%' in line and progress_callback:
                try:
                    match = re.search(r'(\d+)%', line)
                    if match:
                        progress = int(match.group(1))
                        overall_progress = 5 + int(progress * 0.25)
                        if overall_progress > last_progress:
                            last_progress = overall_progress
                            if asyncio.iscoroutinefunction(progress_callback):
                                await progress_callback(overall_progress, f"Downloading: {progress}%")
                            else:
                                progress_callback(overall_progress, f"Downloading: {progress}%")
                except:
                    pass
            
            # Extract name from aria2c output
            if 'Download complete:' in line or '[NOTICE]' in line:
                name_match = re.search(r'/([^/]+)$', line)
                if name_match:
                    torrent_name = name_match.group(1)
        
        await process.wait()
        
        if process.returncode != 0:
            raise RuntimeError(f"aria2c failed with exit code {process.returncode}")
        
        # Gather file info
        files_info = []
        total_size = 0
        for f in save_path.rglob('*'):
            if f.is_file():
                size = f.stat().st_size
                files_info.append({
                    'path': str(f.relative_to(save_path)),
                    'size': size
                })
                total_size += size
        
        download_info = {
            'name': torrent_name,
            'total_size': total_size,
            'files': files_info,
            'downloaded_at': datetime.utcnow().isoformat(),
            'download_time': str(datetime.now() - start_time)
        }
        
        if progress_callback:
            if asyncio.iscoroutinefunction(progress_callback):
                await progress_callback(30, "Download complete")
            else:
                progress_callback(30, "Download complete")
        
        return save_path, download_info
    
    # ============================================
    # qBittorrent Backend
    # ============================================
    
    async def _download_with_qbittorrent(
        self,
        uri: str,
        progress_callback: Optional[Callable[[int, str], None]] = None
    ) -> Tuple[Path, Dict[str, Any]]:
        """
        Download using qBittorrent Web API.
        Requires qBittorrent to be running with Web UI enabled.
        """
        try:
            # Try to connect to qBittorrent
            qbt = qbittorrentapi.Client(
                host='localhost',
                port=8080,
                username='admin',
                password='adminadmin'  # Default password
            )
            qbt.auth_log_in()
        except Exception as e:
            raise RuntimeError(
                f"Could not connect to qBittorrent: {e}\n"
                "Make sure qBittorrent is running with Web UI enabled on port 8080."
            )
        
        download_id = hashlib.md5(uri.encode()).hexdigest()[:12]
        save_path = self.download_dir / download_id
        save_path.mkdir(parents=True, exist_ok=True)
        
        if progress_callback:
            if asyncio.iscoroutinefunction(progress_callback):
                await progress_callback(5, "Adding torrent to qBittorrent...")
            else:
                progress_callback(5, "Adding torrent to qBittorrent...")
        
        # Add torrent
        if uri.startswith('magnet:'):
            qbt.torrents_add(urls=uri, save_path=str(save_path))
        else:
            with open(uri, 'rb') as f:
                qbt.torrents_add(torrent_files=f, save_path=str(save_path))
        
        # Wait a bit for torrent to be added
        await asyncio.sleep(2)
        
        # Get torrent hash
        torrents = qbt.torrents_info()
        if not torrents:
            raise RuntimeError("No torrents found after adding")
        
        torrent = torrents[-1]  # Assume last added is ours
        torrent_hash = torrent.hash
        
        start_time = datetime.now()
        
        # Wait for download
        while True:
            torrent = qbt.torrents_info(torrent_hashes=torrent_hash)[0]
            progress = int(torrent.progress * 100)
            
            overall_progress = 5 + int(progress * 0.25)
            
            if progress_callback:
                speed = torrent.dlspeed / 1024 / 1024
                if asyncio.iscoroutinefunction(progress_callback):
                    await progress_callback(overall_progress, f"Downloading: {progress}% @ {speed:.1f} MB/s")
                else:
                    progress_callback(overall_progress, f"Downloading: {progress}% @ {speed:.1f} MB/s")
            
            if torrent.state in ['uploading', 'stalledUP', 'pausedUP', 'forcedUP', 'seeding']:
                break
            
            await asyncio.sleep(2)
        
        # Stop seeding
        qbt.torrents_pause(torrent_hashes=torrent_hash)
        
        # Get file info
        files = qbt.torrents_files(torrent_hash=torrent_hash)
        files_info = [{'path': f.name, 'size': f.size} for f in files]
        
        download_info = {
            'name': torrent.name,
            'total_size': torrent.total_size,
            'files': files_info,
            'downloaded_at': datetime.utcnow().isoformat(),
            'download_time': str(datetime.now() - start_time)
        }
        
        if progress_callback:
            if asyncio.iscoroutinefunction(progress_callback):
                await progress_callback(30, "Download complete")
            else:
                progress_callback(30, "Download complete")
        
        return save_path, download_info
    
    def cleanup(self):
        """Cleanup libtorrent session."""
        if self._session:
            self._session.pause()
            del self._session
            self._session = None


# ============================================
# High-Level API
# ============================================

async def download_torrent(
    input_value: str,
    input_type: str,
    download_dir: Path,
    temp_dir: Path,
    progress_callback: Optional[Callable[[int, str], None]] = None
) -> Tuple[Path, Dict[str, Any]]:
    """
    High-level function to download from torrent or magnet.
    
    Args:
        input_value: Path to .torrent file or magnet link
        input_type: 'torrent' or 'magnet'
        download_dir: Directory to save downloads
        temp_dir: Temporary directory
        progress_callback: Callback for progress updates (progress, message)
    
    Returns:
        Tuple of (download_path, download_info_dict)
    """
    downloader = TorrentDownloader(download_dir, temp_dir)
    
    try:
        if input_type == 'torrent':
            torrent_path = Path(input_value)
            if not torrent_path.exists():
                raise FileNotFoundError(f"Torrent file not found: {torrent_path}")
            return await downloader.download_torrent_file(torrent_path, progress_callback)
        elif input_type == 'magnet':
            return await downloader.download_magnet(input_value, progress_callback)
        else:
            raise ValueError(f"Unknown input type: {input_type}")
    finally:
        downloader.cleanup()


def get_torrent_info(torrent_path: Path) -> Dict[str, Any]:
    """
    Get information about a .torrent file without downloading.
    Useful for showing file selection UI.
    """
    return parse_torrent_file(torrent_path)


def get_magnet_info(magnet_link: str) -> Dict[str, Any]:
    """
    Get information from a magnet link.
    Limited info available without connecting to peers.
    """
    return parse_magnet_link(magnet_link)

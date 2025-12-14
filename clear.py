#!/usr/bin/env python3
"""
Torbware Theater - Clear All Data
Removes ALL data including library, jobs, and temporary files.
USE WITH CAUTION - This will delete your entire media library!
"""

import os
import sys
import shutil
import json
from pathlib import Path
from datetime import datetime

# ANSI colors
class Colors:
    GREEN = '\033[92m'
    YELLOW = '\033[93m'
    RED = '\033[91m'
    CYAN = '\033[96m'
    RESET = '\033[0m'
    BOLD = '\033[1m'

def print_banner():
    print(f"""
{Colors.BOLD}{Colors.RED}╔═══════════════════════════════════════════╗
║   ⚠️  Torbware Theater - CLEAR ALL  ⚠️    ║
╚═══════════════════════════════════════════╝{Colors.RESET}
""")

def print_info(msg):
    print(f"{Colors.CYAN}ℹ {msg}{Colors.RESET}")

def print_success(msg):
    print(f"{Colors.GREEN}✓ {msg}{Colors.RESET}")

def print_warning(msg):
    print(f"{Colors.YELLOW}⚠ {msg}{Colors.RESET}")

def print_error(msg):
    print(f"{Colors.RED}✗ {msg}{Colors.RESET}")

def get_size_str(size_bytes: int) -> str:
    """Convert bytes to human readable string."""
    for unit in ['B', 'KB', 'MB', 'GB']:
        if size_bytes < 1024:
            return f"{size_bytes:.1f} {unit}"
        size_bytes /= 1024
    return f"{size_bytes:.1f} TB"

def get_dir_size(path: Path) -> int:
    """Get total size of directory."""
    total = 0
    try:
        for entry in path.rglob('*'):
            if entry.is_file():
                total += entry.stat().st_size
    except:
        pass
    return total

def count_movies(library_dir: Path) -> int:
    """Count movies in library."""
    count = 0
    if library_dir.exists():
        for item in library_dir.iterdir():
            if item.is_dir() and (item / 'manifest.json').exists():
                count += 1
    return count

def find_project_root() -> Path:
    """Find the project root directory."""
    current = Path(__file__).parent
    while current != current.parent:
        if (current / 'package.json').exists() and (current / 'backend').exists():
            return current
        current = current.parent
    return Path(__file__).parent

def clear_all_data(root: Path, dry_run: bool = False):
    """Clear ALL data including library."""
    
    total_freed = 0
    
    # Data directories to completely remove
    data_dirs = [
        root / 'backend' / 'data',
        root / 'worker' / 'data',
        root / 'data',
        root / 'library',
        root / 'temp',
    ]
    
    # Calculate total size and show summary
    print_info("Calculating data to remove...")
    print()
    
    library_dir = root / 'backend' / 'data' / 'library'
    jobs_dir = root / 'backend' / 'data' / 'jobs'
    
    movie_count = count_movies(library_dir)
    library_size = get_dir_size(library_dir) if library_dir.exists() else 0
    jobs_count = len(list(jobs_dir.glob('*.json'))) if jobs_dir.exists() else 0
    
    print(f"  {Colors.BOLD}Movies in library:{Colors.RESET} {movie_count}")
    print(f"  {Colors.BOLD}Library size:{Colors.RESET} {get_size_str(library_size)}")
    print(f"  {Colors.BOLD}Jobs:{Colors.RESET} {jobs_count}")
    print()
    
    for data_dir in data_dirs:
        if data_dir.exists():
            size = get_dir_size(data_dir)
            if dry_run:
                print_warning(f"Would remove: {data_dir} ({get_size_str(size)})")
            else:
                try:
                    print_info(f"Removing: {data_dir}")
                    shutil.rmtree(data_dir)
                    print_success(f"Removed: {data_dir} ({get_size_str(size)})")
                    total_freed += size
                except Exception as e:
                    print_error(f"Failed to remove {data_dir}: {e}")
    
    # Recreate essential directories
    if not dry_run:
        essential_dirs = [
            root / 'backend' / 'data' / 'library',
            root / 'backend' / 'data' / 'jobs',
            root / 'backend' / 'data' / 'temp',
        ]
        
        print()
        print_info("Recreating essential directories...")
        for dir_path in essential_dirs:
            dir_path.mkdir(parents=True, exist_ok=True)
            print_success(f"Created: {dir_path}")
        
        # Create empty library index
        index_path = root / 'backend' / 'data' / 'library' / 'index.json'
        with open(index_path, 'w') as f:
            json.dump({
                'version': 1,
                'movies': {},
                'updatedAt': datetime.utcnow().isoformat()
            }, f, indent=2)
        print_success(f"Created empty library index")
    
    # Summary
    print()
    if dry_run:
        print_warning(f"DRY RUN - No files were actually removed")
    else:
        print_success(f"All data cleared!")
        print(f"  Movies removed: {movie_count}")
        print(f"  Jobs removed: {jobs_count}")
        print(f"  Space freed: {get_size_str(total_freed)}")

def main():
    print_banner()
    
    # Parse arguments
    dry_run = '--dry-run' in sys.argv or '-n' in sys.argv
    force = '--force' in sys.argv or '-f' in sys.argv
    
    if dry_run:
        print_warning("Running in DRY RUN mode - no files will be deleted")
        print()
    
    root = find_project_root()
    print_info(f"Project root: {root}")
    print()
    
    # Require confirmation for this destructive operation
    if not dry_run and not force:
        print_error("WARNING: This will DELETE your ENTIRE media library!")
        print_error("All movies, transcoded files, subtitles, and artwork will be PERMANENTLY removed.")
        print()
        print_warning("Type 'DELETE ALL' to confirm:")
        response = input("> ").strip()
        if response != 'DELETE ALL':
            print_info("Aborted. Your data is safe.")
            return
        print()
    
    clear_all_data(root, dry_run)

if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""
Torbware Theater - Clear Temporary Files
Removes temporary files and incomplete jobs without affecting the library.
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
{Colors.BOLD}╔═══════════════════════════════════════════╗
║   🧹  Torbware Theater - Clear Temp  🧹   ║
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

def find_project_root() -> Path:
    """Find the project root directory."""
    current = Path(__file__).parent
    while current != current.parent:
        if (current / 'package.json').exists() and (current / 'backend').exists():
            return current
        current = current.parent
    return Path(__file__).parent

def clear_temp_files(root: Path, dry_run: bool = False):
    """Clear all temporary files."""
    
    total_freed = 0
    files_removed = 0
    dirs_removed = 0
    
    # Paths to clean
    temp_paths = [
        root / 'backend' / 'data' / 'temp',
        root / 'backend' / 'data' / 'uploads',
        root / 'worker' / 'temp',
        root / 'temp',
        root / 'data' / 'temp',
    ]
    
    # Clean temp directories
    print_info("Cleaning temporary directories...")
    for temp_path in temp_paths:
        if temp_path.exists():
            size = get_dir_size(temp_path)
            if dry_run:
                print_warning(f"Would remove: {temp_path} ({get_size_str(size)})")
            else:
                try:
                    shutil.rmtree(temp_path)
                    temp_path.mkdir(parents=True, exist_ok=True)
                    print_success(f"Cleared: {temp_path} ({get_size_str(size)})")
                    total_freed += size
                    dirs_removed += 1
                except Exception as e:
                    print_error(f"Failed to clear {temp_path}: {e}")
    
    # Clean .tmp files anywhere in the project
    print_info("Removing .tmp files...")
    for tmp_file in root.rglob('*.tmp'):
        if 'node_modules' in str(tmp_file):
            continue
        size = tmp_file.stat().st_size
        if dry_run:
            print_warning(f"Would remove: {tmp_file} ({get_size_str(size)})")
        else:
            try:
                tmp_file.unlink()
                print_success(f"Removed: {tmp_file}")
                total_freed += size
                files_removed += 1
            except Exception as e:
                print_error(f"Failed to remove {tmp_file}: {e}")
    
    # Clean incomplete jobs (not in READY or FAILED state)
    jobs_dir = root / 'backend' / 'data' / 'jobs'
    if jobs_dir.exists():
        print_info("Checking for incomplete jobs...")
        for job_file in jobs_dir.glob('*.json'):
            try:
                with open(job_file) as f:
                    job = json.load(f)
                
                state = job.get('state', '')
                if state not in ['READY', 'FAILED']:
                    size = job_file.stat().st_size
                    if dry_run:
                        print_warning(f"Would remove incomplete job: {job_file.name} (state: {state})")
                    else:
                        job_file.unlink()
                        print_success(f"Removed incomplete job: {job_file.name} (state: {state})")
                        total_freed += size
                        files_removed += 1
            except Exception as e:
                print_error(f"Error checking job {job_file}: {e}")
    
    # Clean download cache
    downloads_dir = root / 'backend' / 'data' / 'downloads'
    if downloads_dir.exists():
        size = get_dir_size(downloads_dir)
        if dry_run:
            print_warning(f"Would remove downloads cache: {downloads_dir} ({get_size_str(size)})")
        else:
            try:
                shutil.rmtree(downloads_dir)
                downloads_dir.mkdir(parents=True, exist_ok=True)
                print_success(f"Cleared downloads cache ({get_size_str(size)})")
                total_freed += size
                dirs_removed += 1
            except Exception as e:
                print_error(f"Failed to clear downloads: {e}")
    
    # Summary
    print()
    if dry_run:
        print_warning(f"DRY RUN - No files were actually removed")
    else:
        print_success(f"Cleanup complete!")
        print(f"  Files removed: {files_removed}")
        print(f"  Directories cleared: {dirs_removed}")
        print(f"  Space freed: {get_size_str(total_freed)}")

def main():
    print_banner()
    
    # Parse arguments
    dry_run = '--dry-run' in sys.argv or '-n' in sys.argv
    
    if dry_run:
        print_warning("Running in DRY RUN mode - no files will be deleted")
        print()
    
    root = find_project_root()
    print_info(f"Project root: {root}")
    print()
    
    # Confirm unless --yes flag
    if not dry_run and '--yes' not in sys.argv and '-y' not in sys.argv:
        print_warning("This will remove all temporary files and incomplete jobs.")
        response = input("Continue? [y/N] ").strip().lower()
        if response != 'y':
            print_info("Aborted.")
            return
        print()
    
    clear_temp_files(root, dry_run)

if __name__ == '__main__':
    main()

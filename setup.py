#!/usr/bin/env python3
"""
Torbware Theater - Setup Dependencies
Installs required dependencies for all platforms.
"""

import os
import sys
import platform
import subprocess
import urllib.request
import zipfile
import tempfile
import shutil
from pathlib import Path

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
{Colors.BOLD}{Colors.CYAN}╔═══════════════════════════════════════════════════════╗
║       🎬 Torbware Theater - Dependency Setup          ║
╚═══════════════════════════════════════════════════════╝{Colors.RESET}
""")

def print_info(msg):
    print(f"{Colors.CYAN}ℹ {msg}{Colors.RESET}")

def print_success(msg):
    print(f"{Colors.GREEN}✓ {msg}{Colors.RESET}")

def print_warning(msg):
    print(f"{Colors.YELLOW}⚠ {msg}{Colors.RESET}")

def print_error(msg):
    print(f"{Colors.RED}✗ {msg}{Colors.RESET}")

def print_step(num, msg):
    print(f"\n{Colors.BOLD}[{num}] {msg}{Colors.RESET}")

def find_project_root() -> Path:
    """Find the project root directory."""
    current = Path(__file__).parent
    while current != current.parent:
        if (current / 'package.json').exists() and (current / 'backend').exists():
            return current
        current = current.parent
    return Path(__file__).parent

def check_command(cmd: str) -> bool:
    """Check if a command is available."""
    return shutil.which(cmd) is not None

def check_ffmpeg() -> bool:
    """Check if FFmpeg is installed."""
    return check_command('ffmpeg') and check_command('ffprobe')

def check_aria2c() -> bool:
    """Check if aria2c is installed."""
    return check_command('aria2c')

def install_aria2c_windows(root: Path):
    """Download and setup aria2c for Windows."""
    print_info("Downloading aria2c for Windows...")
    
    # aria2c download URL for Windows
    url = "https://github.com/aria2/aria2/releases/download/release-1.37.0/aria2-1.37.0-win-64bit-build1.zip"
    
    tools_dir = root / 'tools'
    tools_dir.mkdir(exist_ok=True)
    
    zip_path = tools_dir / 'aria2c.zip'
    
    try:
        print_info(f"Downloading from {url}...")
        urllib.request.urlretrieve(url, zip_path)
        
        print_info("Extracting...")
        with zipfile.ZipFile(zip_path, 'r') as z:
            z.extractall(tools_dir)
        
        # Find aria2c.exe in extracted files
        for f in tools_dir.rglob('aria2c.exe'):
            dest = tools_dir / 'aria2c.exe'
            shutil.copy2(f, dest)
            print_success(f"aria2c installed to: {dest}")
            
            # Add to PATH hint
            print_info(f"Add to PATH: {tools_dir}")
            
            # Also add to worker directory for easy access
            worker_tools = root / 'worker' / 'tools'
            worker_tools.mkdir(exist_ok=True)
            shutil.copy2(f, worker_tools / 'aria2c.exe')
            break
        
        # Cleanup
        zip_path.unlink()
        
        return True
    except Exception as e:
        print_error(f"Failed to install aria2c: {e}")
        return False

def install_aria2c_macos():
    """Install aria2c on macOS using Homebrew."""
    print_info("Installing aria2c via Homebrew...")
    try:
        subprocess.run(['brew', 'install', 'aria2'], check=True)
        print_success("aria2c installed successfully")
        return True
    except subprocess.CalledProcessError:
        print_error("Failed to install aria2c")
        print_info("Try manually: brew install aria2")
        return False
    except FileNotFoundError:
        print_error("Homebrew not found. Install from https://brew.sh/")
        return False

def install_aria2c_linux():
    """Install aria2c on Linux."""
    print_info("Installing aria2c...")
    
    # Try apt-get (Debian/Ubuntu)
    if check_command('apt-get'):
        try:
            subprocess.run(['sudo', 'apt-get', 'update'], check=True)
            subprocess.run(['sudo', 'apt-get', 'install', '-y', 'aria2'], check=True)
            print_success("aria2c installed successfully")
            return True
        except:
            pass
    
    # Try dnf (Fedora)
    if check_command('dnf'):
        try:
            subprocess.run(['sudo', 'dnf', 'install', '-y', 'aria2'], check=True)
            print_success("aria2c installed successfully")
            return True
        except:
            pass
    
    # Try pacman (Arch)
    if check_command('pacman'):
        try:
            subprocess.run(['sudo', 'pacman', '-S', '--noconfirm', 'aria2'], check=True)
            print_success("aria2c installed successfully")
            return True
        except:
            pass
    
    print_error("Could not install aria2c automatically")
    print_info("Please install manually using your package manager")
    return False

def install_ffmpeg_windows(root: Path):
    """Download and setup FFmpeg for Windows."""
    print_info("FFmpeg installation for Windows")
    print_info("Please download FFmpeg from: https://ffmpeg.org/download.html")
    print_info("Or use winget: winget install ffmpeg")
    print_info("Or use chocolatey: choco install ffmpeg")
    return False

def install_python_deps(root: Path):
    """Install Python dependencies."""
    print_info("Installing Python dependencies...")
    
    worker_dir = root / 'worker'
    req_file = worker_dir / 'requirements.txt'
    
    if req_file.exists():
        try:
            subprocess.run([
                sys.executable, '-m', 'pip', 'install', '-r', str(req_file)
            ], check=True)
            print_success("Python dependencies installed")
            return True
        except subprocess.CalledProcessError:
            print_error("Failed to install Python dependencies")
            return False
    else:
        print_warning("requirements.txt not found")
        return False

def install_node_deps(root: Path):
    """Install Node.js dependencies."""
    print_info("Installing Node.js dependencies...")
    
    try:
        # Check for pnpm first
        if check_command('pnpm'):
            subprocess.run(['pnpm', 'install'], cwd=root, check=True)
        else:
            subprocess.run(['npm', 'install'], cwd=root, check=True, shell=True)
        print_success("Node.js dependencies installed")
        return True
    except subprocess.CalledProcessError:
        print_error("Failed to install Node.js dependencies")
        return False

def main():
    print_banner()
    
    root = find_project_root()
    system = platform.system().lower()
    
    print_info(f"Platform: {system}")
    print_info(f"Project root: {root}")
    
    # Check existing dependencies
    print_step(1, "Checking existing dependencies")
    
    deps = {
        'FFmpeg': check_ffmpeg(),
        'aria2c': check_aria2c(),
        'Node.js': check_command('node'),
        'Python': check_command('python') or check_command('python3'),
    }
    
    for name, installed in deps.items():
        if installed:
            print_success(f"{name} is installed")
        else:
            print_warning(f"{name} is NOT installed")
    
    # Install missing dependencies
    print_step(2, "Installing missing dependencies")
    
    # Install aria2c if needed
    if not deps['aria2c']:
        print_info("aria2c is required for torrent downloads")
        if system == 'windows':
            install_aria2c_windows(root)
        elif system == 'darwin':
            install_aria2c_macos()
        else:
            install_aria2c_linux()
    
    # FFmpeg check
    if not deps['FFmpeg']:
        print_warning("FFmpeg is required for video transcoding")
        if system == 'windows':
            print_info("Install FFmpeg: winget install ffmpeg")
            print_info("Or download from: https://ffmpeg.org/download.html")
        elif system == 'darwin':
            print_info("Install FFmpeg: brew install ffmpeg")
        else:
            print_info("Install FFmpeg: sudo apt install ffmpeg")
    
    # Install Python dependencies
    print_step(3, "Installing Python dependencies")
    install_python_deps(root)
    
    # Install Node.js dependencies
    print_step(4, "Installing Node.js dependencies")
    install_node_deps(root)
    
    # Summary
    print()
    print(f"{Colors.BOLD}═══════════════════════════════════════════════════════{Colors.RESET}")
    print()
    print_success("Setup complete!")
    print()
    print(f"  {Colors.BOLD}Next steps:{Colors.RESET}")
    print(f"    1. Make sure FFmpeg is installed and in PATH")
    print(f"    2. Run the application: python run.py")
    print()
    print(f"  {Colors.BOLD}For Docker:{Colors.RESET}")
    print(f"    python rundocker.py")
    print()

if __name__ == '__main__':
    main()

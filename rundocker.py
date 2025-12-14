#!/usr/bin/env python3
"""
Torbware Theater - Docker Runner
Autonomous script to set up and run the application in Docker.
Handles Docker installation check, image building, and container management.
"""

import os
import sys
import json
import shutil
import subprocess
import platform
from pathlib import Path
from typing import Optional, Tuple
import time
import urllib.request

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
║           🎬 Torbware Theater - Docker Setup           ║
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

def run_command(cmd: list, capture: bool = False, check: bool = True) -> Tuple[int, str]:
    """Run a command and optionally capture output."""
    try:
        if capture:
            result = subprocess.run(cmd, capture_output=True, text=True)
            return result.returncode, result.stdout + result.stderr
        else:
            result = subprocess.run(cmd)
            return result.returncode, ""
    except FileNotFoundError:
        return -1, f"Command not found: {cmd[0]}"
    except Exception as e:
        return -1, str(e)

def check_docker() -> bool:
    """Check if Docker is installed and running."""
    # Check Docker CLI
    code, output = run_command(['docker', '--version'], capture=True)
    if code != 0:
        return False
    
    # Check Docker daemon
    code, _ = run_command(['docker', 'info'], capture=True)
    return code == 0

def check_docker_compose() -> Optional[str]:
    """Check for docker-compose and return the command to use."""
    # Try docker compose (v2)
    code, _ = run_command(['docker', 'compose', 'version'], capture=True)
    if code == 0:
        return 'docker compose'
    
    # Try docker-compose (v1)
    code, _ = run_command(['docker-compose', '--version'], capture=True)
    if code == 0:
        return 'docker-compose'
    
    return None

def get_docker_install_instructions() -> str:
    """Get Docker installation instructions for the current platform."""
    system = platform.system().lower()
    
    if system == 'darwin':
        return """
Docker is not installed. Install it using one of these methods:

1. Download Docker Desktop from: https://www.docker.com/products/docker-desktop
2. Or using Homebrew: brew install --cask docker

After installation, start Docker Desktop and wait for it to be ready.
"""
    elif system == 'windows':
        return """
Docker is not installed or not running. Install Docker Desktop:

1. Download from: https://www.docker.com/products/docker-desktop
2. Run the installer and follow the prompts
3. You may need to enable WSL2 or Hyper-V
4. After installation, start Docker Desktop

Make sure Docker Desktop is running before retrying this script.
"""
    else:  # Linux
        return """
Docker is not installed. Install it using your package manager:

Ubuntu/Debian:
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER
  newgrp docker

Fedora:
  sudo dnf install docker docker-compose
  sudo systemctl start docker
  sudo usermod -aG docker $USER

Arch:
  sudo pacman -S docker docker-compose
  sudo systemctl start docker
  sudo usermod -aG docker $USER

After installation, you may need to log out and back in for group changes to take effect.
"""

def find_project_root() -> Path:
    """Find the project root directory."""
    current = Path(__file__).parent
    while current != current.parent:
        if (current / 'Dockerfile').exists() or (current / 'docker-compose.yml').exists():
            return current
        current = current.parent
    return Path(__file__).parent

def check_required_files(root: Path) -> bool:
    """Check if required files exist."""
    required = [
        'Dockerfile',
        'docker-compose.yml',
        'backend/package.json',
        'frontend/package.json',
        'worker/requirements.txt',
    ]
    
    missing = []
    for file in required:
        if not (root / file).exists():
            missing.append(file)
    
    if missing:
        print_error("Missing required files:")
        for f in missing:
            print(f"  - {f}")
        return False
    
    return True

def build_image(root: Path, no_cache: bool = False) -> bool:
    """Build the Docker image."""
    os.chdir(root)
    
    cmd = ['docker', 'build', '-t', 'torbware-theater:latest']
    if no_cache:
        cmd.append('--no-cache')
    cmd.append('.')
    
    print_info(f"Running: {' '.join(cmd)}")
    code, _ = run_command(cmd, check=False)
    return code == 0

def stop_existing_container():
    """Stop and remove existing container if running."""
    # Check if container exists
    code, output = run_command(
        ['docker', 'ps', '-a', '--filter', 'name=torbware-theater', '--format', '{{.Names}}'],
        capture=True
    )
    
    if 'torbware-theater' in output:
        print_info("Stopping existing container...")
        run_command(['docker', 'stop', 'torbware-theater'], capture=True)
        run_command(['docker', 'rm', 'torbware-theater'], capture=True)
        print_success("Removed existing container")

def run_with_compose(root: Path, compose_cmd: str, detached: bool = True) -> bool:
    """Run using docker-compose."""
    os.chdir(root)
    
    cmd = compose_cmd.split() + ['up']
    if detached:
        cmd.append('-d')
    cmd.append('--build')
    
    print_info(f"Running: {' '.join(cmd)}")
    code, _ = run_command(cmd, check=False)
    return code == 0

def run_container(root: Path, detached: bool = True) -> bool:
    """Run the container directly."""
    stop_existing_container()
    
    # Create data volume if it doesn't exist
    run_command(['docker', 'volume', 'create', 'theater-data'], capture=True)
    
    cmd = [
        'docker', 'run',
        '--name', 'torbware-theater',
        '-p', '3000:3000',
        '-p', '3001:3001',
        '-v', 'theater-data:/app/data',
        '--restart', 'unless-stopped',
    ]
    
    if detached:
        cmd.append('-d')
    
    cmd.append('torbware-theater:latest')
    
    print_info(f"Running: {' '.join(cmd)}")
    code, _ = run_command(cmd, check=False)
    return code == 0

def wait_for_healthy(timeout: int = 120) -> bool:
    """Wait for the container to become healthy."""
    print_info(f"Waiting for services to start (timeout: {timeout}s)...")
    
    start = time.time()
    while time.time() - start < timeout:
        try:
            # Check backend health
            req = urllib.request.Request('http://localhost:3001/health')
            with urllib.request.urlopen(req, timeout=5) as response:
                if response.status == 200:
                    return True
        except:
            pass
        
        time.sleep(2)
        sys.stdout.write('.')
        sys.stdout.flush()
    
    print()
    return False

def show_status():
    """Show container status."""
    print()
    print_info("Container status:")
    run_command(['docker', 'ps', '--filter', 'name=torbware-theater', '--format', 
                 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'])

def show_logs():
    """Show container logs."""
    print_info("Recent logs:")
    run_command(['docker', 'logs', '--tail', '50', 'torbware-theater'])

def main():
    print_banner()
    
    # Parse arguments
    action = sys.argv[1] if len(sys.argv) > 1 else 'up'
    no_cache = '--no-cache' in sys.argv
    foreground = '--foreground' in sys.argv or '-f' in sys.argv
    
    root = find_project_root()
    print_info(f"Project root: {root}")
    
    # Handle different actions
    if action == 'stop':
        print_step(1, "Stopping containers")
        compose_cmd = check_docker_compose()
        if compose_cmd:
            os.chdir(root)
            run_command(compose_cmd.split() + ['down'])
        else:
            stop_existing_container()
        print_success("Containers stopped")
        return
    
    elif action == 'logs':
        show_logs()
        return
    
    elif action == 'status':
        show_status()
        return
    
    elif action == 'clean':
        print_step(1, "Cleaning up Docker resources")
        compose_cmd = check_docker_compose()
        if compose_cmd:
            os.chdir(root)
            run_command(compose_cmd.split() + ['down', '-v', '--rmi', 'local'])
        else:
            stop_existing_container()
            run_command(['docker', 'rmi', 'torbware-theater:latest'], capture=True)
            run_command(['docker', 'volume', 'rm', 'theater-data'], capture=True)
        print_success("Cleaned up Docker resources")
        return
    
    # Default: start/up
    print_step(1, "Checking Docker installation")
    
    if not check_docker():
        print_error("Docker is not available!")
        print(get_docker_install_instructions())
        sys.exit(1)
    
    print_success("Docker is installed and running")
    
    # Check docker-compose
    compose_cmd = check_docker_compose()
    if compose_cmd:
        print_success(f"Docker Compose found: {compose_cmd}")
    else:
        print_warning("Docker Compose not found, will use docker run directly")
    
    # Check required files
    print_step(2, "Checking project files")
    
    if not check_required_files(root):
        print_error("Required files are missing. Make sure you're in the project directory.")
        sys.exit(1)
    
    print_success("All required files present")
    
    # Build and run
    print_step(3, "Building and starting containers")
    
    detached = not foreground
    
    if compose_cmd:
        success = run_with_compose(root, compose_cmd, detached)
    else:
        print_info("Building Docker image...")
        if not build_image(root, no_cache):
            print_error("Failed to build Docker image")
            sys.exit(1)
        
        print_info("Starting container...")
        success = run_container(root, detached)
    
    if not success:
        print_error("Failed to start containers")
        print_info("Check logs with: python rundocker.py logs")
        sys.exit(1)
    
    print_success("Containers started")
    
    # Wait for health if detached
    if detached:
        print_step(4, "Waiting for services")
        if wait_for_healthy():
            print()
            print_success("All services are running!")
        else:
            print_warning("Services may still be starting up...")
    
    # Final status
    print()
    print(f"{Colors.BOLD}═══════════════════════════════════════════════════════{Colors.RESET}")
    print()
    print_success("Torbware Theater is running!")
    print()
    print(f"  {Colors.CYAN}Frontend:{Colors.RESET}  http://localhost:3000")
    print(f"  {Colors.CYAN}Backend:{Colors.RESET}   http://localhost:3001")
    print()
    print(f"  {Colors.BOLD}Commands:{Colors.RESET}")
    print(f"    python rundocker.py stop    - Stop the application")
    print(f"    python rundocker.py logs    - View logs")
    print(f"    python rundocker.py status  - Check status")
    print(f"    python rundocker.py clean   - Remove containers and images")
    print()

if __name__ == '__main__':
    main()

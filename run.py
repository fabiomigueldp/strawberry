#!/usr/bin/env python3
"""
Torbware Theater - Service Runner
=================================
Orchestrates all Theater microservices with colored console output.
"""

import asyncio
import os
import re
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from pathlib import Path
from typing import Optional, Dict, List

import httpx
import psutil
from dotenv import load_dotenv

load_dotenv()

# ============================================
# Configuration
# ============================================

BASE_DIR = Path(__file__).parent.resolve()
BACKEND_DIR = BASE_DIR / "backend"
FRONTEND_DIR = BASE_DIR / "frontend"
WORKER_DIR = BASE_DIR / "worker"
SHARED_DIR = BASE_DIR / "shared"


def _get_int_env(name: str, default: int) -> int:
    value = os.getenv(name)
    if not value:
        return default
    try:
        return int(value)
    except ValueError:
        return default


# Use distinct ports per service: `.env` often defines `PORT` for the backend.
BACKEND_PORT = _get_int_env("BACKEND_PORT", _get_int_env("PORT", 3001))
FRONTEND_PORT = _get_int_env("FRONTEND_PORT", 3000)

HEALTH_ENDPOINT = f"http://127.0.0.1:{BACKEND_PORT}/api/health"
HEALTH_CHECK_TIMEOUT = 90
HEALTH_CHECK_INTERVAL = 1


# ============================================
# ANSI Colors
# ============================================

class C:
    """ANSI color codes."""
    RESET = "\033[0m"
    BOLD = "\033[1m"
    DIM = "\033[2m"
    
    RED = "\033[91m"
    GREEN = "\033[92m"
    YELLOW = "\033[93m"
    BLUE = "\033[94m"
    MAGENTA = "\033[95m"
    CYAN = "\033[96m"
    WHITE = "\033[97m"
    
    BG_BLUE = "\033[44m"


def print_header():
    """Print startup banner."""
    print(f"\n{C.BOLD}{C.MAGENTA}╔═══════════════════════════════════════════╗{C.RESET}")
    print(f"{C.BOLD}{C.MAGENTA}║     🎬  Torbware Theater Runner  🎬      ║{C.RESET}")
    print(f"{C.BOLD}{C.MAGENTA}╚═══════════════════════════════════════════╝{C.RESET}\n")


def log(msg: str, color: str = C.WHITE):
    """Print timestamped log message."""
    ts = datetime.now().strftime("%H:%M:%S")
    print(f"{C.DIM}[{ts}]{C.RESET} {color}{msg}{C.RESET}")


def log_service(service: str, msg: str, color: str):
    """Print service log with colored prefix."""
    ts = datetime.now().strftime("%H:%M:%S")
    tag = service[:3].upper()
    print(f"{C.DIM}[{ts}]{C.RESET} {C.BOLD}{color}[{tag}]{C.RESET} {msg}")


# ============================================
# Service Status
# ============================================

class ServiceStatus(Enum):
    STOPPED = "stopped"
    STARTING = "starting"
    RUNNING = "running"
    CRASHED = "crashed"
    STOPPING = "stopping"


@dataclass
class ServiceConfig:
    name: str
    command: str
    cwd: Path
    color: str
    env: Dict[str, str] = field(default_factory=dict)


# ============================================
# Service Wrapper
# ============================================

class ServiceWrapper:
    """Manages a single service process."""
    
    def __init__(self, config: ServiceConfig):
        self.config = config
        self.name = config.name
        self.color = config.color
        
        self.process: Optional[asyncio.subprocess.Process] = None
        self.status = ServiceStatus.STOPPED
        self.start_time: Optional[float] = None
        
        self._should_stop = False
        self._reader_task: Optional[asyncio.Task] = None
    
    @property
    def pid(self) -> Optional[int]:
        return self.process.pid if self.process else None
    
    async def start(self) -> bool:
        """Start the service."""
        if self.status == ServiceStatus.RUNNING:
            return True
        
        self._should_stop = False
        self.status = ServiceStatus.STARTING
        
        try:
            env = os.environ.copy()
            env["PYTHONUNBUFFERED"] = "1"
            env["FORCE_COLOR"] = "1"
            env.update(self.config.env)
             
            self.process = await asyncio.create_subprocess_shell(
                self.config.command,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT,
                cwd=str(self.config.cwd),
                env=env,
            )
            
            self.start_time = time.time()
            self.status = ServiceStatus.RUNNING
            
            # Start log reader
            self._reader_task = asyncio.create_task(self._read_output())
            
            log(f"{self.name} started (PID: {self.process.pid})", C.GREEN)
            return True
            
        except Exception as e:
            log(f"{self.name} failed to start: {e}", C.RED)
            self.status = ServiceStatus.CRASHED
            return False
    
    async def stop(self, timeout: float = 10.0) -> None:
        """Stop the service using psutil tree kill."""
        if self.status == ServiceStatus.STOPPED:
            return
        
        self._should_stop = True
        self.status = ServiceStatus.STOPPING
        
        if self.process and self.process.returncode is None:
            try:
                pid = self.process.pid
                parent = psutil.Process(pid)
                children = parent.children(recursive=True)
                
                for child in children:
                    try:
                        child.terminate()
                    except psutil.NoSuchProcess:
                        pass
                
                parent.terminate()
                
                gone, alive = psutil.wait_procs([parent] + children, timeout=timeout)
                
                for p in alive:
                    try:
                        p.kill()
                    except psutil.NoSuchProcess:
                        pass
                
            except psutil.NoSuchProcess:
                pass
            except Exception as e:
                log(f"Error stopping {self.name}: {e}", C.YELLOW)
                try:
                    self.process.kill()
                except:
                    pass
        
        if self._reader_task:
            self._reader_task.cancel()
            try:
                await self._reader_task
            except asyncio.CancelledError:
                pass
        
        self.status = ServiceStatus.STOPPED
        self.process = None
        log(f"{self.name} stopped", C.DIM)
    
    async def _read_output(self) -> None:
        """Read and display process output."""
        if not self.process or not self.process.stdout:
            return
        
        try:
            while not self._should_stop:
                line = await self.process.stdout.readline()
                
                if not line:
                    break
                
                text = line.decode("utf-8", errors="replace").rstrip()
                if not text:
                    continue
                
                # Skip very noisy lines
                if self._should_suppress(text):
                    continue
                
                log_service(self.name, text, self.color)
            
            # Process ended
            if self.process:
                await self.process.wait()
                
                if self.process.returncode != 0 and not self._should_stop:
                    self.status = ServiceStatus.CRASHED
                    log(f"{self.name} crashed (exit code: {self.process.returncode})", C.RED)
                    
        except asyncio.CancelledError:
            pass
        except Exception as e:
            log(f"{self.name} reader error: {e}", C.RED)
    
    def _should_suppress(self, text: str) -> bool:
        """Check if line should be suppressed (too noisy)."""
        # aria2c progress lines
        if 'ETA:' in text and ('MiB' in text or 'KiB' in text):
            return True
        # FFmpeg frame-by-frame
        if 'frame=' in text and 'fps=' in text and 'time=' in text:
            return True
        return False


# ============================================
# Build Step
# ============================================

async def run_build_step(name: str, command: str, cwd: Path) -> bool:
    """Run a build step."""
    log(f"→ {name}...", C.CYAN)
    
    try:
        process = await asyncio.create_subprocess_shell(
            command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            cwd=str(cwd),
        )
        
        stdout, _ = await process.communicate()
        
        if process.returncode == 0:
            log(f"  ✓ {name} completed", C.GREEN)
            return True
        else:
            log(f"  ✗ {name} failed", C.RED)
            if stdout:
                for line in stdout.decode("utf-8", errors="replace").split("\n")[-5:]:
                    if line.strip():
                        print(f"    {line}")
            return False
            
    except Exception as e:
        log(f"  ✗ {name} error: {e}", C.RED)
        return False


# ============================================
# Health Check
# ============================================

async def wait_for_health(timeout: float = HEALTH_CHECK_TIMEOUT) -> bool:
    """Wait for backend health endpoint."""
    start = time.time()
    dots = 0
    
    async with httpx.AsyncClient() as client:
        while time.time() - start < timeout:
            try:
                response = await client.get(HEALTH_ENDPOINT, timeout=5.0)
                if response.status_code == 200:
                    print()  # New line after dots
                    return True
            except:
                pass
            
            # Print progress dots
            dots += 1
            if dots % 10 == 0:
                elapsed = int(time.time() - start)
                print(f" {elapsed}s", end="", flush=True)
            else:
                print(".", end="", flush=True)
            
            await asyncio.sleep(HEALTH_CHECK_INTERVAL)
    
    print()
    return False


# ============================================
# Main Orchestrator
# ============================================

class Orchestrator:
    """Service lifecycle orchestrator."""
    
    def __init__(self):
        self.services: Dict[str, ServiceWrapper] = {}
        self._shutdown = False
    
    def _create_services(self):
        frontend_url = os.getenv("FRONTEND_URL", f"http://localhost:{FRONTEND_PORT}")
        backend_url_ipv4 = f"http://127.0.0.1:{BACKEND_PORT}"
        configs = [
            ServiceConfig(
                name="Backend",
                command="npx tsx watch src/index.ts",
                cwd=BACKEND_DIR,
                color=C.CYAN,
                env={
                    "PORT": str(BACKEND_PORT),
                    "FRONTEND_URL": frontend_url,
                },
            ),
            ServiceConfig(
                name="Frontend",
                command=f"npx next dev -p {FRONTEND_PORT}",
                cwd=FRONTEND_DIR,
                color=C.MAGENTA,
                env={
                    "PORT": str(FRONTEND_PORT),
                    "NEXT_TELEMETRY_DISABLED": "1",
                },
            ),
            ServiceConfig(
                name="Worker",
                command=f'"{sys.executable}" -m torbware_worker',
                cwd=WORKER_DIR,
                color=C.GREEN,
                env={
                    "BACKEND_URL": backend_url_ipv4,
                    "PYTHONIOENCODING": "utf-8",
                },
            ),
        ]
        
        for cfg in configs:
            self.services[cfg.name.lower()] = ServiceWrapper(cfg)
    
    async def _build_shared(self) -> bool:
        log("Building shared library...", C.CYAN)
        print()
        
        if not await run_build_step("npm install", "npm install", SHARED_DIR):
            return False
        
        if not await run_build_step("npm run build", "npm run build", SHARED_DIR):
            return False
        
        print()
        log("✓ Shared library ready", C.GREEN)
        return True
    
    async def _start_services(self) -> bool:
        print()
        
        # Start Backend
        log("Starting Backend...", C.CYAN)
        if not await self.services["backend"].start():
            return False
        
        await asyncio.sleep(2)
        
        # Start Frontend
        log("Starting Frontend...", C.CYAN)
        if not await self.services["frontend"].start():
            return False
        
        # Wait for Backend health
        log("Waiting for Backend health", C.CYAN)
        print("  ", end="", flush=True)
        
        if not await wait_for_health():
            log("✗ Backend health check failed!", C.RED)
            return False
        
        log("✓ Backend is healthy", C.GREEN)
        
        # Start Worker
        log("Starting Worker...", C.CYAN)
        if not await self.services["worker"].start():
            return False
        
        return True
    
    async def shutdown(self):
        """Graceful shutdown."""
        if self._shutdown:
            return
        self._shutdown = True
        
        print()
        log("Shutting down...", C.YELLOW)
        
        for name in ["worker", "frontend", "backend"]:
            if name in self.services:
                await self.services[name].stop()
        
        log("✓ All services stopped", C.GREEN)
    
    async def _monitor(self):
        """Monitor services and handle crashes."""
        while not self._shutdown:
            for name, service in self.services.items():
                if service.status == ServiceStatus.CRASHED and not self._shutdown:
                    log(f"{name} crashed, restarting in 5s...", C.YELLOW)
                    await asyncio.sleep(5)
                    if not self._shutdown:
                        await service.start()
            
            await asyncio.sleep(1)
    
    async def run(self):
        """Main entry point."""
        print_header()
        
        # Verify directories
        for name, path in [("Backend", BACKEND_DIR), ("Frontend", FRONTEND_DIR), ("Worker", WORKER_DIR)]:
            if not path.exists():
                log(f"✗ {name} directory not found: {path}", C.RED)
                return
        
        # Build shared
        if not await self._build_shared():
            log("✗ Build failed", C.RED)
            return
        
        # Create services
        self._create_services()
        
        # Start services
        if not await self._start_services():
            log("✗ Failed to start services", C.RED)
            await self.shutdown()
            return
        
        print()
        log("═" * 50, C.GREEN)
        log("✓ All services running!", C.GREEN)
        log("═" * 50, C.GREEN)
        print()
        print(f"  {C.CYAN}Backend:{C.RESET}  http://localhost:{BACKEND_PORT}")
        print(f"  {C.MAGENTA}Frontend:{C.RESET} http://localhost:{FRONTEND_PORT}")
        print()
        print(f"  {C.DIM}Press Ctrl+C to stop all services{C.RESET}")
        print()
        
        # Monitor services
        try:
            await self._monitor()
        except asyncio.CancelledError:
            pass
        finally:
            await self.shutdown()


# ============================================
# Entry Point
# ============================================

async def main():
    # Enable ANSI colors on Windows
    if sys.platform == "win32":
        os.system("")  # Enables ANSI escape codes
    
    orchestrator = Orchestrator()
    
    try:
        await orchestrator.run()
    except KeyboardInterrupt:
        await orchestrator.shutdown()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print(f"\n{C.YELLOW}Interrupted{C.RESET}")

#!/usr/bin/env python3
"""Simple startup script for Torbware Theater - no fancy characters."""

import os
import sys
import subprocess
import time
import signal
from pathlib import Path

BASE_DIR = Path(__file__).parent
BACKEND_DIR = BASE_DIR / "backend"
WORKER_DIR = BASE_DIR / "worker"
FRONTEND_DIR = BASE_DIR / "frontend"

processes = []

def cleanup(sig=None, frame=None):
    print("\nStopping all services...")
    for p in processes:
        try:
            if sys.platform == 'win32':
                p.terminate()
            else:
                os.killpg(os.getpgid(p.pid), signal.SIGTERM)
        except:
            pass
    sys.exit(0)

def main():
    print("Starting Torbware Theater...")
    
    # Start backend
    print("Starting backend...")
    backend_proc = subprocess.Popen(
        ["npm", "run", "dev"],
        cwd=str(BACKEND_DIR),
        shell=True
    )
    processes.append(backend_proc)
    time.sleep(3)
    
    # Start worker
    print("Starting worker...")
    worker_proc = subprocess.Popen(
        [sys.executable, "-m", "torbware_worker"],
        cwd=str(WORKER_DIR)
    )
    processes.append(worker_proc)
    
    # Start frontend
    print("Starting frontend...")
    frontend_proc = subprocess.Popen(
        ["npm", "run", "dev"],
        cwd=str(FRONTEND_DIR),
        shell=True
    )
    processes.append(frontend_proc)
    
    print("\nAll services started!")
    print("Backend:  http://localhost:3001")
    print("Frontend: http://localhost:3000")
    
    signal.signal(signal.SIGINT, cleanup)
    signal.signal(signal.SIGTERM, cleanup)
    
    # Keep running
    try:
        while True:
            time.sleep(1)
            # Check if any process died
            for p in processes:
                if p.poll() is not None:
                    print(f"A service has stopped unexpectedly")
                    cleanup()
    except KeyboardInterrupt:
        cleanup()

if __name__ == "__main__":
    main()

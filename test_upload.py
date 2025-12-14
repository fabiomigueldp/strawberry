#!/usr/bin/env python3
"""Quick test script to upload a video and monitor processing."""

import httpx
import time
import sys
from pathlib import Path

def main():
    base_url = "http://localhost:3001"
    
    # Test video path
    video_path = Path(__file__).parent / "backend" / "data" / "temp" / "test-video.mp4"
    
    if not video_path.exists():
        print(f"Test video not found at {video_path}")
        sys.exit(1)
    
    print(f"Uploading {video_path} ({video_path.stat().st_size / 1024:.1f} KB)...")
    
    # Upload the file
    with open(video_path, 'rb') as f:
        files = {'file': ('Test.Video.2025.720p.mp4', f, 'video/mp4')}
        response = httpx.post(f"{base_url}/api/upload/video", files=files, timeout=30)
    
    if response.status_code != 200:
        print(f"Upload failed: {response.status_code}")
        print(response.text)
        sys.exit(1)
    
    data = response.json()
    print(f"Upload successful!")
    print(f"Response: {data}")
    
    job_id = data.get('data', {}).get('jobId') or data.get('data', {}).get('id')
    print(f"Job ID: {job_id}")
    
    if not job_id:
        print("No job ID returned")
        sys.exit(1)
    
    # Monitor job progress
    print("\nMonitoring job progress...")
    last_state = None
    
    while True:
        try:
            response = httpx.get(f"{base_url}/api/jobs/{job_id}", timeout=5)
            if response.status_code != 200:
                print(f"Failed to get job status: {response.status_code}")
                break
            
            job = response.json().get('data', {})
            state = job.get('state', 'unknown')
            progress = job.get('progress', 0)
            step = job.get('currentStep', '')
            
            if state != last_state:
                print(f"\n[{state}] {progress}% - {step}")
                last_state = state
            else:
                print(f"  {progress}% - {step}")
            
            if state in ['READY', 'FAILED']:
                print(f"\n{'='*50}")
                print(f"Job completed with state: {state}")
                if state == 'FAILED':
                    print(f"Error: {job.get('lastError', 'unknown')}")
                else:
                    print(f"Movie Key: {job.get('movieKey', 'unknown')}")
                break
            
            time.sleep(2)
            
        except KeyboardInterrupt:
            print("\nStopped monitoring")
            break
        except Exception as e:
            print(f"Error: {e}")
            time.sleep(2)

if __name__ == "__main__":
    main()

'use client';

import { useState, useRef, ChangeEvent } from 'react';
import { clsx } from 'clsx';
import { useJobsStore } from '@/stores/jobs';

interface AddMediaModalProps {
  onClose: () => void;
}

type TabType = 'magnet' | 'torrent' | 'upload';

export function AddMediaModal({ onClose }: AddMediaModalProps) {
  const [activeTab, setActiveTab] = useState<TabType>('upload');
  const [magnetLink, setMagnetLink] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const torrentInputRef = useRef<HTMLInputElement>(null);
  
  const { createJob } = useJobsStore();

  const handleMagnetSubmit = async () => {
    if (!agreed) {
      setError('You must confirm content ownership');
      return;
    }
    
    if (!magnetLink.trim() || !magnetLink.startsWith('magnet:')) {
      setError('Please enter a valid magnet link');
      return;
    }

    try {
      setUploading(true);
      // For magnet links, we use a different endpoint
      const response = await fetch('http://localhost:3001/api/upload/magnet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ magnetLink }),
      });
      
      if (!response.ok) {
        throw new Error('Failed to submit magnet link');
      }
      
      onClose();
    } catch (e) {
      setError('Failed to create job');
    } finally {
      setUploading(false);
    }
  };

  const handleTorrentUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    if (!agreed) {
      setError('You must confirm content ownership');
      return;
    }

    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.name.endsWith('.torrent')) {
      setError('Please select a .torrent file');
      return;
    }

    try {
      setUploading(true);
      
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch('/api/upload/torrent', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();
      
      if (data.success) {
        onClose();
      } else {
        setError(data.error || 'Upload failed');
      }
    } catch (e) {
      setError('Failed to upload torrent');
    } finally {
      setUploading(false);
    }
  };

  const [uploadProgress, setUploadProgress] = useState(0);

  const handleVideoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    if (!agreed) {
      setError('You must confirm content ownership');
      return;
    }

    const file = e.target.files?.[0];
    if (!file) return;

    const validExtensions = ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.m4v', '.webm'];
    const ext = '.' + file.name.split('.').pop()?.toLowerCase();
    
    if (!validExtensions.includes(ext)) {
      setError('Please select a valid video file');
      return;
    }

    try {
      setUploading(true);
      setUploadProgress(0);
      
      await createJob(file, (progress) => {
        setUploadProgress(progress);
      });
      
      onClose();
    } catch (e) {
      setError('Failed to upload video');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-surface-800">
          <h2 className="text-xl font-semibold">Add Media</h2>
          <button
            onClick={onClose}
            className="text-surface-500 hover:text-white transition-colors"
          >
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-surface-800">
          {(['upload', 'magnet', 'torrent'] as TabType[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={clsx(
                "flex-1 py-3 text-sm font-medium transition-colors",
                activeTab === tab
                  ? "text-white border-b-2 border-white"
                  : "text-surface-500 hover:text-surface-300"
              )}
            >
              {tab === 'upload' ? 'Local File' : tab === 'magnet' ? 'Magnet Link' : 'Torrent File'}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="p-6 space-y-6">
          {/* Legal notice */}
          <div className="p-4 bg-surface-800/50 rounded-lg border border-surface-700">
            <p className="text-sm text-surface-400 leading-relaxed">
              Only add content you own, have licensed, or that is in the public domain. 
              You are solely responsible for ensuring compliance with applicable laws.
            </p>
          </div>

          {/* Tab content */}
          {activeTab === 'upload' && (
            <div className="space-y-4">
              <p className="text-sm text-surface-400">
                Upload a video file directly from your computer. Recommended for legal compliance.
              </p>
              
              <input
                ref={fileInputRef}
                type="file"
                accept=".mp4,.mkv,.avi,.mov,.wmv,.m4v,.webm"
                onChange={handleVideoUpload}
                className="hidden"
              />
              
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || !agreed}
                className="w-full py-8 border-2 border-dashed border-surface-700 rounded-lg hover:border-surface-600 transition-colors disabled:opacity-50"
              >
                <div className="flex flex-col items-center gap-2">
                  <svg className="w-8 h-8 text-surface-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                  </svg>
                  <span className="text-surface-400">
                    {uploading ? 'Uploading...' : 'Click to select video file'}
                  </span>
                </div>
              </button>
            </div>
          )}

          {activeTab === 'magnet' && (
            <div className="space-y-4">
              <input
                type="text"
                value={magnetLink}
                onChange={(e) => setMagnetLink(e.target.value)}
                placeholder="magnet:?xt=urn:btih:..."
                className="input"
              />
              
              <button
                onClick={handleMagnetSubmit}
                disabled={uploading || !agreed || !magnetLink.trim()}
                className="btn btn-primary w-full disabled:opacity-50"
              >
                {uploading ? 'Starting...' : 'Start Download'}
              </button>
            </div>
          )}

          {activeTab === 'torrent' && (
            <div className="space-y-4">
              <input
                ref={torrentInputRef}
                type="file"
                accept=".torrent"
                onChange={handleTorrentUpload}
                className="hidden"
              />
              
              <button
                onClick={() => torrentInputRef.current?.click()}
                disabled={uploading || !agreed}
                className="w-full py-8 border-2 border-dashed border-surface-700 rounded-lg hover:border-surface-600 transition-colors disabled:opacity-50"
              >
                <div className="flex flex-col items-center gap-2">
                  <svg className="w-8 h-8 text-surface-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                  <span className="text-surface-400">
                    {uploading ? 'Uploading...' : 'Click to select .torrent file'}
                  </span>
                </div>
              </button>
            </div>
          )}

          {/* Agreement checkbox */}
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-1 w-4 h-4 rounded border-surface-600 bg-surface-800 text-white focus:ring-surface-500"
            />
            <span className="text-sm text-surface-400">
              I confirm that I own or have the right to use this content, or it is in the public domain.
            </span>
          </label>

          {/* Error message */}
          {error && (
            <p className="text-sm text-red-400">{error}</p>
          )}
        </div>
      </div>
    </div>
  );
}

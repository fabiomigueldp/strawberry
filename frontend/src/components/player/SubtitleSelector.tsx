'use client';

import { useState, useEffect, RefObject } from 'react';
import { SubtitleTrack } from '@torbware/shared';
import { clsx } from 'clsx';

interface SubtitleSelectorProps {
  subtitles: SubtitleTrack[];
  selected: string | null;
  onSelect: (language: string | null) => void;
  videoRef: RefObject<HTMLVideoElement>;
}

export function SubtitleSelector({ 
  subtitles, 
  selected, 
  onSelect,
  videoRef 
}: SubtitleSelectorProps) {
  const [isOpen, setIsOpen] = useState(false);

  // Apply subtitle selection to video element
  useEffect(() => {
    if (!videoRef.current) return;

    const tracks = videoRef.current.textTracks;
    
    for (let i = 0; i < tracks.length; i++) {
      const track = tracks[i];
      if (track.language === selected) {
        track.mode = 'showing';
      } else {
        track.mode = 'hidden';
      }
    }
  }, [selected, videoRef]);

  if (subtitles.length === 0) {
    return null;
  }

  return (
    <div className="absolute bottom-20 right-4">
      <div className="relative">
        {/* Toggle button */}
        <button
          onClick={() => setIsOpen(!isOpen)}
          className={clsx(
            "p-2 rounded-lg transition-colors",
            selected 
              ? "bg-white/20 text-white" 
              : "bg-black/30 text-white/60 hover:text-white"
          )}
          title="Subtitles"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
          </svg>
        </button>

        {/* Dropdown */}
        {isOpen && (
          <div className="absolute bottom-full right-0 mb-2 py-2 bg-surface-900/95 backdrop-blur-md rounded-lg border border-surface-800 shadow-xl min-w-[160px]">
            {/* Off option */}
            <button
              onClick={() => {
                onSelect(null);
                setIsOpen(false);
              }}
              className={clsx(
                "w-full px-4 py-2 text-left text-sm transition-colors",
                !selected 
                  ? "text-white bg-surface-800" 
                  : "text-surface-400 hover:text-white hover:bg-surface-800/50"
              )}
            >
              Off
            </button>

            {/* Subtitle options */}
            {subtitles.map((sub) => (
              <button
                key={sub.language}
                onClick={() => {
                  onSelect(sub.language);
                  setIsOpen(false);
                }}
                className={clsx(
                  "w-full px-4 py-2 text-left text-sm transition-colors",
                  selected === sub.language 
                    ? "text-white bg-surface-800" 
                    : "text-surface-400 hover:text-white hover:bg-surface-800/50"
                )}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Hls from 'hls.js';
import { MovieManifest } from '@torbware/shared';
import { usePartyStore } from '@/stores/party';
import { VideoControls } from '@/components/player/VideoControls';
import { SubtitleSelector } from '@/components/player/SubtitleSelector';

// Drift threshold in seconds - only seek if drift exceeds this
const SYNC_DRIFT_THRESHOLD = 2.5;
// Minimum interval between sync corrections (ms)
const SYNC_DEBOUNCE_MS = 1000;

export default function WatchPage() {
  const params = useParams();
  const router = useRouter();
  const movieKey = params.movieKey as string;

  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hideControlsTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  
  // Track user intent vs programmatic changes
  const isUserActionRef = useRef(false);
  const lastSyncTimeRef = useRef(0);

  const [movie, setMovie] = useState<MovieManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffering, setBuffering] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [selectedSubtitle, setSelectedSubtitle] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [mouseInactive, setMouseInactive] = useState(false);

  const { 
    party, 
    isMaster, 
    playback,
    pendingCommand,
    setContext, 
    sendCommand, 
    sendMasterReport 
  } = usePartyStore();

  // Fetch movie data
  useEffect(() => {
    async function fetchMovie() {
      try {
        const response = await fetch(`/api/library/${movieKey}`);
        const data = await response.json();

        if (data.success) {
          setMovie(data.data);
        } else {
          setError(data.error || 'Failed to load movie');
        }
      } catch (e) {
        setError('Failed to load movie');
      } finally {
        setLoading(false);
      }
    }

    fetchMovie();
  }, [movieKey]);

  // Initialize HLS player with improved buffering config
  useEffect(() => {
    if (!movie || !movie.hlsPlaylistPath || !videoRef.current) return;

    const video = videoRef.current;
    const hlsUrl = `/media/${movie.movieKey}/${movie.hlsPlaylistPath}`;

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        // Increased buffer for smoother playback with larger segments
        maxBufferLength: 60,
        maxMaxBufferLength: 120,
        maxBufferSize: 60 * 1000 * 1000, // 60MB
        // Increased timeouts for larger segments
        manifestLoadingTimeOut: 20000,
        manifestLoadingMaxRetry: 3,
        levelLoadingTimeOut: 20000,
        fragLoadingTimeOut: 30000,
        fragLoadingMaxRetry: 6,
      });

      hls.loadSource(hlsUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        setDuration(video.duration);
      });

      hls.on(Hls.Events.ERROR, (event, data) => {
        if (data.fatal) {
          console.error('HLS error:', data);
          setError('Video playback error');
        }
      });

      hlsRef.current = hls;

      return () => {
        hls.destroy();
        hlsRef.current = null;
      };
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      // Safari native HLS
      video.src = hlsUrl;
    }
  }, [movie]);

  // Sync with party playback state (SPECTATORS ONLY)
  // Master controls video directly; spectators follow server state
  useEffect(() => {
    if (!party || !playback || !videoRef.current) return;
    if (playback.movieId !== movieKey) return;
    
    // Master ignores server echoes - they control the video directly
    if (isMaster) return;

    const video = videoRef.current;
    const now = Date.now();
    
    // Debounce sync corrections
    if (now - lastSyncTimeRef.current < SYNC_DEBOUNCE_MS) return;

    // Calculate expected position based on server state
    let expectedPos = playback.positionBaseMs;
    if (playback.status === 'playing') {
      expectedPos += (now - playback.serverTimeBaseMs);
    }
    expectedPos = expectedPos / 1000; // Convert to seconds

    const currentPos = video.currentTime;
    const drift = Math.abs(expectedPos - currentPos);

    // Only seek if drift exceeds threshold
    if (drift > SYNC_DRIFT_THRESHOLD) {
      lastSyncTimeRef.current = now;
      video.currentTime = expectedPos;
    }

    // Handle play/pause state for spectators
    if (playback.status === 'playing' && video.paused) {
      video.play().catch(() => {
        // Autoplay may be blocked, user will need to interact
      });
    } else if (playback.status === 'paused' && !video.paused) {
      video.pause();
    }
  }, [party, playback, movieKey, isMaster]);

  // Master report interval
  useEffect(() => {
    if (!party || !isMaster || !videoRef.current) return;

    const interval = setInterval(() => {
      if (videoRef.current) {
        sendMasterReport(
          videoRef.current.currentTime * 1000,
          playing ? 'playing' : 'paused',
          buffering
        );
      }
    }, 2000);

    return () => clearInterval(interval);
  }, [party, isMaster, playing, buffering, sendMasterReport]);

  // Sync navigation with party
  useEffect(() => {
    if (party && isMaster) {
      setContext('player', movieKey);
    }
  }, [party, isMaster, movieKey, setContext]);

  // Video event handlers
  const handleTimeUpdate = useCallback(() => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
    }
  }, []);

  const handleDurationChange = useCallback(() => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration);
    }
  }, []);

  // Native video events - only send commands if this was a user action
  const handlePlay = useCallback(() => {
    setPlaying(true);
    
    // Only send command if master AND this was triggered by user intent
    if (party && isMaster && isUserActionRef.current) {
      sendCommand('play');
    }
    isUserActionRef.current = false;
  }, [party, isMaster, sendCommand]);

  const handlePause = useCallback(() => {
    setPlaying(false);
    
    // Only send command if master AND this was triggered by user intent
    if (party && isMaster && isUserActionRef.current) {
      sendCommand('pause');
    }
    isUserActionRef.current = false;
  }, [party, isMaster, sendCommand]);

  const handleSeek = useCallback((time: number) => {
    if (videoRef.current) {
      isUserActionRef.current = true;
      videoRef.current.currentTime = time;
      if (party && isMaster) {
        sendCommand('seek', time * 1000);
      }
      isUserActionRef.current = false;
    }
  }, [party, isMaster, sendCommand]);

  const handleWaiting = useCallback(() => {
    setBuffering(true);
  }, []);

  const handlePlaying = useCallback(() => {
    setBuffering(false);
  }, []);

  // User-initiated play/pause toggle
  const togglePlay = useCallback(() => {
    if (videoRef.current) {
      isUserActionRef.current = true;
      if (videoRef.current.paused) {
        videoRef.current.play().catch(() => {
          isUserActionRef.current = false;
        });
      } else {
        videoRef.current.pause();
      }
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (!containerRef.current) return;

    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen();
      setIsFullscreen(true);
    } else {
      document.exitFullscreen();
      setIsFullscreen(false);
    }
  }, []);

  // Auto-hide controls with improved mouse tracking
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      setShowControls(true);
      setMouseInactive(false);
      
      if (hideControlsTimeoutRef.current) {
        clearTimeout(hideControlsTimeoutRef.current);
      }
      
      if (playing) {
        hideControlsTimeoutRef.current = setTimeout(() => {
          setShowControls(false);
          setMouseInactive(true);
        }, 3000);
      }
    };

    const handleMouseLeave = () => {
      if (playing) {
        setShowControls(false);
        setMouseInactive(true);
      }
    };

    const container = containerRef.current;
    if (container) {
      container.addEventListener('mousemove', handleMouseMove);
      container.addEventListener('mouseleave', handleMouseLeave);
    }

    return () => {
      if (container) {
        container.removeEventListener('mousemove', handleMouseMove);
        container.removeEventListener('mouseleave', handleMouseLeave);
      }
      if (hideControlsTimeoutRef.current) {
        clearTimeout(hideControlsTimeoutRef.current);
      }
    };
  }, [playing]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;

      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          togglePlay();
          break;
        case 'f':
          e.preventDefault();
          toggleFullscreen();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          handleSeek(currentTime - 10);
          break;
        case 'ArrowRight':
          e.preventDefault();
          handleSeek(currentTime + 10);
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePlay, toggleFullscreen, handleSeek, currentTime]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black">
        <div className="w-8 h-8 border-2 border-neutral-700 border-t-white rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !movie) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black">
        <div className="text-center">
          <p className="text-neutral-500 mb-4">{error || 'Movie not found'}</p>
          <button onClick={() => router.back()} className="px-4 py-2 bg-neutral-800 text-white rounded-lg hover:bg-neutral-700 transition-colors">
            Go Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black flex items-center justify-center">
      {/* Stage Container - Pro Cinema Layout */}
      <div 
        ref={containerRef}
        className="relative w-[90vw] h-[92vh] max-w-[1920px]"
        style={{ cursor: mouseInactive ? 'none' : 'default' }}
      >
        {/* Video Stage with premium styling */}
        <div className="relative w-full h-full rounded-xl overflow-hidden border border-white/5 shadow-2xl bg-black">
          {/* Video Element */}
          <video
            ref={videoRef}
            className="w-full h-full object-contain"
            onTimeUpdate={handleTimeUpdate}
            onDurationChange={handleDurationChange}
            onPlay={handlePlay}
            onPause={handlePause}
            onWaiting={handleWaiting}
            onPlaying={handlePlaying}
            playsInline
            crossOrigin="anonymous"
          >
            {/* Subtitle tracks */}
            {movie.subtitles.map((sub) => (
              <track
                key={sub.language}
                kind="subtitles"
                src={`/media/${movie.movieKey}/${sub.path}`}
                srcLang={sub.language}
                label={sub.label}
                default={sub.language === selectedSubtitle}
              />
            ))}
          </video>

          {/* Buffering indicator */}
          {buffering && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/20 backdrop-blur-sm">
              <div className="w-12 h-12 border-2 border-neutral-700 border-t-white rounded-full animate-spin" />
            </div>
          )}

          {/* Controls overlay */}
          <div 
            className={`absolute inset-0 transition-opacity duration-500 ${
              showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            {/* Top gradient bar */}
            <div className="absolute top-0 left-0 right-0 bg-gradient-to-b from-black/70 via-black/30 to-transparent p-6 pt-8">
              <div className="flex items-center justify-between">
                <button
                  onClick={() => router.push(`/movie/${movieKey}`)}
                  className="flex items-center gap-3 text-white/80 hover:text-white transition-colors group"
                >
                  <svg className="w-5 h-5 transition-transform group-hover:-translate-x-0.5" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                  </svg>
                  <span className="text-sm font-medium">{movie.title}</span>
                </button>
                <div className="w-5" />
              </div>
            </div>

            {/* Center play button */}
            {!playing && (
              <div className="absolute inset-0 flex items-center justify-center">
                <button
                  onClick={togglePlay}
                  className="w-20 h-20 rounded-full bg-white/10 backdrop-blur-md flex items-center justify-center hover:bg-white/20 transition-all hover:scale-105 border border-white/10"
                >
                  <svg className="w-9 h-9 text-white ml-1" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </button>
              </div>
            )}

            {/* Bottom controls */}
            <VideoControls
              playing={playing}
              currentTime={currentTime}
              duration={duration}
              onTogglePlay={togglePlay}
              onSeek={handleSeek}
              onToggleFullscreen={toggleFullscreen}
              isFullscreen={isFullscreen}
            />

            {/* Subtitle selector */}
            {movie.subtitles.length > 0 && (
              <SubtitleSelector
                subtitles={movie.subtitles}
                selected={selectedSubtitle}
                onSelect={setSelectedSubtitle}
                videoRef={videoRef}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

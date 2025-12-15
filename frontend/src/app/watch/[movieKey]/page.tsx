'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Hls from 'hls.js';
import { MovieManifest } from '@torbware/shared';
import { usePartyStore } from '@/stores/party';
import { VideoControls } from '@/components/player/VideoControls';
import { SubtitleSelector } from '@/components/player/SubtitleSelector';
import { PartyControls } from '@/components/player/PartyControls';

export default function WatchPage() {
  const params = useParams();
  const router = useRouter();
  const movieKey = params.movieKey as string;

  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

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

  const { 
    party, 
    participants,
    isMaster, 
    playback, 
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

  // Initialize HLS player
  useEffect(() => {
    if (!movie || !movie.hlsPlaylistPath || !videoRef.current) return;

    const video = videoRef.current;
    const hlsUrl = `/media/${movie.movieKey}/${movie.hlsPlaylistPath}`;

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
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

  // Sync with party playback state - ADVANCED HYBRID SYNC
  useEffect(() => {
    if (!party || !playback || !videoRef.current) return;
    if (playback.movieId !== movieKey) return;
    if (isMaster) return; // Master is the source of truth

    const video = videoRef.current;
    const now = Date.now();

    // Calculate expected position from server state
    let expectedPos = playback.positionBaseMs;
    if (playback.status === 'playing') {
      expectedPos += (now - playback.serverTimeBaseMs);
    }
    expectedPos = expectedPos / 1000; // Convert to seconds

    const currentPos = video.currentTime;
    const drift = Math.abs(expectedPos - currentPos);

    // Thresholds (from config)
    const IGNORE_THRESHOLD = 0.5; // 500ms
    const SMOOTH_THRESHOLD = 2.5; // 2500ms
    const HARD_SEEK_THRESHOLD = 3.0; // 3000ms

    // Handle playback status
    if (playback.status === 'waiting') {
      // Master is buffering - pause immediately
      if (!video.paused) {
        video.pause();
        video.playbackRate = 1.0; // Reset rate
      }
    } else if (playback.status === 'playing') {
      if (video.paused) {
        video.play().catch(err => console.error('Play failed:', err));
      }

      // HYBRID SYNC LOGIC
      if (drift < IGNORE_THRESHOLD) {
        // Noise - do nothing, reset playback rate
        if (video.playbackRate !== 1.0) {
          video.playbackRate = 1.0;
        }
      } else if (drift < SMOOTH_THRESHOLD) {
        // SMOOTH CORRECTION - Nudge playback rate
        const ahead = currentPos > expectedPos;
        if (ahead) {
          // We're ahead - slow down to 95%
          video.playbackRate = 0.95;
        } else {
          // We're behind - speed up to 105%
          video.playbackRate = 1.05;
        }
        console.log(`[SYNC] Nudging: drift=${drift.toFixed(2)}s, rate=${video.playbackRate}`);
      } else if (drift >= HARD_SEEK_THRESHOLD) {
        // HARD SEEK - Large drift, seek immediately
        console.log(`[SYNC] Hard seek: drift=${drift.toFixed(2)}s`);
        video.currentTime = expectedPos;
        video.playbackRate = 1.0;
      }
    } else if (playback.status === 'paused') {
      if (!video.paused) {
        video.pause();
        video.playbackRate = 1.0;
      }
      // Sync position when paused
      if (drift > HARD_SEEK_THRESHOLD) {
        video.currentTime = expectedPos;
      }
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

  const handlePlay = useCallback(() => {
    setPlaying(true);
    if (party && isMaster) {
      sendCommand('play');
    }
  }, [party, isMaster, sendCommand]);

  const handlePause = useCallback(() => {
    setPlaying(false);
    if (party && isMaster) {
      sendCommand('pause');
    }
  }, [party, isMaster, sendCommand]);

  const handleSeek = useCallback((time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      if (party && isMaster) {
        sendCommand('seek', time * 1000);
      }
    }
  }, [party, isMaster, sendCommand]);

  const handleWaiting = useCallback(() => {
    setBuffering(true);
  }, []);

  const handlePlaying = useCallback(() => {
    setBuffering(false);
  }, []);

  const togglePlay = useCallback(() => {
    if (videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current.play();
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

  // Auto-hide controls
  useEffect(() => {
    let timeout: NodeJS.Timeout;

    const showControlsTemporarily = () => {
      setShowControls(true);
      clearTimeout(timeout);
      timeout = setTimeout(() => {
        if (playing) setShowControls(false);
      }, 3000);
    };

    const container = containerRef.current;
    if (container) {
      container.addEventListener('mousemove', showControlsTemporarily);
      container.addEventListener('click', showControlsTemporarily);
    }

    return () => {
      if (container) {
        container.removeEventListener('mousemove', showControlsTemporarily);
        container.removeEventListener('click', showControlsTemporarily);
      }
      clearTimeout(timeout);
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
        <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !movie) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black">
        <div className="text-center">
          <p className="text-surface-500 mb-4">{error || 'Movie not found'}</p>
          <button onClick={() => router.back()} className="btn btn-secondary">
            Go Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div 
      ref={containerRef}
      className="relative w-full h-screen bg-black"
    >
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
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <div className="w-12 h-12 border-3 border-white/20 border-t-white rounded-full animate-spin" />
        </div>
      )}

      {/* Master disconnected indicator (Spectators only) */}
      {party && !isMaster && playback?.status === 'waiting' && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 pointer-events-none z-50">
          <div className="px-4 py-2 bg-neutral-900/90 backdrop-blur-sm rounded-full border border-neutral-700/50">
            <p className="text-neutral-400 text-sm font-medium">Waiting for Host...</p>
          </div>
        </div>
      )}

      {/* Master offline indicator (for all when master is offline) */}
      {party && participants.find(p => p.isMaster && !p.isOnline) && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 pointer-events-none z-50">
          <div className="px-4 py-2 bg-neutral-900/90 backdrop-blur-sm rounded-full border border-neutral-700/50">
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-neutral-500 animate-pulse" />
              <p className="text-neutral-400 text-sm font-medium">Host reconnecting...</p>
            </div>
          </div>
        </div>
      )}

      {/* Controls overlay */}
      <div 
        className={`absolute inset-0 transition-opacity duration-300 ${
          showControls ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Top bar */}
        <div className="absolute top-0 left-0 right-0 bg-gradient-to-b from-black/80 to-transparent p-4">
          <div className="flex items-center justify-between">
            <button
              onClick={() => router.push(`/movie/${movieKey}`)}
              className="text-white/80 hover:text-white transition-colors"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h1 className="text-white font-medium">{movie.title}</h1>
            <div className="w-6" />
          </div>
        </div>

        {/* Center play button */}
        {!playing && (
          <div className="absolute inset-0 flex items-center justify-center">
            <button
              onClick={togglePlay}
              className="w-20 h-20 rounded-full bg-white/10 backdrop-blur-sm flex items-center justify-center hover:bg-white/20 transition-colors"
            >
              <svg className="w-10 h-10 text-white ml-1" fill="currentColor" viewBox="0 0 24 24">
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

        {/* Party controls (Master only) */}
        {party && isMaster && (
          <PartyControls />
        )}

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
  );
}

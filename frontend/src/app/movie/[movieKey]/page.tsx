'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import { MovieManifest } from '@torbware/shared';
import { usePartyStore } from '@/stores/party';

export default function MoviePage() {
  const params = useParams();
  const router = useRouter();
  const movieKey = params.movieKey as string;
  
  const [movie, setMovie] = useState<MovieManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const { party, isMaster, setContext } = usePartyStore();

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

  // Sync navigation with party if master
  useEffect(() => {
    if (party && isMaster) {
      setContext('movie', movieKey);
    }
  }, [party, isMaster, movieKey, setContext]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !movie) {
    return (
      <div className="container mx-auto px-6 py-8 text-center">
        <p className="text-surface-500 mb-4">{error || 'Movie not found'}</p>
        <Link href="/" className="btn btn-secondary">
          Back to Catalog
        </Link>
      </div>
    );
  }

  const formatDuration = (seconds: number | null) => {
    if (!seconds) return '--:--';
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    if (hours > 0) {
      return `${hours}h ${minutes}m`;
    }
    return `${minutes}m`;
  };

  return (
    <div className="container mx-auto px-6 py-8">
      {/* Back button */}
      <Link 
        href="/" 
        className="inline-flex items-center gap-2 text-surface-400 hover:text-white mb-8 transition-colors"
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
        Back to Catalog
      </Link>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Poster */}
        <div className="lg:col-span-1">
          <div className="poster-card">
            {movie.posterPath ? (
              <img
                src={`/media/${movie.movieKey}/${movie.posterPath}`}
                alt={movie.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-surface-800">
                <span className="text-surface-600 text-lg">{movie.title[0]}</span>
              </div>
            )}
          </div>
        </div>

        {/* Details */}
        <div className="lg:col-span-2 space-y-6">
          {/* Title and Year */}
          <div>
            <h1 className="text-4xl font-bold mb-2">{movie.title}</h1>
            {movie.year && (
              <p className="text-surface-400 text-lg">{movie.year}</p>
            )}
          </div>

          {/* Overview */}
          {movie.overview && (
            <p className="text-surface-300 leading-relaxed">
              {movie.overview}
            </p>
          )}

          {/* Technical Info */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="card p-4">
              <p className="text-surface-500 text-sm mb-1">Duration</p>
              <p className="font-medium">{formatDuration(movie.duration)}</p>
            </div>
            <div className="card p-4">
              <p className="text-surface-500 text-sm mb-1">Resolution</p>
              <p className="font-medium">{movie.resolution || 'Unknown'}</p>
            </div>
            <div className="card p-4">
              <p className="text-surface-500 text-sm mb-1">Video</p>
              <p className="font-medium uppercase">{movie.videoCodec || 'Unknown'}</p>
            </div>
            <div className="card p-4">
              <p className="text-surface-500 text-sm mb-1">Audio</p>
              <p className="font-medium uppercase">{movie.audioCodec || 'Unknown'}</p>
            </div>
          </div>

          {/* Subtitles */}
          <div className="card p-4">
            <p className="text-surface-500 text-sm mb-2">Subtitles</p>
            <div className="flex flex-wrap gap-2">
              {movie.subtitles.length > 0 ? (
                movie.subtitles.map((sub) => (
                  <span
                    key={sub.language}
                    className="px-3 py-1 bg-surface-800 rounded-full text-sm"
                  >
                    {sub.label}
                  </span>
                ))
              ) : (
                <span className="text-surface-500">No subtitles available</span>
              )}
            </div>
          </div>

          {/* Status Badge */}
          {movie.status !== 'ready' && (
            <div className={`badge ${movie.status === 'processing' ? 'badge-processing' : 'badge-failed'}`}>
              {movie.status === 'processing' ? 'Processing' : 'Failed'}
            </div>
          )}

          {/* Watch Button */}
          {movie.status === 'ready' && movie.hlsPlaylistPath && (
            <Link
              href={`/watch/${movie.movieKey}`}
              className="btn btn-primary inline-flex items-center gap-2 text-lg"
            >
              <svg className="w-6 h-6" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
              Watch Now
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

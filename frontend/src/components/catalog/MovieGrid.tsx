'use client';

import Link from 'next/link';
import { MovieIndexEntry } from '@torbware/shared';
import { clsx } from 'clsx';

interface MovieGridProps {
  movies: MovieIndexEntry[];
}

export function MovieGrid({ movies }: MovieGridProps) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-6">
      {movies.map((movie) => (
        <MovieCard key={movie.movieKey} movie={movie} />
      ))}
    </div>
  );
}

interface MovieCardProps {
  movie: MovieIndexEntry;
}

function MovieCard({ movie }: MovieCardProps) {
  const statusBadge = () => {
    switch (movie.status) {
      case 'downloading':
        return <span className="badge badge-processing">Downloading</span>;
      case 'processing':
        return <span className="badge badge-processing">Processing</span>;
      case 'failed':
        return <span className="badge badge-failed">Failed</span>;
      default:
        return null;
    }
  };

  return (
    <Link href={`/movie/${movie.movieKey}`} className="group">
      <div className="poster-card card-hover">
        {movie.posterPath ? (
          <img
            src={`/media/${movie.movieKey}/${movie.posterPath}`}
            alt={movie.title}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-surface-800">
            <span className="text-4xl text-surface-600 font-bold">
              {movie.title[0]?.toUpperCase()}
            </span>
          </div>
        )}
        
        {/* Status badge */}
        {movie.status !== 'ready' && (
          <div className="absolute top-2 left-2">
            {statusBadge()}
          </div>
        )}

        {/* Hover overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300">
          <div className="absolute bottom-0 left-0 right-0 p-3">
            <div className="flex items-center justify-center">
              <div className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center">
                <svg className="w-6 h-6 text-white" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Title and year */}
      <div className="mt-3">
        <h3 className="text-sm font-medium text-white truncate group-hover:text-surface-300 transition-colors">
          {movie.title}
        </h3>
        {movie.year && (
          <p className="text-xs text-surface-500 mt-0.5">{movie.year}</p>
        )}
      </div>
    </Link>
  );
}

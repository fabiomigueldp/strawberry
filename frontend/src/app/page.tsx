'use client';

import { useEffect, useState } from 'react';
import { MovieGrid } from '@/components/catalog/MovieGrid';
import { FilterBar } from '@/components/catalog/FilterBar';
import { AddMediaModal } from '@/components/media/AddMediaModal';
import { useLibraryStore } from '@/stores/library';
import { usePartyStore } from '@/stores/party';

export default function CatalogPage() {
  const [showAddMedia, setShowAddMedia] = useState(false);
  const [filter, setFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  
  const { movies, loading, error, fetchMovies, searchMovies, filterByStatus } = useLibraryStore();
  const { party, isMaster, setContext } = usePartyStore();

  useEffect(() => {
    fetchMovies();
  }, [fetchMovies]);

  // Sync navigation with party if master
  useEffect(() => {
    if (party && isMaster) {
      setContext('catalog');
    }
  }, [party, isMaster, setContext]);

  useEffect(() => {
    if (searchQuery) {
      searchMovies(searchQuery);
    } else if (filter !== 'all') {
      filterByStatus(filter as any);
    } else {
      fetchMovies();
    }
  }, [searchQuery, filter, searchMovies, filterByStatus, fetchMovies]);

  return (
    <div className="container mx-auto px-6 py-8">
      {/* Filter Bar */}
      <FilterBar
        filter={filter}
        onFilterChange={setFilter}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onAddMedia={() => setShowAddMedia(true)}
      />

      {/* Movie Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="text-center py-20 text-surface-500">
          <p>Failed to load library</p>
          <button
            onClick={() => fetchMovies()}
            className="mt-4 btn btn-secondary"
          >
            Retry
          </button>
        </div>
      ) : movies.length === 0 ? (
        <div className="text-center py-20">
          <p className="text-surface-500 mb-4">Your library is empty</p>
          <button
            onClick={() => setShowAddMedia(true)}
            className="btn btn-primary"
          >
            Add Your First Movie
          </button>
        </div>
      ) : (
        <MovieGrid movies={movies} />
      )}

      {/* Add Media Modal */}
      {showAddMedia && (
        <AddMediaModal onClose={() => setShowAddMedia(false)} />
      )}
    </div>
  );
}

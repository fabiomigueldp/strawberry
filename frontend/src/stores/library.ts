import { create } from 'zustand';
import { MovieIndexEntry, MovieStatus } from '@torbware/shared';

interface LibraryState {
  movies: MovieIndexEntry[];
  loading: boolean;
  error: string | null;
  
  fetchMovies: () => Promise<void>;
  searchMovies: (query: string) => Promise<void>;
  filterByStatus: (status: MovieStatus) => Promise<void>;
  handleMovieUpdated: (entry: MovieIndexEntry) => void;
}

export const useLibraryStore = create<LibraryState>((set, get) => ({
  movies: [],
  loading: false,
  error: null,

  fetchMovies: async () => {
    set({ loading: true, error: null });
    
    try {
      const response = await fetch('/api/library');
      const data = await response.json();
      
      if (data.success) {
        set({ movies: data.data, loading: false });
      } else {
        set({ error: data.error || 'Failed to fetch movies', loading: false });
      }
    } catch (e) {
      set({ error: 'Failed to fetch movies', loading: false });
    }
  },

  searchMovies: async (query: string) => {
    if (!query.trim()) {
      get().fetchMovies();
      return;
    }

    set({ loading: true, error: null });
    
    try {
      const response = await fetch(`/api/library/search?q=${encodeURIComponent(query)}`);
      const data = await response.json();
      
      if (data.success) {
        set({ movies: data.data, loading: false });
      } else {
        set({ error: data.error || 'Search failed', loading: false });
      }
    } catch (e) {
      set({ error: 'Search failed', loading: false });
    }
  },

  filterByStatus: async (status: MovieStatus) => {
    set({ loading: true, error: null });
    
    try {
      const response = await fetch(`/api/library/filter/${status}`);
      const data = await response.json();
      
      if (data.success) {
        set({ movies: data.data, loading: false });
      } else {
        set({ error: data.error || 'Filter failed', loading: false });
      }
    } catch (e) {
      set({ error: 'Filter failed', loading: false });
    }
  },

  handleMovieUpdated: (entry: MovieIndexEntry) => {
    const { movies } = get();
    const index = movies.findIndex(m => m.movieKey === entry.movieKey);
    
    if (index >= 0) {
      const updated = [...movies];
      updated[index] = entry;
      set({ movies: updated });
    } else {
      set({ movies: [entry, ...movies] });
    }
  },
}));

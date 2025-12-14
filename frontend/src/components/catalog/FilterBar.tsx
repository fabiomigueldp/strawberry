'use client';

import { clsx } from 'clsx';

interface FilterBarProps {
  filter: string;
  onFilterChange: (filter: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onAddMedia: () => void;
}

const filters = [
  { value: 'all', label: 'All' },
  { value: 'ready', label: 'Ready' },
  { value: 'processing', label: 'Processing' },
  { value: 'failed', label: 'Failed' },
];

export function FilterBar({ 
  filter, 
  onFilterChange, 
  searchQuery, 
  onSearchChange,
  onAddMedia 
}: FilterBarProps) {
  return (
    <div className="flex flex-col sm:flex-row gap-4 mb-8">
      {/* Search */}
      <div className="relative flex-1 max-w-md">
        <svg 
          className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-surface-500"
          fill="none" 
          stroke="currentColor" 
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        </svg>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search movies..."
          className="input pl-10"
        />
      </div>

      {/* Filters */}
      <div className="flex items-center gap-2">
        {filters.map((f) => (
          <button
            key={f.value}
            onClick={() => onFilterChange(f.value)}
            className={clsx(
              "px-4 py-2 rounded-lg text-sm font-medium transition-colors",
              filter === f.value
                ? "bg-white text-surface-900"
                : "bg-surface-900 text-surface-400 hover:text-white hover:bg-surface-800"
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}

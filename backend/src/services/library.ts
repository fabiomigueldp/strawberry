import * as path from 'path';
import { Server } from 'socket.io';
import {
  LibraryIndex,
  MovieIndexEntry,
  MovieManifest,
  MovieStatus,
} from '@torbware/shared';
import { getConfig } from '../config';
import {
  writeJsonAtomic,
  readJsonSafe,
  listDirectories,
  fileExists,
} from './storage';

const config = getConfig();

export class LibraryService {
  private index: LibraryIndex;
  private io: Server | null = null;

  constructor() {
    this.index = {
      version: 1,
      movies: {},
      updatedAt: new Date().toISOString(),
    };
  }

  setSocketIO(io: Server): void {
    this.io = io;
  }

  async initialize(): Promise<void> {
    const indexPath = this.getIndexPath();

    // Try to load existing index
    const existingIndex = await readJsonSafe<LibraryIndex | null>(indexPath, null);

    if (existingIndex) {
      this.index = existingIndex;
      console.log(`Loaded library index with ${Object.keys(this.index.movies).length} movies`);
    } else {
      // Rebuild from manifest files
      await this.rebuildIndex();
    }
  }

  async reloadIndex(): Promise<void> {
    const indexPath = this.getIndexPath();
    const existingIndex = await readJsonSafe<LibraryIndex | null>(indexPath, null);

    if (existingIndex) {
      this.index = existingIndex;
      console.log(`Reloaded library index with ${Object.keys(this.index.movies).length} movies`);
      
      // Notify clients
      if (this.io) {
        this.io.emit('library.reloaded', { index: this.index });
      }
    }
  }

  private getIndexPath(): string {
    return path.join(config.storage.libraryDir, 'index.json');
  }

  private async rebuildIndex(): Promise<void> {
    console.log('Rebuilding library index from manifests...');

    const movieDirs = await listDirectories(config.storage.libraryDir);

    for (const movieKey of movieDirs) {
      const manifestPath = path.join(
        config.storage.libraryDir,
        movieKey,
        'metadata',
        'manifest.json'
      );

      if (await fileExists(manifestPath)) {
        const manifest = await readJsonSafe<MovieManifest | null>(manifestPath, null);
        if (manifest) {
          this.index.movies[movieKey] = this.manifestToIndexEntry(manifest);
        }
      }
    }

    this.index.updatedAt = new Date().toISOString();
    await this.saveIndex();

    console.log(`Rebuilt index with ${Object.keys(this.index.movies).length} movies`);
  }

  private manifestToIndexEntry(manifest: MovieManifest): MovieIndexEntry {
    return {
      movieKey: manifest.movieKey,
      title: manifest.title,
      year: manifest.year,
      status: manifest.status,
      posterPath: manifest.posterPath,
      addedAt: manifest.addedAt,
    };
  }

  async saveIndex(): Promise<void> {
    this.index.updatedAt = new Date().toISOString();
    await writeJsonAtomic(this.getIndexPath(), this.index);
  }

  getIndex(): LibraryIndex {
    return this.index;
  }

  getMovies(): MovieIndexEntry[] {
    return Object.values(this.index.movies).sort(
      (a, b) => new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime()
    );
  }

  getMovie(movieKey: string): MovieIndexEntry | null {
    return this.index.movies[movieKey] || null;
  }

  async getMovieManifest(movieKey: string): Promise<MovieManifest | null> {
    const manifestPath = path.join(
      config.storage.libraryDir,
      movieKey,
      'metadata',
      'manifest.json'
    );

    return readJsonSafe<MovieManifest | null>(manifestPath, null);
  }

  async updateMovieEntry(entry: MovieIndexEntry): Promise<void> {
    this.index.movies[entry.movieKey] = entry;
    await this.saveIndex();

    // Notify clients
    if (this.io) {
      this.io.emit('library.updated', { entry });
    }
  }

  async updateMovieStatus(movieKey: string, status: MovieStatus): Promise<void> {
    if (this.index.movies[movieKey]) {
      this.index.movies[movieKey].status = status;
      await this.saveIndex();

      // Notify clients
      if (this.io) {
        this.io.emit('library.updated', { entry: this.index.movies[movieKey] });
      }
    }
  }

  async addMovie(entry: MovieIndexEntry): Promise<void> {
    this.index.movies[entry.movieKey] = entry;
    await this.saveIndex();

    // Notify clients
    if (this.io) {
      this.io.emit('library.updated', { entry });
    }
  }

  async removeMovie(movieKey: string): Promise<void> {
    delete this.index.movies[movieKey];
    await this.saveIndex();
  }

  searchMovies(query: string): MovieIndexEntry[] {
    const lowerQuery = query.toLowerCase();
    return this.getMovies().filter(
      (movie) =>
        movie.title.toLowerCase().includes(lowerQuery) ||
        (movie.year && movie.year.toString().includes(lowerQuery))
    );
  }

  filterByStatus(status: MovieStatus): MovieIndexEntry[] {
    return this.getMovies().filter((movie) => movie.status === status);
  }
}

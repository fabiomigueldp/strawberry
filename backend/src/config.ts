import * as path from 'path';
import { TorbwareConfig, defaultConfig } from '@torbware/shared';

let config: TorbwareConfig | null = null;

export function getConfig(): TorbwareConfig {
  if (config) return config;

  // Start with defaults, but resolve paths to absolute
  const baseDir = process.env.DATA_DIR 
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(__dirname, '..', 'data');

  config = {
    ...defaultConfig,
    storage: {
      dataDir: baseDir,
      libraryDir: path.join(baseDir, 'library'),
      jobsDir: path.join(baseDir, 'jobs'),
      cacheDir: path.join(baseDir, 'cache'),
      tempDir: path.join(baseDir, 'temp'),
    }
  };

  // Override from environment
  if (process.env.PORT) {
    config.server.port = parseInt(process.env.PORT, 10);
  }

  if (process.env.FRONTEND_URL) {
    config.server.frontendUrl = process.env.FRONTEND_URL;
  }

  return config;
}

// Environment variables for secrets
export function getSecrets() {
  return {
    tmdbApiKey: process.env.TMDB_API_KEY || '',
    openSubtitlesApiKey: process.env.OPENSUBTITLES_API_KEY || '',
    openSubtitlesUsername: process.env.OPENSUBTITLES_USERNAME || '',
    openSubtitlesPassword: process.env.OPENSUBTITLES_PASSWORD || '',
    inviteSecret: process.env.INVITE_SECRET || 'torbware-default-secret',
  };
}

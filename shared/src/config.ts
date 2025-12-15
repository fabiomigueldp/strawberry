// ============================================
// Torbware Theater Configuration
// ============================================

export interface TorbwareConfig {
  // Storage paths
  storage: {
    dataDir: string;
    libraryDir: string;
    jobsDir: string;
    cacheDir: string;
    tempDir: string;
  };

  // HLS settings
  hls: {
    segmentDuration: number; // seconds (4-6)
    playlistType: 'vod' | 'event';
  };

  // Subtitle settings
  subtitles: {
    // Priority order for fetching
    languagePriority: string[]; // ['pt-BR', 'pt', 'pt-PT']
    // Provider order
    providerOrder: string[]; // ['opensubtitles', 'podnapisi', 'thesubdb']
    // Skip HI/SDH by default
    skipHearingImpaired: boolean;
    // Enable ffsubsync
    enableSync: boolean;
  };

  // Party settings
  party: {
    // Resync thresholds (ms)
    driftIgnoreThreshold: number; // < this: ignore
    driftSmoothThreshold: number; // < this: smooth correction
    driftHardSeekThreshold: number; // >= this: hard seek
    // Grace period before master failover (ms)
    masterDisconnectGrace: number;
    // How often master reports (ms)
    masterReportInterval: number;
    // Drift tolerance for server arbitration (ms)
    masterDriftTolerance: number;
  };

  // Disk management
  disk: {
    // Keep original source after READY for X days (0 = forever)
    keepOriginalDays: number;
    // Storage threshold to trigger cleanup (bytes, 0 = disabled)
    storageThreshold: number;
  };

  // Server
  server: {
    port: number;
    frontendUrl: string;
  };
}

export const defaultConfig: TorbwareConfig = {
  storage: {
    dataDir: './data',
    libraryDir: './data/library',
    jobsDir: './data/jobs',
    cacheDir: './data/cache',
    tempDir: './data/temp',
  },

  hls: {
    segmentDuration: 4,
    playlistType: 'vod',
  },

  subtitles: {
    languagePriority: ['pt-BR', 'pt', 'pt-PT'],
    providerOrder: ['opensubtitles', 'podnapisi', 'thesubdb'],
    skipHearingImpaired: true,
    enableSync: true,
  },

  party: {
    driftIgnoreThreshold: 500,
    driftSmoothThreshold: 2500,
    driftHardSeekThreshold: 3000,
    masterDisconnectGrace: 30000, // 30 seconds grace period for reconnection
    masterReportInterval: 2000,
    // Drift tolerance for active arbitration (server corrects if master deviates > 1s)
    masterDriftTolerance: 1000,
  },

  disk: {
    keepOriginalDays: 7,
    storageThreshold: 0,
  },

  server: {
    port: 3001,
    frontendUrl: 'http://localhost:3000',
  },
};

// ============================================
// Language Mappings
// ============================================

// Map various language codes to canonical BCP-47
export const languageNormalizationMap: Record<string, string> = {
  // Portuguese variants
  'pob': 'pt-BR',
  'pb': 'pt-BR',
  'pt-br': 'pt-BR',
  'ptbr': 'pt-BR',
  'pt_br': 'pt-BR',
  'pt_BR': 'pt-BR',
  'brazilian': 'pt-BR',
  'portuguese-br': 'pt-BR',
  'por': 'pt',
  'pt': 'pt',
  'portuguese': 'pt',
  'pt-pt': 'pt-PT',
  'ptpt': 'pt-PT',
  'pt_pt': 'pt-PT',
  'pt_PT': 'pt-PT',
  
  // English variants
  'eng': 'en',
  'en': 'en',
  'english': 'en',
  'en-us': 'en',
  'en-gb': 'en',
  'en_us': 'en',
  'en_gb': 'en',
  
  // Spanish (for reference)
  'spa': 'es',
  'es': 'es',
  'spanish': 'es',
  'es-la': 'es-419',
  'latin': 'es-419',
};

// Display names for languages
export const languageDisplayNames: Record<string, string> = {
  'pt-BR': 'Portugues (Brasil)',
  'pt': 'Portugues',
  'pt-PT': 'Portugues (Portugal)',
  'en': 'English',
  'es': 'Espanol',
  'es-419': 'Espanol (Latinoamerica)',
};

// OpenSubtitles.com language codes (from their API)
export const openSubtitlesLanguageMap: Record<string, string> = {
  'pt-BR': 'pt-br',
  'pt': 'pt',
  'pt-PT': 'pt',
  'en': 'en',
};

// Subliminal/Babelfish IETF codes
export const subliminalLanguageMap: Record<string, string> = {
  'pt-BR': 'pt-BR',
  'pt': 'pt',
  'pt-PT': 'pt-PT',
  'en': 'en',
};

// ============================================
// Job State Machine
// ============================================

export const JOB_STATE_ORDER: string[] = [
  'RECEIVED',
  'DOWNLOADING',
  'DOWNLOADED',
  'SELECT_MAIN_VIDEO',
  'PROBE',
  'IDENTIFY',
  'ARTWORK',
  'SUBS_SCAN_LOCAL',
  'SUBS_FETCH_PT',
  'SUBS_NORMALIZE',
  'SUBS_SYNC',
  'HLS_PACKAGE_FAST',
  'FINALIZE',
  'READY',
];

export const JOB_STATE_DISPLAY: Record<string, string> = {
  'RECEIVED': 'Received',
  'DOWNLOADING': 'Downloading',
  'DOWNLOADED': 'Download Complete',
  'SELECT_MAIN_VIDEO': 'Selecting Video',
  'PROBE': 'Analyzing Video',
  'IDENTIFY': 'Identifying Movie',
  'ARTWORK': 'Fetching Artwork',
  'SUBS_SCAN_LOCAL': 'Scanning Subtitles',
  'SUBS_FETCH_PT': 'Fetching Subtitles',
  'SUBS_NORMALIZE': 'Processing Subtitles',
  'SUBS_SYNC': 'Syncing Subtitles',
  'HLS_PACKAGE_FAST': 'Packaging Video',
  'FINALIZE': 'Finalizing',
  'READY': 'Ready',
  'FAILED': 'Failed',
  'NEEDS_USER_SELECTION': 'Needs Selection',
};

// ============================================
// Constants
// ============================================

export const VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.m4v', '.webm'];
export const SUBTITLE_EXTENSIONS = ['.srt', '.sub', '.ass', '.ssa', '.vtt'];

export const ROMAN_NAMES = [
  'Augustus', 'Julius', 'Marcus', 'Lucius', 'Gaius',
  'Tiberius', 'Claudius', 'Nero', 'Vespasian', 'Titus',
  'Trajan', 'Hadrian', 'Antoninus', 'Aurelius', 'Commodus',
  'Severus', 'Caracalla', 'Maximus', 'Decimus', 'Quintus',
  'Octavius', 'Cassius', 'Brutus', 'Cicero', 'Cato',
  'Scipio', 'Pompey', 'Crassus', 'Agrippa', 'Germanicus',
];

export function generateRandomNick(): string {
  const first = ROMAN_NAMES[Math.floor(Math.random() * ROMAN_NAMES.length)];
  const second = ROMAN_NAMES[Math.floor(Math.random() * ROMAN_NAMES.length)];
  return `${first} ${second}`;
}

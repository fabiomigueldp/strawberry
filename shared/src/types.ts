// ============================================
// Movie & Library Types
// ============================================

export type MovieStatus = 'downloading' | 'processing' | 'ready' | 'failed' | 'needs_selection';

export interface MovieManifest {
  movieKey: string;
  title: string;
  year: number | null;
  tmdbId: number | null;
  imdbId: string | null;
  overview: string | null;
  status: MovieStatus;
  
  // Technical info
  duration: number | null; // seconds
  resolution: string | null; // e.g., "1920x1080"
  videoCodec: string | null;
  audioCodec: string | null;
  audioTracks: AudioTrack[];
  
  // Paths (relative to movie folder)
  posterPath: string | null;
  backdropPath: string | null;
  hlsPlaylistPath: string | null;
  
  // Subtitles
  subtitles: SubtitleTrack[];
  
  // Timestamps
  addedAt: string; // ISO date
  processedAt: string | null;
  lastError: string | null;
}

export interface AudioTrack {
  index: number;
  language: string | null;
  codec: string;
  channels: number;
}

export interface SubtitleTrack {
  language: string; // BCP-47: pt-BR, pt, pt-PT, en
  label: string; // Display name
  path: string; // Relative path to VTT file
  source: 'local' | 'embedded' | 'fetched';
  synced: boolean;
}

export interface LibraryIndex {
  version: number;
  movies: Record<string, MovieIndexEntry>;
  updatedAt: string;
}

export interface MovieIndexEntry {
  movieKey: string;
  title: string;
  year: number | null;
  status: MovieStatus;
  posterPath: string | null;
  addedAt: string;
}

// ============================================
// Job Types
// ============================================

export type JobState =
  | 'RECEIVED'
  | 'DOWNLOADING'
  | 'DOWNLOADED'
  | 'SELECT_MAIN_VIDEO'
  | 'PROBE'
  | 'IDENTIFY'
  | 'ARTWORK'
  | 'SUBS_SCAN_LOCAL'
  | 'SUBS_FETCH_PT'
  | 'SUBS_NORMALIZE'
  | 'SUBS_SYNC'
  | 'HLS_PACKAGE_FAST'
  | 'FINALIZE'
  | 'READY'
  | 'FAILED'
  | 'NEEDS_USER_SELECTION';

export type JobInputType = 'magnet' | 'torrent' | 'upload';

export interface Job {
  id: string;
  inputType: JobInputType;
  inputValue: string; // magnet link, torrent path, or upload path
  originalFilename: string | null;
  
  state: JobState;
  progress: number; // 0-100
  currentStep: string | null;
  
  movieKey: string | null;
  titleGuess: string | null;
  yearGuess: number | null;
  
  // For multi-file selection
  videoCandidates: VideoCandidate[] | null;
  selectedVideoIndex: number | null;
  
  // Tracking
  attempts: number;
  lastError: string | null;
  errors: JobError[];
  
  createdAt: string;
  updatedAt: string;
  downloadedAt: string | null;
  completedAt: string | null;
}

export interface VideoCandidate {
  index: number;
  filename: string;
  path: string;
  size: number;
  duration: number | null;
}

export interface JobError {
  state: JobState;
  message: string;
  timestamp: string;
}

// ============================================
// Party Types
// ============================================

export type PartyRoute = 'catalog' | 'movie' | 'player';

export interface PartyContext {
  route: PartyRoute;
  movieId: string | null;
  revision: number;
}

export type PlaybackStatus = 'playing' | 'paused' | 'buffering' | 'waiting' | 'idle';

export interface PlaybackState {
  status: PlaybackStatus;
  movieId: string | null;
  positionBaseMs: number;
  serverTimeBaseMs: number;
  revision: number;
}

export interface Participant {
  id: string;
  nick: string;
  isMaster: boolean;
  isOnline: boolean;
  joinedAt: string;
  lastSeenAt: string;
  disconnectedAt?: string; // ISO timestamp when participant went offline (for grace period)
}

export interface Party {
  id: string;
  inviteToken: string;
  createdAt: string;
  masterId: string;
  participants: Participant[];
  context: PartyContext;
  playback: PlaybackState;
}

export interface PartySnapshot {
  party: Party;
  serverNowMs: number;
}

// ============================================
// Socket.IO Event Types
// ============================================

// Client -> Server
export interface ClientToServerEvents {
  'party.create': (callback: (response: { partyId: string; inviteUrl: string }) => void) => void;
  'party.join': (data: { partyId: string; inviteToken: string; nick: string; participantSecret: string; clientInstanceId: string }) => void;
  'party.setNick': (data: { nick: string }) => void;
  'party.leave': () => void;
  'party.setContext': (data: { route: PartyRoute; movieId?: string }) => void;
  'party.cmd': (data: PartyCommand) => void;
  'party.transferMaster': (data: { toParticipantId: string }) => void;
  'party.masterReport': (data: { localPosMs: number; status: PlaybackStatus; buffering: boolean }) => void;
}

export type PartyCommandType = 'play' | 'pause' | 'seek' | 'setMovie';

export interface PartyCommand {
  type: PartyCommandType;
  movieId?: string;
  targetPositionMs?: number;
  clientCmdId: string;
}

// Server -> Client
export interface ServerToClientEvents {
  'party.snapshot': (data: PartySnapshot) => void;
  'party.context': (data: { context: PartyContext }) => void;
  'party.playback': (data: { playback: PlaybackState; serverNowMs: number }) => void;
  'party.participants': (data: { list: Participant[] }) => void;
  'party.masterChanged': (data: { newMasterId: string; reason: string }) => void;
  'party.error': (data: { message: string }) => void;
  
  // Job updates
  'job.created': (data: { job: Job }) => void;
  'job.progress': (data: { jobId: string; progress: number; step: string }) => void;
  'job.stateChanged': (data: { jobId: string; state: JobState }) => void;
  'job.failed': (data: { jobId: string; error: string }) => void;
  'job.completed': (data: { jobId: string; movieKey: string }) => void;
  
  // Library updates
  'library.updated': (data: { entry: MovieIndexEntry }) => void;
}

// ============================================
// API Response Types
// ============================================

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface CreateJobRequest {
  type: JobInputType;
  value: string; // magnet link or base64 torrent or upload identifier
  filename?: string;
}

export interface SelectVideoRequest {
  jobId: string;
  videoIndex: number;
}

// ============================================
// Probe Types (ffprobe output)
// ============================================

export interface ProbeData {
  format: ProbeFormat;
  streams: ProbeStream[];
}

export interface ProbeFormat {
  filename: string;
  duration: string;
  size: string;
  bit_rate: string;
  format_name: string;
  format_long_name: string;
}

export interface ProbeStream {
  index: number;
  codec_type: 'video' | 'audio' | 'subtitle';
  codec_name: string;
  codec_long_name: string;
  width?: number;
  height?: number;
  channels?: number;
  channel_layout?: string;
  sample_rate?: string;
  tags?: {
    language?: string;
    title?: string;
  };
}

// ============================================
// Download Metadata
// ============================================

export interface DownloadInfo {
  origin: 'magnet' | 'torrent' | 'upload';
  magnetLink?: string;
  torrentName?: string;
  originalFilename: string;
  downloadedAt: string;
  fileSize: number;
  checksum?: string;
}

// ============================================
// Subtitle Sources
// ============================================

export interface SubtitleSource {
  language: string;
  provider: string;
  providerId: string;
  score: number;
  matchedBy: ('hash' | 'imdb' | 'tmdb' | 'title')[];
  downloadedAt: string;
  syncStatus: 'none' | 'synced' | 'failed';
}

export interface SubtitleSources {
  sources: SubtitleSource[];
}

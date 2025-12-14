# Torbware Theater 🎬

A premium, minimal, monochrome personal streaming and watch party application.

![License](https://img.shields.io/badge/license-MIT-blue.svg)
![Node](https://img.shields.io/badge/node-%3E%3D20-green.svg)
![Python](https://img.shields.io/badge/python-%3E%3D3.10-blue.svg)

## Overview

Torbware Theater is a self-hosted streaming solution that allows you to:

- **Manage your personal media library** with automatic metadata fetching from TMDb
- **Process videos** into HLS format for adaptive streaming
- **Watch together** with friends using synchronized watch parties
- **Manage subtitles** with automatic fetching from OpenSubtitles

## Features

### Media Library
- Automatic video processing with FFmpeg
- HLS adaptive bitrate streaming
- TMDb integration for movie metadata and artwork
- Support for multiple subtitle tracks

### Watch Parties
- Real-time synchronized playback
- Master-controlled playback (play, pause, seek)
- Automatic master failover if host disconnects
- Invite links for easy sharing

### Subtitle Management
- Local subtitle file scanning (.srt, .vtt, .ass)
- OpenSubtitles.com API integration
- Automatic subtitle synchronization with ffsubsync
- Brazilian Portuguese (pob) support

## Architecture

```
theater/
├── shared/          # Shared TypeScript types and configuration
├── backend/         # Fastify API server + Socket.IO
├── worker/          # Python media processing worker
└── frontend/        # Next.js 14 web application
```

### Tech Stack

| Component | Technology |
|-----------|------------|
| Frontend | Next.js 14, React 18, Tailwind CSS, Zustand |
| Backend | Fastify, Socket.IO, TypeScript |
| Worker | Python 3.10+, aiohttp, FFmpeg |
| Streaming | HLS with hls.js |
| Database | JSON files (no database required) |

## Prerequisites

- **Node.js** >= 20.x
- **Python** >= 3.10
- **FFmpeg** >= 5.0 (with libx264, libx265, aac)
- **ffprobe** (included with FFmpeg)
- **ffsubsync** (for subtitle synchronization)

### API Keys (Optional but Recommended)

- **TMDb API Key**: For movie metadata and artwork
- **OpenSubtitles API Key**: For automatic subtitle fetching

## Installation

### 1. Clone and Install Dependencies

```bash
git clone https://github.com/yourusername/theater.git
cd theater
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your configuration:

```env
# Server Configuration
PORT=3001
HOST=0.0.0.0

# Library Path (where processed media is stored)
LIBRARY_PATH=./library

# Temporary storage for uploads
TEMP_PATH=./temp

# API Keys
TMDB_API_KEY=your_tmdb_api_key
OPENSUBTITLES_API_KEY=your_opensubtitles_api_key
OPENSUBTITLES_USER_AGENT=TorbwareTheater v1.0

# Frontend URL (for CORS)
FRONTEND_URL=http://localhost:3000
```

### 3. Install Python Worker Dependencies

```bash
cd worker
pip install -r requirements.txt
# Or with Poetry:
poetry install
```

### 4. Build Shared Package

```bash
cd shared
npm run build
```

## Running the Application

### Development Mode

Start all services in development mode:

```bash
# Terminal 1: Backend
cd backend
npm run dev

# Terminal 2: Worker
cd worker
python -m torbware_worker

# Terminal 3: Frontend
cd frontend
npm run dev
```

### Production Mode

```bash
# Build all packages
npm run build

# Start backend
cd backend
npm start

# Start worker (in separate process)
cd worker
python -m torbware_worker

# Start frontend (or use Next.js standalone)
cd frontend
npm start
```

## Usage

### Adding Media

1. Navigate to the home page (http://localhost:3000)
2. Click the **"Add Media"** button in the top bar
3. Drag and drop a video file or click to browse
4. The file will be uploaded and processed automatically
5. Once processing completes, the movie will appear in your library

### Watch Parties

1. Navigate to a movie and click **"Watch"**
2. Click **"Create Party"** in the player
3. Share the invite link with friends
4. As the host (master), you control playback for everyone
5. Use the party controls to play, pause, or seek

### Keyboard Shortcuts (Player)

| Key | Action |
|-----|--------|
| Space | Play/Pause |
| ← | Seek -10s |
| → | Seek +10s |
| F | Toggle fullscreen |
| M | Toggle mute |
| ↑ | Volume up |
| ↓ | Volume down |

## Processing Pipeline

When you upload a video, it goes through these stages:

1. **RECEIVED** → File uploaded
2. **DOWNLOADING** → (For URL imports)
3. **DOWNLOADED** → File ready
4. **PROBE** → FFprobe analysis
5. **IDENTIFY** → TMDb matching via guessit
6. **ARTWORK** → Poster/backdrop download
7. **SUBS_SCAN_LOCAL** → Local subtitle scan
8. **SUBS_FETCH_PT** → OpenSubtitles fetch
9. **SUBS_NORMALIZE** → Convert to VTT
10. **SUBS_SYNC** → ffsubsync alignment
11. **HLS_PACKAGE_FAST** → FFmpeg HLS encoding
12. **FINALIZE** → Write manifest.json
13. **READY** → Available in library

## Library Structure

```
library/
├── movie-title-2024/
│   ├── manifest.json      # Movie metadata
│   ├── master.m3u8        # HLS master playlist
│   ├── 720p/
│   │   ├── playlist.m3u8
│   │   └── segment_*.ts
│   ├── 1080p/
│   │   ├── playlist.m3u8
│   │   └── segment_*.ts
│   ├── subs/
│   │   ├── en.vtt
│   │   └── pt-BR.vtt
│   └── artwork/
│       ├── poster.jpg
│       └── backdrop.jpg
```

## API Endpoints

### Library

- `GET /api/library` - List all movies
- `GET /api/library/:movieKey` - Get movie details
- `GET /api/library/:movieKey/manifest` - Get manifest.json
- `DELETE /api/library/:movieKey` - Delete movie

### Jobs

- `GET /api/jobs` - List all jobs
- `GET /api/jobs/:jobId` - Get job status
- `POST /api/jobs/:jobId/retry` - Retry failed job
- `DELETE /api/jobs/:jobId` - Cancel job

### Upload

- `POST /api/upload` - Upload video file

### Static Files

- `GET /media/:movieKey/*` - HLS segments and playlists
- `GET /media/:movieKey/artwork/*` - Poster and backdrop images

## Socket.IO Events

### Client → Server

| Event | Description |
|-------|-------------|
| `party.create` | Create a new watch party |
| `party.join` | Join existing party |
| `party.leave` | Leave current party |
| `party.setContext` | Set party navigation context |
| `party.cmd` | Send playback command |
| `party.masterReport` | Master reports playback position |
| `party.transferMaster` | Transfer master role |

### Server → Client

| Event | Description |
|-------|-------------|
| `party.snapshot` | Full party state |
| `party.contextUpdate` | Navigation context changed |
| `party.playbackUpdate` | Playback state changed |
| `party.participantsUpdate` | Participants list changed |
| `party.masterChanged` | Master role transferred |
| `party.error` | Error occurred |
| `job.progress` | Job progress update |
| `job.stateChanged` | Job state changed |
| `job.completed` | Job completed |
| `job.failed` | Job failed |
| `movie.updated` | Movie metadata updated |

## Configuration Options

See [shared/src/config.ts](shared/src/config.ts) for all configuration options.

### Key Settings

```typescript
{
  // Server
  port: 3001,
  host: '0.0.0.0',
  
  // Paths
  libraryPath: './library',
  tempPath: './temp',
  
  // Processing
  hlsSegmentDuration: 4,
  hlsProfiles: ['720p', '1080p'],
  
  // Party
  partyTimeout: 3600000,        // 1 hour
  masterGracePeriod: 30000,     // 30 seconds
  
  // Subtitles
  subtitleLanguages: ['en', 'pt-BR'],
}
```

## Design Philosophy

Torbware Theater follows a **premium, minimal, monochrome** design aesthetic:

- Strictly black, white, and grayscale colors
- No vibrant colors or gradients
- Clean typography with Inter font
- Subtle animations and transitions
- Dark theme optimized for viewing

## Legal Disclaimer

This software is designed for personal use with legally obtained media. Users are responsible for ensuring they have the right to process and stream any content. The developers do not condone or support piracy.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## License

MIT License - see [LICENSE](LICENSE) for details.

## Acknowledgments

- [TMDb](https://www.themoviedb.org/) for movie metadata
- [OpenSubtitles](https://www.opensubtitles.com/) for subtitle data
- [hls.js](https://github.com/video-dev/hls.js/) for HLS playback
- [FFmpeg](https://ffmpeg.org/) for video processing

# Torbware Theater - Multi-stage Docker Build
# Supports AMD64 and ARM64 architectures

# ============================================
# Stage 1: Node.js Builder for Backend & Frontend
# ============================================
FROM node:20-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache python3 make g++

# Copy package files first for better caching
COPY package.json pnpm-lock.yaml* package-lock.json* ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY shared/ ./shared/

# Install dependencies
RUN npm install -g pnpm && pnpm install --frozen-lockfile 2>/dev/null || npm install

# Copy source code
COPY backend/ ./backend/
COPY frontend/ ./frontend/
COPY tsconfig*.json ./

# Build backend
WORKDIR /app/backend
RUN npm run build 2>/dev/null || npx tsc

# Build frontend
WORKDIR /app/frontend
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# ============================================
# Stage 2: Python Worker
# ============================================
FROM python:3.11-slim AS worker-builder

WORKDIR /worker

# Install build dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

# Copy worker requirements
COPY worker/requirements.txt ./

# Create virtual environment and install dependencies
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

# ============================================
# Stage 3: Final Runtime Image
# ============================================
FROM node:20-slim AS runtime

# Labels
LABEL org.opencontainers.image.title="Torbware Theater"
LABEL org.opencontainers.image.description="Personal streaming and watch party application"
LABEL org.opencontainers.image.source="https://github.com/torbware/theater"

# Install runtime dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    # FFmpeg for video transcoding
    ffmpeg \
    # Python runtime
    python3 \
    python3-venv \
    # aria2 for torrent downloads (fallback)
    aria2 \
    # Process manager
    supervisor \
    # Utilities
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Create app user
RUN useradd --create-home --shell /bin/bash torbware

WORKDIR /app

# Copy Python virtual environment
COPY --from=worker-builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# Copy built artifacts from builder
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/backend/package.json ./backend/
COPY --from=builder /app/backend/node_modules ./backend/node_modules
COPY --from=builder /app/frontend/.next ./frontend/.next
COPY --from=builder /app/frontend/public ./frontend/public
COPY --from=builder /app/frontend/package.json ./frontend/
COPY --from=builder /app/frontend/node_modules ./frontend/node_modules
COPY --from=builder /app/shared ./shared

# Copy worker source
COPY worker/ ./worker/

# Copy configuration files
COPY docker/supervisord.conf /etc/supervisor/conf.d/supervisord.conf

# Create data directories
RUN mkdir -p /app/data/library /app/data/jobs /app/data/temp /app/data/downloads \
    && chown -R torbware:torbware /app

# Environment variables
ENV NODE_ENV=production
ENV BACKEND_PORT=3001
ENV FRONTEND_PORT=3000
ENV DATA_DIR=/app/data
ENV LIBRARY_DIR=/app/data/library
ENV JOBS_DIR=/app/data/jobs
ENV TEMP_DIR=/app/data/temp
ENV DOWNLOAD_DIR=/app/data/downloads
ENV PYTHONUNBUFFERED=1

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD curl -f http://localhost:3001/health || exit 1

# Expose ports
EXPOSE 3000 3001

# Switch to non-root user
USER torbware

# Start with supervisor
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisor/conf.d/supervisord.conf"]

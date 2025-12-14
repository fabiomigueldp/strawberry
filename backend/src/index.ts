import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { Server } from 'socket.io';
import * as path from 'path';
import * as fs from 'fs';

import { getConfig } from './config';
import { initializeStorage } from './services/storage';
import { LibraryService } from './services/library';
import { JobService } from './services/jobs';
import { PartyService } from './services/party';
import { setupSocketHandlers } from './socket';
import { libraryRoutes } from './routes/library';
import { jobRoutes } from './routes/jobs';
import { uploadRoutes } from './routes/upload';

const config = getConfig();

async function main() {
  // Initialize storage directories
  await initializeStorage();

  // Create Fastify instance
  const fastify = Fastify({
    logger: process.env.NODE_ENV === 'production' ? true : {
      level: 'info',
      transport: {
        target: 'pino-pretty',
        options: {
          translateTime: 'HH:MM:ss Z',
          ignore: 'pid,hostname',
        },
      },
    },
  });

  // Register plugins
  await fastify.register(cors, {
    origin: config.server.frontendUrl,
    credentials: true,
  });

  await fastify.register(multipart, {
    limits: {
      fileSize: 50 * 1024 * 1024 * 1024, // 50GB max for video uploads
    },
  });

  // Static file serving for media
  const libraryPath = path.resolve(config.storage.libraryDir);
  if (fs.existsSync(libraryPath)) {
    await fastify.register(fastifyStatic, {
      root: libraryPath,
      prefix: '/media/',
      decorateReply: false,
    });
  }

  // Initialize services
  const libraryService = new LibraryService();
  const jobService = new JobService(libraryService);
  const partyService = new PartyService();

  // Load data on startup
  await libraryService.initialize();
  await jobService.initialize();

  // Decorate fastify with services
  fastify.decorate('libraryService', libraryService);
  fastify.decorate('jobService', jobService);
  fastify.decorate('partyService', partyService);

  // Register routes
  await fastify.register(libraryRoutes, { prefix: '/api/library' });
  await fastify.register(jobRoutes, { prefix: '/api/jobs' });
  await fastify.register(uploadRoutes, { prefix: '/api/upload' });

  // Health check
  fastify.get('/api/health', async () => {
    return { status: 'ok', timestamp: new Date().toISOString() };
  });

  // Start server
  const address = await fastify.listen({
    port: config.server.port,
    host: '0.0.0.0',
  });

  // Setup Socket.IO
  const io = new Server(fastify.server, {
    cors: {
      origin: config.server.frontendUrl,
      credentials: true,
    },
  });

  // Setup socket handlers
  setupSocketHandlers(io, partyService, jobService, libraryService);

  // Make io available to services
  jobService.setSocketIO(io);
  libraryService.setSocketIO(io);
  partyService.setSocketIO(io);

  console.log(`Torbware Theater backend running at ${address}`);
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

// Type augmentation for Fastify
declare module 'fastify' {
  interface FastifyInstance {
    libraryService: LibraryService;
    jobService: JobService;
    partyService: PartyService;
  }
}

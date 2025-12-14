import { FastifyPluginAsync } from 'fastify';
import * as fs from 'fs/promises';
import * as path from 'path';
import { nanoid } from 'nanoid';
import { getConfig } from '../config';

const config = getConfig();

export const uploadRoutes: FastifyPluginAsync = async (fastify) => {
  // Upload video file
  fastify.post('/video', async (request, reply) => {
    const data = await request.file();
    
    if (!data) {
      return reply.status(400).send({ 
        success: false, 
        error: 'No file uploaded' 
      });
    }
    
    const uploadId = nanoid(12);
    const ext = path.extname(data.filename) || '.mp4';
    const uploadPath = path.join(config.storage.tempDir, `${uploadId}${ext}`);
    
    // Ensure temp directory exists
    await fs.mkdir(config.storage.tempDir, { recursive: true });
    
    // Stream file to disk
    const writeStream = await fs.open(uploadPath, 'w');
    try {
      for await (const chunk of data.file) {
        await writeStream.write(chunk);
      }
    } finally {
      await writeStream.close();
    }
    
    // Create job for the uploaded file
    const job = await fastify.jobService.createJob('upload', uploadPath, data.filename);
    
    return { 
      success: true, 
      data: { 
        uploadId, 
        jobId: job.id,
        filename: data.filename 
      } 
    };
  });

  // Upload torrent file
  fastify.post('/torrent', async (request, reply) => {
    const data = await request.file();
    
    if (!data) {
      return reply.status(400).send({ 
        success: false, 
        error: 'No file uploaded' 
      });
    }
    
    if (!data.filename.endsWith('.torrent')) {
      return reply.status(400).send({ 
        success: false, 
        error: 'File must be a .torrent file' 
      });
    }
    
    const uploadId = nanoid(12);
    const torrentPath = path.join(config.storage.tempDir, `${uploadId}.torrent`);
    
    // Ensure temp directory exists
    await fs.mkdir(config.storage.tempDir, { recursive: true });
    
    // Stream file to disk
    const writeStream = await fs.open(torrentPath, 'w');
    try {
      for await (const chunk of data.file) {
        await writeStream.write(chunk);
      }
    } finally {
      await writeStream.close();
    }
    
    // Create job for the torrent
    const job = await fastify.jobService.createJob('torrent', torrentPath, data.filename);
    
    return { 
      success: true, 
      data: { 
        uploadId, 
        jobId: job.id,
        filename: data.filename 
      } 
    };
  });

  // Get upload status
  fastify.get('/status/:uploadId', async (request, reply) => {
    const { uploadId } = request.params as { uploadId: string };
    
    // Check if file exists in temp
    const files = await fs.readdir(config.storage.tempDir);
    const match = files.find(f => f.startsWith(uploadId));
    
    if (!match) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Upload not found' 
      });
    }
    
    const filePath = path.join(config.storage.tempDir, match);
    const stats = await fs.stat(filePath);
    
    return { 
      success: true, 
      data: { 
        uploadId, 
        filename: match,
        size: stats.size,
        uploadedAt: stats.mtime.toISOString()
      } 
    };
  });
};

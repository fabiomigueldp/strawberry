import { FastifyPluginAsync } from 'fastify';
import { CreateJobRequest, SelectVideoRequest } from '@torbware/shared';

export const jobRoutes: FastifyPluginAsync = async (fastify) => {
  // Get all jobs
  fastify.get('/', async (request, reply) => {
    const jobs = fastify.jobService.getAllJobs();
    return { success: true, data: jobs };
  });

  // Get active jobs
  fastify.get('/active', async (request, reply) => {
    const jobs = fastify.jobService.getActiveJobs();
    return { success: true, data: jobs };
  });

  // Atomic job checkout for workers (prevents race conditions)
  fastify.post('/checkout', async (request, reply) => {
    const job = await fastify.jobService.checkoutJob();
    
    if (!job) {
      return reply.status(204).send();
    }
    
    return { success: true, data: job };
  });

  // Get job by ID
  fastify.get('/:jobId', async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const job = fastify.jobService.getJob(jobId);
    
    if (!job) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Job not found' 
      });
    }
    
    return { success: true, data: job };
  });

  // Create job (magnet or torrent)
  fastify.post('/', async (request, reply) => {
    const body = request.body as CreateJobRequest;
    
    if (!body.type || !body.value) {
      return reply.status(400).send({ 
        success: false, 
        error: 'Missing type or value' 
      });
    }
    
    if (!['magnet', 'torrent', 'upload'].includes(body.type)) {
      return reply.status(400).send({ 
        success: false, 
        error: 'Invalid job type' 
      });
    }
    
    const job = await fastify.jobService.createJob(body.type, body.value, body.filename);
    return { success: true, data: job };
  });

  // Select video for multi-file torrents
  fastify.post('/:jobId/select-video', async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const body = request.body as SelectVideoRequest;
    
    const job = fastify.jobService.getJob(jobId);
    if (!job) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Job not found' 
      });
    }
    
    if (job.state !== 'NEEDS_USER_SELECTION') {
      return reply.status(400).send({ 
        success: false, 
        error: 'Job does not need video selection' 
      });
    }
    
    if (!job.videoCandidates || body.videoIndex >= job.videoCandidates.length) {
      return reply.status(400).send({ 
        success: false, 
        error: 'Invalid video index' 
      });
    }
    
    await fastify.jobService.selectVideo(jobId, body.videoIndex);
    return { success: true };
  });

  // Reprocess job (use existing source)
  fastify.post('/:jobId/reprocess', async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    
    const job = fastify.jobService.getJob(jobId);
    if (!job) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Job not found' 
      });
    }
    
    if (job.state !== 'FAILED' && job.state !== 'READY') {
      return reply.status(400).send({ 
        success: false, 
        error: 'Can only reprocess completed or failed jobs' 
      });
    }
    
    const updatedJob = await fastify.jobService.reprocessJob(jobId);
    if (!updatedJob) {
      return reply.status(400).send({ 
        success: false, 
        error: 'Cannot reprocess job without movie key' 
      });
    }
    
    return { success: true, data: updatedJob };
  });

  // Cancel/delete job
  fastify.delete('/:jobId', async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    
    const job = fastify.jobService.getJob(jobId);
    if (!job) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Job not found' 
      });
    }
    
    await fastify.jobService.deleteJob(jobId);
    return { success: true };
  });

  // Update job from worker
  fastify.patch('/:jobId', async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    const updates = request.body as Record<string, any>;
    
    const job = fastify.jobService.getJob(jobId);
    if (!job) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Job not found' 
      });
    }
    
    // Update job fields
    Object.assign(job, updates);
    job.updatedAt = new Date().toISOString();
    
    // Save and notify
    await fastify.jobService.updateFromWorker(jobId, updates);
    
    return { success: true, data: job };
  });

  // Reload job from disk (worker updated file directly)
  fastify.post('/:jobId/reload', async (request, reply) => {
    const { jobId } = request.params as { jobId: string };
    
    const job = await fastify.jobService.reloadJob(jobId);
    if (!job) {
      return reply.status(404).send({ 
        success: false, 
        error: 'Job not found' 
      });
    }
    
    return { success: true, data: job };
  });
};

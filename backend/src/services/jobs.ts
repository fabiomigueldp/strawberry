import * as path from 'path';
import * as fs from 'fs/promises';
import { Server } from 'socket.io';
import { nanoid } from 'nanoid';
import {
  Job,
  JobState,
  JobInputType,
  MovieIndexEntry,
} from '@torbware/shared';
import { getConfig } from '../config';
import {
  writeJsonAtomic,
  readJsonSafe,
  listFiles,
  fileExists,
} from './storage';
import { LibraryService } from './library';

const config = getConfig();

// Track which jobs are currently being processed by workers
const processingJobs = new Set<string>();

// Helper to normalize paths to relative with forward slashes
function normalizePath(inputPath: string, baseDir: string): string {
  // Convert backslashes to forward slashes
  let normalized = inputPath.replace(/\\/g, '/');
  
  // If it's an absolute path, make it relative to baseDir
  const baseDirNormalized = baseDir.replace(/\\/g, '/');
  if (normalized.startsWith(baseDirNormalized)) {
    normalized = normalized.slice(baseDirNormalized.length);
    // Remove leading slash if present
    if (normalized.startsWith('/')) {
      normalized = normalized.slice(1);
    }
  }
  
  // Ensure no leading slash for relative paths
  if (normalized.startsWith('/')) {
    normalized = normalized.slice(1);
  }
  
  return normalized;
}

export class JobService {
  private jobs: Map<string, Job> = new Map();
  private io: Server | null = null;
  private libraryService: LibraryService;

  constructor(libraryService: LibraryService) {
    this.libraryService = libraryService;
  }

  setSocketIO(io: Server): void {
    this.io = io;
  }

  async initialize(): Promise<void> {
    // Load all job files
    const jobFiles = await listFiles(config.storage.jobsDir);

    for (const file of jobFiles) {
      if (file.endsWith('.json') && !file.endsWith('.tmp') && !file.endsWith('.bak')) {
        const jobPath = path.join(config.storage.jobsDir, file);
        const job = await readJsonSafe<Job | null>(jobPath, null);

        if (job) {
          this.jobs.set(job.id, job);

          // Reconcile in-progress states (mark as needing retry)
          if (this.isInProgressState(job.state)) {
            job.lastError = 'Job was interrupted by server restart';
            job.state = this.getRecoveryState(job.state);
            await this.saveJob(job);
          }
        }
      }
    }

    console.log(`Loaded ${this.jobs.size} jobs`);
  }

  private isInProgressState(state: JobState): boolean {
    return ![
      'RECEIVED',
      'DOWNLOADED',
      'READY',
      'FAILED',
      'NEEDS_USER_SELECTION',
    ].includes(state);
  }

  private getRecoveryState(state: JobState): JobState {
    // If downloading, keep as downloading
    if (state === 'DOWNLOADING') return 'DOWNLOADING';
    // If past download, can resume from DOWNLOADED
    return 'DOWNLOADED';
  }

  private getJobPath(jobId: string): string {
    return path.join(config.storage.jobsDir, `${jobId}.json`);
  }

  async saveJob(job: Job): Promise<void> {
    job.updatedAt = new Date().toISOString();
    await writeJsonAtomic(this.getJobPath(job.id), job);
  }

  async createJob(inputType: JobInputType, inputValue: string, originalFilename?: string): Promise<Job> {
    const id = nanoid(12);
    const now = new Date().toISOString();

    // Normalize path to be relative with forward slashes for cross-platform compatibility
    let normalizedInputValue = inputValue;
    if (inputType === 'torrent' || inputType === 'upload') {
      normalizedInputValue = normalizePath(inputValue, config.storage.dataDir);
    }

    const job: Job = {
      id,
      inputType,
      inputValue: normalizedInputValue,
      originalFilename: originalFilename || null,

      state: 'RECEIVED',
      progress: 0,
      currentStep: 'Waiting to start',

      movieKey: null,
      titleGuess: null,
      yearGuess: null,

      videoCandidates: null,
      selectedVideoIndex: null,

      attempts: 0,
      lastError: null,
      errors: [],

      createdAt: now,
      updatedAt: now,
      downloadedAt: null,
      completedAt: null,
    };

    this.jobs.set(id, job);
    await this.saveJob(job);

    // Notify clients
    this.emitJobCreated(job);

    return job;
  }

  getJob(jobId: string): Job | null {
    return this.jobs.get(jobId) || null;
  }

  getAllJobs(): Job[] {
    return Array.from(this.jobs.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  getActiveJobs(): Job[] {
    return this.getAllJobs().filter(
      (job) => job.state !== 'READY' && job.state !== 'FAILED'
    );
  }

  /**
   * Atomically checkout a job for processing.
   * Prevents race conditions when multiple workers poll simultaneously.
   * Returns null if no jobs available.
   */
  async checkoutJob(): Promise<Job | null> {
    const processableStates: JobState[] = [
      'RECEIVED', 'DOWNLOADED', 'PROBE', 'IDENTIFY',
      'ARTWORK', 'SUBS_SCAN_LOCAL', 'SUBS_FETCH_PT',
      'SUBS_NORMALIZE', 'SUBS_SYNC', 'HLS_PACKAGE_FAST',
      'FINALIZE'
    ];

    // Find first available job not already being processed
    const allJobs = this.getAllJobs();
    for (const job of allJobs) {
      if (processableStates.includes(job.state) && !processingJobs.has(job.id)) {
        // Atomically mark as processing
        processingJobs.add(job.id);
        
        // Update job to indicate it's being processed
        job.currentStep = 'Processing started by worker';
        await this.saveJob(job);
        
        console.log(`Job ${job.id} checked out for processing`);
        return job;
      }
    }

    return null;
  }

  /**
   * Release a job from processing (called when job completes or fails)
   */
  releaseJob(jobId: string): void {
    processingJobs.delete(jobId);
  }

  async updateJobState(jobId: string, state: JobState, step?: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.state = state;
    if (step) job.currentStep = step;

    if (state === 'DOWNLOADED') {
      job.downloadedAt = new Date().toISOString();
    }

    if (state === 'READY' || state === 'FAILED') {
      job.completedAt = new Date().toISOString();
    }

    await this.saveJob(job);

    // Notify clients
    this.emitJobStateChanged(job);
  }

  async updateJobProgress(jobId: string, progress: number, step: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.progress = progress;
    job.currentStep = step;
    await this.saveJob(job);

    // Notify clients
    this.emitJobProgress(job);
  }

  async setJobError(jobId: string, error: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.lastError = error;
    job.errors.push({
      state: job.state,
      message: error,
      timestamp: new Date().toISOString(),
    });

    await this.saveJob(job);
  }

  async failJob(jobId: string, error: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.state = 'FAILED';
    job.lastError = error;
    job.errors.push({
      state: job.state,
      message: error,
      timestamp: new Date().toISOString(),
    });
    job.completedAt = new Date().toISOString();

    await this.saveJob(job);

    // Update library status if movie exists
    if (job.movieKey) {
      await this.libraryService.updateMovieStatus(job.movieKey, 'failed');
    }

    // Notify clients
    this.emitJobFailed(job);
  }

  async completeJob(jobId: string, movieKey: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.state = 'READY';
    job.movieKey = movieKey;
    job.progress = 100;
    job.completedAt = new Date().toISOString();

    await this.saveJob(job);

    // Notify clients
    this.emitJobCompleted(job);
  }

  async setVideoCandidates(jobId: string, candidates: Job['videoCandidates']): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.videoCandidates = candidates;
    job.state = 'NEEDS_USER_SELECTION';
    await this.saveJob(job);

    this.emitJobStateChanged(job);
  }

  async selectVideo(jobId: string, videoIndex: number): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.selectedVideoIndex = videoIndex;
    job.state = 'PROBE';
    await this.saveJob(job);

    this.emitJobStateChanged(job);
  }

  async setMovieKey(jobId: string, movieKey: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.movieKey = movieKey;
    await this.saveJob(job);
  }

  async setTitleGuess(jobId: string, title: string, year: number | null): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.titleGuess = title;
    job.yearGuess = year;
    await this.saveJob(job);
  }

  // Socket emission methods
  private emitJobCreated(job: Job): void {
    if (this.io) {
      this.io.emit('job.created', { job });
    }
  }

  private emitJobStateChanged(job: Job): void {
    if (this.io) {
      this.io.emit('job.stateChanged', { jobId: job.id, state: job.state });
    }
  }

  private emitJobProgress(job: Job): void {
    if (this.io) {
      this.io.emit('job.progress', {
        jobId: job.id,
        progress: job.progress,
        step: job.currentStep,
      });
    }
  }

  private emitJobFailed(job: Job): void {
    if (this.io) {
      this.io.emit('job.failed', { jobId: job.id, error: job.lastError });
    }
  }

  private emitJobCompleted(job: Job): void {
    if (this.io) {
      this.io.emit('job.completed', { jobId: job.id, movieKey: job.movieKey });
    }
  }

  // Reprocessing support
  async reprocessJob(jobId: string): Promise<Job | null> {
    const job = this.jobs.get(jobId);
    if (!job || !job.movieKey) return null;

    // Reset job state to DOWNLOADED (skip download phase)
    job.state = 'DOWNLOADED';
    job.progress = 0;
    job.currentStep = 'Reprocessing';
    job.lastError = null;
    job.attempts += 1;
    job.completedAt = null;

    await this.saveJob(job);

    // Update library status
    await this.libraryService.updateMovieStatus(job.movieKey, 'processing');

    this.emitJobStateChanged(job);

    return job;
  }

  async deleteJob(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    // Remove job file
    const jobPath = this.getJobPath(jobId);
    try {
      await fs.unlink(jobPath);
    } catch {
      // Ignore
    }

    // Remove from memory
    this.jobs.delete(jobId);
  }

  // Update job from worker (via HTTP)
  async updateFromWorker(jobId: string, updates: Record<string, any>): Promise<Job | null> {
    const job = this.jobs.get(jobId);
    if (!job) return null;

    // Update job fields
    const oldState = job.state;
    Object.assign(job, updates);
    job.updatedAt = new Date().toISOString();

    // Save to disk
    await this.saveJob(job);

    // Notify clients based on what changed
    if (updates.state && updates.state !== oldState) {
      this.emitJobStateChanged(job);
      
      // If state is READY or FAILED, release the job from processing lock
      if (job.state === 'READY' || job.state === 'FAILED') {
        this.releaseJob(jobId);
      }
      
      // If state is READY, update library and cleanup temp files
      if (job.state === 'READY' && job.movieKey) {
        await this.libraryService.updateMovieStatus(job.movieKey, 'ready');
        // Cleanup temp files
        await this.cleanupTempFiles(job);
      }
      
      // If state is FAILED, emit failure event
      if (job.state === 'FAILED') {
        this.emitJobFailed(job);
      }
    } else if (updates.progress !== undefined) {
      this.emitJobProgress(job);
    }

    return job;
  }

  /**
   * Cleanup temporary download files after job completion
   */
  private async cleanupTempFiles(job: Job): Promise<void> {
    try {
      // If job was from a torrent, clean up the download folder
      if ((job.inputType === 'torrent' || job.inputType === 'magnet') && job.inputValue) {
        const tempDownloadDir = path.join(config.storage.tempDir, 'downloads');
        
        // Try to find and delete the torrent download folder
        // The folder name is typically based on the torrent hash or name
        const inputHash = job.inputValue.slice(-12).replace(/[^a-zA-Z0-9]/g, '');
        const possibleFolder = path.join(tempDownloadDir, inputHash);
        
        try {
          await fs.rm(possibleFolder, { recursive: true, force: true });
          console.log(`Cleaned up temp folder: ${possibleFolder}`);
        } catch {
          // Folder might not exist with this exact name, that's OK
        }
      }
    } catch (e) {
      console.warn(`Failed to cleanup temp files for job ${job.id}:`, e);
    }
  }

  // Reload job from disk (if worker wrote directly)
  async reloadJob(jobId: string): Promise<Job | null> {
    const jobPath = this.getJobPath(jobId);
    
    try {
      const job = await readJsonSafe<Job | null>(jobPath, null);
      if (job) {
        const oldJob = this.jobs.get(jobId);
        this.jobs.set(jobId, job);
        
        // Notify clients of change
        if (!oldJob || oldJob.state !== job.state) {
          this.emitJobStateChanged(job);
        }
        
        return job;
      }
    } catch {
      // Ignore
    }
    
    return null;
  }
}

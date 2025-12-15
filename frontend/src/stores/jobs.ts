import { create } from 'zustand';
import { Job, JobState } from '@torbware/shared';

interface JobsState {
  jobs: Job[];
  activeJobId: string | null;

  // Actions
  addJob: (job: Job) => void;
  updateJob: (jobId: string, updates: Partial<Job>) => void;
  removeJob: (jobId: string) => void;
  setActiveJob: (jobId: string | null) => void;
  
  // Async actions
  createJob: (file: File, onProgress?: (progress: number) => void) => Promise<string>;
  retryJob: (jobId: string) => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;

  // Socket handlers
  handleJobProgress: (data: { jobId: string; percent: number }) => void;
  handleJobStateChanged: (data: { jobId: string; state: JobState; message?: string }) => void;
  handleJobFailed: (data: { jobId: string; error: string }) => void;
  handleJobCompleted: (data: { jobId: string; movieKey: string }) => void;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export const useJobsStore = create<JobsState>((set, get) => ({
  jobs: [],
  activeJobId: null,

  addJob: (job) => {
    set((state) => ({
      jobs: [job, ...state.jobs],
    }));
  },

  updateJob: (jobId, updates) => {
    set((state) => ({
      jobs: state.jobs.map((job) =>
        job.id === jobId ? { ...job, ...updates } : job
      ),
    }));
  },

  removeJob: (jobId) => {
    set((state) => ({
      jobs: state.jobs.filter((job) => job.id !== jobId),
      activeJobId: state.activeJobId === jobId ? null : state.activeJobId,
    }));
  },

  setActiveJob: (jobId) => {
    set({ activeJobId: jobId });
  },

  createJob: async (file, onProgress) => {
    const formData = new FormData();
    formData.append('file', file);

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      
      xhr.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable && onProgress) {
          const percent = Math.round((event.loaded / event.total) * 100);
          onProgress(percent);
        }
      });

      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          const response = JSON.parse(xhr.responseText);
          const job: Job = {
            id: response.jobId,
            inputType: 'upload',
            inputValue: file.name,
            originalFilename: file.name,
            state: 'RECEIVED' as JobState,
            progress: 0,
            currentStep: null,
            movieKey: null,
            titleGuess: null,
            yearGuess: null,
            videoCandidates: null,
            selectedVideoIndex: null,
            attempts: 0,
            lastError: null,
            errors: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            downloadedAt: null,
            completedAt: null,
          };
          get().addJob(job);
          resolve(response.jobId);
        } else {
          reject(new Error(`Upload failed: ${xhr.statusText}`));
        }
      });

      xhr.addEventListener('error', () => {
        reject(new Error('Upload failed'));
      });

      xhr.open('POST', `${API_BASE}/api/upload`);
      xhr.send(formData);
    });
  },

  retryJob: async (jobId) => {
    const response = await fetch(`${API_BASE}/api/jobs/${jobId}/retry`, {
      method: 'POST',
    });

    if (!response.ok) {
      throw new Error('Failed to retry job');
    }

    get().updateJob(jobId, {
      state: 'RECEIVED' as JobState,
      progress: 0,
      lastError: null,
      currentStep: null,
    });
  },

  cancelJob: async (jobId) => {
    const response = await fetch(`${API_BASE}/api/jobs/${jobId}`, {
      method: 'DELETE',
    });

    if (!response.ok) {
      throw new Error('Failed to cancel job');
    }

    get().removeJob(jobId);
  },

  handleJobProgress: (data) => {
    get().updateJob(data.jobId, {
      progress: data.percent,
      updatedAt: new Date().toISOString(),
    });
  },

  handleJobStateChanged: (data) => {
    get().updateJob(data.jobId, {
      state: data.state,
      currentStep: data.message ?? null,
      updatedAt: new Date().toISOString(),
    });
  },

  handleJobFailed: (data) => {
    get().updateJob(data.jobId, {
      state: 'FAILED' as JobState,
      lastError: data.error,
      updatedAt: new Date().toISOString(),
    });
  },

  handleJobCompleted: (data) => {
    get().updateJob(data.jobId, {
      state: 'READY' as JobState,
      movieKey: data.movieKey,
      progress: 100,
      updatedAt: new Date().toISOString(),
    });
  },
}));

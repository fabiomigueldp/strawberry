'use client';

import { createContext, useContext, useEffect, ReactNode } from 'react';
import { io, Socket } from 'socket.io-client';
import { usePartyStore } from '@/stores/party';
import { useLibraryStore } from '@/stores/library';
import { useJobsStore } from '@/stores/jobs';
import { useIdentity } from './IdentityProvider';

interface SocketContextType {
  socket: Socket | null;
}

const SocketContext = createContext<SocketContextType>({ socket: null });

let socket: Socket | null = null;

export function SocketProvider({ children }: { children: ReactNode }) {
  const { nick, participantSecret, clientInstanceId } = useIdentity();
  const partyStore = usePartyStore();
  const libraryStore = useLibraryStore();
  const jobsStore = useJobsStore();

  useEffect(() => {
    // Initialize socket connection
    socket = io('http://localhost:3001', {
      query: {
        nick,
        participantSecret,
        clientInstanceId,
      },
      transports: ['websocket'],
    });

    // Store socket in party store
    partyStore.setSocket(socket);

    // Party events
    socket.on('party.snapshot', (data) => {
      partyStore.handleSnapshot(data);
    });

    socket.on('party.context', (data) => {
      partyStore.handleContextUpdate(data.context);
    });

    socket.on('party.playback', (data) => {
      partyStore.handlePlaybackUpdate(data.playback, data.serverNowMs);
    });

    socket.on('party.participants', (data) => {
      partyStore.handleParticipantsUpdate(data.list);
    });

    socket.on('party.masterChanged', (data) => {
      partyStore.handleMasterChanged(data.newMasterId, data.reason);
    });

    socket.on('party.error', (data) => {
      partyStore.handleError(data.message);
    });

    socket.on('party.notFound', (data) => {
      partyStore.handlePartyNotFound(data.partyId, data.message);
    });

    // Job events
    socket.on('job.created', (data) => {
      jobsStore.addJob(data.job);
    });

    socket.on('job.progress', (data) => {
      jobsStore.handleJobProgress({ jobId: data.jobId, percent: data.progress });
    });

    socket.on('job.stateChanged', (data) => {
      jobsStore.handleJobStateChanged({ jobId: data.jobId, state: data.state });
    });

    socket.on('job.failed', (data) => {
      jobsStore.handleJobFailed({ jobId: data.jobId, error: data.error });
    });

    socket.on('job.completed', (data) => {
      jobsStore.handleJobCompleted({ jobId: data.jobId, movieKey: data.movieKey });
      // Refresh library
      libraryStore.fetchMovies();
    });

    // Library events
    socket.on('library.updated', (data) => {
      libraryStore.handleMovieUpdated(data.entry);
    });

    // Cleanup
    return () => {
      if (socket) {
        socket.disconnect();
        socket = null;
      }
    };
  }, [nick, participantSecret, clientInstanceId]);

  return (
    <SocketContext.Provider value={{ socket }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}

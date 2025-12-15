'use client';

import { createContext, useContext, useEffect, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import { usePartyStore } from '@/stores/party';
import { useLibraryStore } from '@/stores/library';
import { useJobsStore } from '@/stores/jobs';
import { useIdentity } from './IdentityProvider';
import { PartyContext } from '@torbware/shared';

interface SocketContextType {
  socket: Socket | null;
}

const SocketContext = createContext<SocketContextType>({ socket: null });

let socket: Socket | null = null;

// Hook for global party navigation - ensures all clients follow the master's route
function usePartyRouter() {
  const router = useRouter();
  const pathname = usePathname();
  const { party, context, isMaster } = usePartyStore();
  
  useEffect(() => {
    // Only navigate if we're in a party and NOT the master
    // Master controls navigation, spectators follow
    if (!party || !context || isMaster) return;
    
    const navigateToContext = (ctx: PartyContext) => {
      const currentPath = pathname || '/';
      
      switch (ctx.route) {
        case 'catalog': {
          if (currentPath !== '/') {
            router.push('/');
          }
          break;
        }
        case 'movie': {
          const targetPath = ctx.movieId ? `/movie/${ctx.movieId}` : '/';
          if (currentPath !== targetPath) {
            router.push(targetPath);
          }
          break;
        }
        case 'player': {
          const targetPath = ctx.movieId ? `/watch/${ctx.movieId}` : '/';
          if (currentPath !== targetPath) {
            router.push(targetPath);
          }
          break;
        }
      }
    };
    
    navigateToContext(context);
  }, [party, context, isMaster, pathname, router]);
}

export function SocketProvider({ children }: { children: ReactNode }) {
  const { nick, participantSecret, clientInstanceId } = useIdentity();
  const partyStore = usePartyStore();
  const libraryStore = useLibraryStore();
  const jobsStore = useJobsStore();
  
  // Enable global party routing
  usePartyRouter();

  useEffect(() => {
    // Initialize async - set participant ID then connect socket
    const initialize = async () => {
      // Set participant ID before socket connection
      await partyStore.setMyParticipantId(participantSecret, clientInstanceId);
      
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
    };

    initialize();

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

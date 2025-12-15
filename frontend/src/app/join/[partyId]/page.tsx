'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { usePartyStore } from '@/stores/party';
import { useIdentity } from '@/components/providers/IdentityProvider';
import { useSocket } from '@/components/providers/SocketProvider';

export default function JoinPartyPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  
  const partyId = params.partyId as string;
  const inviteToken = searchParams.get('token');
  
  const { nick, participantSecret, clientInstanceId } = useIdentity();
  const { joinParty, party, error, partyNotFound, isJoining, clearError } = usePartyStore();
  const { socket } = useSocket();
  
  const [status, setStatus] = useState<'connecting' | 'joining' | 'error'>('connecting');

  useEffect(() => {
    if (!partyId || !inviteToken) {
      router.push('/');
      return;
    }

    // Wait for socket to be ready
    if (!socket) {
      setStatus('connecting');
      return;
    }

    if (!socket.connected) {
      setStatus('connecting');
      
      const onConnect = () => {
        setStatus('joining');
        joinParty(partyId, inviteToken, nick, participantSecret, clientInstanceId);
      };
      
      socket.on('connect', onConnect);
      
      return () => {
        socket.off('connect', onConnect);
      };
    }

    // Socket is connected, join party
    setStatus('joining');
    joinParty(partyId, inviteToken, nick, participantSecret, clientInstanceId);
  }, [partyId, inviteToken, nick, participantSecret, clientInstanceId, joinParty, router, socket]);

  // Redirect to party context when joined
  useEffect(() => {
    if (party) {
      const { context } = party;
      if (context.route === 'player' && context.movieId) {
        router.push(`/watch/${context.movieId}`);
      } else if (context.route === 'movie' && context.movieId) {
        router.push(`/movie/${context.movieId}`);
      } else {
        router.push('/');
      }
    }
  }, [party, router]);

  // Handle retry
  const handleRetry = () => {
    clearError();
    if (socket?.connected) {
      setStatus('joining');
      joinParty(partyId, inviteToken || '', nick, participantSecret, clientInstanceId);
    } else {
      setStatus('connecting');
    }
  };

  // Error state
  if (error || partyNotFound) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-black">
        <div className="bg-neutral-900/80 backdrop-blur-xl rounded-2xl border border-white/10 p-8 text-center max-w-md shadow-2xl">
          <div className="w-12 h-12 rounded-full bg-neutral-800 flex items-center justify-center mx-auto mb-4">
            <svg className="w-6 h-6 text-neutral-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
            </svg>
          </div>
          <h1 className="text-xl font-medium text-white mb-2">
            {partyNotFound ? 'Party Not Found' : 'Connection Failed'}
          </h1>
          <p className="text-neutral-400 text-sm mb-6">
            {partyNotFound 
              ? 'This party may have expired or been closed by the host.'
              : error || 'Unable to connect to the server.'}
          </p>
          <div className="flex gap-3 justify-center">
            <button
              onClick={handleRetry}
              className="px-5 py-2.5 bg-white text-black font-medium rounded-lg hover:bg-neutral-200 transition-colors"
            >
              Retry
            </button>
            <button
              onClick={() => router.push('/')}
              className="px-5 py-2.5 bg-neutral-800 text-white font-medium rounded-lg hover:bg-neutral-700 border border-neutral-700 transition-colors"
            >
              Go Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Connecting/Joining state
  return (
    <div className="min-h-screen flex items-center justify-center bg-black">
      <div className="text-center">
        <div className="w-10 h-10 border-2 border-neutral-700 border-t-white rounded-full animate-spin mx-auto mb-4" />
        <p className="text-neutral-400 text-sm">
          {status === 'connecting' ? 'Connecting to server...' : 'Joining party...'}
        </p>
      </div>
    </div>
  );
}

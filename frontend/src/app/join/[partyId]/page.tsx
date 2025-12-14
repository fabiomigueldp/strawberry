'use client';

import { useEffect } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { usePartyStore } from '@/stores/party';
import { useIdentity } from '@/components/providers/IdentityProvider';

export default function JoinPartyPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  
  const partyId = params.partyId as string;
  const inviteToken = searchParams.get('token');
  
  const { nick, participantSecret, clientInstanceId } = useIdentity();
  const { joinParty, party, error } = usePartyStore();

  useEffect(() => {
    if (!partyId || !inviteToken) {
      router.push('/');
      return;
    }

    // Join the party
    joinParty(partyId, inviteToken, nick, participantSecret, clientInstanceId);
  }, [partyId, inviteToken, nick, participantSecret, clientInstanceId, joinParty, router]);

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

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="card p-8 text-center max-w-md">
          <h1 className="text-xl font-semibold mb-4">Failed to Join Party</h1>
          <p className="text-surface-400 mb-6">{error}</p>
          <button
            onClick={() => router.push('/')}
            className="btn btn-primary"
          >
            Go to Catalog
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin mx-auto mb-4" />
        <p className="text-surface-400">Joining party...</p>
      </div>
    </div>
  );
}

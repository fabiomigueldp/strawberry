'use client';

import { usePartyStore } from '@/stores/party';

export function PartyControls() {
  const { party, playback, participants } = usePartyStore();

  if (!party) return null;

  const onlineCount = participants.filter(p => p.isOnline).length;

  return (
    <div className="absolute top-20 right-4 p-4 bg-surface-900/90 backdrop-blur-md rounded-lg border border-surface-800">
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-white rounded-full animate-pulse" />
          <span className="text-sm text-surface-300">Watch Party</span>
        </div>
        
        <div className="text-sm text-surface-400">
          {onlineCount} watching
        </div>

        {playback && (
          <div className="text-xs text-surface-500">
            Status: {playback.status}
          </div>
        )}
      </div>
    </div>
  );
}

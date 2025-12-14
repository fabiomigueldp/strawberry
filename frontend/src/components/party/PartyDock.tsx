'use client';

import { useState } from 'react';
import { usePartyStore } from '@/stores/party';
import { useIdentity } from '@/components/providers/IdentityProvider';
import { clsx } from 'clsx';

export function PartyDock() {
  const [isExpanded, setIsExpanded] = useState(false);
  
  const { nick } = useIdentity();
  const { 
    party, 
    isMaster, 
    inviteUrl, 
    participants,
    leaveParty,
    transferMaster 
  } = usePartyStore();

  if (!party) {
    return null;
  }

  const onlineCount = participants.filter(p => p.isOnline).length;
  const masterParticipant = participants.find(p => p.isMaster);

  const handleCopyInvite = () => {
    if (inviteUrl) {
      navigator.clipboard.writeText(inviteUrl);
    }
  };

  return (
    <div className="party-dock">
      {/* Collapsed view */}
      <div 
        className="flex items-center gap-4 cursor-pointer"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        {/* Party indicator */}
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 bg-white rounded-full animate-pulse" />
          <span className="text-sm text-surface-300">Party Active</span>
        </div>

        {/* Divider */}
        <div className="w-px h-4 bg-surface-700" />

        {/* Master name */}
        <span className="text-sm text-surface-400">
          Master: {masterParticipant?.nick || 'Unknown'}
        </span>

        {/* Divider */}
        <div className="w-px h-4 bg-surface-700" />

        {/* Participant count */}
        <span className="text-sm text-surface-400">
          {onlineCount} online
        </span>

        {/* Quick actions */}
        <div className="flex items-center gap-2 ml-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleCopyInvite();
            }}
            className="btn btn-ghost p-2"
            title="Copy invite link"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
            </svg>
          </button>
          
          <button
            onClick={(e) => {
              e.stopPropagation();
              leaveParty();
            }}
            className="btn btn-ghost p-2 text-surface-500 hover:text-white"
            title="Leave party"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </button>
        </div>

        {/* Expand icon */}
        <svg 
          className={clsx(
            "w-4 h-4 text-surface-500 transition-transform",
            isExpanded && "rotate-180"
          )} 
          fill="none" 
          stroke="currentColor" 
          viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
        </svg>
      </div>

      {/* Expanded panel */}
      {isExpanded && (
        <div className="absolute bottom-full left-0 right-0 mb-2 p-4 bg-surface-900 rounded-xl border border-surface-800 shadow-xl animate-slide-up">
          {/* Participants list */}
          <div className="mb-4">
            <h3 className="text-sm font-medium text-surface-400 mb-2">Participants</h3>
            <ul className="space-y-2">
              {participants.map((participant) => (
                <li 
                  key={participant.id}
                  className="flex items-center justify-between"
                >
                  <div className="flex items-center gap-2">
                    <div className={clsx(
                      "w-2 h-2 rounded-full",
                      participant.isOnline ? "bg-white" : "bg-surface-600"
                    )} />
                    <span className={clsx(
                      "text-sm",
                      participant.isOnline ? "text-white" : "text-surface-500"
                    )}>
                      {participant.nick}
                    </span>
                    {participant.isMaster && (
                      <span className="text-xs text-surface-500">(Master)</span>
                    )}
                  </div>
                  
                  {/* Transfer master button */}
                  {isMaster && !participant.isMaster && participant.isOnline && (
                    <button
                      onClick={() => transferMaster(participant.id)}
                      className="text-xs text-surface-500 hover:text-white transition-colors"
                    >
                      Make Master
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Invite section */}
          <div>
            <h3 className="text-sm font-medium text-surface-400 mb-2">Invite Link</h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={inviteUrl || ''}
                readOnly
                className="input flex-1 text-sm"
              />
              <button
                onClick={handleCopyInvite}
                className="btn btn-secondary"
              >
                Copy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { usePartyStore } from '@/stores/party';
import { useIdentity } from '@/components/providers/IdentityProvider';

export function PartyDock() {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [mouseNearBottom, setMouseNearBottom] = useState(false);
  
  const pathname = usePathname();
  const isWatchPage = pathname?.startsWith('/watch');
  
  const { nick } = useIdentity();
  const { 
    party, 
    isMaster, 
    inviteUrl, 
    participants,
    leaveParty,
    transferMaster 
  } = usePartyStore();

  // Auto-hide on watch page when playing
  useEffect(() => {
    if (!isWatchPage) {
      setIsVisible(true);
      return;
    }

    const handleMouseMove = (e: MouseEvent) => {
      // Show dock when mouse is in bottom 20% of screen
      const nearBottom = e.clientY > window.innerHeight * 0.8;
      setMouseNearBottom(nearBottom);
      setIsVisible(nearBottom);
    };

    window.addEventListener('mousemove', handleMouseMove);
    
    // Initially hide on watch page
    setIsVisible(false);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, [isWatchPage]);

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
    <div 
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-40 transition-all duration-500 ${
        isWatchPage && !isVisible && !mouseNearBottom
          ? 'opacity-0 translate-y-4 pointer-events-none'
          : 'opacity-100 translate-y-0'
      }`}
    >
      <div className="bg-neutral-900/60 backdrop-blur-xl rounded-full border border-white/10 px-5 py-2.5 shadow-2xl">
        {/* Collapsed view */}
        <div 
          className="flex items-center gap-4 cursor-pointer"
          onClick={() => setIsExpanded(!isExpanded)}
        >
          {/* Party indicator */}
          <div className="flex items-center gap-2">
            <div className="w-1.5 h-1.5 bg-white rounded-full animate-pulse" />
            <span className="text-sm text-neutral-300">Party</span>
          </div>

          {/* Divider */}
          <div className="w-px h-4 bg-white/10" />

          {/* Master name */}
          <span className="text-sm text-neutral-400">
            {masterParticipant?.nick || 'Unknown'}
          </span>

          {/* Divider */}
          <div className="w-px h-4 bg-white/10" />

          {/* Participant count */}
          <span className="text-sm text-neutral-500 font-mono">
            {onlineCount}
          </span>

          {/* Quick actions */}
          <div className="flex items-center gap-1 ml-1">
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleCopyInvite();
              }}
              className="p-1.5 text-neutral-500 hover:text-white hover:bg-white/10 rounded-md transition-colors"
              title="Copy invite link"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
              </svg>
            </button>
            
            <button
              onClick={(e) => {
                e.stopPropagation();
                leaveParty();
              }}
              className="p-1.5 text-neutral-600 hover:text-white hover:bg-white/10 rounded-md transition-colors"
              title="Leave party"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
              </svg>
            </button>
          </div>

          {/* Expand icon */}
          <svg 
            className={`w-3.5 h-3.5 text-neutral-600 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
            fill="none" 
            stroke="currentColor" 
            strokeWidth={2}
            viewBox="0 0 24 24"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
          </svg>
        </div>
      </div>

      {/* Expanded panel */}
      {isExpanded && (
        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 w-72 p-4 bg-neutral-900/90 backdrop-blur-xl rounded-xl border border-white/10 shadow-2xl animate-slide-up">
          {/* Participants list */}
          <div className="mb-4">
            <h3 className="text-xs font-medium text-neutral-500 uppercase tracking-wider mb-3">Participants</h3>
            <ul className="space-y-2">
              {participants.map((participant) => (
                <li 
                  key={participant.id}
                  className="flex items-center justify-between"
                >
                  <div className="flex items-center gap-2.5">
                    <div className={`w-1.5 h-1.5 rounded-full ${
                      participant.isOnline ? 'bg-white' : 'bg-neutral-600'
                    }`} />
                    <span className={`text-sm ${
                      participant.isOnline ? 'text-white' : 'text-neutral-500'
                    }`}>
                      {participant.nick}
                    </span>
                    {participant.isMaster && (
                      <span className="text-[10px] text-neutral-500 uppercase tracking-wider">Master</span>
                    )}
                  </div>
                  
                  {/* Transfer master button */}
                  {isMaster && !participant.isMaster && participant.isOnline && (
                    <button
                      onClick={() => transferMaster(participant.id)}
                      className="text-xs text-neutral-600 hover:text-white transition-colors"
                    >
                      Transfer
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* Invite section */}
          <div>
            <h3 className="text-xs font-medium text-neutral-500 uppercase tracking-wider mb-2">Invite Link</h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={inviteUrl || ''}
                readOnly
                className="flex-1 px-3 py-2 bg-neutral-800/50 border border-white/5 rounded-lg text-xs text-neutral-400 focus:outline-none"
              />
              <button
                onClick={handleCopyInvite}
                className="px-3 py-2 bg-white/10 hover:bg-white/20 text-white text-xs font-medium rounded-lg transition-colors"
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

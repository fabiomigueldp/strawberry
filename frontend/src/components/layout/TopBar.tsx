'use client';

import Link from 'next/link';
import { useState } from 'react';
import { usePartyStore } from '@/stores/party';
import { useIdentity } from '@/components/providers/IdentityProvider';
import { AddMediaModal } from '@/components/media/AddMediaModal';

export function TopBar() {
  const [showAddMedia, setShowAddMedia] = useState(false);
  const [showNickEditor, setShowNickEditor] = useState(false);
  
  const { nick, setNick } = useIdentity();
  const { party, createParty } = usePartyStore();

  const handleCreateParty = async () => {
    await createParty();
  };

  return (
    <>
      <header className="fixed top-0 left-0 right-0 h-16 bg-surface-950/95 backdrop-blur-md border-b border-surface-900 z-50">
        <div className="container mx-auto px-6 h-full flex items-center justify-between">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-3">
            <div className="w-8 h-8 bg-white rounded-lg flex items-center justify-center">
              <span className="text-surface-900 font-bold text-sm">T</span>
            </div>
            <span className="font-semibold text-lg hidden sm:inline">Torbware Theater</span>
          </Link>

          {/* Actions */}
          <div className="flex items-center gap-3">
            {/* Nick display/editor */}
            <div className="relative">
              <button
                onClick={() => setShowNickEditor(!showNickEditor)}
                className="text-surface-400 hover:text-white text-sm transition-colors"
              >
                {nick}
              </button>
              
              {showNickEditor && (
                <div className="absolute right-0 top-full mt-2 p-3 bg-surface-900 rounded-lg border border-surface-800 shadow-xl">
                  <input
                    type="text"
                    value={nick}
                    onChange={(e) => setNick(e.target.value)}
                    className="input w-48"
                    placeholder="Enter nickname"
                  />
                </div>
              )}
            </div>

            {/* Create Party button */}
            {!party && (
              <button
                onClick={handleCreateParty}
                className="btn btn-ghost relative group"
                title="Create Watch Party"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                </svg>
                <span className="tooltip bottom-full mb-2 left-1/2 -translate-x-1/2 whitespace-nowrap">
                  Create Watch Party
                </span>
              </button>
            )}

            {/* Add Media button */}
            <button
              onClick={() => setShowAddMedia(true)}
              className="btn h-11 rounded-full border border-surface-700 text-white hover:border-white/70 hover:bg-white/5 active:translate-y-[1px] transition-transform"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              <span className="leading-none text-sm font-medium">Add Media</span>
            </button>
          </div>
        </div>
      </header>

      {showAddMedia && (
        <AddMediaModal onClose={() => setShowAddMedia(false)} />
      )}
    </>
  );
}

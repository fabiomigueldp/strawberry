'use client';

import Link from 'next/link';
import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { usePartyStore } from '@/stores/party';
import { useIdentity } from '@/components/providers/IdentityProvider';
import { AddMediaModal } from '@/components/media/AddMediaModal';

export function TopBar() {
  const [showAddMedia, setShowAddMedia] = useState(false);
  const [showNickEditor, setShowNickEditor] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [mouseNearTop, setMouseNearTop] = useState(false);
  
  const pathname = usePathname();
  const isWatchPage = pathname?.startsWith('/watch');
  
  const { nick, setNick } = useIdentity();
  const { party, createParty } = usePartyStore();

  // Auto-hide on watch page
  useEffect(() => {
    if (!isWatchPage) {
      setIsVisible(true);
      return;
    }

    const handleMouseMove = (e: MouseEvent) => {
      // Show header when mouse is in top 60px zone
      const nearTop = e.clientY < 60;
      setMouseNearTop(nearTop);
      setIsVisible(nearTop);
    };

    window.addEventListener('mousemove', handleMouseMove);
    
    // Initially hide on watch page
    setIsVisible(false);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, [isWatchPage]);

  const handleCreateParty = async () => {
    await createParty();
  };

  // Don't render on watch page when not visible (completely hide from DOM for immersion)
  if (isWatchPage && !isVisible && !mouseNearTop) {
    return (
      <div 
        className="fixed top-0 left-0 right-0 h-16 z-50"
        style={{ pointerEvents: 'auto' }}
      />
    );
  }

  return (
    <>
      <header 
        className={`fixed top-0 left-0 right-0 h-16 z-50 transition-all duration-300 ${
          isWatchPage 
            ? `bg-neutral-900/60 backdrop-blur-xl border-b border-white/5 ${isVisible ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0'}`
            : 'bg-neutral-950/95 backdrop-blur-md border-b border-neutral-900'
        }`}
      >
        <div className="container mx-auto px-6 h-full flex items-center justify-between">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-3">
            <div className="w-8 h-8 bg-white rounded-lg flex items-center justify-center">
              <span className="text-neutral-900 font-bold text-sm">T</span>
            </div>
            <span className="font-semibold text-lg hidden sm:inline">Torbware Theater</span>
          </Link>

          {/* Actions */}
          <div className="flex items-center gap-3">
            {/* Nick display/editor */}
            <div className="relative">
              <button
                onClick={() => setShowNickEditor(!showNickEditor)}
                className="text-neutral-400 hover:text-white text-sm transition-colors"
              >
                {nick}
              </button>
              
              {showNickEditor && (
                <div className="absolute right-0 top-full mt-2 p-3 bg-neutral-900/95 backdrop-blur-xl rounded-lg border border-white/10 shadow-xl">
                  <input
                    type="text"
                    value={nick}
                    onChange={(e) => setNick(e.target.value)}
                    className="w-48 px-3 py-2 bg-neutral-800 border border-neutral-700 rounded-lg text-white text-sm focus:outline-none focus:border-neutral-600"
                    placeholder="Enter nickname"
                  />
                </div>
              )}
            </div>

            {/* Create Party button */}
            {!party && (
              <button
                onClick={handleCreateParty}
                className="p-2 text-neutral-400 hover:text-white hover:bg-white/5 rounded-lg transition-colors"
                title="Create Watch Party"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
                </svg>
              </button>
            )}

            {/* Add Media button */}
            <button
              onClick={() => setShowAddMedia(true)}
              className="flex items-center gap-2 h-10 px-4 rounded-full border border-neutral-700 text-white hover:border-white/50 hover:bg-white/5 transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              <span className="text-sm font-medium">Add Media</span>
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

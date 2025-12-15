'use client';

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { clsx } from 'clsx';
import { usePartyStore } from '@/stores/party';
import { useLibraryStore } from '@/stores/library';
import { useIdentity } from '@/components/providers/IdentityProvider';

function initials(name: string) {
  const clean = name.trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase()).join('');
}

function IconButton({
  title,
  onClick,
  disabled,
  children,
  className,
}: {
  title: string;
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      className={clsx(
        'inline-flex h-9 w-9 items-center justify-center rounded-full',
        'text-white/80 hover:text-white',
        'hover:bg-white/10 active:bg-white/15',
        'transition-colors',
        'disabled:opacity-50 disabled:hover:bg-transparent disabled:cursor-not-allowed',
        className
      )}
    >
      {children}
    </button>
  );
}

function Avatar({
  name,
  isOnline,
  isMaster,
}: {
  name: string;
  isOnline: boolean;
  isMaster: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="relative">
        <div
          className={clsx(
            'h-9 w-9 rounded-full border',
            'grid place-items-center',
            'bg-neutral-900/70',
            isMaster ? 'border-white/30' : 'border-white/10'
          )}
        >
          <span className="text-xs font-semibold tracking-tight text-white/90">
            {initials(name)}
          </span>
        </div>
        <span className="absolute -right-0.5 -bottom-0.5">
          <span className="relative flex h-2.5 w-2.5">
            {isOnline && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/25" />
            )}
            <span
              className={clsx(
                'relative inline-flex h-2.5 w-2.5 rounded-full border border-black/40',
                isOnline ? 'bg-white/80' : 'bg-white/20'
              )}
            />
          </span>
        </span>
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className={clsx('text-sm tracking-tight', isOnline ? 'text-white/90' : 'text-white/50')}>
            {name}
          </span>
          {isMaster && (
            <span className="text-[10px] uppercase tracking-wider text-white/60">
              Master
            </span>
          )}
        </div>
        <div className="text-xs text-white/40">
          {isOnline ? 'Online' : 'Offline'}
        </div>
      </div>
    </div>
  );
}

export function UniversalDock() {
  const pathname = usePathname();
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);

  const isWatchPage = pathname?.startsWith('/watch');
  const watchMovieKey = useMemo(() => {
    if (!isWatchPage || !pathname) return null;
    const parts = pathname.split('/').filter(Boolean);
    return parts[0] === 'watch' ? (parts[1] ?? null) : null;
  }, [isWatchPage, pathname]);

  const { nick, setNick } = useIdentity();
  const { movies } = useLibraryStore();
  const {
    party,
    isMaster,
    inviteUrl,
    participants,
    context,
    playback,
    createParty,
    leaveParty,
    transferMaster,
  } = usePartyStore();

  const [isExpanded, setIsExpanded] = useState(false);
  const [isCreatingParty, setIsCreatingParty] = useState(false);
  const [movieTitle, setMovieTitle] = useState<string | null>(null);
  const [nickDraft, setNickDraft] = useState(nick);
  const [copyState, setCopyState] = useState<'idle' | 'copied'>('idle');

  const isPartyActive = !!party;
  const onlineCount = participants.filter((p) => p.isOnline).length;

  useEffect(() => {
    setNickDraft(nick);
  }, [nick]);

  useEffect(() => {
    if (!isExpanded) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExpanded(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isExpanded]);

  useEffect(() => {
    if (!isExpanded) return;

    const onPointerDown = (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      if (e.target instanceof Node && !el.contains(e.target)) {
        setIsExpanded(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [isExpanded]);

  useEffect(() => {
    if (!isWatchPage) {
      setMovieTitle(null);
      return;
    }

    const fromIndex = watchMovieKey
      ? movies.find((m) => m.movieKey === watchMovieKey)?.title ?? null
      : null;

    if (fromIndex) {
      setMovieTitle(fromIndex);
      return;
    }

    if (!watchMovieKey) return;
    let cancelled = false;

    (async () => {
      try {
        const res = await fetch(`/api/library/${watchMovieKey}`);
        const json = await res.json();
        if (!cancelled && json?.success && json?.data?.title) {
          setMovieTitle(json.data.title);
        }
      } catch {
        // Best-effort title fetch only.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isWatchPage, movies, watchMovieKey]);

  const handleCreateParty = async () => {
    if (isCreatingParty) return;
    setIsCreatingParty(true);
    try {
      await createParty();
      setIsExpanded(true);
    } finally {
      setIsCreatingParty(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopyState('copied');
      window.setTimeout(() => setCopyState('idle'), 900);
    } catch {
      // Ignore clipboard failures.
    }
  };

  const dockWidthClass = isWatchPage
    ? 'w-[min(620px,calc(100vw-24px))]'
    : isPartyActive
      ? 'w-[min(560px,calc(100vw-24px))]'
      : 'w-[min(420px,calc(100vw-24px))]';

  const dockChromeClass = clsx(
    'bg-black/60 backdrop-blur-2xl border shadow-2xl',
    'transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]',
    isPartyActive
      ? isMaster
        ? 'border-white/35 shadow-[0_0_15px_-3px_rgba(255,255,255,0.10),0_22px_60px_-28px_rgba(0,0,0,0.85)]'
        : 'border-white/20 shadow-[0_0_15px_-3px_rgba(255,255,255,0.08),0_22px_60px_-28px_rgba(0,0,0,0.85)]'
      : 'border-white/10 shadow-[0_22px_60px_-28px_rgba(0,0,0,0.85)]'
  );

  const headline = isWatchPage
    ? movieTitle ?? watchMovieKey ?? 'Now Playing'
    : isPartyActive
      ? 'Watch Party'
      : 'Controls';

  return (
    <div className="fixed bottom-8 left-1/2 z-50 -translate-x-1/2">
      <div ref={containerRef} className={clsx('relative', dockWidthClass)}>
        {/* Expanded panel (kept in DOM for smooth motion) */}
        <div
          className={clsx(
            'absolute bottom-[calc(100%+12px)] left-0 right-0 overflow-hidden rounded-2xl',
            dockChromeClass,
            'transition-[opacity,transform,max-height] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]',
            isExpanded
              ? 'pointer-events-auto max-h-[520px] translate-y-0 opacity-100'
              : 'pointer-events-none max-h-0 translate-y-2 opacity-0'
          )}
          aria-hidden={!isExpanded}
        >
          <div className="p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium uppercase tracking-wider text-white/40">
                  {isPartyActive ? (isMaster ? 'Party · Master' : 'Party · Member') : 'Solo'}
                </div>
                <div className="mt-1 truncate text-sm font-medium tracking-tight text-white/90">
                  {headline}
                </div>
              </div>
              {isPartyActive && (
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono tabular-nums text-white/50">
                    {onlineCount}/{participants.length}
                  </span>
                  <span
                    className={clsx(
                      'inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs',
                      isMaster ? 'bg-white/12 text-white/80' : 'bg-white/8 text-white/70'
                    )}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />
                    Connected
                  </span>
                </div>
              )}
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3">
              {/* Nick editor */}
              <div className="rounded-xl border border-white/10 bg-neutral-900/40 p-3">
                <div className="mb-2 text-xs font-medium uppercase tracking-wider text-white/40">
                  Nickname
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={nickDraft}
                    onChange={(e) => setNickDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const next = nickDraft.trim();
                        if (next) setNick(next);
                      }
                    }}
                    className={clsx(
                      'h-10 w-full rounded-lg border border-white/10 bg-black/20 px-3 text-sm text-white/90',
                      'placeholder:text-white/30 focus:outline-none focus:border-white/20'
                    )}
                    placeholder="Enter nickname"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = nickDraft.trim();
                      if (next) setNick(next);
                    }}
                    className={clsx(
                      'h-10 shrink-0 rounded-lg px-3 text-sm font-medium',
                      'bg-white/10 text-white/90 hover:bg-white/15 active:bg-white/20',
                      'transition-colors'
                    )}
                  >
                    Save
                  </button>
                </div>
              </div>

              {/* Party section */}
              {!isPartyActive ? (
                <div className="rounded-xl border border-white/10 bg-neutral-900/40 p-3">
                  <div className="mb-2 text-xs font-medium uppercase tracking-wider text-white/40">
                    Watch Party
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-sm text-white/70">
                      Start a synchronized session.
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCreateParty();
                      }}
                      disabled={isCreatingParty}
                      className={clsx(
                        'h-10 rounded-lg px-3 text-sm font-medium',
                        'bg-white/10 text-white/90 hover:bg-white/15 active:bg-white/20',
                        'transition-colors',
                        'disabled:opacity-60 disabled:hover:bg-white/10 disabled:cursor-not-allowed'
                      )}
                    >
                      {isCreatingParty ? 'Creating…' : 'Create Party'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-white/10 bg-neutral-900/40 p-3">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="text-xs font-medium uppercase tracking-wider text-white/40">
                        Participants
                      </div>
                      {playback && (
                        <div className="text-[11px] font-mono tabular-nums text-white/40">
                          Sync: {playback.status}
                        </div>
                      )}
                    </div>
                    <div className="space-y-3">
                      {participants.map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-3">
                          <Avatar name={p.nick} isOnline={p.isOnline} isMaster={p.isMaster} />
                          {isMaster && !p.isMaster && p.isOnline && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                transferMaster(p.id);
                              }}
                              className="rounded-full px-3 py-1 text-xs text-white/70 hover:text-white hover:bg-white/10 transition-colors"
                            >
                              Transfer
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-neutral-900/40 p-3">
                    <div className="mb-2 text-xs font-medium uppercase tracking-wider text-white/40">
                      Invite Link
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        value={inviteUrl ?? ''}
                        readOnly
                        className={clsx(
                          'h-10 w-full rounded-lg border border-white/10 bg-black/20 px-3 text-xs text-white/70',
                          'focus:outline-none'
                        )}
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyInvite();
                        }}
                        className={clsx(
                          'h-10 shrink-0 rounded-lg px-3 text-sm font-medium',
                          'bg-white/10 text-white/90 hover:bg-white/15 active:bg-white/20',
                          'transition-colors'
                        )}
                      >
                        {copyState === 'copied' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-neutral-900/40 p-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium uppercase tracking-wider text-white/40">
                        Status
                      </div>
                      <div className="mt-1 text-sm text-white/70">
                        {context ? (
                          <span className="font-mono tabular-nums">
                            {context.route}{context.movieId ? ` · ${context.movieId}` : ''}
                          </span>
                        ) : (
                          '—'
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        leaveParty();
                        setIsExpanded(false);
                      }}
                      className="h-10 rounded-lg px-3 text-sm font-medium text-white/80 hover:text-white bg-white/0 hover:bg-white/10 transition-colors"
                    >
                      Leave
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Dock bar */}
        <div
          className={clsx(
            'relative flex h-14 items-center justify-between gap-3 rounded-full px-3',
            dockChromeClass,
            'select-none cursor-pointer'
          )}
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') setIsExpanded((v) => !v);
          }}
        >
          {/* Left */}
          {isWatchPage ? (
            <IconButton
              title="Back to catalog"
              onClick={() => router.push('/')}
              className="bg-white/0 hover:bg-white/10"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.75} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
              </svg>
            </IconButton>
          ) : !isPartyActive ? (
            <div className="flex items-center gap-2">
              <IconButton
                title={isCreatingParty ? 'Creating party…' : 'Create party'}
                disabled={isCreatingParty}
                onClick={handleCreateParty}
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 4.5l.555 1.862a2.25 2.25 0 001.56 1.56l1.862.555-1.862.555a2.25 2.25 0 00-1.56 1.56L9.813 12l-.555-1.862a2.25 2.25 0 00-1.56-1.56L5.836 8.023l1.862-.555a2.25 2.25 0 001.56-1.56L9.813 4.5z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M17.25 9.75l.355 1.192a1.5 1.5 0 001.038 1.038l1.192.355-1.192.355a1.5 1.5 0 00-1.038 1.038l-.355 1.192-.355-1.192a1.5 1.5 0 00-1.038-1.038l-1.192-.355 1.192-.355a1.5 1.5 0 001.038-1.038l.355-1.192z" />
                </svg>
              </IconButton>
              <IconButton
                title="Edit nickname"
                onClick={() => setIsExpanded(true)}
              >
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 7.125L16.875 4.5" />
                </svg>
              </IconButton>
            </div>
          ) : (
            <div className="flex items-center gap-2 pl-1">
              <span
                className={clsx(
                  'relative inline-flex h-2 w-2 rounded-full',
                  isMaster ? 'bg-white/90' : 'bg-white/60'
                )}
              />
              <span className="text-xs font-medium tracking-tight text-white/70">
                Connected
              </span>
              {isMaster && (
                <span className="text-[10px] uppercase tracking-wider text-white/60">
                  Master
                </span>
              )}
            </div>
          )}

          {/* Center */}
          <div className="min-w-0 flex-1 px-2">
            {isWatchPage ? (
              <div className="truncate text-center text-sm font-medium tracking-tight text-white/90">
                {headline}
              </div>
            ) : isPartyActive ? (
              <div className="flex items-center justify-center gap-2">
                <span className="truncate text-sm font-medium tracking-tight text-white/85">
                  Watch Party
                </span>
                <span className="text-xs font-mono tabular-nums text-white/45">
                  {onlineCount}/{participants.length}
                </span>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-2">
                <span className="truncate text-sm font-medium tracking-tight text-white/80">
                  {nick}
                </span>
                <span className="text-xs text-white/35">
                  Dock
                </span>
              </div>
            )}
          </div>

          {/* Right */}
          {isWatchPage ? (
            <IconButton
              title={isPartyActive ? 'Party details' : 'Start a party'}
              onClick={() => {
                if (!isPartyActive) {
                  handleCreateParty();
                  return;
                }
                setIsExpanded(true);
              }}
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M18 20.25c0-2.9-2.686-5.25-6-5.25s-6 2.35-6 5.25" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 12.75a3.75 3.75 0 100-7.5 3.75 3.75 0 000 7.5z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M20.25 20.25c0-2.12-1.43-3.96-3.5-4.76" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5a3 3 0 10-1.145-5.77" />
              </svg>
            </IconButton>
          ) : isPartyActive ? (
            <div className="flex items-center gap-1">
              <IconButton title="Copy invite link" onClick={handleCopyInvite} disabled={!inviteUrl}>
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 7.5H6.75A2.25 2.25 0 004.5 9.75v10.5A2.25 2.25 0 006.75 22.5h10.5A2.25 2.25 0 0019.5 20.25V19" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 1.5h10.5A2.25 2.25 0 0120.75 3.75v10.5A2.25 2.25 0 0118.5 16.5H8A2.25 2.25 0 015.75 14.25V3.75A2.25 2.25 0 018 1.5z" />
                </svg>
              </IconButton>
              <IconButton title="Leave party" onClick={() => leaveParty()}>
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6A2.25 2.25 0 005.25 5.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9l3 3m0 0l-3 3m3-3H9" />
                </svg>
              </IconButton>
            </div>
          ) : (
            <div className="flex items-center gap-1 pr-1">
              <span className="h-1 w-10 rounded-full bg-white/10" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

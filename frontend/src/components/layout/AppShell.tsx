'use client';

import { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { clsx } from 'clsx';
import { TopBar } from '@/components/layout/TopBar';
import { Footer } from '@/components/layout/Footer';
import { UniversalDock } from '@/components/party/UniversalDock';

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isWatchPage = pathname?.startsWith('/watch');

  return (
    <div className="flex flex-col min-h-screen">
      <TopBar />
      <main
        className={clsx(
          'flex-1',
          isWatchPage ? 'pt-0' : 'pt-20'
        )}
      >
        {children}
      </main>
      <UniversalDock />
      <Footer />
    </div>
  );
}


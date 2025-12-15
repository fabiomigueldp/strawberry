import type { Metadata } from 'next';
import './globals.css';
import { AppShell } from '@/components/layout/AppShell';
import { SocketProvider } from '@/components/providers/SocketProvider';
import { IdentityProvider } from '@/components/providers/IdentityProvider';

export const metadata: Metadata = {
  title: 'Torbware Theater',
  description: 'Personal streaming and watch party application',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-black text-white antialiased">
        <IdentityProvider>
          <SocketProvider>
            <AppShell>{children}</AppShell>
          </SocketProvider>
        </IdentityProvider>
      </body>
    </html>
  );
}

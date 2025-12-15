import type { Metadata } from 'next';
import './globals.css';
import { TopBar } from '@/components/layout/TopBar';
import { PartyDock } from '@/components/party/PartyDock';
import { Footer } from '@/components/layout/Footer';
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
            <div className="flex flex-col min-h-screen">
              <TopBar />
              <main className="flex-1">
                {children}
              </main>
              <PartyDock />
              <Footer />
            </div>
          </SocketProvider>
        </IdentityProvider>
      </body>
    </html>
  );
}

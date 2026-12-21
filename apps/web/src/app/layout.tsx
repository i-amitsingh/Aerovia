import { SessionProvider } from '@/components/session-provider';
import { connection } from 'next/server';
import type { Metadata } from 'next';
import '@fontsource-variable/dm-sans/index.css';
import 'react-day-picker/style.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'AeroVia — Flights & Private Charters',
  description: 'Plan your next flight or private charter with AeroVia.',
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await connection();
  return (
    <html lang="en-IN">
      <body>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { AgentPlatformShell } from '@/components/AgentPlatformShell';
import './globals.css';

export const metadata: Metadata = {
  title: 'Support Agent Console',
  description: 'Review support conversations, agent decisions, and operating metrics',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Support Console',
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#FFFFFF',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      </head>
      <body className="bg-background text-text-primary min-h-screen">
        <Suspense fallback={children}>
          <AgentPlatformShell>
            {children}
          </AgentPlatformShell>
        </Suspense>
      </body>
    </html>
  );
}

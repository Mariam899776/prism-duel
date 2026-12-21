import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Prism Duel',
  description: 'Prism Duel is a two-player match-three duel: the same board, ninety seconds, highest score wins.',
  icons: {
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='22' fill='%2307080f'/%3E%3Cpath d='M50 14 86 50 50 86 14 50Z' fill='%23ff3b6b'/%3E%3Ccircle cx='50' cy='50' r='13' fill='%232ee6a8'/%3E%3C/svg%3E"
  }
};

export const viewport: Viewport = {
  themeColor: '#07080f',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

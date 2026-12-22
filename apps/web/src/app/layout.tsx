import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import './motion.css';
import { Portal } from './portal';

export const metadata: Metadata = {
  title: 'Ottervia',
  icons: { icon: '/ottervia-icon.png' },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CO">
      <body><Portal>{children}</Portal></body>
    </html>
  );
}

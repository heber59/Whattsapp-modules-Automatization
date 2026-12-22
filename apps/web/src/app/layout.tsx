import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { Portal } from './portal';

export const metadata: Metadata = {
  title: 'Ottervia',
  description: 'Ottervia: conversation and order automation for businesses on WhatsApp.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body><Portal>{children}</Portal></body>
    </html>
  );
}

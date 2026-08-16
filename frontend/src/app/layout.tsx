import type { Metadata } from 'next';
import './globals.css';
import Layout from '../components/Layout';
import { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'NEXUS Operator Console',
  description: 'NEXUS distributed workflow operator console',
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <Layout>{children}</Layout>
      </body>
    </html>
  );
}

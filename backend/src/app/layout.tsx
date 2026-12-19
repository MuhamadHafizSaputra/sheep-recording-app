import type { ReactNode } from 'react';

export const metadata = {
  title: 'Sheep Recording API',
  description: 'Backend API for IoT Sheep Weighing & Recording Platform',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body style={{ fontFamily: 'system-ui, sans-serif', margin: '2rem', color: '#111827' }}>
        {children}
      </body>
    </html>
  );
}

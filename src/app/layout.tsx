import type { Metadata, Viewport } from 'next';
import { Caveat, Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-sans',
  display: 'swap',
  adjustFontFallback: true,
  preload: true,
});

const caveat = Caveat({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-handwriting',
  display: 'swap',
  adjustFontFallback: true,
  preload: false,
});

export const metadata: Metadata = {
  title: 'Cinema Booking — IMAX Laser Auditorium',
  description: 'Interactive 3D cinema seat booking experience',
};

export const viewport: Viewport = {
  themeColor: '#000000',
  colorScheme: 'dark',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${caveat.variable}`}>
      <body className="antialiased selection:bg-sky-400/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}

import type { Metadata } from 'next';
import { Mona_Sans, JetBrains_Mono } from 'next/font/google';
import { ThemeProvider } from 'next-themes';
import { ThemeColor } from '@/components/theme-toggle';
import { Toaster } from 'sonner';
import { SiteAnalytics } from '@/components/site-analytics';
import './globals.css';

const monaSans = Mona_Sans({
  subsets: ['latin'],
  axes: ['wdth'],
  variable: '--font-mona-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  referrer: 'no-referrer',
  metadataBase: new URL('https://browserclaw.org'),
  title: {
    template: '%s | browserclaw.org',
    default: 'browserclaw.org — AI that browses for you',
  },
  description: 'Type what you want done. Watch AI do it in a real browser. Get a reusable skill.',
  icons: {
    icon: [{ url: '/icon.png', type: 'image/png' }],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${monaSans.variable} ${jetbrainsMono.variable} font-sans antialiased`}>
        <SiteAnalytics />
        <ThemeProvider attribute="class" defaultTheme="light" disableTransitionOnChange>
          <ThemeColor />
          {children}
          <Toaster
            position="top-right"
            richColors
            closeButton
            toastOptions={{ style: { borderRadius: 'var(--radius-xl)' } }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}

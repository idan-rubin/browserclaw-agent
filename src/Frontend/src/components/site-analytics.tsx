'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';

const gaId = process.env.NEXT_PUBLIC_GA_ID;

// Run launches use a full page load, so an existing analytics instance cannot
// observe a client-side navigation to a private URL.
export function SiteAnalytics() {
  const path = usePathname();
  if (gaId === undefined || !/^(G-[A-Z0-9]+|UA-\d+-\d+)$/.test(gaId) || /^\/(run|compare)(\/|$)/.test(path))
    return null;
  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />
      <Script id="gtag-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${gaId}');`}
      </Script>
    </>
  );
}

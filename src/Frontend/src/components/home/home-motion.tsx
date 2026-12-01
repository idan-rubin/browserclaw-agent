'use client';

import { useEffect, useRef } from 'react';

export function HomeMotion({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (root === null || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute('data-in', '');
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.1 },
    );
    for (const target of root.querySelectorAll('.reveal, .plates')) {
      if (target.getBoundingClientRect().top < window.innerHeight) target.setAttribute('data-in', '');
      else observer.observe(target);
    }
    root.setAttribute('data-motion', '');
    return () => {
      observer.disconnect();
      root.removeAttribute('data-motion');
    };
  }, []);

  return (
    <div ref={ref} className="home relative overflow-x-clip">
      {children}
    </div>
  );
}

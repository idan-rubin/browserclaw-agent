interface InlineLinkProps {
  href: string;
  children: React.ReactNode;
}

export function InlineLink({ href, children }: InlineLinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-heading underline decoration-foreground/30 underline-offset-4 transition-colors hover:decoration-primary"
    >
      {children}
    </a>
  );
}

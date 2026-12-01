interface Capability {
  title: string;
  description: string;
  art: React.ReactNode;
}

const CAPABILITIES: Capability[] = [
  {
    title: 'Compare across sites',
    description:
      'Open multiple pages, normalize messy info, and rank options by what actually matters: fees, policies, availability, not just price.',
    art: (
      <>
        <rect x="14" y="38" width="100" height="96" rx="12" fill="#ffd0a6" />
        <rect x="46" y="24" width="100" height="96" rx="12" fill="#feb47a" />
        <rect x="78" y="10" width="100" height="96" rx="12" fill="#fff8f1" />
        <path d="M92 32h44M92 48h66M92 64h52M92 80h60" />
        <circle cx="162" cy="30" r="5" fill="#f97316" stroke="none" />
        <path d="M184 40h12M184 66h12M184 92h12" strokeDasharray="2 5" />
        <rect x="202" y="30" width="50" height="20" rx="10" fill="#f97316" stroke="none" />
        <path d="m216 40 4 4 8-8" stroke="#2a0e04" strokeWidth="2" />
        <rect x="202" y="56" width="38" height="20" rx="10" fill="#feb47a" />
        <rect x="202" y="82" width="26" height="20" rx="10" fill="#fff8f1" />
      </>
    ),
  },
  {
    title: 'Navigate the confusing',
    description:
      'Government forms, insurance portals, visa workflows, building applications. The painful web tasks you keep putting off.',
    art: (
      <>
        <rect x="24" y="10" width="124" height="130" rx="14" fill="#fff8f1" />
        <rect x="40" y="26" width="92" height="18" rx="6" fill="#ffd0a6" />
        <rect x="40" y="54" width="92" height="18" rx="6" fill="#ffd0a6" />
        <rect x="40" y="82" width="92" height="18" rx="6" fill="#feb47a" />
        <rect x="40" y="112" width="52" height="18" rx="9" fill="#f97316" stroke="none" />
        <path d="m120 32 3 3 6-6M120 60l3 3 6-6" />
        <path d="M236 28c-34 0-18 34-50 34s-10 29-34 29" strokeDasharray="3 6" />
        <circle cx="186" cy="62" r="4" fill="#f97316" stroke="none" />
        <path d="M228 12l20 12-9 2 5 9-4 2-5-9-6 6z" fill="#2a0e04" stroke="#fff8f1" strokeWidth="1.2" />
      </>
    ),
  },
  {
    title: 'Get a reusable skill',
    description:
      'Every run exports a structured skill file. Run it again tomorrow, share it with your team, or build on it.',
    art: (
      <>
        <path d="M44 10h66l30 30v100H44z" fill="#fff8f1" />
        <path d="M110 10v30h30" fill="#feb47a" />
        <path d="m76 72-13 13 13 13M108 72l13 13-13 13M98 64l-12 42" />
        <rect x="62" y="116" width="60" height="14" rx="7" fill="#ffd0a6" />
        <path d="M232 86a30 30 0 1 1-9-21" />
        <path d="M226 48v18h-18" />
        <circle cx="202" cy="86" r="7" fill="#f97316" stroke="none" />
        <path d="M150 86h14" strokeDasharray="2 5" />
      </>
    ),
  },
];

export function Capabilities() {
  return (
    <div className="stagger mt-4 grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-4">
      {CAPABILITIES.map((capability) => (
        <div key={capability.title} className="reveal rounded-[28px] border border-border bg-card px-3 pb-[30px] pt-3">
          <div className="grid h-[190px] place-items-center rounded-[18px] bg-accent">
            <svg
              viewBox="0 0 260 150"
              fill="none"
              stroke="#d2540a"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="w-[230px] max-w-[80%]"
              aria-hidden
            >
              {capability.art}
            </svg>
          </div>
          <h3 className="display mx-[18px] mt-6 text-[23px] font-semibold leading-[1.1] tracking-[-0.01em] text-heading">
            {capability.title}
          </h3>
          <p className="mx-[18px] mt-2.5 text-base text-muted-foreground">{capability.description}</p>
        </div>
      ))}
    </div>
  );
}

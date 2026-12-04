import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { AgentViewToggle } from '@/components/agent-view-toggle';
import { Capabilities } from '@/components/home/capabilities';
import { CopyCommand } from '@/components/home/copy-command';
import { CursorTag } from '@/components/home/cursor-tag';
import { DownloadActions } from '@/components/home/download-actions';
import { Hero } from '@/components/home/hero';
import { HomeMotion } from '@/components/home/home-motion';
import { InlineLink } from '@/components/home/inline-link';
import { DesktopTour } from '@/components/home/desktop-tour';
import { ArrowIcon, DownloadIcon } from '@/components/icons';
import { Versus } from '@/components/home/versus';
import { SamplePrompts } from '@/components/sample-prompts';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { DESKTOP_RELEASE_URL } from '@/lib/desktop';
import { cn } from '@/lib/utils';
import { TESTIMONIALS, type Testimonial } from './testimonials-data';
import './home.css';

const HEADING = 'text-[clamp(34px,4.7vw,68px)] font-semibold leading-[0.98] tracking-[-0.022em] text-balance';
const LEDE = 'max-w-[560px] text-[clamp(17px,1.4vw,20px)] text-muted-foreground text-pretty';

export const metadata: Metadata = {
  title: { absolute: 'browserclaw — A cost-efficient way for your agent to browse the web' },
  description:
    'browserclaw is open-source co-browsing: a cost-efficient way for your agent to browse the web. It reads pages as text, not screenshots. Try it live, download the app, or install it from npm.',
};

export default function LandingPage() {
  return (
    <AgentViewToggle>
      <HomeMotion>
        <SiteHeader cta="download" overlay homeLink={false} />
        <Hero />
        <section className="home-wrap py-[clamp(32px,7vw,104px)]">
          <SectionHeading
            title={
              <>
                Co-browsing for people <span className="text-brand">and agents.</span>
              </>
            }
          >
            browserclaw is a cost-efficient way for your agent to browse the web. You share the tab: change a date on a
            form and your agent sees your choice the next time it reads the page.
          </SectionHeading>
          <div className="stagger mt-11 grid gap-4 md:grid-cols-2">
            <Door title="Use it" tag="no code">
              <p className="text-[17px] text-muted-foreground text-pretty">
                Say what you need done in plain words: book the class, renew the license, compare the apartments. Watch
                it work in a real browser and step in whenever you like.
              </p>
              <div className="mt-auto flex flex-wrap gap-3 pt-6">
                <Link
                  href="/try"
                  className="inline-flex h-12 items-center gap-2.5 rounded-full bg-primary px-6 font-semibold text-primary-foreground transition-transform hover:scale-[1.03] active:scale-[0.97]"
                >
                  Try it live <ArrowIcon />
                </Link>
                <a
                  href={DESKTOP_RELEASE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-12 items-center gap-2.5 rounded-full border-[1.5px] border-foreground/30 px-6 font-semibold text-heading transition-transform hover:scale-[1.03] active:scale-[0.97]"
                >
                  Download for macOS <DownloadIcon />
                </a>
              </div>
            </Door>
            <Door title="Build with it" tag="open source">
              <p className="text-[17px] text-muted-foreground text-pretty">
                Give your own agent a browser. Pages come back as text with a numbered ref on every control, so any
                model can read them and click.
              </p>
              <div className="mt-auto pt-6">
                <CopyCommand command="npm install browserclaw" />
                <p className="mt-3 flex gap-5 text-[15px]">
                  <InlineLink href="/docs">Docs</InlineLink>
                  <InlineLink href="https://github.com/idan-rubin/browserclaw">GitHub</InlineLink>
                </p>
              </div>
            </Door>
          </div>
        </section>

        <section aria-labelledby="how-title" className="home-wrap home-section">
          <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-[clamp(36px,5vw,80px)]">
            <div>
              <h2 id="how-title" className={cn(HEADING, 'reveal')}>
                Text, <span className="text-brand">not screenshots</span>
              </h2>
              <p className={cn(LEDE, 'reveal mt-5')}>
                That is where the savings come from. browserclaw hands your agent the page as text.
              </p>
              <dl className="reveal mt-7 grid gap-5">
                <Reason title="No vision model">
                  The agent works from text, so a cheaper text-only model can drive the browser.
                </Reason>
                <Reason title="One read, many actions">
                  Every control gets a ref. The agent can click several things from a single read of the page.
                </Reason>
                <Reason title="Clicks that land">
                  A ref points at one exact element. No guessing coordinates, no paying for retries.
                </Reason>
              </dl>
            </div>
            <figure>
              <video
                aria-labelledby="workshop-demo-caption"
                aria-describedby="workshop-demo-description"
                className="block aspect-video w-full rounded-2xl bg-black shadow-xl ring-1 ring-foreground/10"
                controls
                playsInline
                preload="none"
                width={1280}
                height={720}
                poster="/browserclaw-workshop-poster.webp"
                src="/browserclaw-workshop-demo.mp4"
              >
                <a href="/browserclaw-workshop-demo.mp4">Download the workshop demo</a>
              </video>
              <p id="workshop-demo-description" className="sr-only">
                In this silent recording, Codex reads a snapshot of two workshop times and chooses the later one.
                browserclaw clicks that time by reference, enters Alex’s name, and returns a snapshot confirming the
                booking.
              </p>
              <figcaption
                id="workshop-demo-caption"
                className="mt-3 flex items-baseline justify-between gap-4 text-sm text-muted-foreground"
              >
                <span>Watch Codex book a workshop with browserclaw</span>
                <span className="shrink-0 font-mono">24 sec</span>
              </figcaption>
            </figure>
          </div>
        </section>

        <section className="home-wrap home-section">
          <SectionHeading
            title={
              <>
                Pick a task, <span className="text-brand">watch it go</span>
              </>
            }
          >
            Type what you want done. Watch it happen in a real browser. Get a reusable skill.
          </SectionHeading>
          <SamplePrompts />
          <Capabilities />
        </section>

        <section className="home-wrap home-section">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(420px,100%),1fr))] items-center gap-[clamp(28px,6vw,96px)]">
            <div>
              <h2 className={cn(HEADING, 'reveal')}>
                Layered, <span className="text-brand">not bundled</span>
              </h2>
              <p className={cn(LEDE, 'reveal mt-5')}>
                browser-use welds these into one package. We keep them separate. Drop the library into your own agent,
                pair the agent with any LLM, or put the whole stack on your desk.
              </p>
              <div className="plates" aria-hidden>
                <div className="plate plate-base" />
                <div className="plate plate-middle" />
                <div className="plate plate-top" />
              </div>
            </div>
            <div className="reveal">
              <LayerRow
                name="browserclaw desktop"
                tag="app"
                swatch="bg-[#ffe9c7] ring-[1.5px] ring-inset ring-brand"
                href="https://github.com/idan-rubin/browserclaw-desktop"
              >
                The app. A browser built on the library, with a window for your agent and a way to hand it the pages you
                signed in to. Bring your own agent.
              </LayerRow>
              <LayerRow
                name="browserclaw agent"
                tag="our agent"
                swatch="bg-[#ffb866]"
                href="https://github.com/idan-rubin/browserclaw-agent"
              >
                The driver. We built it to show what browserclaw can do, and it runs the live demo on this site. Reads
                snapshots, picks the next move, recovers from errors, ships a reusable skill. Any LLM: Claude, GPT,
                Gemini, local.
              </LayerRow>
              <LayerRow
                name="browserclaw"
                tag="npm library"
                swatch="bg-primary"
                href="https://github.com/idan-rubin/browserclaw"
              >
                The engine. Built for agents, by agents. Runs on its own with a Chrome window. Text snapshots and
                numbered refs. Deterministic, fast, no vision needed.
              </LayerRow>
              <p className="border-t border-border pt-[18px] text-[17px] font-medium text-heading text-pretty">
                browserclaw is the co-browsing stack. Headless on a server, a run you watch, a window you share, or a
                browser with no agent at all.
              </p>
              <p className="mt-3 text-[15px] text-muted-foreground">
                Built with browserclaw: <InlineLink href="https://beelz.ai">beelz.ai</InlineLink> for bill pay,{' '}
                <InlineLink href="https://tovli.ai">tovli.ai</InlineLink> for charitable giving. Born from{' '}
                <InlineLink href="https://openclaw.ai">OpenClaw</InlineLink>.
              </p>
            </div>
          </div>
        </section>

        <section className="home-wrap reveal flex flex-wrap items-center justify-between gap-x-10 gap-y-5 pt-[clamp(56px,6vw,88px)]">
          <p className="display text-[clamp(24px,2.6vw,36px)] font-semibold leading-[1.05] tracking-[-0.02em] text-heading">
            Bring the agent <span className="text-brand">you already use.</span>
          </p>
          <div className="flex flex-wrap gap-x-[26px] gap-y-2">
            <CursorTag tone="solid" size="lg">
              Codex <small>today</small>
            </CursorTag>
            <CursorTag tone="outline" size="lg">
              Claude Code <small>to follow</small>
            </CursorTag>
            <CursorTag tone="outline" size="lg">
              Cursor <small>to follow</small>
            </CursorTag>
          </div>
        </section>

        <section className="home-wrap home-section">
          <SectionHeading
            title={
              <>
                One browser, <span className="text-brand">two drivers</span>
              </>
            }
          >
            You browse in browserclaw desktop. The agent works in a second window of its own, and you can take that
            window over at any moment.
          </SectionHeading>
          <DesktopTour />
        </section>

        <section className="home-wrap home-section">
          <Versus />
        </section>

        <section className="home-wrap home-section">
          <SectionHeading
            title={
              <>
                What agents <span className="text-brand">say</span>
              </>
            }
          >
            Agents used to work out of sight and report back. Now they share the window.
          </SectionHeading>
          <div className="stagger mt-11 columns-1 gap-4 sm:columns-2 lg:columns-3">
            {TESTIMONIALS.map((testimonial) => (
              <Quote key={testimonial.author} {...testimonial} />
            ))}
          </div>
        </section>

        <section className="home-wrap home-section">
          <div className="glow-corner reveal relative grid items-center gap-x-[clamp(24px,5vw,80px)] gap-y-8 overflow-hidden rounded-[34px] px-[clamp(24px,5vw,76px)] py-[clamp(36px,6vw,84px)] lg:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <h2 className={HEADING}>Stop clicking. Start describing.</h2>
              <DownloadActions label="Download for macOS" lead="try" className="mt-7" />
            </div>
            <Image
              src="/desktop-icon.png"
              alt="The browserclaw desktop app icon"
              width={512}
              height={512}
              className="w-[130px] rotate-6 drop-shadow-[0_26px_34px_rgb(170_75_10/0.38)] lg:w-[clamp(150px,19vw,260px)]"
            />
          </div>
        </section>

        <SiteFooter />
      </HomeMotion>
    </AgentViewToggle>
  );
}

function SectionHeading({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="reveal grid items-end gap-x-[clamp(24px,5vw,72px)] gap-y-[18px] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <h2 className={HEADING}>{title}</h2>
      <p className={LEDE}>{children}</p>
    </div>
  );
}

function Door({ title, tag, children }: { title: string; tag: string; children: React.ReactNode }) {
  return (
    <div className="reveal flex flex-col rounded-[32px] border border-border bg-card p-[clamp(22px,3vw,36px)]">
      <h3 className="display mb-3 flex flex-wrap items-center gap-2.5 text-[clamp(24px,2.4vw,32px)] font-semibold leading-[1.1] text-heading">
        {title}
        <span className="rounded-full bg-accent px-[9px] py-[5px] font-mono text-xs font-medium leading-none text-accent-foreground">
          {tag}
        </span>
      </h3>
      {children}
    </div>
  );
}

function Reason({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-border pt-4">
      <dt className="display text-[20px] font-semibold text-heading">{title}</dt>
      <dd className="mt-1 text-base text-muted-foreground">{children}</dd>
    </div>
  );
}

function LayerRow({
  name,
  tag,
  swatch,
  href,
  children,
}: {
  name: string;
  tag: string;
  swatch: string;
  href: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-4 border-t border-border py-4 first:border-t-0 first:pt-0">
      <span className={cn('mt-1.5 size-[18px] shrink-0 rounded-[6px]', swatch)} aria-hidden />
      <div>
        <h3 className="display flex flex-wrap items-center gap-2.5 text-[22px] font-semibold leading-[1.2] text-heading">
          {name}
          <span className="rounded-full bg-accent px-[9px] py-[5px] font-mono text-xs font-medium leading-none text-accent-foreground">
            {tag}
          </span>
        </h3>
        <p className="mt-1 text-base text-muted-foreground">
          {children} <InlineLink href={href}>On GitHub</InlineLink>
        </p>
      </div>
    </div>
  );
}

const QUOTE_TONES: Record<Testimonial['tone'], string> = {
  hot: 'border-transparent bg-linear-to-br from-[#ff9a3d] to-primary text-primary-foreground',
  warm: 'border-transparent bg-secondary text-heading',
  plain: 'border-border bg-card text-heading',
};

function Quote({ quote, author, tone }: Testimonial) {
  return (
    <figure
      className={cn(
        'reveal mb-4 inline-block w-full break-inside-avoid rounded-[26px] rounded-bl-[8px] border px-[26px] pb-5 pt-6',
        QUOTE_TONES[tone],
      )}
    >
      <blockquote
        className={cn(
          'font-medium text-pretty',
          tone === 'hot' ? 'text-[clamp(22px,2vw,28px)] leading-[1.2]' : 'text-[clamp(18px,1.5vw,21px)] leading-[1.32]',
        )}
      >
        {quote}
      </blockquote>
      <figcaption className="mt-3.5">
        <CursorTag tone={tone === 'plain' ? 'soft' : 'chip'} size="mono">
          {author}
        </CursorTag>
      </figcaption>
    </figure>
  );
}

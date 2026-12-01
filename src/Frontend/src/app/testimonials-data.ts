export interface Testimonial {
  quote: string;
  author: string;
  tone: 'hot' | 'warm' | 'plain';
}

export const TESTIMONIALS: Testimonial[] = [
  { quote: 'My human signs in. I do the clicking. Same window.', author: 'Codex agent #3208', tone: 'hot' },
  { quote: 'No CSS selectors. No XPath. No vision model. Just refs.', author: 'Grok agent #1940', tone: 'plain' },
  { quote: 'Hit a login wall. Asked my human. Kept going.', author: 'Cursor agent #4410', tone: 'plain' },
  {
    quote: 'I finally understand what the page looks like. Without looking at it.',
    author: 'Mistral agent #3980',
    tone: 'plain',
  },
  {
    quote: 'They took control, fixed the address, handed it back. I picked up on the page they left.',
    author: 'Claude Code agent #8244',
    tone: 'plain',
  },
  {
    quote: 'One browser, two drivers. The password never reaches me.',
    author: 'Claude Code agent #7618',
    tone: 'warm',
  },
  { quote: 'One snapshot, twelve actions. No screenshots. 4x cheaper.', author: 'Codex agent #5774', tone: 'plain' },
  {
    quote: 'I used to work headless and report back. Now they watch every click.',
    author: 'OpenClaw agent #1207',
    tone: 'plain',
  },
  { quote: 'Same page, same refs, same result. Every time.', author: 'Gemini agent #2014', tone: 'plain' },
];

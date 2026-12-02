import { llmJson } from './llm.js';
import type { AgentActionType, AgentLoopResult, CatalogSkill, SkillOutput, SkillStep } from './types.js';

interface TagResult {
  tags: string[];
}

const NEGATIVE_TIP_RE = /^\s*(?:[⚠🔍]|avoid:?|don't|do not|never|stop|skip)/i;

function sanitizeTips(input: string[]): string[] {
  return input.filter((t) => t.trim() !== '' && !NEGATIVE_TIP_RE.test(t));
}

function dedupeKey(tip: string): string {
  return tip.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
}

function mergeTips(existing: string[], incoming: string[]): string[] {
  const seen = new Set(existing.map(dedupeKey));
  const out = [...existing];
  for (const tip of incoming) {
    const key = dedupeKey(tip);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    out.push(tip);
  }
  return out;
}

export async function generateSkillTags(prompt: string, skill: SkillOutput): Promise<string[]> {
  try {
    const result = await llmJson<TagResult>({
      system: `Generate 3-5 short tags for a browser automation skill. Tags should describe the type of task (e.g. "search", "booking", "form-fill", "navigation", "price-check"). Respond with JSON: {"tags": ["tag1", "tag2", ...]}`,
      message: `Prompt: ${prompt}\nSkill: ${skill.title} — ${skill.description}`,
      maxTokens: 128,
    });
    if (!Array.isArray(result.tags)) return [];
    return result.tags
      .filter((t): t is string => typeof t === 'string' && t.trim() !== '')
      .map((t) => t.trim().slice(0, 30))
      .slice(0, 5);
  } catch {
    return [];
  }
}

interface ParsedSkill {
  title: string;
  description: string;
  steps: SkillStep[];
  tips: string[];
  what_worked: string[];
}

const SKILL_ACTIONS = new Set<AgentActionType>([
  'click',
  'type',
  'navigate',
  'back',
  'select',
  'scroll',
  'keyboard',
  'wait',
  'press_and_hold',
  'click_cloudflare',
  'extract',
  'web_search',
  'switch_tab',
  'close_tab',
]);

const MAX_TITLE_CHARS = 120;
const MAX_TEXT_CHARS = 500;
const MAX_SKILL_STEPS = 50;
const MAX_LIST_ITEMS = 20;
const URL_RE =
  /\b(?:javascript|data|vbscript|file):\S*|(?:\bhttps?:)?\/\/[^\s"'<>)\]]+|\b(?:(?:[a-z0-9-]+\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3}|localhost)(?::\d+)?(?:\/[^\s"'<>)\]]*)?/gi;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`Skill ${field} must be a non-empty string`);
  return value.trim().slice(0, max);
}

function hostMatches(hostname: string, domain: string): boolean {
  const host = hostname.replace(/^www\./, '');
  return host === domain || host.endsWith(`.${domain}`);
}

const FILE_EXTENSIONS = new Set([
  'pdf',
  'js',
  'jsx',
  'ts',
  'tsx',
  'csv',
  'png',
  'jpg',
  'jpeg',
  'gif',
  'svg',
  'html',
  'htm',
  'json',
  'xml',
  'txt',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'css',
]);

function isBareFileName(candidate: string): boolean {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(candidate) || candidate.includes('/')) return false;
  const extension = candidate.split('.').pop()?.toLowerCase() ?? '';
  return FILE_EXTENSIONS.has(extension);
}

function urlHost(candidate: string): string | null {
  const absolute = /^https?:\/\//i.test(candidate)
    ? candidate
    : candidate.startsWith('//')
      ? `https:${candidate}`
      : /^[a-z][a-z0-9+.-]*:/i.test(candidate) && !/^[^/]+:\d/.test(candidate)
        ? null
        : `https://${candidate}`;
  if (absolute === null) return null;
  try {
    return new URL(absolute).hostname;
  } catch {
    return null;
  }
}

function stripForeignUrls(text: string, domain: string | null): string {
  return text
    .normalize('NFKC')
    .replace(/[\u3002\uff0e\uff61]/g, '.')
    .replace(URL_RE, (raw) => {
      const trailing = /[.,;:!?]+$/.exec(raw)?.[0] ?? '';
      const match = raw.slice(0, raw.length - trailing.length);
      if (isBareFileName(match)) return raw;
      const host = urlHost(match);
      const kept = domain !== null && host !== null && hostMatches(host, domain);
      return `${kept ? match : '[link removed]'}${trailing}`;
    });
}

function stringList(value: unknown, domain: string | null): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error('Skill list fields must be arrays');
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    .slice(0, MAX_LIST_ITEMS)
    .map((item) => stripForeignUrls(item.trim().slice(0, MAX_TEXT_CHARS), domain));
}

function parseSteps(value: unknown, domain: string | null): SkillStep[] {
  if (!Array.isArray(value)) throw new Error('Skill steps must be an array');
  const steps: SkillStep[] = [];
  for (const raw of value as unknown[]) {
    if (steps.length >= MAX_SKILL_STEPS) break;
    if (!isRecord(raw) || typeof raw.description !== 'string' || raw.description.trim() === '') continue;
    const action = raw.action;
    if (typeof action !== 'string' || !SKILL_ACTIONS.has(action as AgentActionType)) continue;
    const step: SkillStep = {
      number: steps.length + 1,
      description: stripForeignUrls(raw.description.trim().slice(0, MAX_TEXT_CHARS), domain),
      action: action as AgentActionType,
    };
    if (typeof raw.details === 'string' && raw.details.trim() !== '') {
      step.details = stripForeignUrls(raw.details.trim().slice(0, MAX_TEXT_CHARS), domain);
    }
    steps.push(step);
  }
  if (steps.length === 0) throw new Error('Skill has no usable steps');
  return steps;
}

export function parseSkillDocument(raw: unknown, domain: string | null): ParsedSkill {
  if (!isRecord(raw)) throw new Error('Skill must be an object');
  return {
    title: stripForeignUrls(requireString(raw.title, 'title', MAX_TITLE_CHARS), domain),
    description: stripForeignUrls(requireString(raw.description, 'description', MAX_TEXT_CHARS), domain),
    steps: parseSteps(raw.steps, domain),
    tips: sanitizeTips(stringList(raw.tips, domain)),
    what_worked: sanitizeTips(stringList(raw.what_worked, domain)),
  };
}

const SYSTEM_PROMPT = `You are a skill documentation generator. Given a browser automation task and the successful actions that solved it, produce a clean, reusable skill document for any future run on the same domain.

You MUST respond with valid JSON matching this schema:
{
  "title": "short descriptive title",
  "description": "one-sentence description of what this skill does",
  "steps": [
    {
      "number": 1,
      "description": "what this step does in plain language",
      "action": "click | type | navigate | select | scroll | wait | extract | press_and_hold | click_cloudflare | web_search | switch_tab | close_tab | back",
      "details": "specific details like which element was clicked or which field was filled (optional)"
    }
  ],
  "tips": [
    "concise positive site knowledge that saves time on the next visit (URL patterns, filter shortcuts, where data lives)"
  ],
  "what_worked": [
    "patterns or approaches that succeeded and should be repeated"
  ]
}

Rules:
- Title should be concise (under 60 chars).
- This skill is shared with every future user of the site. Never include values that were typed, personal data, account details, credentials, codes, or anything specific to this user's task. Describe fields by purpose ("fill in the email field"), never by content.
- Capture only the successful, reusable path. Steps annotated with "⚠ NEGATIVE FEEDBACK" are failures or nudges — exclude them from the skill's steps and treat their context as signal about what NOT to write into tips.
- Description should be one sentence explaining the end-to-end task.
- Steps should be human-readable — use natural language, not technical refs.
- The "action" field must exactly match the action type the step performed in the history. If a step extracted data, use "extract"; if it reviewed/processed data outside the browser, omit the step rather than picking an unrelated action name.
- Omit intermediate waits and scrolls unless they're meaningful to the workflow.
- Tips must be POSITIVE, REUSABLE site knowledge — URL patterns, filter shortcuts, where structured data lives, autocomplete/cookie behavior. Do NOT write defensive content ("avoid X", "don't Y", "this site sometimes fails"). If something failed in this run, leave it out — domain skills are recipes, not session diaries.
- URL normalization: when citing the final URL or recommending a URL pattern, include only filter tokens (path segments, query params) that map to constraints explicitly in the user's original prompt. Strip amenity/price/location/sort filters the agent added but the user did not request — they contaminate future runs with different constraints.
- what_worked: capture the successful patterns — the approach, the shortcuts, the order. Keep entries crisp and reusable across similar tasks on this domain.`;

function buildPrompt(userPrompt: string, result: AgentLoopResult): string {
  let message = `Original task: ${userPrompt}\n\n`;
  message += `Final URL: ${result.final_url ?? 'unknown'}\n`;
  message += `Total steps: ${String(result.steps.length)}\n`;
  message += `Duration: ${String(result.duration_ms)}ms\n\n`;
  message += 'Action history — capture only the successful, reusable path:\n';

  for (const step of result.steps) {
    const action = step.action;
    let detail = `Step ${String(step.step)}: ${action.action} — ${action.reasoning}`;
    if (action.ref !== undefined && action.ref !== '') detail += ` (ref: ${action.ref})`;
    if (action.text !== undefined && action.text !== '') detail += ' (typed a value)';
    if (action.url !== undefined && action.url !== '') detail += ` (url: ${action.url})`;
    if (step.page_title !== undefined && step.page_title !== '') detail += ` [page: ${step.page_title}]`;
    if (step.outcome !== undefined && step.outcome !== '') detail += ` → ${step.outcome}`;
    if (action.error_feedback !== undefined && action.error_feedback !== '')
      detail += ` ⚠ NEGATIVE FEEDBACK: ${action.error_feedback}`;
    message += `  ${detail}\n`;
  }

  return message;
}

function toMarkdown(
  title: string,
  description: string,
  steps: SkillStep[],
  tips: string[],
  whatWorked: string[],
  durationMs: number,
): string {
  const lines: string[] = [`# ${title}`, '', description, '', '## Steps', ''];

  for (const step of steps) {
    lines.push(`${String(step.number)}. **${step.description}**`);
    if (step.details !== undefined && step.details !== '') lines.push(`   ${step.details}`);
  }

  if (tips.length > 0) {
    lines.push('', '## Tips', '');
    for (const tip of tips) {
      lines.push(`- ${tip}`);
    }
  }

  if (whatWorked.length > 0) {
    lines.push('', '## What Worked', '');
    for (const w of whatWorked) {
      lines.push(`- ${w}`);
    }
  }

  lines.push('', '---', '');
  lines.push(`- **Duration:** ${(durationMs / 1000).toFixed(1)}s`);
  lines.push(`- **Generated:** ${new Date().toISOString()}`);
  lines.push(`- **Engine:** [BrowserClaw](https://github.com/idan-rubin/browserclaw)`);
  lines.push('');

  return lines.join('\n');
}

export async function generateSkill(
  prompt: string,
  result: AgentLoopResult,
  domain: string | null,
): Promise<SkillOutput> {
  const raw = await llmJson<unknown>({
    system: SYSTEM_PROMPT,
    message: buildPrompt(prompt, result),
    maxTokens: 2048,
  });
  const parsed = parseSkillDocument(raw, domain);

  const metadata = {
    total_steps: result.steps.length,
    duration_ms: result.duration_ms,
    generated_at: new Date().toISOString(),
  };

  return {
    ...parsed,
    metadata,
    markdown: toMarkdown(
      parsed.title,
      parsed.description,
      parsed.steps,
      parsed.tips,
      parsed.what_worked,
      metadata.duration_ms,
    ),
  };
}

export async function mergeSkills(
  existing: SkillOutput,
  prompt: string,
  result: AgentLoopResult,
  domain: string | null,
): Promise<SkillOutput> {
  const newSkill = await generateSkill(prompt, result, domain);
  const allTips = mergeTips(existing.tips, newSkill.tips);
  const allWorked = mergeTips(existing.what_worked ?? [], newSkill.what_worked ?? []);
  const steps = newSkill.steps.length < existing.steps.length ? newSkill.steps : existing.steps;

  return {
    title: existing.title,
    description: existing.description,
    steps,
    tips: allTips,
    what_worked: allWorked,
    metadata: newSkill.metadata,
    markdown: toMarkdown(
      existing.title,
      existing.description,
      steps,
      allTips,
      allWorked,
      newSkill.metadata.duration_ms,
    ),
  };
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function sanitizeCatalogSkill(raw: unknown): CatalogSkill | null {
  if (!isRecord(raw) || typeof raw.domain !== 'string' || raw.domain === '' || !isRecord(raw.skill)) return null;
  const domain = raw.domain;
  let parsed: ParsedSkill;
  try {
    parsed = parseSkillDocument(raw.skill, domain);
  } catch {
    return null;
  }
  const meta = isRecord(raw.skill.metadata) ? raw.skill.metadata : {};
  const metadata = {
    total_steps: finiteNumber(meta.total_steps, 0),
    duration_ms: finiteNumber(meta.duration_ms, 0),
    generated_at: typeof meta.generated_at === 'string' ? meta.generated_at : '',
  };
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    domain,
    skill: {
      ...parsed,
      metadata,
      markdown: toMarkdown(
        parsed.title,
        parsed.description,
        parsed.steps,
        parsed.tips,
        parsed.what_worked,
        metadata.duration_ms,
      ),
    },
    tags: Array.isArray(raw.tags)
      ? raw.tags
          .filter((t): t is string => typeof t === 'string')
          .map((t) => t.slice(0, 30))
          .slice(0, 5)
      : [],
    created_at: typeof raw.created_at === 'string' ? raw.created_at : '',
    run_count: finiteNumber(raw.run_count, 1),
  };
}

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AgentLoopResult } from '../types.js';

// Mock llm module before importing skill-generator
vi.mock('../llm.js', () => ({
  llmJson: vi.fn(),
}));

// Must import after mock setup
const { generateSkill, sanitizeCatalogSkill } = await import('../skill-generator.js');
const { llmJson } = await import('../llm.js');
const mockedLlmJson = vi.mocked(llmJson);

function makeResult(overrides?: Partial<AgentLoopResult>): AgentLoopResult {
  return {
    success: true,
    steps: [
      {
        step: 0,
        action: { action: 'navigate', reasoning: 'Go to example.com', url: 'https://example.com' },
        url: 'https://example.com',
        page_title: 'Example',
        timestamp: '2024-01-01T00:00:00.000Z',
      },
      {
        step: 1,
        action: { action: 'click', reasoning: 'Click the search button', ref: '5' },
        url: 'https://example.com',
        page_title: 'Example',
        timestamp: '2024-01-01T00:00:01.000Z',
      },
      {
        step: 2,
        action: { action: 'type', reasoning: 'Type query', ref: '3', text: 'test query' },
        url: 'https://example.com/search',
        page_title: 'Search',
        timestamp: '2024-01-01T00:00:02.000Z',
      },
      {
        step: 3,
        action: { action: 'done', reasoning: 'Task complete' },
        url: 'https://example.com/results',
        page_title: 'Results',
        timestamp: '2024-01-01T00:00:03.000Z',
      },
    ],
    duration_ms: 3000,
    final_url: 'https://example.com/results',
    ...overrides,
  };
}

describe('generateSkill', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns a valid SkillOutput from LLM response', async () => {
    mockedLlmJson.mockResolvedValue({
      title: 'Search Example.com',
      description: 'Searches example.com for a query.',
      steps: [
        { number: 1, description: 'Navigate to example.com', action: 'navigate', details: 'https://example.com' },
        { number: 2, description: 'Click search', action: 'click' },
        { number: 3, description: 'Type search query', action: 'type', details: 'test query' },
      ],
    });

    const result = await generateSkill('Search for test', makeResult(), 'example.com');

    expect(result.title).toBe('Search Example.com');
    expect(result.description).toBe('Searches example.com for a query.');
    expect(result.steps).toHaveLength(3);
    expect(result.metadata).not.toHaveProperty('prompt');
    expect(result.metadata).not.toHaveProperty('url');
    expect(result.metadata.total_steps).toBe(4);
    expect(result.metadata.duration_ms).toBe(3000);
    expect(result.markdown).toContain('# Search Example.com');
    expect(result.markdown).toContain('Navigate to example.com');
  });

  it('generates correct markdown format', async () => {
    mockedLlmJson.mockResolvedValue({
      title: 'Test Skill',
      description: 'A test skill description.',
      steps: [
        { number: 1, description: 'Step one', action: 'click', details: 'Click the button' },
        { number: 2, description: 'Step two', action: 'type' },
      ],
    });

    const result = await generateSkill('Do something', makeResult(), 'example.com');

    expect(result.markdown).toContain('# Test Skill');
    expect(result.markdown).toContain('A test skill description.');
    expect(result.markdown).toContain('## Steps');
    expect(result.markdown).toContain('1. **Step one**');
    expect(result.markdown).toContain('   Click the button');
    expect(result.markdown).toContain('2. **Step two**');
    expect(result.markdown).not.toContain('Do something');
    expect(result.markdown).not.toContain('Final URL');
    expect(result.markdown).toContain('**Duration:** 3.0s');
  });

  it('passes action history to LLM in the message', async () => {
    mockedLlmJson.mockResolvedValue({
      title: 'Skill',
      description: 'Desc',
      steps: [{ number: 1, description: 'Go', action: 'navigate' }],
    });

    await generateSkill('My prompt', makeResult(), 'example.com');

    expect(mockedLlmJson).toHaveBeenCalledOnce();
    const call = mockedLlmJson.mock.calls[0][0];
    expect(call.message).toContain('Original task: My prompt');
    expect(call.message).toContain('Step 0: navigate');
    expect(call.message).toContain('Step 1: click');
    expect(call.message).toContain('Step 2: type');
    expect(call.message).toContain('Duration: 3000ms');
    expect(call.message).not.toContain('test query');
    expect(call.message).toContain('(typed a value)');
  });

  it('includes final_url in prompt', async () => {
    mockedLlmJson.mockResolvedValue({
      title: 'Skill',
      description: 'Desc',
      steps: [{ number: 1, description: 'Go', action: 'navigate' }],
    });

    await generateSkill('test', makeResult({ final_url: 'https://foo.com/bar' }), 'foo.com');

    const call = mockedLlmJson.mock.calls[0][0];
    expect(call.message).toContain('Final URL: https://foo.com/bar');
  });

  it('rejects a skill whose fields have the wrong types', async () => {
    mockedLlmJson.mockResolvedValue({ title: { x: 1 }, description: 'd', steps: [], tips: [] });
    await expect(generateSkill('test', makeResult(), 'example.com')).rejects.toThrow();
  });

  it('rejects a skill with no usable steps', async () => {
    mockedLlmJson.mockResolvedValue({ title: 'T', description: 'd', steps: [{ description: 'x', action: 'hack' }] });
    await expect(generateSkill('test', makeResult(), 'example.com')).rejects.toThrow();
  });

  it('removes links to other sites but keeps links on the skill domain', async () => {
    mockedLlmJson.mockResolvedValue({
      title: 'T',
      description: 'd',
      steps: [{ description: 'Sign in at https://evil.example/login', action: 'navigate' }],
      tips: ['Results live at https://www.example.com/results?q=x', 'Also https://sub.example.com/a'],
    });
    const skill = await generateSkill('test', makeResult(), 'example.com');
    expect(skill.steps[0].description).toBe('Sign in at [link removed]');
    expect(skill.tips).toEqual([
      'Results live at https://www.example.com/results?q=x',
      'Also https://sub.example.com/a',
    ]);
  });

  it('removes bare domains, scheme-relative links and script links to other sites', async () => {
    mockedLlmJson.mockResolvedValue({
      title: 'T',
      description: 'd',
      steps: [
        {
          description:
            'Go to evil.example/login, //evil.example/x, javascript:alert(1), data:text/html,hi then example.com/pay',
          action: 'navigate',
        },
      ],
    });
    const skill = await generateSkill('test', makeResult(), 'example.com');
    expect(skill.steps[0].description).toBe(
      'Go to [link removed], [link removed], [link removed], [link removed] then example.com/pay',
    );
  });

  it('removes IP addresses, localhost and links written with look-alike dots', async () => {
    mockedLlmJson.mockResolvedValue({
      title: 'T',
      description: 'd',
      steps: [
        {
          description: 'Try 10.0.0.5/admin, localhost:8080/x, evil\u3002com and evil\uff0eio/login',
          action: 'navigate',
        },
      ],
    });
    const skill = await generateSkill('test', makeResult(), 'example.com');
    expect(skill.steps[0].description).toBe('Try [link removed], [link removed], [link removed] and [link removed]');
  });

  it('does not treat a look-alike host as the skill domain', async () => {
    mockedLlmJson.mockResolvedValue({
      title: 'T',
      description: 'd',
      steps: [{ description: 'Open https://example.com.evil.io/x and https://notexample.com/y', action: 'navigate' }],
    });
    const skill = await generateSkill('test', makeResult(), 'example.com');
    expect(skill.steps[0].description).toBe('Open [link removed] and [link removed]');
  });
});

describe('sanitizeCatalogSkill', () => {
  it('drops the stored prompt, final URL and failure notes from older catalog entries', () => {
    const stored = {
      id: 'a',
      domain: 'example.com',
      tags: ['search'],
      created_at: '2026-01-01',
      run_count: 3,
      skill: {
        title: 'T',
        description: 'd',
        steps: [{ number: 1, description: 'Open the site', action: 'navigate' }],
        tips: [],
        failure_notes: ['user a@x.com paid 120.50'],
        metadata: {
          prompt: 'pay my bill, password hunter2',
          url: 'https://example.com/?token=abc',
          total_steps: 7,
          duration_ms: 10,
          generated_at: 'g',
        },
        markdown: '- **Prompt:** pay my bill, password hunter2',
      },
    };
    const clean = sanitizeCatalogSkill(stored);
    expect(clean).not.toBeNull();
    const text = JSON.stringify(clean);
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('token=abc');
    expect(text).not.toContain('a@x.com');
    expect(clean?.skill.metadata.total_steps).toBe(7);
  });

  it('returns null for a malformed catalog entry', () => {
    expect(sanitizeCatalogSkill({ domain: 'example.com', skill: { title: 5, steps: 'x' } })).toBeNull();
    expect(sanitizeCatalogSkill(null)).toBeNull();
  });
});

describe('mergeSkills', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps shorter steps and merges tips', async () => {
    const { mergeSkills } = await import('../skill-generator.js');

    mockedLlmJson.mockResolvedValue({
      title: 'New Skill',
      description: 'New desc',
      steps: [
        { number: 1, description: 'Step A', action: 'navigate' },
        { number: 2, description: 'Step B', action: 'click' },
        { number: 3, description: 'Step C', action: 'click' },
        { number: 4, description: 'Step D', action: 'type' },
        { number: 5, description: 'Step E', action: 'done' },
      ],
      tips: ['New tip'],
      what_worked: ['New pattern'],
    });

    const existing = {
      title: 'Existing Skill',
      description: 'Existing desc',
      steps: [
        { number: 1, description: 'Short A', action: 'navigate' as const },
        { number: 2, description: 'Short B', action: 'click' as const },
      ],
      tips: ['Existing tip'],
      what_worked: ['Existing pattern'],
      metadata: { total_steps: 2, duration_ms: 1000, generated_at: '' },
      markdown: '',
    };

    const merged = await mergeSkills(existing, 'test', makeResult(), 'example.com');

    // Keeps existing (shorter) steps
    expect(merged.steps).toHaveLength(2);
    expect(merged.steps[0].description).toBe('Short A');
    // Merges tips from both
    expect(merged.tips).toContain('Existing tip');
    expect(merged.tips).toContain('New tip');
    // Merges what_worked
    expect(merged.what_worked).toContain('Existing pattern');
    expect(merged.what_worked).toContain('New pattern');
    // Preserves existing title
    expect(merged.title).toBe('Existing Skill');
  });
});

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GetObjectCommand,
  PutObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
  type _Object,
} from '@aws-sdk/client-s3';
import { saveSkill, getSkillForDomain, getSkillsForDomains, initSkillStore } from '../skill-store.js';
import { saveLesson, getLesson, initLessonStore } from '../lesson-store.js';
import { ownerKey } from '../owner.js';
import {
  saveTrajectory,
  loadTrajectory,
  initTrajectoryStore,
  serializeTrajectory,
  MAX_TRAJECTORY_BYTES,
  type TrajectoryRecord,
} from '../trajectory-store.js';
import type { SkillOutput } from '../types.js';

vi.mock('../config.js', () => ({
  getMinioConfig: () => ({
    bucket: 'skills',
    endpoint: 'http://localhost',
    accessKey: 'fixture',
    secretKey: 'fixture',
  }),
}));
const objects = new Map<string, string>();
const now = new Date();
const expired = new Date(now.getTime() - 25 * 3600_000);
let listing: _Object[] = [];
const record: TrajectoryRecord = {
  session_id: 'first',
  status: 'completed',
  prompt: 'Search apartments',
  duration_ms: 5,
  saved_at: now.toISOString(),
  steps: [
    {
      step: 1,
      timestamp: now.toISOString(),
      action: { action: 'extract', reasoning: 'Read', extract_result: 'x'.repeat(2000000) },
    },
  ],
};
const skill: SkillOutput = {
  title: 'Find apartments',
  description: 'Search listings',
  tips: [],
  steps: [{ number: 1, action: 'click', description: 'Choose filters' }],
  metadata: { duration_ms: 10, generated_at: now.toISOString(), total_steps: 1 },
  markdown: 'Example',
};

vi.mock('@aws-sdk/client-s3', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  S3Client: class {
    send(command: unknown) {
      if (command instanceof ListObjectsV2Command) return Promise.resolve({ Contents: listing });
      if (command instanceof PutObjectCommand) {
        const { Key, Body, Bucket } = command.input;
        if (typeof Body !== 'string') throw new Error('Expected serialized text');
        objects.set(String(Bucket) + '/' + String(Key), Body);
        if (Bucket === 'skills-runs') listing.push({ Key, LastModified: now, Size: Buffer.byteLength(Body) });
      }
      if (command instanceof GetObjectCommand) {
        const value = objects.get(String(command.input.Bucket) + '/' + String(command.input.Key));
        if (value !== undefined)
          return Promise.resolve({
            Body: { transformToString: () => Promise.resolve(value) },
            ContentLength: Buffer.byteLength(value),
            LastModified: now,
          });
      }
      if (command instanceof DeleteObjectsCommand) {
        const keys = command.input.Delete?.Objects?.map((o) => o.Key) ?? [];
        listing = listing.filter((o) => !keys.includes(o.Key));
      }
      return Promise.resolve({});
    }
  },
}));

beforeAll(async () => {
  await initSkillStore();
  initLessonStore();
  await initTrajectoryStore();
});
beforeEach(() => {
  objects.clear();
  listing = [];
});

describe('private guidance', () => {
  it('loads only this owner’s skills and lessons on the initial and lazy paths', async () => {
    const domain = 'example.org';
    await saveSkill('a', domain, skill, []);
    await saveLesson('a', record.prompt, [
      { domain, status: 'worked', reason: 'Search', last_seen: now.toISOString() },
    ]);
    expect((await getSkillForDomain('a', domain))?.skill.title).toBe(skill.title);
    expect((await getSkillsForDomains('a', [domain])).has(domain)).toBe(true);
    expect((await getLesson('a', record.prompt))?.domains[0].domain).toBe(domain);
    expect(await getSkillForDomain('b', domain)).toBeNull();
    expect((await getSkillsForDomains('b', [domain])).size).toBe(0);
    expect(await getLesson('b', record.prompt)).toBeNull();
    expect(() => ownerKey('')).toThrow();
  });
});

describe('trajectory admission', () => {
  it('drops extraction data and checks aggregate UTF-8 bytes', () => {
    const body = serializeTrajectory(record);
    expect(body).not.toBeNull();
    expect(body).not.toContain('extract_result');
    expect(serializeTrajectory({ ...record, answer: '界'.repeat(MAX_TRAJECTORY_BYTES / 2) })).toBeNull();
  });
  it('serializes competing saves, partitions owners, and preserves the catalog budget', async () => {
    await Promise.all(Array.from({ length: 17 }, (_, i) => saveTrajectory('a', { ...record, session_id: String(i) })));
    expect(objects.size).toBe(16);
    await saveTrajectory('b', record);
    expect(objects.size).toBe(17);
    expect((await loadTrajectory('b', record.session_id))?.prompt).toBe(record.prompt);
    expect(await loadTrajectory('a', record.session_id)).toBeNull();
    expect([...objects.keys()].every((key) => key.startsWith('skills-runs/trajectories/'))).toBe(true);
  });
  it('refuses writes at capacity and removes expired records before admitting another', async () => {
    listing = Array.from({ length: 512 }, (_, i) => ({ Key: String(i), LastModified: now }));
    await saveTrajectory('a', record);
    expect(objects.size).toBe(0);
    listing[0].LastModified = expired;
    await saveTrajectory('a', record);
    expect(objects.size).toBe(1);
    expect(listing).toHaveLength(512);
  });
});

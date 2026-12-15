import { ownerKey } from './owner.js';
import {
  S3Client,
  CreateBucketCommand,
  HeadBucketCommand,
  GetObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getMinioConfig } from './config.js';
import type { CatalogSkill, SkillOutput } from './types.js';
import { sanitizeCatalogSkill } from './skill-generator.js';
import { logger } from './logger.js';

let s3: S3Client;
let bucket: string;

export async function initSkillStore(): Promise<void> {
  const config = getMinioConfig();
  bucket = config.bucket;

  s3 = new S3Client({
    endpoint: config.endpoint,
    region: 'us-east-1',
    credentials: {
      accessKeyId: config.accessKey,
      secretAccessKey: config.secretKey,
    },
    forcePathStyle: true,
  });

  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
    logger.info({ bucket }, 'Skill store ready');
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
    logger.info({ bucket }, 'Created skill store bucket');
  }
}

export function extractDomain(url: string): string {
  try {
    const hostname = new URL(url).hostname;
    return hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export async function getSkillForDomain(owner: string, domain: string): Promise<CatalogSkill | null> {
  if (domain === '') return null;

  try {
    const res = await s3.send(
      new GetObjectCommand({
        Bucket: bucket,
        Key: `owners/${ownerKey(owner)}/skills/${encodeURIComponent(domain)}.json`,
      }),
    );
    const raw = await res.Body?.transformToString();
    if (raw === undefined || raw === '') return null;
    const skill = sanitizeCatalogSkill(JSON.parse(raw));
    return skill?.domain === domain ? skill : null;
  } catch {
    return null;
  }
}

export async function getSkillsForDomains(owner: string, domains: string[]): Promise<Map<string, CatalogSkill>> {
  const results = new Map<string, CatalogSkill>();
  const fetches = domains.filter(Boolean).map(async (domain) => {
    try {
      const skill = await getSkillForDomain(owner, domain);
      if (skill) results.set(domain, skill);
    } catch {
      // skip domains that fail to fetch
    }
  });
  await Promise.all(fetches);
  return results;
}

export async function saveSkill(
  owner: string,
  domain: string,
  skill: SkillOutput,
  tags: string[],
  runCount?: number,
): Promise<void> {
  if (domain === '') return;

  const now = new Date().toISOString();

  const catalogSkill: CatalogSkill = {
    id: crypto.randomUUID(),
    domain,
    skill,
    tags,
    created_at: now,
    run_count: runCount ?? 1,
  };

  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: `owners/${ownerKey(owner)}/skills/${encodeURIComponent(domain)}.json`,
      Body: JSON.stringify(catalogSkill, null, 2),
      ContentType: 'application/json',
    }),
  );

  logger.info({ title: skill.title, domain, runCount: catalogSkill.run_count }, 'Saved skill');
}

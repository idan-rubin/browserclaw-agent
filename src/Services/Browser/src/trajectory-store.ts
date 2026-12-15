import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  NoSuchKey,
  ListObjectsV2Command,
  DeleteObjectsCommand,
  HeadBucketCommand,
  CreateBucketCommand,
} from '@aws-sdk/client-s3';
import { getMinioConfig } from './config.js';
import type { AgentStep } from './types.js';
import { ownerKey } from './owner.js';
import { logger } from './logger.js';

const KEY_PREFIX = 'trajectories/v2/';
export const MAX_TRAJECTORY_BYTES = 64 * 1024;
const MAX_RECORDS = 512;
const MAX_PER_OWNER = 16;
const RETENTION_MS = 24 * 60 * 60 * 1000;
const CONTENT_TYPE = 'application/json';

export const TRAJECTORY_STATUS = {
  completed: 'completed',
  failed: 'failed',
  canceledTimeout: 'canceled-timeout',
} as const;
export type TrajectoryStatus = (typeof TRAJECTORY_STATUS)[keyof typeof TRAJECTORY_STATUS];

export interface TrajectoryRecord {
  session_id: string;
  prompt: string;
  status: TrajectoryStatus;
  steps: AgentStep[];
  answer?: string;
  error?: string;
  duration_ms: number;
  saved_at: string;
}

let s3: S3Client;
let bucket: string;

export async function initTrajectoryStore(): Promise<void> {
  const config = getMinioConfig();
  bucket = config.bucket + '-runs';
  s3 = new S3Client({
    endpoint: config.endpoint,
    region: 'us-east-1',
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
    forcePathStyle: true,
  });
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }
  // Retention also runs during idle periods. Reads enforce the cutoff immediately.
  setInterval(
    () => {
      void pruneAndCount().catch((err: unknown) => {
        logger.warn({ err }, 'Could not expire old trajectories');
      });
    },
    60 * 60 * 1000,
  ).unref();
  logger.info({ bucket }, 'Trajectory store ready');
}

function keyFor(owner: string, sessionId: string): string {
  return `${KEY_PREFIX}${ownerKey(owner)}/${sessionId}.json`;
}

export function serializeTrajectory(record: TrajectoryRecord): string | null {
  const body = JSON.stringify({
    ...record,
    steps: record.steps.map(({ step, timestamp, action }) => ({
      step,
      timestamp,
      action: { action: action.action, reasoning: action.reasoning.slice(0, 256) },
    })),
  });
  return Buffer.byteLength(body) <= MAX_TRAJECTORY_BYTES ? body : null;
}

async function pruneAndCount(owner?: string): Promise<boolean> {
  const listing = await s3.send(
    new ListObjectsV2Command({ Bucket: bucket, Prefix: KEY_PREFIX, MaxKeys: MAX_RECORDS + 1 }),
  );
  if (listing.IsTruncated === true) return false;
  const cutoff = Date.now() - RETENTION_MS;
  const prefix = owner === undefined ? undefined : KEY_PREFIX + ownerKey(owner) + '/';
  const expired: { Key: string }[] = [];
  let total = 0;
  let bytes = 0;
  let owned = 0;
  for (const { Key, LastModified, Size } of listing.Contents ?? []) {
    if (Key !== undefined && LastModified !== undefined && LastModified.getTime() <= cutoff) {
      expired.push({ Key });
    } else {
      total++;
      bytes += Size ?? MAX_TRAJECTORY_BYTES;
      if (prefix !== undefined && Key?.startsWith(prefix) === true) owned++;
    }
  }
  if (expired.length > 0) {
    const result = await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: expired } }));
    if ((result.Errors?.length ?? 0) > 0) return false;
  }
  const budget = MAX_RECORDS * MAX_TRAJECTORY_BYTES;
  if (bytes > budget * 0.8) logger.warn({ bytes, budget, total }, 'Trajectory store nearing capacity');
  return total < MAX_RECORDS && owned < MAX_PER_OWNER && bytes + MAX_TRAJECTORY_BYTES <= budget;
}

// The browser service has one replica. Serialize admission with the corresponding write.
let writer = Promise.resolve();

export async function saveTrajectory(owner: string, record: TrajectoryRecord): Promise<void> {
  const body = serializeTrajectory(record);
  if (body === null) {
    logger.warn('Trajectory exceeds the size limit');
    return;
  }
  writer = writer
    .then(async () => {
      if (!(await pruneAndCount(owner))) {
        logger.warn('Trajectory storage quota reached');
        return;
      }
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: keyFor(owner, record.session_id),
          Body: body,
          ContentType: CONTENT_TYPE,
        }),
      );
    })
    .catch((err: unknown) => {
      logger.warn({ err }, 'Failed to save trajectory');
    });
  return writer;
}

export async function loadTrajectory(owner: string, sessionId: string): Promise<TrajectoryRecord | null> {
  try {
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: keyFor(owner, sessionId) }));
    if (
      res.Body === undefined ||
      res.ContentLength === undefined ||
      res.ContentLength > MAX_TRAJECTORY_BYTES ||
      res.LastModified === undefined ||
      res.LastModified.getTime() <= Date.now() - RETENTION_MS
    )
      return null;
    const body = await res.Body.transformToString();
    return JSON.parse(body) as TrajectoryRecord;
  } catch (err) {
    if (err instanceof NoSuchKey) return null;
    logger.warn({ err, sessionId }, 'Failed to load trajectory');
    return null;
  }
}

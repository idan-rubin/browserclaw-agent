import { createHash, createHmac, randomBytes } from 'node:crypto';

export function ownerKey(owner: string): string {
  if (!owner) throw new Error('Missing storage owner');
  return createHash('sha256').update(owner).digest('hex');
}

export function displayTicket(owner: string, secret: string): string {
  const expires = String(Date.now() + 60_000);
  const nonce = randomBytes(16).toString('hex');
  const signature = createHmac('sha256', secret)
    .update('display:' + owner + ':' + expires + ':' + nonce)
    .digest('hex');
  return [expires, nonce, signature].join('.');
}

import { Server } from 'proxy-chain';
import { logger } from './logger.js';

const COUNTRY = 'us';
const STICKY_LIFETIME = '30m';

const RESIDENTIAL_DOMAINS = (process.env.RESIDENTIAL_DOMAINS ?? '')
  .split(',')
  .map((d) => d.trim().toLowerCase().replace(/\.$/, ''))
  .filter((d) => d.length > 0);

interface ProxyConfig {
  host: string;
  port: string;
  user: string;
  pass: string;
}

function readConfig(): ProxyConfig | null {
  const host = process.env.IPROYAL_HOST;
  const port = process.env.IPROYAL_PORT;
  const user = process.env.IPROYAL_USERNAME;
  const pass = process.env.IPROYAL_PASSWORD;
  if (
    host === undefined ||
    port === undefined ||
    user === undefined ||
    pass === undefined ||
    host.length === 0 ||
    port.length === 0 ||
    user.length === 0 ||
    pass.length === 0
  ) {
    return null;
  }
  return { host, port, user, pass };
}

export function residentialHost(hostname: string, domains = RESIDENTIAL_DOMAINS): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return domains.some((domain) => host === domain || host.endsWith('.' + domain));
}

export function shouldProxyUrl(url: string): boolean {
  if (readConfig() === null) return false;
  const parsed = URL.parse(url);
  return (
    parsed !== null && (parsed.protocol === 'http:' || parsed.protocol === 'https:') && residentialHost(parsed.hostname)
  );
}

export interface SessionProxy {
  url: string;
  close: () => Promise<void>;
}

export function logProxyConfigStatus(): void {
  const configured = readConfig() !== null;
  const domains = RESIDENTIAL_DOMAINS;
  if (configured && domains.length > 0) {
    logger.info({ domains, country: COUNTRY }, 'Residential proxy configured');
  } else if (configured && domains.length === 0) {
    logger.warn('IPROYAL_* are set but RESIDENTIAL_DOMAINS is empty — proxy will never fire');
  } else if (!configured && domains.length > 0) {
    logger.warn({ domains }, 'RESIDENTIAL_DOMAINS is set but IPROYAL_* env vars are missing — proxy will never fire');
  } else {
    logger.info('Residential proxy disabled (IPROYAL_* unset)');
  }
}

export async function startSessionProxy(sessionToken: string): Promise<SessionProxy> {
  const config = readConfig();
  if (config === null) {
    throw new Error('Residential proxy requested but IPROYAL_* env vars are not set');
  }
  const stickyPass = `${config.pass}_country-${COUNTRY}_session-${sessionToken}_lifetime-${STICKY_LIFETIME}`;
  const upstreamUrl = `http://${encodeURIComponent(config.user)}:${encodeURIComponent(stickyPass)}@${config.host}:${config.port}`;
  const server = new Server({
    host: '127.0.0.1',
    port: 0,
    prepareRequestFunction: ({ hostname }) => ({
      upstreamProxyUrl: residentialHost(hostname) ? upstreamUrl : null,
    }),
  });
  await server.listen();
  const localUrl = `http://127.0.0.1:${String(server.port)}`;
  logger.info({ sessionToken, localUrl, country: COUNTRY, upstreamHost: config.host }, 'Started residential proxy');
  return {
    url: localUrl,
    close: async () => {
      try {
        await server.close(true);
      } catch (err) {
        logger.error({ sessionToken, err }, 'Failed to close residential proxy');
      }
    },
  };
}

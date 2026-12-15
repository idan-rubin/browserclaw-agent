import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3100';

export default defineConfig({
  testDir: './tests',
  use: { baseURL },
  webServer: {
    cwd: 'src/Frontend',
    command: process.env.CI ? 'node .next/standalone/server.js' : 'pnpm run dev --hostname 127.0.0.1 --port 3100',
    url: baseURL,
    env: {
      HOSTNAME: '127.0.0.1',
      PORT: '3100',
      COMPARE_ENABLED: 'true',
      COMPARE_GUID: 'ui-test',
      BROWSER_INTERNAL_TOKEN: 'fixture-secret',
    },
  },
});

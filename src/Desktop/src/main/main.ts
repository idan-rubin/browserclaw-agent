import { app, BrowserWindow, ipcMain } from 'electron';
import { join } from 'node:path';
import type {
  AppState,
  PublicSettings,
  RunEvent,
  ServiceState,
  SettingsUpdate,
  StartRunRequest,
  StartRunResult,
} from '../shared/api';
import { isProviderId, PROVIDERS } from './catalog';
import { RunManager } from './runs';
import { AgentService } from './service';
import { SettingsStore } from './settings';

const MAX_PROMPT_CHARS = 10_000;
const MAX_REPLY_CHARS = 10_000;
const RUN_ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

// Test seam: the end-to-end test gives each launch its own data folder.
if (process.env.BROWSERCLAW_DESKTOP_TEST === '1') {
  const dir = process.env.BROWSERCLAW_DESKTOP_USER_DATA;
  if (dir !== undefined && dir !== '') app.setPath('userData', dir);
}

let window: BrowserWindow | null = null;

function send(channel: 'run:event', payload: RunEvent): void;
function send(channel: 'service:state', payload: ServiceState): void;
function send(channel: string, payload: unknown): void {
  if (window !== null && !window.isDestroyed()) window.webContents.send(channel, payload);
}

const service = new AgentService();
const runs = new RunManager(service, (event) => {
  send('run:event', event);
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireText(value: unknown, name: string, maxChars: number): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${name} is required.`);
  const trimmed = value.trim();
  if (trimmed.length > maxChars) throw new Error(`${name} is too long.`);
  return trimmed;
}

function requireRunId(value: unknown): string {
  if (typeof value !== 'string' || !RUN_ID_PATTERN.test(value)) throw new Error('Unknown task.');
  return value;
}

function optionalHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new Error('The start page must be a full address, such as https://example.com.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('The start page must start with http:// or https://.');
  }
  return parsed.toString();
}

function registerIpc(settings: SettingsStore): void {
  ipcMain.handle('app:get-state', async (): Promise<AppState> => ({
    version: app.getVersion(),
    service: service.getState(),
    providers: PROVIDERS,
    settings: await settings.getPublic(),
  }));

  ipcMain.handle('settings:save', async (_event, raw: unknown): Promise<PublicSettings> => {
    if (!isRecord(raw) || !isProviderId(raw.provider) || typeof raw.model !== 'string') {
      throw new Error('Choose a provider and a model.');
    }
    const update: SettingsUpdate = { provider: raw.provider, model: raw.model };
    if (typeof raw.apiKey === 'string' && raw.apiKey.trim() !== '') update.apiKey = raw.apiKey;
    return await settings.update(update);
  });

  ipcMain.handle('run:start', async (_event, raw: unknown): Promise<StartRunResult> => {
    if (!isRecord(raw)) throw new Error('Describe the task first.');
    const request: StartRunRequest = { prompt: requireText(raw.prompt, 'The task', MAX_PROMPT_CHARS) };
    const url = optionalHttpUrl(raw.url);
    if (url !== undefined) request.url = url;

    if (service.getState().status !== 'ready') throw new Error('The agent service is not running yet.');
    const llm = await settings.getLlmConfig();
    if (llm === null) throw new Error('Add an API key for the selected provider first.');
    return { runId: await runs.start(request, llm) };
  });

  ipcMain.handle('run:respond', async (_event, runId: unknown, reply: unknown): Promise<void> => {
    await runs.respond(requireRunId(runId), requireText(reply, 'Your reply', MAX_REPLY_CHARS));
  });

  ipcMain.handle('run:stop', async (_event, runId: unknown): Promise<void> => {
    await runs.stop(requireRunId(runId));
  });
}

function createWindow(): void {
  const created = new BrowserWindow({
    width: 1080,
    height: 800,
    minWidth: 860,
    minHeight: 560,
    show: false,
    title: 'browserclaw',
    webPreferences: {
      preload: join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  window = created;
  created.once('ready-to-show', () => {
    created.show();
  });
  created.on('closed', () => {
    if (window === created) window = null;
  });
  // The window only ever shows the app's own page: no navigation and no popups.
  created.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  created.webContents.on('will-navigate', (event) => {
    event.preventDefault();
  });
  void created.loadFile(join(__dirname, '..', 'web', 'renderer', 'index.html'));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window === null) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    runs.stopAll();
    service.stop();
  });

  void app.whenReady().then(() => {
    registerIpc(new SettingsStore());
    service.onState((state) => {
      send('service:state', state);
    });
    createWindow();
    void service.start();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

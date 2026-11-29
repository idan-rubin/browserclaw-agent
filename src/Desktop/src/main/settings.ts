import { app, safeStorage } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { ProviderId, PublicSettings, SettingsUpdate } from '../shared/api';
import { DEFAULT_PROVIDER, defaultModel, isProviderId, modelsFor } from './catalog';

interface StoredSettings {
  provider: ProviderId;
  model: string;
  /** API keys encrypted by the OS keychain (safeStorage), base64-encoded, one per provider. */
  apiKeys: Partial<Record<ProviderId, string>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function defaults(): StoredSettings {
  return { provider: DEFAULT_PROVIDER, model: defaultModel(DEFAULT_PROVIDER), apiKeys: {} };
}

/**
 * Model choice and API keys. Keys are encrypted with the OS keychain before they touch
 * disk and are only ever decrypted in the main process, when a run starts.
 */
export class SettingsStore {
  private data: StoredSettings;
  /** Used only when the OS offers no keychain: keys then live for this session only. */
  private readonly memoryKeys = new Map<ProviderId, string>();
  private readonly file: string;

  constructor() {
    this.file = join(app.getPath('userData'), 'settings.json');
    this.data = this.load();
  }

  private load(): StoredSettings {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(this.file, 'utf8'));
    } catch {
      return defaults();
    }
    if (!isRecord(parsed)) return defaults();

    const provider = isProviderId(parsed.provider) ? parsed.provider : DEFAULT_PROVIDER;
    const model =
      typeof parsed.model === 'string' && modelsFor(provider).includes(parsed.model)
        ? parsed.model
        : defaultModel(provider);
    const apiKeys: Partial<Record<ProviderId, string>> = {};
    if (isRecord(parsed.apiKeys)) {
      for (const [name, value] of Object.entries(parsed.apiKeys)) {
        if (isProviderId(name) && typeof value === 'string' && value !== '') apiKeys[name] = value;
      }
    }
    return { provider, model, apiKeys };
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    writeFileSync(this.file, JSON.stringify(this.data, null, 2), { mode: 0o600 });
  }

  private keychainAvailable(): Promise<boolean> {
    return safeStorage.isAsyncEncryptionAvailable();
  }

  async getApiKey(provider: ProviderId): Promise<string | null> {
    const inMemory = this.memoryKeys.get(provider);
    if (inMemory !== undefined) return inMemory;
    const stored = this.data.apiKeys[provider];
    if (stored === undefined || !(await this.keychainAvailable())) return null;
    try {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(stored, 'base64'));
      if (shouldReEncrypt) {
        // The OS rotated its key: store the value again under the new one.
        this.data.apiKeys[provider] = (await safeStorage.encryptStringAsync(result)).toString('base64');
        this.save();
      }
      return result;
    } catch {
      return null;
    }
  }

  async getPublic(): Promise<PublicSettings> {
    return {
      provider: this.data.provider,
      model: this.data.model,
      hasApiKey: (await this.getApiKey(this.data.provider)) !== null,
      keyStorage: (await this.keychainAvailable()) ? 'keychain' : 'memory',
    };
  }

  /** The provider, model and key the next run will use, or null when no key is saved. */
  async getLlmConfig(): Promise<{ provider: ProviderId; model: string; api_key: string } | null> {
    const apiKey = await this.getApiKey(this.data.provider);
    if (apiKey === null) return null;
    return { provider: this.data.provider, model: this.data.model, api_key: apiKey };
  }

  async update(update: SettingsUpdate): Promise<PublicSettings> {
    this.data.provider = update.provider;
    this.data.model = modelsFor(update.provider).includes(update.model) ? update.model : defaultModel(update.provider);

    const apiKey = update.apiKey?.trim();
    if (apiKey !== undefined && apiKey !== '') {
      if (await this.keychainAvailable()) {
        this.data.apiKeys[update.provider] = (await safeStorage.encryptStringAsync(apiKey)).toString('base64');
        this.memoryKeys.delete(update.provider);
      } else {
        this.memoryKeys.set(update.provider, apiKey);
      }
    }
    this.save();
    return this.getPublic();
  }
}

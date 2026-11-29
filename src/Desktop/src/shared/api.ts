// Types shared by the main process, the preload bridge and the renderer.
// Types only: nothing in this file exists at runtime.

export type ProviderId = 'anthropic' | 'openai' | 'gemini';

export interface ModelOption {
  value: string;
  label: string;
}

export interface ProviderOption {
  value: ProviderId;
  label: string;
  models: ModelOption[];
}

/** Settings as the renderer sees them. The API key itself never leaves the main process. */
export interface PublicSettings {
  provider: ProviderId;
  model: string;
  hasApiKey: boolean;
  /** Where the key is kept: the OS keychain, or memory only when no keychain is available. */
  keyStorage: 'keychain' | 'memory';
}

export interface SettingsUpdate {
  provider: ProviderId;
  model: string;
  /** Omit to keep the key already saved for this provider. */
  apiKey?: string;
}

export type ServiceState = { status: 'starting' } | { status: 'ready' } | { status: 'failed'; error: string };

export interface AppState {
  version: string;
  service: ServiceState;
  providers: ProviderOption[];
  settings: PublicSettings;
}

export interface StartRunRequest {
  prompt: string;
  url?: string;
}

export interface StartRunResult {
  runId: string;
}

export type RunEvent =
  | { runId: string; type: 'thinking'; step: number; message: string }
  | { runId: string; type: 'step'; step: number; action: string; reasoning: string; url: string }
  | { runId: string; type: 'step_error'; step: number; error: string }
  | { runId: string; type: 'ask_user'; step: number; question: string }
  | { runId: string; type: 'user_response'; text: string }
  | { runId: string; type: 'completed'; answer: string; steps: number; durationMs: number }
  | { runId: string; type: 'failed'; error: string }
  | { runId: string; type: 'stopped' };

/** The API the preload script exposes to the renderer as `window.browserclaw`. */
export interface DesktopApi {
  getState(): Promise<AppState>;
  saveSettings(update: SettingsUpdate): Promise<PublicSettings>;
  startRun(request: StartRunRequest): Promise<StartRunResult>;
  respond(runId: string, text: string): Promise<void>;
  stopRun(runId: string): Promise<void>;
  onRunEvent(listener: (event: RunEvent) => void): () => void;
  onServiceState(listener: (state: ServiceState) => void): () => void;
}

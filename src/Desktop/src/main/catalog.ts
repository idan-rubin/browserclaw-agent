import type { ProviderId, ProviderOption } from '../shared/api';

// Mirrors PROVIDERS and MODELS in src/Frontend/src/components/llm-config.tsx. Keep in sync.
// The ChatGPT subscription provider (openai-oauth) is not offered here yet: it needs the
// OAuth token refresh flow the web UI implements.
export const PROVIDERS: ProviderOption[] = [
  {
    value: 'anthropic',
    label: 'Anthropic',
    models: [
      { value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
      { value: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
      { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
      { value: 'claude-fable-5-2', label: 'Claude Fable 5.2' },
    ],
  },
  {
    value: 'openai',
    label: 'OpenAI',
    models: [
      { value: 'gpt-6.2-sol', label: 'GPT-6.2 Sol' },
      { value: 'gpt-6.2-astra', label: 'GPT-6.2 Astra' },
      { value: 'gpt-6.1-terra', label: 'GPT-6.1 Terra' },
      { value: 'gpt-6-luna', label: 'GPT-6 Luna' },
    ],
  },
  {
    value: 'gemini',
    label: 'Google Gemini',
    models: [
      { value: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
      { value: 'gemini-4-carbon', label: 'Gemini 4 Carbon' },
      { value: 'gemini-4-neon', label: 'Gemini 4 Neon' },
      { value: 'gemini-4-argon', label: 'Gemini 4 Argon' },
      { value: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite' },
    ],
  },
];

export const DEFAULT_PROVIDER: ProviderId = 'anthropic';

export function isProviderId(value: unknown): value is ProviderId {
  return PROVIDERS.some((provider) => provider.value === value);
}

export function modelsFor(provider: ProviderId): string[] {
  return PROVIDERS.find((option) => option.value === provider)?.models.map((model) => model.value) ?? [];
}

export function defaultModel(provider: ProviderId): string {
  return modelsFor(provider)[0] ?? '';
}

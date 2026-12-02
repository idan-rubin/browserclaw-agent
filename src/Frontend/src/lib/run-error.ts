const STORAGE_KEY = 'bc:run-error';

export interface RunError {
  error: string;
  detail?: string;
  prompt?: string;
}

export function saveRunError(runError: RunError): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(runError));
}

export function readRunErrorRaw(): string | null {
  return sessionStorage.getItem(STORAGE_KEY);
}

export function parseRunError(raw: string | null): RunError | null {
  if (raw === null) return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    if (typeof data.error !== 'string') return null;
    return {
      error: data.error,
      ...(typeof data.detail === 'string' && { detail: data.detail }),
      ...(typeof data.prompt === 'string' && { prompt: data.prompt }),
    };
  } catch {
    return null;
  }
}

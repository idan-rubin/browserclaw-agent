import type { RunEvent, StartRunRequest } from '../shared/api';
import type { AgentService } from './service';

interface LlmConfig {
  provider: string;
  model: string;
  api_key: string;
}

interface ActiveRun {
  controller: AbortController;
  stopped: boolean;
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(source: JsonObject, key: string): string {
  const value = source[key];
  return typeof value === 'string' ? value : '';
}

function count(source: JsonObject, key: string): number {
  const value = source[key];
  return typeof value === 'number' ? value : 0;
}

/**
 * Starts runs through the agent service's own HTTP API and relays each run's server-sent
 * events to the renderer. This is the same contract the web UI uses (see
 * src/Services/Browser/src/api-types.ts).
 */
export class RunManager {
  private readonly runs = new Map<string, ActiveRun>();

  constructor(
    private readonly service: AgentService,
    private readonly emit: (event: RunEvent) => void,
  ) {}

  private headers(): Record<string, string> {
    return { authorization: `Bearer ${this.service.token}`, 'content-type': 'application/json' };
  }

  private async errorMessage(response: Response): Promise<string> {
    const body: unknown = await response.json().catch(() => null);
    const message = isObject(body) ? text(body, 'message') : '';
    return message !== '' ? message : `The agent service answered ${String(response.status)}.`;
  }

  async start(request: StartRunRequest, llm: LlmConfig): Promise<string> {
    const body: JsonObject = {
      prompt: request.prompt,
      llm_config: llm,
      // Post-processing writes learned skills to the skill store. The desktop app has no
      // store yet, so skip it instead of spending the user's tokens on skills it cannot save.
      skip_postprocessing: true,
    };
    if (request.url !== undefined && request.url !== '') body.url = request.url;

    const response = await fetch(`${this.service.baseUrl}/api/v1/sessions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(await this.errorMessage(response));

    const created: unknown = await response.json();
    const runId = isObject(created) ? text(created, 'session_id') : '';
    if (runId === '') throw new Error('The agent service did not return a run id.');

    const run: ActiveRun = { controller: new AbortController(), stopped: false };
    this.runs.set(runId, run);
    void this.follow(runId, run);
    return runId;
  }

  async respond(runId: string, reply: string): Promise<void> {
    const response = await fetch(`${this.service.baseUrl}/api/v1/sessions/${runId}/respond`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ text: reply }),
    });
    if (!response.ok) throw new Error(await this.errorMessage(response));
  }

  async stop(runId: string): Promise<void> {
    const run = this.runs.get(runId);
    if (run !== undefined) run.stopped = true;
    try {
      await fetch(`${this.service.baseUrl}/api/v1/sessions/${runId}`, { method: 'DELETE', headers: this.headers() });
    } finally {
      run?.controller.abort();
    }
  }

  stopAll(): void {
    for (const run of this.runs.values()) {
      run.stopped = true;
      run.controller.abort();
    }
  }

  private async follow(runId: string, run: ActiveRun): Promise<void> {
    let finished = false;
    try {
      const response = await fetch(`${this.service.baseUrl}/api/v1/sessions/${runId}/stream`, {
        headers: this.headers(),
        signal: run.controller.signal,
      });
      if (!response.ok || response.body === null) throw new Error(await this.errorMessage(response));

      const decoder = new TextDecoder();
      let buffer = '';
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let boundary = buffer.indexOf('\n\n');
        while (boundary >= 0) {
          const event = this.parse(runId, buffer.slice(0, boundary));
          buffer = buffer.slice(boundary + 2);
          boundary = buffer.indexOf('\n\n');
          if (event === null) continue;
          this.emit(event);
          if (event.type === 'completed' || event.type === 'failed') finished = true;
        }
        if (finished) break;
      }
    } catch (err) {
      if (!run.stopped && !finished) {
        finished = true;
        this.emit({ runId, type: 'failed', error: err instanceof Error ? err.message : String(err) });
      }
    } finally {
      this.runs.delete(runId);
      run.controller.abort();
    }

    if (finished) return;
    if (run.stopped) this.emit({ runId, type: 'stopped' });
    else this.emit({ runId, type: 'failed', error: 'The run ended without a result.' });
  }

  private parse(runId: string, block: string): RunEvent | null {
    let name = '';
    let data = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('event: ')) name = line.slice('event: '.length).trim();
      else if (line.startsWith('data: ')) data += line.slice('data: '.length);
    }
    if (name === '' || data === '') return null;

    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      return null;
    }
    if (!isObject(payload)) return null;

    switch (name) {
      case 'thinking':
        return { runId, type: 'thinking', step: count(payload, 'step'), message: text(payload, 'message') };
      case 'step':
        return {
          runId,
          type: 'step',
          step: count(payload, 'step'),
          action: text(payload, 'action'),
          reasoning: text(payload, 'reasoning'),
          url: text(payload, 'url'),
        };
      case 'step_error':
        return { runId, type: 'step_error', step: count(payload, 'step'), error: text(payload, 'error') };
      case 'ask_user':
        return { runId, type: 'ask_user', step: count(payload, 'step'), question: text(payload, 'question') };
      case 'user_response':
        return { runId, type: 'user_response', text: text(payload, 'text') };
      case 'completed':
        return {
          runId,
          type: 'completed',
          answer: text(payload, 'answer'),
          steps: count(payload, 'steps_completed'),
          durationMs: count(payload, 'duration_ms'),
        };
      case 'failed': {
        const error = text(payload, 'error');
        return { runId, type: 'failed', error: error !== '' ? error : 'The run failed.' };
      }
      default:
        return null;
    }
  }
}

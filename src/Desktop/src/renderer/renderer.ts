import type { DesktopApi, ProviderOption, PublicSettings, RunEvent, ServiceState } from '../shared/api';

declare global {
  interface Window {
    browserclaw: DesktopApi;
  }
}

type RunStatus = 'running' | 'needs-you' | 'done' | 'failed' | 'stopped';

const STATUS_LABEL: Record<RunStatus, string> = {
  running: 'Running',
  'needs-you': 'Needs you',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

interface RunView {
  root: HTMLLIElement;
  chip: HTMLSpanElement;
  stop: HTMLButtonElement;
  steps: HTMLOListElement;
  ask: HTMLDivElement;
  question: HTMLParagraphElement;
  answer: HTMLParagraphElement;
  error: HTMLParagraphElement;
}

const api = window.browserclaw;

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`Missing element #${id}`);
  return found;
}

const serviceLabel = element('service', HTMLParagraphElement);
const taskForm = element('task-form', HTMLFormElement);
const promptInput = element('prompt', HTMLTextAreaElement);
const startUrlInput = element('start-url', HTMLInputElement);
const taskError = element('task-error', HTMLParagraphElement);
const runButton = element('run', HTMLButtonElement);
const modelForm = element('model-form', HTMLFormElement);
const providerSelect = element('provider', HTMLSelectElement);
const modelSelect = element('model', HTMLSelectElement);
const apiKeyInput = element('api-key', HTMLInputElement);
const keyStatus = element('key-status', HTMLParagraphElement);
const modelError = element('model-error', HTMLParagraphElement);
const emptyState = element('empty', HTMLParagraphElement);
const runList = element('runs', HTMLOListElement);

const runViews = new Map<string, RunView>();
let providers: ProviderOption[] = [];
let settings: PublicSettings | null = null;
let serviceReady = false;

/** Electron prefixes errors that cross the IPC bridge; show only the message itself. */
function messageOf(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

function showError(target: HTMLElement, message: string): void {
  target.textContent = message;
  target.hidden = false;
}

function clearError(target: HTMLElement): void {
  target.textContent = '';
  target.hidden = true;
}

function updateRunButton(): void {
  runButton.disabled = !serviceReady || settings?.hasApiKey !== true;
}

function renderService(state: ServiceState): void {
  serviceLabel.dataset.status = state.status;
  if (state.status === 'starting') serviceLabel.textContent = 'Starting…';
  else if (state.status === 'ready') serviceLabel.textContent = 'Ready';
  else serviceLabel.textContent = state.error;
  serviceReady = state.status === 'ready';
  updateRunButton();
}

function fillModels(provider: string, selected: string): void {
  const models = providers.find((option) => option.value === provider)?.models ?? [];
  modelSelect.replaceChildren(...models.map((model) => new Option(model.label, model.value)));
  if (models.some((model) => model.value === selected)) modelSelect.value = selected;
}

function renderSettings(next: PublicSettings, clearKeyInput: boolean): void {
  settings = next;
  providerSelect.value = next.provider;
  fillModels(next.provider, next.model);
  // Keep a key the user is still typing when only the provider or model changed.
  if (clearKeyInput) apiKeyInput.value = '';
  if (!next.hasApiKey) {
    keyStatus.textContent = 'No key saved for this provider. Add one to run tasks.';
    apiKeyInput.placeholder = '';
  } else if (next.keyStorage === 'keychain') {
    keyStatus.textContent = 'A key is saved in your system keychain.';
    apiKeyInput.placeholder = 'Leave blank to keep the saved key';
  } else {
    keyStatus.textContent = 'A key is kept for this session only. No system keychain is available.';
    apiKeyInput.placeholder = 'Leave blank to keep the current key';
  }
  updateRunButton();
}

async function saveSettings(includeKey: boolean): Promise<void> {
  const provider = providers.find((option) => option.value === providerSelect.value);
  if (provider === undefined) return;
  clearError(modelError);
  try {
    const apiKey = includeKey ? apiKeyInput.value : '';
    renderSettings(
      await api.saveSettings({
        provider: provider.value,
        model: modelSelect.value,
        ...(apiKey.trim() !== '' ? { apiKey } : {}),
      }),
      includeKey,
    );
  } catch (err) {
    showError(modelError, messageOf(err));
  }
}

function setStatus(view: RunView, status: RunStatus): void {
  view.root.dataset.status = status;
  view.chip.textContent = STATUS_LABEL[status];
  const active = status === 'running' || status === 'needs-you';
  view.stop.hidden = !active;
  if (status !== 'needs-you') view.ask.hidden = true;
}

function addStep(view: RunView, line: string, className?: string): void {
  const item = document.createElement('li');
  item.textContent = line;
  if (className !== undefined) item.className = className;
  view.steps.append(item);
  view.steps.scrollTop = view.steps.scrollHeight;
}

function createRunView(runId: string, prompt: string): RunView {
  const root = document.createElement('li');
  root.className = 'run';

  const head = document.createElement('div');
  head.className = 'run-head';
  const chip = document.createElement('span');
  chip.className = 'chip';
  const title = document.createElement('p');
  title.className = 'run-prompt';
  title.textContent = prompt;
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.textContent = 'Stop';
  head.append(chip, title, stop);

  const steps = document.createElement('ol');
  steps.className = 'steps';

  const ask = document.createElement('div');
  ask.className = 'ask';
  ask.hidden = true;
  const question = document.createElement('p');
  const replyForm = document.createElement('form');
  const replyInput = document.createElement('input');
  replyInput.type = 'text';
  replyInput.setAttribute('aria-label', 'Your reply');
  const replyButton = document.createElement('button');
  replyButton.type = 'submit';
  replyButton.className = 'primary';
  replyButton.textContent = 'Send';
  replyForm.append(replyInput, replyButton);
  ask.append(question, replyForm);

  const answer = document.createElement('p');
  answer.className = 'answer';
  answer.hidden = true;
  const error = document.createElement('p');
  error.className = 'error run-error';
  error.hidden = true;

  root.append(head, steps, ask, answer, error);
  const view: RunView = { root, chip, stop, steps, ask, question, answer, error };

  stop.addEventListener('click', () => {
    stop.disabled = true;
    api.stopRun(runId).catch((err: unknown) => {
      stop.disabled = false;
      showError(error, messageOf(err));
    });
  });

  replyForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const reply = replyInput.value.trim();
    if (reply === '') return;
    replyButton.disabled = true;
    api
      .respond(runId, reply)
      .then(() => {
        replyInput.value = '';
      })
      .catch((err: unknown) => {
        showError(error, messageOf(err));
      })
      .finally(() => {
        replyButton.disabled = false;
      });
  });

  setStatus(view, 'running');
  runViews.set(runId, view);
  runList.prepend(root);
  emptyState.hidden = true;
  return view;
}

function handleRunEvent(event: RunEvent): void {
  const view = runViews.get(event.runId);
  if (view === undefined) return;

  switch (event.type) {
    case 'thinking':
      addStep(view, event.message);
      break;
    case 'step':
      addStep(view, event.reasoning !== '' ? `${event.action}: ${event.reasoning}` : event.action, 'action');
      break;
    case 'step_error':
      addStep(view, event.error, 'problem');
      break;
    case 'ask_user':
      view.question.textContent = event.question;
      view.ask.hidden = false;
      setStatus(view, 'needs-you');
      view.ask.hidden = false;
      break;
    case 'user_response':
      addStep(view, `You: ${event.text}`);
      setStatus(view, 'running');
      break;
    case 'completed': {
      const seconds = (event.durationMs / 1000).toFixed(1);
      addStep(view, `Finished in ${String(event.steps)} steps, ${seconds} s`);
      view.answer.textContent = event.answer !== '' ? event.answer : 'Done.';
      view.answer.hidden = false;
      setStatus(view, 'done');
      break;
    }
    case 'failed':
      showError(view.error, event.error);
      setStatus(view, 'failed');
      break;
    case 'stopped':
      setStatus(view, 'stopped');
      break;
  }
}

async function startTask(): Promise<void> {
  clearError(taskError);
  const prompt = promptInput.value.trim();
  if (prompt === '') {
    showError(taskError, 'Describe the task first.');
    return;
  }
  runButton.disabled = true;
  try {
    const url = startUrlInput.value.trim();
    const { runId } = await api.startRun({ prompt, ...(url !== '' ? { url } : {}) });
    createRunView(runId, prompt);
    promptInput.value = '';
    startUrlInput.value = '';
  } catch (err) {
    showError(taskError, messageOf(err));
  } finally {
    updateRunButton();
  }
}

taskForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void startTask();
});

modelForm.addEventListener('submit', (event) => {
  event.preventDefault();
  void saveSettings(true);
});

// Provider and model apply as soon as they are picked; Save is only needed for a new key.
providerSelect.addEventListener('change', () => {
  fillModels(providerSelect.value, '');
  void saveSettings(false);
});

modelSelect.addEventListener('change', () => {
  void saveSettings(false);
});

async function init(): Promise<void> {
  api.onServiceState(renderService);
  api.onRunEvent(handleRunEvent);

  const state = await api.getState();
  providers = state.providers;
  providerSelect.replaceChildren(...providers.map((provider) => new Option(provider.label, provider.value)));
  renderSettings(state.settings, true);
  renderService(state.service);
}

void init();

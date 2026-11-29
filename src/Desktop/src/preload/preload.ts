import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type {
  AppState,
  DesktopApi,
  PublicSettings,
  RunEvent,
  ServiceState,
  SettingsUpdate,
  StartRunRequest,
  StartRunResult,
} from '../shared/api';

// Sandboxed preload: it can only require 'electron', so the channel names are repeated
// here. They must match the handlers registered in src/main/main.ts.
const api: DesktopApi = {
  getState: () => ipcRenderer.invoke('app:get-state') as Promise<AppState>,
  saveSettings: (update: SettingsUpdate) => ipcRenderer.invoke('settings:save', update) as Promise<PublicSettings>,
  startRun: (request: StartRunRequest) => ipcRenderer.invoke('run:start', request) as Promise<StartRunResult>,
  respond: (runId: string, text: string) => ipcRenderer.invoke('run:respond', runId, text) as Promise<void>,
  stopRun: (runId: string) => ipcRenderer.invoke('run:stop', runId) as Promise<void>,
  onRunEvent: (listener: (event: RunEvent) => void) => {
    const handler = (_event: IpcRendererEvent, payload: RunEvent): void => {
      listener(payload);
    };
    ipcRenderer.on('run:event', handler);
    return () => {
      ipcRenderer.removeListener('run:event', handler);
    };
  },
  onServiceState: (listener: (state: ServiceState) => void) => {
    const handler = (_event: IpcRendererEvent, payload: ServiceState): void => {
      listener(payload);
    };
    ipcRenderer.on('service:state', handler);
    return () => {
      ipcRenderer.removeListener('service:state', handler);
    };
  },
};

contextBridge.exposeInMainWorld('browserclaw', api);

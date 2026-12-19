import { contextBridge, ipcRenderer } from 'electron';
import type { AccountState } from '../shared/types';

contextBridge.exposeInMainWorld('pilotis', {
  call: (method: string, args: any[]) => ipcRenderer.invoke('pilotis:call', method, args),
  onNavigate: (callback: (page: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, page: string) => callback(page);
    ipcRenderer.on('pilotis:navigate', listener);
    return () => ipcRenderer.removeListener('pilotis:navigate', listener);
  },
  onRefresh: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on('pilotis:refresh', listener);
    return () => ipcRenderer.removeListener('pilotis:refresh', listener);
  },
  onAccount: (callback: (state: AccountState) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AccountState) => callback(state);
    ipcRenderer.on('pilotis:account', listener);
    return () => ipcRenderer.removeListener('pilotis:account', listener);
  },
  platform: process.platform,
});

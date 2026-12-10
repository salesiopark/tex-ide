import { contextBridge, ipcRenderer } from 'electron'
import type { BufferUpdate, CompileResult, CompileStatus, ProjectInfo, TexIdeApi } from '@shared/ipc'

const api: TexIdeApi = {
  openProjectDialog: () => ipcRenderer.invoke('project:openDialog'),
  getProject: () => ipcRenderer.invoke('project:get'),
  refreshTree: () => ipcRenderer.invoke('project:refresh'),
  readFile: (path) => ipcRenderer.invoke('file:read', path),
  saveFile: (path, content) => ipcRenderer.invoke('file:save', path, content),
  updateBuffer: (update: BufferUpdate) => ipcRenderer.send('buffer:update', update),
  closeBuffer: (path) => ipcRenderer.send('buffer:close', path),
  setRootFile: (path) => ipcRenderer.invoke('project:setRoot', path),
  onProjectChanged: (listener) => {
    const handler = (_e: unknown, info: ProjectInfo | null): void => listener(info)
    ipcRenderer.on('project:changed', handler)
    return () => ipcRenderer.removeListener('project:changed', handler)
  },
  compile: (kind) => ipcRenderer.send('compile:request', kind),
  getCompileSettings: () => ipcRenderer.invoke('compile:getSettings'),
  getLastCompileResult: () => ipcRenderer.invoke('compile:getLast'),
  setCompileSettings: (patch) => ipcRenderer.invoke('compile:setSettings', patch),
  onCompileStatus: (listener) => {
    const handler = (_e: unknown, s: CompileStatus): void => listener(s)
    ipcRenderer.on('compile:status', handler)
    return () => ipcRenderer.removeListener('compile:status', handler)
  },
  onCompileResult: (listener) => {
    const handler = (_e: unknown, r: CompileResult): void => listener(r)
    ipcRenderer.on('compile:result', handler)
    return () => ipcRenderer.removeListener('compile:result', handler)
  }
}

contextBridge.exposeInMainWorld('texide', api)

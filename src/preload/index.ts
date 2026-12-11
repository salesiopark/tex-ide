import { contextBridge, ipcRenderer } from 'electron'
import type { BufferUpdate, CompileResult, CompileStatus, FsChange, MenuCommand, ProjectInfo, TexIdeApi } from '@shared/ipc'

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
  },
  setActiveFile: (path) => ipcRenderer.send('editor:active', path),
  syncForward: (path, line, column) => ipcRenderer.invoke('synctex:forward', path, line, column),
  syncInverse: (page, x, y) => ipcRenderer.invoke('synctex:inverse', page, x, y),
  onFilesChanged: (listener) => {
    const handler = (_e: unknown, changes: FsChange[]): void => listener(changes)
    ipcRenderer.on('fs:changed', handler)
    return () => ipcRenderer.removeListener('fs:changed', handler)
  },
  print: (req) => ipcRenderer.invoke('app:print', req),
  getOutline: () => ipcRenderer.invoke('outline:get'),
  onOutlineDirty: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on('outline:dirty', handler)
    return () => ipcRenderer.removeListener('outline:dirty', handler)
  },
  onMenuCommand: (listener) => {
    const handler = (_e: unknown, cmd: MenuCommand): void => listener(cmd)
    ipcRenderer.on('menu:command', handler)
    return () => ipcRenderer.removeListener('menu:command', handler)
  }
}

contextBridge.exposeInMainWorld('texide', api)

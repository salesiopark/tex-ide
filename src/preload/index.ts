import { contextBridge, ipcRenderer } from 'electron'
import type {
  BufferUpdate,
  CompileResult,
  CompileStatus,
  FsChange,
  MenuCommand,
  PdfDockChange,
  PdfViewState,
  ProjectInfo,
  SyncBox,
  SyncTarget,
  TexIdeApi
} from '@shared/ipc'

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
  getCompileStatus: () => ipcRenderer.invoke('compile:getStatus'),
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
  },
  getPdfState: () => ipcRenderer.invoke('pdf:getState'),
  undockPdf: (viewState?: PdfViewState | null) => ipcRenderer.invoke('pdf:undock', viewState),
  dockPdf: (viewState?: PdfViewState | null) => ipcRenderer.invoke('pdf:dock', viewState),
  focusPdfWindow: () => ipcRenderer.invoke('pdf:focus'),
  reportPdfViewState: (viewState: PdfViewState) => ipcRenderer.send('pdf:viewState', viewState),
  setPdfInverted: (inverted: boolean) => ipcRenderer.send('pdf:setInverted', inverted),
  onPdfDockChanged: (listener) => {
    const handler = (_e: unknown, change: PdfDockChange): void => listener(change)
    ipcRenderer.on('pdf:dockChanged', handler)
    return () => ipcRenderer.removeListener('pdf:dockChanged', handler)
  },
  onPdfInvertedChanged: (listener) => {
    const handler = (_e: unknown, inverted: boolean): void => listener(inverted)
    ipcRenderer.on('pdf:invertedChanged', handler)
    return () => ipcRenderer.removeListener('pdf:invertedChanged', handler)
  },
  highlightPdf: (boxes: SyncBox[]) => ipcRenderer.send('pdf:highlight', boxes),
  onPdfHighlight: (listener) => {
    const handler = (_e: unknown, boxes: SyncBox[]): void => listener(boxes)
    ipcRenderer.on('pdf:highlight', handler)
    return () => ipcRenderer.removeListener('pdf:highlight', handler)
  },
  requestForwardSync: () => ipcRenderer.send('pdf:requestForwardSync'),
  onForwardSyncRequest: (listener) => {
    const handler = (): void => listener()
    ipcRenderer.on('pdf:requestForwardSync', handler)
    return () => ipcRenderer.removeListener('pdf:requestForwardSync', handler)
  },
  revealSource: (file, line) => ipcRenderer.send('editor:reveal', { file, line }),
  onRevealSource: (listener) => {
    const handler = (_e: unknown, target: SyncTarget): void => listener(target)
    ipcRenderer.on('editor:reveal', handler)
    return () => ipcRenderer.removeListener('editor:reveal', handler)
  },
  reportStatus: (message) => ipcRenderer.send('status:report', message),
  onStatusMessage: (listener) => {
    const handler = (_e: unknown, message: string): void => listener(message)
    ipcRenderer.on('status:message', handler)
    return () => ipcRenderer.removeListener('status:message', handler)
  }
}

contextBridge.exposeInMainWorld('texide', api)

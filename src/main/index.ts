import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } from 'electron'
import type { BufferUpdate, CompileSettings, EngineSetting, ProjectInfo } from '@shared/ipc'
import { Settings } from './settings'
import { Workspace } from './workspace'
import { BufferMirror } from './bufferMirror'
import { CompileService } from './compile/service'
import { isInside } from './paths'

const AUTO_COMPILE_DELAY_MS = 500
const ENGINES: EngineSetting[] = ['auto', 'pdflatex', 'xelatex', 'lualatex']

let win: BrowserWindow | null = null
let settings: Settings
let workspace: Workspace
let compiler: CompileService
const mirror = new BufferMirror()
let autoTimer: ReturnType<typeof setTimeout> | null = null

// Tests and tooling can isolate settings with TEXIDE_USER_DATA (must be set before ready).
if (process.env.TEXIDE_USER_DATA) app.setPath('userData', process.env.TEXIDE_USER_DATA)

// The renderer is served from app://renderer/ in production so that fetch()
// works for pdf.js assets (cmaps, fonts, wasm) and workers load as modules.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }
])

function str(v: unknown, name: string): string {
  if (typeof v !== 'string') throw new Error(`${name}: 문자열이 필요합니다.`)
  return v
}

/** Project folder given on the command line (--project=PATH) or in TEXIDE_PROJECT. */
function startupProject(): string | undefined {
  const arg = process.argv.find((a) => a.startsWith('--project='))
  if (arg) return arg.slice('--project='.length)
  return process.env.TEXIDE_PROJECT || settings.get().lastProject
}

function compileSettings(): CompileSettings {
  const s = settings.get()
  const engine = (workspace.root && s.engines?.[workspace.root]) || 'auto'
  return { engine, autoCompile: s.autoCompile ?? true }
}

async function openProject(root: string): Promise<ProjectInfo> {
  mirror.clear()
  compiler.reset()
  const info = await workspace.open(root)
  compiler.request('full')
  return info
}

function scheduleAutoCompile(): void {
  if (!compileSettings().autoCompile) return
  if (autoTimer) clearTimeout(autoTimer)
  autoTimer = setTimeout(() => {
    autoTimer = null
    compiler.request('fast')
  }, AUTO_COMPILE_DELAY_MS)
}

function registerIpc(): void {
  ipcMain.handle('project:openDialog', async () => {
    const res = await dialog.showOpenDialog(win!, { properties: ['openDirectory'], title: 'LaTeX 프로젝트 폴더 열기' })
    if (res.canceled || res.filePaths.length === 0) return null
    return openProject(res.filePaths[0])
  })
  ipcMain.handle('project:get', async () => (workspace.root ? workspace.info() : null))
  ipcMain.handle('project:refresh', async () => (workspace.root ? workspace.info() : null))
  ipcMain.handle('project:setRoot', async (_e, rel: unknown) => {
    const info = await workspace.setRootFile(rel === null ? null : str(rel, 'path'))
    compiler.request('full')
    return info
  })
  ipcMain.handle('file:read', async (_e, rel: unknown) => workspace.readFile(str(rel, 'path')))
  ipcMain.handle('file:save', async (_e, rel: unknown, content: unknown) => {
    const p = str(rel, 'path')
    const text = str(content, 'content')
    await workspace.saveFile(p, text)
    const buf = mirror.get(p)
    if (buf) mirror.update({ ...buf, content: text, dirty: false })
    if (autoTimer) {
      clearTimeout(autoTimer)
      autoTimer = null
    }
    compiler.request('full') // save = full build (bibliography, references)
  })
  ipcMain.on('buffer:update', (_e, u: BufferUpdate) => {
    if (!u || typeof u.path !== 'string' || typeof u.content !== 'string' || typeof u.revision !== 'number') return
    mirror.update({ path: u.path, revision: u.revision, content: u.content, dirty: !!u.dirty })
  })
  ipcMain.on('buffer:close', (_e, rel: unknown) => {
    if (typeof rel === 'string') mirror.close(rel)
  })
  ipcMain.on('compile:request', (_e, kind: unknown) => {
    compiler.request(kind === 'fast' ? 'fast' : 'full')
  })
  ipcMain.handle('compile:getSettings', async () => compileSettings())
  ipcMain.handle('compile:getLast', async () => compiler.last())
  ipcMain.handle('compile:setSettings', async (_e, patch: Partial<CompileSettings>) => {
    if (patch && typeof patch.autoCompile === 'boolean') await settings.update({ autoCompile: patch.autoCompile })
    if (patch && ENGINES.includes(patch.engine as EngineSetting) && workspace.root) {
      await settings.update({ engines: { ...(settings.get().engines ?? {}), [workspace.root]: patch.engine as EngineSetting } })
      compiler.request('full')
    }
    return compileSettings()
  })
}

function createCompiler(): CompileService {
  return new CompileService(
    () => {
      const root = workspace.root
      const rootFile = workspace.current?.rootFile
      if (!root || !rootFile) return null
      return {
        projectRoot: root,
        rootFile,
        engineSetting: compileSettings().engine,
        buffers: mirror.dirty().map((b) => ({ path: b.path, content: b.content }))
      }
    },
    {
      status: (s) => win?.webContents.send('compile:status', s),
      result: (r) => win?.webContents.send('compile:result', r)
    }
  )
}

function registerAppProtocol(): void {
  const rendererDir = path.join(__dirname, '../renderer')
  protocol.handle('app', (req) => {
    const url = new URL(req.url)
    const file = path.join(rendererDir, decodeURIComponent(url.pathname))
    if (url.host !== 'renderer' || !isInside(rendererDir, file)) return new Response('Not found', { status: 404 })
    return net.fetch(pathToFileURL(file).toString())
  })
}

async function createWindow(): Promise<void> {
  win = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 900,
    minHeight: 600,
    title: 'TeX IDE',
    backgroundColor: '#1e1e1e',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  // Ask before discarding unsaved buffers.
  win.on('close', (e) => {
    const dirty = mirror.dirty()
    if (dirty.length === 0) return
    const choice = dialog.showMessageBoxSync(win!, {
      type: 'warning',
      buttons: ['저장하지 않고 닫기', '취소'],
      defaultId: 1,
      cancelId: 1,
      title: '저장하지 않은 변경',
      message: `저장하지 않은 파일이 ${dirty.length}개 있습니다.`,
      detail: dirty.map((d) => d.path).join('\n')
    })
    if (choice !== 0) e.preventDefault()
  })

  // Never navigate the app window away; open external links in the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win?.webContents.getURL()) e.preventDefault()
  })

  // Open the startup project before loading the page, so the renderer's
  // getProject() always sees it (no race with the project:changed event).
  const initial = startupProject()
  if (initial && !workspace.root) {
    try {
      await workspace.open(initial)
    } catch (e) {
      console.warn('[texide] 시작 프로젝트를 열 수 없습니다:', (e as Error).message)
    }
  }

  if (process.env.ELECTRON_RENDERER_URL) await win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else await win.loadURL('app://renderer/index.html')

  if (workspace.root) compiler.request('full')
}

// One instance per settings folder: a second launch focuses the first window instead
// of compiling into the same mirror folder at the same time.
if (!app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

app.whenReady().then(async () => {
  settings = new Settings(app.getPath('userData'))
  await settings.load()
  workspace = new Workspace(settings)
  compiler = createCompiler()
  mirror.onUpdate((u, prev) => {
    if (prev && prev.content !== u.content) scheduleAutoCompile()
  })
  registerAppProtocol()
  registerIpc()
  await createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  compiler?.kill()
  if (process.platform !== 'darwin') app.quit()
})

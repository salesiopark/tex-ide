import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, shell } from 'electron'
import fs from 'node:fs/promises'
import type { BufferUpdate, CompileSettings, DocOutline, EngineSetting, MenuCommand, PrintRequest, PrintResult, ProjectInfo, SyncBox, SyncTarget } from '@shared/ipc'
import { Settings } from './settings'
import { Workspace } from './workspace'
import { BufferMirror } from './bufferMirror'
import { CompileService, mapLogPath } from './compile/service'
import { forwardSearch, inverseSearch } from './compile/synctex'
import { ProjectWatcher, type FsChange } from './watcher'
import { isInside } from './paths'
import { buildOutline, readAuxLabels } from './latex/outline'

const AUTO_COMPILE_DELAY_MS = 500
const ENGINES: EngineSetting[] = ['auto', 'pdflatex', 'xelatex', 'lualatex']

let win: BrowserWindow | null = null
let settings: Settings
let workspace: Workspace
let compiler: CompileService
let watcher: ProjectWatcher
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
  await watcher.start(info.root)
  compiler.request('full')
  return info
}

/** Files changed outside the IDE: refresh the tree/root, tell the renderer, recompile. */
async function handleFsChanges(changes: FsChange[]): Promise<void> {
  if (!workspace.root) return
  const structural = changes.some((c) => c.kind !== 'change' || c.path.toLowerCase().endsWith('.tex'))
  if (structural) win?.webContents.send('project:changed', await workspace.info())
  win?.webContents.send('fs:changed', changes)
  notifyOutline()
  if (compileSettings().autoCompile) compiler.request('fast')
}

let outlineTimer: ReturnType<typeof setTimeout> | null = null
/** Tell the renderer the outline may be stale (debounced; the renderer re-reads when it shows it). */
function notifyOutline(): void {
  if (outlineTimer) clearTimeout(outlineTimer)
  outlineTimer = setTimeout(() => {
    outlineTimer = null
    win?.webContents.send('outline:dirty')
  }, 250)
}

/** Document structure and labels from the root (open buffers win over disk), numbers from the last .aux. */
async function documentOutline(): Promise<DocOutline> {
  const root = workspace.root
  const rootFile = workspace.current?.rootFile
  if (!root || !rootFile) return { root: null, files: [], sections: [], labels: [] }
  const read = async (rel: string): Promise<string | null> => {
    const buf = mirror.get(rel)
    if (buf) return buf.content
    const abs = path.join(root, ...rel.split('/'))
    if (!isInside(root, abs)) return null
    return fs.readFile(abs, 'utf8').catch(() => null)
  }
  const build = compiler.buildInfo()
  const numbers = build
    ? await readAuxLabels((abs) => fs.readFile(abs, 'utf8').catch(() => null), path.join(build.cwd, build.pdfName.replace(/\.pdf$/i, '.aux')))
    : undefined
  return buildOutline(rootFile, read, numbers)
}

function str2num(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name}: 숫자가 필요합니다.`)
  return v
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
    const written = await workspace.saveFile(p, text)
    watcher.noteOwnWrite(p, written)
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
  ipcMain.on('editor:active', async (_e, rel: unknown) => {
    if (typeof rel !== 'string' || !workspace.current) return
    const content = mirror.get(rel)?.content ?? (await workspace.readFile(rel).then((f) => f.content, () => ''))
    if (workspace.setActiveFile(rel, content)) {
      win?.webContents.send('project:changed', workspace.current)
      compiler.request('full')
    }
  })
  ipcMain.handle('synctex:forward', async (_e, rel: unknown, line: unknown, column: unknown): Promise<SyncBox[]> => {
    const build = compiler.buildInfo()
    const input = compiler.mirrorPath(str(rel, 'path'))
    if (!build || !input) return []
    return forwardSearch(build.cwd, build.pdfName, input, str2num(line, 'line'), str2num(column, 'column'))
  })
  ipcMain.handle('synctex:inverse', async (_e, page: unknown, x: unknown, y: unknown): Promise<SyncTarget | null> => {
    const build = compiler.buildInfo()
    if (!build) return null
    const src = await inverseSearch(build.cwd, build.pdfName, str2num(page, 'page'), str2num(x, 'x'), str2num(y, 'y'))
    if (!src) return null
    const file = mapLogPath(src.input, build.cwd, build.mirrorDir)
    if (!file || !workspace.root) return null
    // Only offer files that exist in the project (not e.g. generated .aux/.bbl files).
    const exists = await fs.stat(path.join(workspace.root, ...file.split('/'))).then(() => true, () => false)
    return exists ? { file, line: src.line } : null
  })
  // Print the page images the renderer prepared (system print dialog).
  ipcMain.handle('app:print', (e, req: PrintRequest): Promise<PrintResult> => {
    const microns = (pt: unknown): number => Math.max(1000, Math.round((str2num(pt, 'size') / 72) * 25400))
    return new Promise((resolve) => {
      e.sender.print(
        {
          silent: false,
          printBackground: true,
          margins: { marginType: 'none' },
          pageSize: { width: microns(req?.widthPt), height: microns(req?.heightPt) }
        },
        (success, reason) => resolve({ success, reason: reason || undefined })
      )
    })
  })
  ipcMain.on('compile:request', (_e, kind: unknown) => {
    compiler.request(kind === 'fast' ? 'fast' : 'full')
  })
  ipcMain.handle('outline:get', () => documentOutline())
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

/** Menu items run renderer commands (the renderer owns buffers and the PDF). */
function buildMenu(): Menu {
  const send = (cmd: MenuCommand) => () => win?.webContents.send('menu:command', cmd)
  return Menu.buildFromTemplate([
    {
      label: '파일(&F)',
      submenu: [
        { id: 'openFolder', label: '폴더 열기…', accelerator: 'CmdOrCtrl+O', click: send('openFolder') },
        { type: 'separator' },
        { id: 'save', label: '저장', accelerator: 'CmdOrCtrl+S', click: send('save') },
        { id: 'saveAll', label: '모두 저장', accelerator: 'CmdOrCtrl+Shift+S', click: send('saveAll') },
        { type: 'separator' },
        { id: 'compile', label: '컴파일', accelerator: 'F5', click: send('compile') },
        { type: 'separator' },
        { id: 'print', label: 'PDF 인쇄…', accelerator: 'CmdOrCtrl+P', click: send('print') },
        { type: 'separator' },
        { label: '끝내기', role: 'quit' }
      ]
    },
    {
      label: '보기(&V)',
      submenu: [
        { id: 'toggleInvert', label: 'PDF 색 반전', accelerator: 'CmdOrCtrl+Shift+D', click: send('toggleInvert') },
        { type: 'separator' },
        { label: '개발자 도구', accelerator: 'F12', role: 'toggleDevTools' }
      ]
    }
  ])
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
      result: (r) => {
        win?.webContents.send('compile:result', r)
        notifyOutline() // new label numbers
      }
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
      await watcher.start(workspace.root!)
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
const primary = app.requestSingleInstanceLock()
if (!primary) app.quit()
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

app.whenReady().then(async () => {
  if (!primary) return
  nativeTheme.themeSource = 'dark'
  Menu.setApplicationMenu(buildMenu())
  settings = new Settings(app.getPath('userData'))
  await settings.load()
  workspace = new Workspace(settings)
  compiler = createCompiler()
  watcher = new ProjectWatcher((changes) => void handleFsChanges(changes))
  mirror.onUpdate((u, prev) => {
    if (prev && prev.content !== u.content) {
      scheduleAutoCompile()
      notifyOutline()
    }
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
  void watcher?.stop()
  if (process.platform !== 'darwin') app.quit()
})

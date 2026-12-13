import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, net, protocol, screen, shell } from 'electron'
import fs from 'node:fs/promises'
import type {
  BufferUpdate,
  CompileSettings,
  CompileStatus,
  DocOutline,
  EngineSetting,
  MenuCommand,
  PdfViewState,
  PrintRequest,
  PrintResult,
  ProjectInfo,
  SyncBox,
  SyncTarget
} from '@shared/ipc'
import { Settings } from './settings'
import { Workspace } from './workspace'
import { BufferMirror } from './bufferMirror'
import { CompileService, mapLogPath } from './compile/service'
import { forwardSearch, inverseSearch } from './compile/synctex'
import { ProjectWatcher, type FsChange } from './watcher'
import { isInside } from './paths'
import { buildOutline, readAuxLabels } from './latex/outline'
import { computeInitialPdfBounds, PDF_WIN_MIN_HEIGHT, PDF_WIN_MIN_WIDTH } from './pdfWindowBounds'

const AUTO_COMPILE_DELAY_MS = 500
const ENGINES: EngineSetting[] = ['auto', 'pdflatex', 'xelatex', 'lualatex']

let win: BrowserWindow | null = null
let pdfWin: BrowserWindow | null = null
let pdfDocked = true
let dockQueue: Promise<void> = Promise.resolve()
let lastPdfViewState: PdfViewState | null = null
let lastCompileStatus: CompileStatus = { state: 'idle' }
let closingForMain = false
let appQuitting = false
let pdfBoundsTimer: ReturnType<typeof setTimeout> | null = null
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

function sendTo(target: BrowserWindow | null, channel: string, ...args: unknown[]): void {
  if (target && !target.isDestroyed()) target.webContents.send(channel, ...args)
}

function sendToAll(channel: string, ...args: unknown[]): void {
  sendTo(win, channel, ...args)
  sendTo(pdfWin, channel, ...args)
}

function rendererUrl(params?: Record<string, string>): string {
  const base = process.env.ELECTRON_RENDERER_URL || 'app://renderer/index.html'
  const url = new URL(base)
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  }
  return url.toString()
}

function sanitizeViewState(v: unknown): PdfViewState | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (typeof o.page !== 'number' || !Number.isInteger(o.page) || o.page < 0) return null
  if (typeof o.frac !== 'number' || !Number.isFinite(o.frac) || o.frac < 0) return null
  const zoom = o.zoom
  if (zoom !== 'fit' && (typeof zoom !== 'number' || !Number.isFinite(zoom) || zoom < 0.25 || zoom > 5)) return null
  return { page: o.page, frac: o.frac, zoom }
}

function pdfWindowTitle(): string {
  const name = workspace?.current?.name
  return name ? `PDF 미리보기 — ${name} — TeX IDE` : 'PDF 미리보기 — TeX IDE'
}

function updatePdfWindowTitle(): void {
  if (pdfWin && !pdfWin.isDestroyed()) pdfWin.setTitle(pdfWindowTitle())
}

function updateDockMenu(): void {
  const item = Menu.getApplicationMenu()?.getMenuItemById('togglePdfDock')
  if (item) item.checked = !pdfDocked
}

function savePdfBoundsNow(target: BrowserWindow): void {
  if (target.isDestroyed() || target.isMinimized() || target.isMaximized()) return
  void settings.update({ pdfWindowBounds: target.getBounds() })
}

function scheduleSavePdfBounds(target: BrowserWindow): void {
  if (pdfBoundsTimer) clearTimeout(pdfBoundsTimer)
  pdfBoundsTimer = setTimeout(() => {
    pdfBoundsTimer = null
    savePdfBoundsNow(target)
  }, 300)
}

async function createPdfWindow(focus = true): Promise<void> {
  if (pdfWin && !pdfWin.isDestroyed()) {
    if (pdfWin.isMinimized()) pdfWin.restore()
    if (focus) pdfWin.focus()
    return
  }
  const mainBounds = win && !win.isDestroyed() ? win.getBounds() : { x: 100, y: 80, width: 1600, height: 950 }
  const workAreas = screen.getAllDisplays().map((d) => d.workArea)
  const bounds = computeInitialPdfBounds(settings.get().pdfWindowBounds, mainBounds, workAreas)

  const target = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: PDF_WIN_MIN_WIDTH,
    minHeight: PDF_WIN_MIN_HEIGHT,
    title: pdfWindowTitle(),
    backgroundColor: '#1e1e1e',
    show: focus,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  pdfWin = target
  target.setMenuBarVisibility(false)
  if (!focus) {
    target.once('ready-to-show', () => {
      if (!target.isDestroyed() && pdfWin === target) target.showInactive()
    })
  }

  target.on('move', () => scheduleSavePdfBounds(target))
  target.on('resize', () => scheduleSavePdfBounds(target))
  target.on('close', () => {
    if (pdfBoundsTimer) {
      clearTimeout(pdfBoundsTimer)
      pdfBoundsTimer = null
    }
    savePdfBoundsNow(target)
    if (!closingForMain && !appQuitting && pdfWin === target) {
      pdfWin = null
      pdfDocked = true
      updateDockMenu()
      void settings.update({ pdfUndocked: false })
      sendTo(win, 'pdf:dockChanged', { docked: true, viewState: lastPdfViewState })
    }
  })
  target.on('closed', () => {
    if (pdfWin === target) pdfWin = null
  })

  target.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  target.webContents.on('will-navigate', (e, url) => {
    if (url !== target.webContents.getURL()) e.preventDefault()
  })

  try {
    await target.loadURL(rendererUrl({ mode: 'pdf' }))
  } catch (e) {
    // Ignore navigation aborts if the window was closed/re-docked while loading.
    if (!target.isDestroyed()) console.warn('[texide] PDF 창을 불러올 수 없습니다:', (e as Error).message)
  }
}

function enqueueDockOp(op: () => Promise<void>): Promise<void> {
  const next = dockQueue.then(op, op)
  dockQueue = next.catch(() => {})
  return next
}

function undockPdf(viewState?: PdfViewState | null): Promise<void> {
  return enqueueDockOp(async () => {
    if (viewState !== undefined) lastPdfViewState = sanitizeViewState(viewState)
    if (!pdfDocked && pdfWin && !pdfWin.isDestroyed()) {
      if (pdfWin.isMinimized()) pdfWin.restore()
      pdfWin.focus()
      return
    }
    pdfDocked = false
    updateDockMenu()
    await settings.update({ pdfUndocked: true })
    sendTo(win, 'pdf:dockChanged', { docked: false, viewState: lastPdfViewState })
    await createPdfWindow(true)
  })
}

function dockPdf(viewState?: PdfViewState | null): Promise<void> {
  return enqueueDockOp(async () => {
    if (viewState !== undefined) lastPdfViewState = sanitizeViewState(viewState)
    const wasDocked = pdfDocked
    pdfDocked = true
    updateDockMenu()
    await settings.update({ pdfUndocked: false })
    const target = pdfWin
    pdfWin = null
    if (target && !target.isDestroyed()) {
      if (pdfBoundsTimer) {
        clearTimeout(pdfBoundsTimer)
        pdfBoundsTimer = null
      }
      savePdfBoundsNow(target)
      target.close()
    }
    if (!wasDocked) sendTo(win, 'pdf:dockChanged', { docked: true, viewState: lastPdfViewState })
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
}

async function openProject(root: string): Promise<ProjectInfo> {
  mirror.clear()
  compiler.reset()
  lastPdfViewState = null
  const info = await workspace.open(root)
  await watcher.start(info.root)
  updatePdfWindowTitle()
  sendTo(pdfWin, 'project:changed', info)
  compiler.request('full')
  return info
}

/** Files changed outside the IDE: refresh the tree/root, tell the renderer, recompile. */
async function handleFsChanges(changes: FsChange[]): Promise<void> {
  if (!workspace.root) return
  const structural = changes.some((c) => c.kind !== 'change' || c.path.toLowerCase().endsWith('.tex'))
  if (structural) sendToAll('project:changed', await workspace.info())
  sendTo(win, 'fs:changed', changes)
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
    sendTo(pdfWin, 'project:changed', info)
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
      sendToAll('project:changed', workspace.current)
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
  ipcMain.handle('compile:getStatus', async () => lastCompileStatus)
  ipcMain.handle('compile:getLast', async () => compiler.last())
  ipcMain.handle('compile:setSettings', async (_e, patch: Partial<CompileSettings>) => {
    if (patch && typeof patch.autoCompile === 'boolean') await settings.update({ autoCompile: patch.autoCompile })
    if (patch && ENGINES.includes(patch.engine as EngineSetting) && workspace.root) {
      await settings.update({ engines: { ...(settings.get().engines ?? {}), [workspace.root]: patch.engine as EngineSetting } })
      compiler.request('full')
    }
    return compileSettings()
  })

  // PDF dock / undock and cross-window sync
  ipcMain.handle('pdf:getState', async () => {
    const inv = settings.get().pdfInverted
    return {
      docked: pdfDocked,
      inverted: typeof inv === 'boolean' ? inv : null,
      viewState: lastPdfViewState
    }
  })
  ipcMain.handle('pdf:undock', async (_e, viewState?: unknown) => {
    await undockPdf(viewState === undefined ? undefined : sanitizeViewState(viewState))
  })
  ipcMain.handle('pdf:dock', async (_e, viewState?: unknown) => {
    await dockPdf(viewState === undefined ? undefined : sanitizeViewState(viewState))
  })
  ipcMain.handle('pdf:focus', async () => {
    if (pdfWin && !pdfWin.isDestroyed()) {
      if (pdfWin.isMinimized()) pdfWin.restore()
      pdfWin.focus()
    }
  })
  ipcMain.on('pdf:viewState', (_e, viewState: unknown) => {
    const clean = sanitizeViewState(viewState)
    if (clean) lastPdfViewState = clean
  })
  ipcMain.on('pdf:setInverted', (_e, inverted: unknown) => {
    if (typeof inverted !== 'boolean') return
    void settings.update({ pdfInverted: inverted })
    sendToAll('pdf:invertedChanged', inverted)
  })
  ipcMain.on('pdf:highlight', (_e, boxes: unknown) => {
    if (!Array.isArray(boxes) || !pdfWin || pdfWin.isDestroyed()) return
    if (pdfWin.isMinimized()) pdfWin.restore()
    pdfWin.showInactive()
    pdfWin.moveTop()
    sendTo(pdfWin, 'pdf:highlight', boxes)
  })
  ipcMain.on('pdf:requestForwardSync', () => {
    sendTo(win, 'pdf:requestForwardSync')
  })
  ipcMain.on('editor:reveal', (_e, target: unknown) => {
    if (!target || typeof target !== 'object') return
    const { file, line } = target as Record<string, unknown>
    if (typeof file !== 'string' || typeof line !== 'number' || !Number.isFinite(line)) return
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.focus()
      sendTo(win, 'editor:reveal', { file, line })
    }
  })
  ipcMain.on('status:report', (_e, message: unknown) => {
    if (typeof message === 'string') sendTo(win, 'status:message', message)
  })
}

/** Menu items run renderer commands (the renderer owns buffers and the PDF). */
function buildMenu(): Menu {
  const send = (cmd: MenuCommand) => () => sendTo(win, 'menu:command', cmd)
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
        {
          id: 'print',
          label: 'PDF 인쇄…',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            const target = BrowserWindow.getFocusedWindow() === pdfWin && pdfWin && !pdfWin.isDestroyed() ? pdfWin : win
            sendTo(target, 'menu:command', 'print')
          }
        },
        { type: 'separator' },
        {
          label: '끝내기',
          click: () => {
            if (win && !win.isDestroyed()) win.close()
            else app.quit()
          }
        }
      ]
    },
    {
      label: '보기(&V)',
      submenu: [
        { id: 'toggleInvert', label: 'PDF 색 반전', accelerator: 'CmdOrCtrl+Shift+D', click: send('toggleInvert') },
        {
          id: 'togglePdfDock',
          label: 'PDF 별도 창으로 분리',
          type: 'checkbox',
          checked: !pdfDocked,
          accelerator: 'CmdOrCtrl+Shift+U',
          click: () => {
            if (pdfDocked) void undockPdf()
            else void dockPdf()
          }
        },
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
      status: (s) => {
        lastCompileStatus = s
        sendToAll('compile:status', s)
      },
      result: (r) => {
        sendToAll('compile:result', r)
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
    if (dirty.length > 0) {
      const choice = dialog.showMessageBoxSync(win!, {
        type: 'warning',
        buttons: ['저장하지 않고 닫기', '취소'],
        defaultId: 1,
        cancelId: 1,
        title: '저장하지 않은 변경',
        message: `저장하지 않은 파일이 ${dirty.length}개 있습니다.`,
        detail: dirty.map((d) => d.path).join('\n')
      })
      if (choice !== 0) {
        e.preventDefault()
        appQuitting = false
        if (!pdfDocked && (!pdfWin || pdfWin.isDestroyed())) void createPdfWindow()
        return
      }
    }
    closingForMain = true
    if (pdfWin && !pdfWin.isDestroyed()) pdfWin.close()
  })

  win.on('closed', () => {
    win = null
    if (pdfWin && !pdfWin.isDestroyed()) pdfWin.destroy()
    pdfWin = null
    closingForMain = false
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

  await win.loadURL(rendererUrl(pdfDocked ? undefined : { pdfDocked: '0' }))

  if (!pdfDocked) await createPdfWindow(false)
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

app.on('before-quit', () => {
  appQuitting = true
})

app.whenReady().then(async () => {
  if (!primary) return
  nativeTheme.themeSource = 'dark'
  settings = new Settings(app.getPath('userData'))
  await settings.load()
  pdfDocked = !(settings.get().pdfUndocked ?? false)
  Menu.setApplicationMenu(buildMenu())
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

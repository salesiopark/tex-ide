// Document store: one Monaco model per open file (the single source of truth, DESIGN.md §0).
// Every change is mirrored to the main process (BufferMirror) with a revision number.
import { monaco, languageForPath } from './monaco'
import { useWorkspace } from '../store/workspace'
import { applyMarkers } from './markers'

interface Doc {
  model: monaco.editor.ITextModel
  /** Monaco alternative version id at last save; dirty when it differs. */
  savedVersion: number
  revision: number
  syncTimer: ReturnType<typeof setTimeout> | null
}

const docs = new Map<string, Doc>()
const SYNC_DELAY_MS = 120

function uriFor(path: string): monaco.Uri {
  return monaco.Uri.from({ scheme: 'texide', path: '/' + path })
}

function pushToMain(path: string, doc: Doc): void {
  doc.syncTimer = null
  window.texide.updateBuffer({
    path,
    revision: doc.revision,
    content: doc.model.getValue(monaco.editor.EndOfLinePreference.LF),
    dirty: isDirty(path)
  })
}

export function isDirty(path: string): boolean {
  const d = docs.get(path)
  return !!d && d.model.getAlternativeVersionId() !== d.savedVersion
}

export function getModel(path: string): monaco.editor.ITextModel | undefined {
  return docs.get(path)?.model
}

const opening = new Map<string, Promise<monaco.editor.ITextModel>>()

/** Open (or return) the model for a project file, loading it from disk. Concurrent calls share one load. */
export function openDocument(path: string): Promise<monaco.editor.ITextModel> {
  const existing = docs.get(path)
  if (existing) return Promise.resolve(existing.model)
  let p = opening.get(path)
  if (!p) {
    p = loadDocument(path).finally(() => opening.delete(path))
    opening.set(path, p)
  }
  return p
}

async function loadDocument(path: string): Promise<monaco.editor.ITextModel> {
  const file = await window.texide.readFile(path)
  const model = monaco.editor.createModel(file.content, languageForPath(path), uriFor(path))
  model.setEOL(monaco.editor.EndOfLineSequence.LF)
  const doc: Doc = { model, savedVersion: model.getAlternativeVersionId(), revision: 0, syncTimer: null }
  docs.set(path, doc)
  model.onDidChangeContent(() => {
    doc.revision++
    useWorkspace.getState().setDirty(path, isDirty(path))
    if (doc.syncTimer) clearTimeout(doc.syncTimer)
    doc.syncTimer = setTimeout(() => pushToMain(path, doc), SYNC_DELAY_MS)
  })
  applyMarkers(path, model)
  pushToMain(path, doc)
  return model
}

export async function saveDocument(path: string): Promise<void> {
  const doc = docs.get(path)
  if (!doc) return
  if (doc.syncTimer) {
    clearTimeout(doc.syncTimer)
    doc.syncTimer = null
  }
  const version = doc.model.getAlternativeVersionId()
  await window.texide.saveFile(path, doc.model.getValue(monaco.editor.EndOfLinePreference.LF))
  doc.savedVersion = version
  useWorkspace.getState().setDirty(path, isDirty(path))
  pushToMain(path, doc)
}

export async function saveAll(): Promise<void> {
  for (const path of docs.keys()) if (isDirty(path)) await saveDocument(path)
}

export function closeDocument(path: string): void {
  const doc = docs.get(path)
  if (!doc) return
  if (doc.syncTimer) clearTimeout(doc.syncTimer)
  doc.model.dispose()
  docs.delete(path)
  window.texide.closeBuffer(path)
}

export function closeAllDocuments(): void {
  for (const path of [...docs.keys()]) closeDocument(path)
}

/**
 * Files changed on disk outside the IDE. Clean buffers reload (as an undoable edit);
 * dirty buffers are flagged as conflicts for the user to resolve.
 */
export async function handleExternalChanges(changes: { kind: string; path: string }[]): Promise<void> {
  for (const c of changes) {
    const doc = docs.get(c.path)
    if (!doc || (c.kind !== 'change' && c.kind !== 'add')) continue
    if (isDirty(c.path)) {
      useWorkspace.getState().setConflict(c.path, true)
      continue
    }
    await reloadFromDisk(c.path)
  }
}

/** Replace a buffer with the disk content (undoable) and mark it saved. */
export async function reloadFromDisk(path: string): Promise<void> {
  const doc = docs.get(path)
  if (!doc) return
  const file = await window.texide.readFile(path)
  const model = doc.model
  if (model.getValue(monaco.editor.EndOfLinePreference.LF) !== file.content) {
    model.pushStackElement()
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: file.content }], () => null)
    model.pushStackElement()
  }
  doc.savedVersion = model.getAlternativeVersionId()
  useWorkspace.getState().setDirty(path, false)
  useWorkspace.getState().setConflict(path, false)
  pushToMain(path, doc)
}

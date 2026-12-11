// Commands shared by the menu bar and the toolbar.
import type { MenuCommand } from '@shared/ipc'
import { closeAllDocuments, saveAll, saveDocument } from './editor/documents'
import { printPdf } from './pdf/print'
import { useCompile } from './store/compile'
import { useView } from './store/view'
import { useWorkspace } from './store/workspace'

export async function openFolder(): Promise<void> {
  const info = await window.texide.openProjectDialog()
  if (!info) return
  closeAllDocuments()
  useCompile.getState().clear()
  useWorkspace.getState().setProject(info)
  useCompile.getState().setSettings(await window.texide.getCompileSettings())
  useWorkspace.getState().setStatus(`프로젝트 열림: ${info.root}`)
}

export async function saveActive(): Promise<void> {
  const path = useWorkspace.getState().active
  if (!path) return
  await saveDocument(path)
  useWorkspace.getState().setStatus(`저장됨: ${path}`)
}

export async function saveAllDocuments(): Promise<void> {
  await saveAll()
  useWorkspace.getState().setStatus('모두 저장됨')
}

export function runCommand(cmd: MenuCommand): void {
  const fail = (e: Error): void => useWorkspace.getState().setStatus(e.message)
  switch (cmd) {
    case 'openFolder':
      void openFolder().catch(fail)
      break
    case 'save':
      void saveActive().catch(fail)
      break
    case 'saveAll':
      void saveAllDocuments().catch(fail)
      break
    case 'compile':
      window.texide.compile('full')
      break
    case 'print':
      void printPdf()
      break
    case 'toggleInvert':
      useView.getState().togglePdfInverted()
      break
  }
}

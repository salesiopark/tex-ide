import type { EngineSetting } from '@shared/ipc'
import type { WindowBounds } from './pdfWindowBounds'
import path from 'node:path'
import fs from 'node:fs/promises'

export interface SettingsData {
  lastProject?: string
  /** Pinned root file per project folder. */
  pinnedRoots?: Record<string, string>
  /** Engine setting per project folder. */
  engines?: Record<string, EngineSetting>
  autoCompile?: boolean
  /** Whether the PDF viewer is detached into a separate window. */
  pdfUndocked?: boolean
  /** Last saved bounds of the detached PDF window. */
  pdfWindowBounds?: WindowBounds
  /** Whether PDF color inversion is enabled. */
  pdfInverted?: boolean
}

/** Small JSON settings file in the app's userData folder. */
export class Settings {
  private data: SettingsData = {}
  private file: string
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(userDataDir: string) {
    this.file = path.join(userDataDir, 'settings.json')
  }

  async load(): Promise<void> {
    try {
      this.data = JSON.parse(await fs.readFile(this.file, 'utf8')) as SettingsData
    } catch {
      this.data = {}
    }
  }

  get(): SettingsData {
    return this.data
  }

  update(patch: Partial<SettingsData>): Promise<void> {
    this.data = { ...this.data, ...patch }
    const snapshot = JSON.stringify(this.data, null, 2)
    const run = async (): Promise<void> => {
      await fs.mkdir(path.dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      await fs.writeFile(tmp, snapshot, 'utf8')
      await fs.rename(tmp, this.file)
    }
    this.writeQueue = this.writeQueue.then(run, run)
    return this.writeQueue
  }
}

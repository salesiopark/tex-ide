import type { EngineSetting } from '@shared/ipc'
import path from 'node:path'
import fs from 'node:fs/promises'

export interface SettingsData {
  lastProject?: string
  /** Pinned root file per project folder. */
  pinnedRoots?: Record<string, string>
  /** Engine setting per project folder. */
  engines?: Record<string, EngineSetting>
  autoCompile?: boolean
}

/** Small JSON settings file in the app's userData folder. */
export class Settings {
  private data: SettingsData = {}
  private file: string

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

  async update(patch: Partial<SettingsData>): Promise<void> {
    this.data = { ...this.data, ...patch }
    await fs.mkdir(path.dirname(this.file), { recursive: true })
    await fs.writeFile(this.file, JSON.stringify(this.data, null, 2), 'utf8')
  }
}

import type { TexIdeApi } from '../shared/ipc'

declare global {
  interface Window {
    texide: TexIdeApi
  }
}

export {}

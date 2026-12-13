// Imperative PDF viewer on pdf.js (DESIGN.md §8):
// - only pages near the viewport are rendered; far pages release their canvas
// - a new document is swapped in only after its visible pages are rendered
//   (no flicker), and the scroll position is restored by (page, fraction) anchor
// - the previous document is destroyed after the swap
import * as pdfjs from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist'
import type { PdfViewState } from '@shared/ipc'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

const asset = (dir: string): string => new URL(`pdfjs/${dir}/`, document.baseURI).href

/** Open PDF bytes with the app's pdf.js settings (local cmaps, fonts, wasm). */
export function openPdf(data: Uint8Array): pdfjs.PDFDocumentLoadingTask {
  return pdfjs.getDocument({
    data: data.slice(), // pdf.js transfers the buffer to the worker; keep the caller's copy intact
    cMapUrl: asset('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: asset('standard_fonts'),
    wasmUrl: asset('wasm'),
    iccUrl: asset('iccs')
  })
}
const PAGE_GAP = 12
const PAD = 12

interface Slot {
  div: HTMLDivElement
  canvas: HTMLCanvasElement | null
  /** Page size at scale 1 (PDF points). */
  baseW: number
  baseH: number
  /** Scale the canvas was rendered at (0 = not rendered). */
  renderedScale: number
  task: RenderTask | null
}

export interface ViewerState {
  page: number
  pages: number
  zoomLabel: string
}

export class PdfViewer {
  private inner: HTMLDivElement
  private doc: PDFDocumentProxy | null = null
  private slots: Slot[] = []
  private zoom: 'fit' | number = 'fit'
  private scale = 1
  private loadGen = 0
  private rafPending = false
  private resizeObs: ResizeObserver
  private lastWidth = 0
  private pendingView: PdfViewState | null = null
  onState: (s: ViewerState) => void = () => {}
  /** Fired whenever scroll page/fraction or zoom changes while a document is loaded. */
  onViewChange: (v: PdfViewState) => void = () => {}
  /** Double-click on a page: 1-based page and position in PDF points (top-left origin). */
  onPageDoubleClick: (page: number, x: number, y: number) => void = () => {}

  constructor(private container: HTMLDivElement) {
    this.inner = document.createElement('div')
    this.inner.className = 'pdf-inner'
    container.appendChild(this.inner)
    container.addEventListener('scroll', this.onScroll, { passive: true })
    container.addEventListener('dblclick', this.onDblClick)
    container.addEventListener('wheel', this.onWheel, { passive: false })
    container.addEventListener('pointerdown', this.onPointerDown)
    this.resizeObs = new ResizeObserver(() => {
      const w = this.container.clientWidth
      if (w !== this.lastWidth) {
        this.lastWidth = w
        if (this.zoom === 'fit' && this.doc) this.relayout()
      }
    })
    this.resizeObs.observe(container)
  }

  /** Provide scroll/zoom state to restore on the first load (e.g. after dock/undock). */
  setInitialView(view: PdfViewState | null): void {
    if (this.doc) return
    this.pendingView = view
    if (view) this.zoom = view.zoom
  }

  /** Capture current scroll/zoom state so it can be restored across dock/undock. */
  getViewState(): PdfViewState | null {
    const anchor = this.captureAnchor()
    if (!anchor) return null
    return { page: anchor.page, frac: anchor.frac, zoom: this.zoom }
  }

  /** Clear the currently displayed document (e.g. when switching projects). */
  clear(): void {
    this.loadGen++
    this.pendingView = null
    for (const s of this.slots) s.task?.cancel()
    void this.doc?.loadingTask.destroy()
    this.doc = null
    this.slots = []
    this.inner.replaceChildren()
    this.emitState()
  }

  async load(data: Uint8Array): Promise<void> {
    const gen = ++this.loadGen
    const task = openPdf(data)
    let newDoc: PDFDocumentProxy
    try {
      newDoc = await task.promise
    } catch (e) {
      console.warn('[pdf] load failed', e)
      return
    }
    if (gen !== this.loadGen) {
      void newDoc.loadingTask.destroy()
      return
    }
    const pages = await Promise.all(Array.from({ length: newDoc.numPages }, (_, i) => newDoc.getPage(i + 1)))
    if (gen !== this.loadGen) {
      void newDoc.loadingTask.destroy()
      return
    }
    const initial = !this.doc ? this.pendingView : null
    if (initial) {
      this.zoom = initial.zoom
      this.pendingView = null
    }
    const anchor = this.captureAnchor() ?? (initial ? { page: initial.page, frac: initial.frac } : null)
    const newSlots: Slot[] = pages.map((p) => {
      const vp = p.getViewport({ scale: 1 })
      const div = document.createElement('div')
      div.className = 'pdf-page'
      return { div, canvas: null, baseW: vp.width, baseH: vp.height, renderedScale: 0, task: null }
    })
    const scale = this.computeScale(newSlots)
    for (const s of newSlots) this.sizeSlot(s, scale)

    // Render the pages that will be visible after the swap, off-DOM, before swapping.
    const tops = this.layoutTops(newSlots, scale)
    const anchorIdx = anchor ? Math.min(Math.max(anchor.page, 0), newSlots.length - 1) : 0
    const targetTop = anchor ? tops[anchorIdx] + Math.max(0, anchor.frac) * newSlots[anchorIdx].baseH * scale : 0
    const viewH = this.container.clientHeight
    const visible = newSlots.map((_, i) => i).filter((i) => tops[i] + newSlots[i].baseH * scale >= targetTop - viewH * 0.5 && tops[i] <= targetTop + viewH * 1.5)
    await Promise.all(visible.map((i) => this.renderSlot(pages[i], newSlots[i], scale).catch(() => {})))
    if (gen !== this.loadGen) {
      for (const s of newSlots) s.task?.cancel()
      void newDoc.loadingTask.destroy()
      return
    }

    // Swap.
    const oldDoc = this.doc
    for (const s of this.slots) s.task?.cancel()
    this.inner.replaceChildren(...newSlots.map((s) => s.div))
    this.doc = newDoc
    this.slots = newSlots
    this.scale = scale
    this.container.scrollTop = targetTop
    if (oldDoc) void oldDoc.loadingTask.destroy()
    this.scheduleUpdate()
    this.emitState()
  }

  zoomIn(): void {
    this.setZoom((this.zoom === 'fit' ? this.scale : this.zoom) * 1.2)
  }
  zoomOut(): void {
    this.setZoom((this.zoom === 'fit' ? this.scale : this.zoom) / 1.2)
  }
  fitWidth(): void {
    this.zoom = 'fit'
    this.relayout()
  }
  private setZoom(z: number): void {
    this.zoom = Math.min(5, Math.max(0.25, z))
    this.relayout()
  }

  /** Zoom by `factor`, keeping the document point under (clientX, clientY) in place. */
  zoomAt(factor: number, clientX: number, clientY: number): void {
    if (!this.doc || this.slots.length === 0) return
    // The page under the pointer (or the nearest one vertically).
    let best = 0
    let bestDist = Infinity
    for (let i = 0; i < this.slots.length; i++) {
      const r = this.slots[i].div.getBoundingClientRect()
      const d = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0
      if (d < bestDist) {
        bestDist = d
        best = i
        if (d === 0) break
      }
    }
    const div = this.slots[best].div
    const before = div.getBoundingClientRect()
    const px = (clientX - before.left) / this.scale
    const py = (clientY - before.top) / this.scale
    this.setZoom((this.zoom === 'fit' ? this.scale : this.zoom) * factor)
    const after = div.getBoundingClientRect()
    this.container.scrollLeft += after.left + px * this.scale - clientX
    this.container.scrollTop += after.top + py * this.scale - clientY
  }

  /** Left-button drag pans the view (scrolls both ways). */
  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || e.pointerType === 'touch') return
    const c = this.container
    const r = c.getBoundingClientRect()
    // Leave the scrollbars alone.
    if (e.clientX - r.left >= c.clientWidth || e.clientY - r.top >= c.clientHeight) return
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    const left = c.scrollLeft
    const top = c.scrollTop
    c.setPointerCapture(e.pointerId)
    c.classList.add('panning')
    const move = (ev: PointerEvent): void => {
      c.scrollLeft = left - (ev.clientX - startX)
      c.scrollTop = top - (ev.clientY - startY)
    }
    const end = (ev: PointerEvent): void => {
      c.releasePointerCapture(ev.pointerId)
      c.classList.remove('panning')
      c.removeEventListener('pointermove', move)
      c.removeEventListener('pointerup', end)
      c.removeEventListener('pointercancel', end)
    }
    c.addEventListener('pointermove', move)
    c.addEventListener('pointerup', end)
    c.addEventListener('pointercancel', end)
  }

  private onWheel = (e: WheelEvent): void => {
    if (!e.ctrlKey || e.deltaY === 0) return
    e.preventDefault()
    // ~1.16x per mouse-wheel notch (deltaY 100); touchpads send smaller steps.
    const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY
    this.zoomAt(Math.exp(-Math.max(-300, Math.min(300, delta)) * 0.0015), e.clientX, e.clientY)
  }

  destroy(): void {
    this.loadGen++
    this.resizeObs.disconnect()
    this.container.removeEventListener('scroll', this.onScroll)
    this.container.removeEventListener('dblclick', this.onDblClick)
    this.container.removeEventListener('wheel', this.onWheel)
    this.container.removeEventListener('pointerdown', this.onPointerDown)
    for (const s of this.slots) s.task?.cancel()
    void this.doc?.loadingTask.destroy()
    this.doc = null
    this.slots = []
    this.inner.remove()
  }

  /**
   * Scroll to SyncTeX boxes and flash them. Boxes are in PDF points (top-left origin);
   * only boxes on the first box's page are drawn.
   */
  highlight(boxes: { page: number; x: number; y: number; w: number; h: number }[]): void {
    if (!boxes.length || !this.slots.length) return
    const pageIdx = Math.min(Math.max(boxes[0].page - 1, 0), this.slots.length - 1)
    const slot = this.slots[pageIdx]
    const onPage = boxes.filter((b) => b.page === boxes[0].page)
    const tops = this.layoutTops(this.slots, this.scale)
    const yMin = Math.min(...onPage.map((b) => b.y))
    const yMax = Math.max(...onPage.map((b) => b.y + b.h))
    const target = tops[pageIdx] + ((yMin + yMax) / 2) * this.scale - this.container.clientHeight / 2
    this.container.scrollTo({ top: Math.max(0, target), behavior: 'smooth' })
    for (const el of slot.div.querySelectorAll('.sync-mark')) el.remove()
    for (const b of onPage) {
      const mark = document.createElement('div')
      mark.className = 'sync-mark'
      const w = b.w > 1 ? b.w : slot.baseW - b.x - 20
      mark.style.left = `${b.x * this.scale - 2}px`
      mark.style.top = `${b.y * this.scale - 2}px`
      mark.style.width = `${Math.max(8, w * this.scale + 4)}px`
      mark.style.height = `${Math.max(6, b.h * this.scale + 4)}px`
      slot.div.appendChild(mark)
      setTimeout(() => mark.remove(), 2000)
    }
  }

  private onDblClick = (e: MouseEvent): void => {
    // Find the page by position: pointer capture (drag-to-pan) makes the container the target.
    const idx = this.slots.findIndex((s) => {
      const r = s.div.getBoundingClientRect()
      return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
    })
    if (idx < 0) return
    const rect = this.slots[idx].div.getBoundingClientRect()
    this.onPageDoubleClick(idx + 1, (e.clientX - rect.left) / this.scale, (e.clientY - rect.top) / this.scale)
  }

  // ---- layout ----

  private computeScale(slots: Slot[]): number {
    if (this.zoom !== 'fit') return this.zoom
    const maxW = Math.max(...slots.map((s) => s.baseW), 1)
    const avail = Math.max(100, this.container.clientWidth - PAD * 2 - 14 /* scrollbar */)
    return avail / maxW
  }

  private sizeSlot(s: Slot, scale: number): void {
    s.div.style.width = `${Math.floor(s.baseW * scale)}px`
    s.div.style.height = `${Math.floor(s.baseH * scale)}px`
  }

  private layoutTops(slots: Slot[], scale: number): number[] {
    const tops: number[] = []
    let y = PAD
    for (const s of slots) {
      tops.push(y)
      y += Math.floor(s.baseH * scale) + PAGE_GAP
    }
    return tops
  }

  private relayout(): void {
    if (!this.doc) return
    const anchor = this.captureAnchor()
    this.scale = this.computeScale(this.slots)
    for (const s of this.slots) this.sizeSlot(s, this.scale)
    if (anchor) {
      const tops = this.layoutTops(this.slots, this.scale)
      const i = Math.min(anchor.page, this.slots.length - 1)
      this.container.scrollTop = tops[i] + anchor.frac * this.slots[i].baseH * this.scale
    }
    this.scheduleUpdate()
    this.emitState()
  }

  private captureAnchor(): { page: number; frac: number } | null {
    if (this.slots.length === 0) return null
    const st = this.container.scrollTop
    const tops = this.layoutTops(this.slots, this.scale)
    for (let i = 0; i < this.slots.length; i++) {
      const h = Math.floor(this.slots[i].baseH * this.scale)
      if (st < tops[i] + h + PAGE_GAP) return { page: i, frac: Math.max(0, (st - tops[i]) / (this.slots[i].baseH * this.scale)) }
    }
    return { page: this.slots.length - 1, frac: 0 }
  }

  // ---- rendering ----

  private onScroll = (): void => {
    this.scheduleUpdate()
    this.emitState()
  }

  private scheduleUpdate(): void {
    if (this.rafPending) return
    this.rafPending = true
    requestAnimationFrame(() => {
      this.rafPending = false
      void this.updateVisible()
    })
  }

  private async updateVisible(): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const st = this.container.scrollTop
    const viewH = this.container.clientHeight
    const tops = this.layoutTops(this.slots, this.scale)
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i]
      const top = tops[i]
      const bottom = top + s.baseH * this.scale
      const near = bottom >= st - viewH && top <= st + viewH * 2
      const far = bottom < st - viewH * 4 || top > st + viewH * 5
      if (near && s.renderedScale !== this.scale && !s.task) {
        const page = await doc.getPage(i + 1)
        if (doc !== this.doc) return
        void this.renderSlot(page, s, this.scale).catch(() => {})
      } else if (far && s.canvas) {
        // Free memory of far-away pages.
        s.canvas.width = 0
        s.canvas.height = 0
        s.canvas.remove()
        s.canvas = null
        s.renderedScale = 0
      }
    }
  }

  /** Render a page into a fresh canvas and replace the slot's canvas only when done. */
  private async renderSlot(page: PDFPageProxy, s: Slot, scale: number): Promise<void> {
    const dpr = window.devicePixelRatio || 1
    const vp = page.getViewport({ scale: scale * dpr })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(vp.width)
    canvas.height = Math.floor(vp.height)
    // Stretch with the page box, so a zoom step looks right before the re-render lands.
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    s.task?.cancel()
    const task = page.render({ canvas, viewport: vp })
    s.task = task
    try {
      await task.promise
    } finally {
      if (s.task === task) s.task = null
    }
    if (s.canvas) {
      s.canvas.width = 0
      s.canvas.remove()
    }
    s.canvas = canvas
    s.renderedScale = scale
    s.div.prepend(canvas)
  }

  private emitState(): void {
    const anchor = this.captureAnchor()
    this.onState({
      page: anchor ? anchor.page + 1 : 0,
      pages: this.slots.length,
      zoomLabel: this.zoom === 'fit' ? '폭 맞춤' : `${Math.round(this.scale * 100)}%`
    })
    if (anchor) this.onViewChange({ page: anchor.page, frac: anchor.frac, zoom: this.zoom })
  }
}

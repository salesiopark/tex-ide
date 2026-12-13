import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeInitialPdfBounds,
  isBoundsVisible,
  PDF_WIN_MIN_HEIGHT,
  PDF_WIN_MIN_WIDTH
} from '../src/main/pdfWindowBounds.ts'

const PRIMARY = { x: 0, y: 0, width: 1920, height: 1040 }
const SECONDARY_RIGHT = { x: 1920, y: 0, width: 1920, height: 1040 }

test('isBoundsVisible accepts visible bounds and rejects off-screen or tiny bounds', () => {
  assert.equal(isBoundsVisible({ x: 100, y: 100, width: 700, height: 800 }, [PRIMARY]), true)
  // Saved on a disconnected second monitor
  assert.equal(isBoundsVisible({ x: 2100, y: 100, width: 700, height: 800 }, [PRIMARY]), false)
  // Connected second monitor makes it visible
  assert.equal(isBoundsVisible({ x: 2100, y: 100, width: 700, height: 800 }, [PRIMARY, SECONDARY_RIGHT]), true)
  // Title bar above screen top
  assert.equal(isBoundsVisible({ x: 100, y: -120, width: 700, height: 800 }, [PRIMARY]), false)
  // Too small
  assert.equal(isBoundsVisible({ x: 100, y: 100, width: PDF_WIN_MIN_WIDTH - 10, height: 800 }, [PRIMARY]), false)
  assert.equal(isBoundsVisible({ x: 100, y: 100, width: 700, height: PDF_WIN_MIN_HEIGHT - 10 }, [PRIMARY]), false)
})

test('computeInitialPdfBounds reuses valid saved bounds', () => {
  const saved = { x: 2050, y: 40, width: 900, height: 960 }
  const res = computeInitialPdfBounds(saved, { x: 100, y: 40, width: 1400, height: 900 }, [PRIMARY, SECONDARY_RIGHT])
  assert.deepEqual(res, saved)
})

test('computeInitialPdfBounds places window to the right when space is available', () => {
  const main = { x: 100, y: 50, width: 1000, height: 900 }
  const res = computeInitialPdfBounds(undefined, main, [PRIMARY])
  assert.equal(res.x, 1100)
  assert.equal(res.y, 50)
  assert.equal(res.width, 480)
  assert.equal(res.height, 900)
})

test('computeInitialPdfBounds falls back to left or cascaded position inside display', () => {
  // Main occupies right half of primary monitor -> PDF opens on left
  const mainRight = { x: 900, y: 50, width: 1000, height: 900 }
  const leftRes = computeInitialPdfBounds(undefined, mainRight, [PRIMARY])
  assert.equal(leftRes.x, 900 - leftRes.width)
  assert.equal(leftRes.y, 50)

  // Main occupies full width & height (e.g. maximized) -> PDF stays clamped inside primary monitor
  const mainFull = { x: 0, y: 0, width: 1920, height: 1040 }
  const cascFull = computeInitialPdfBounds({ x: 3000, y: 100, width: 800, height: 900 }, mainFull, [PRIMARY])
  assert.equal(cascFull.x, 48)
  assert.equal(cascFull.y, 0)
  assert.ok(cascFull.x + cascFull.width <= PRIMARY.width)
  assert.ok(cascFull.y + cascFull.height <= PRIMARY.height)

  // Non-maximized wide window -> cascades cleanly at (+48, +36)
  const mainWide = { x: 100, y: 40, width: 1700, height: 900 }
  const cascWide = computeInitialPdfBounds(undefined, mainWide, [PRIMARY])
  assert.equal(cascWide.x, 148)
  assert.equal(cascWide.y, 76)
  assert.ok(cascWide.x + cascWide.width <= PRIMARY.width)
  assert.ok(cascWide.y + cascWide.height <= PRIMARY.height)
})

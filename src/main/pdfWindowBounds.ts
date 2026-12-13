// Pure geometry helpers for placing and validating the detached PDF window.

export interface WindowBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface DisplayRect {
  x: number
  y: number
  width: number
  height: number
}

export const PDF_WIN_MIN_WIDTH = 460
export const PDF_WIN_MIN_HEIGHT = 360

const MIN_VISIBLE_W = 100
const MIN_VISIBLE_H = 60

function isFiniteRect(r: unknown): r is WindowBounds {
  if (!r || typeof r !== 'object') return false
  const b = r as Record<string, unknown>
  return (
    typeof b.x === 'number' &&
    Number.isFinite(b.x) &&
    typeof b.y === 'number' &&
    Number.isFinite(b.y) &&
    typeof b.width === 'number' &&
    Number.isFinite(b.width) &&
    typeof b.height === 'number' &&
    Number.isFinite(b.height)
  )
}

/** True when a window rectangle is big enough and visibly overlaps at least one display work area. */
export function isBoundsVisible(bounds: unknown, workAreas: DisplayRect[]): bounds is WindowBounds {
  if (!isFiniteRect(bounds)) return false
  if (bounds.width < PDF_WIN_MIN_WIDTH || bounds.height < PDF_WIN_MIN_HEIGHT) return false
  if (workAreas.length === 0) return true
  return workAreas.some((area) => {
    const overlapW = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
    const overlapH = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
    // Title bar should also remain reachable (not above the display top or below its bottom).
    const titleReachable = bounds.y >= area.y - 20 && bounds.y <= area.y + area.height - MIN_VISIBLE_H
    return overlapW >= MIN_VISIBLE_W && overlapH >= MIN_VISIBLE_H && titleReachable
  })
}

function findContainingArea(bounds: WindowBounds, workAreas: DisplayRect[]): DisplayRect | null {
  if (workAreas.length === 0) return null
  const cx = bounds.x + bounds.width / 2
  const cy = bounds.y + bounds.height / 2
  const direct = workAreas.find((a) => cx >= a.x && cx <= a.x + a.width && cy >= a.y && cy <= a.y + a.height)
  return direct ?? workAreas[0]
}

function clampToArea(bounds: WindowBounds, area: DisplayRect): WindowBounds {
  const width = Math.max(PDF_WIN_MIN_WIDTH, Math.min(bounds.width, area.width))
  const height = Math.max(PDF_WIN_MIN_HEIGHT, Math.min(bounds.height, area.height))
  const x = Math.max(area.x, Math.min(bounds.x, area.x + area.width - width))
  const y = Math.max(area.y, Math.min(bounds.y, area.y + area.height - height))
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

/**
 * Choose initial bounds for the detached PDF window:
 * 1. Reuse saved bounds if they are still visible on a connected display.
 * 2. Otherwise place next to the main window (right, then left) if space allows on any display.
 * 3. Otherwise cascade slightly offset from the main window inside its display.
 */
export function computeInitialPdfBounds(
  saved: WindowBounds | undefined,
  mainBounds: WindowBounds,
  workAreas: DisplayRect[]
): WindowBounds {
  if (isBoundsVisible(saved, workAreas)) {
    return {
      x: Math.round(saved.x),
      y: Math.round(saved.y),
      width: Math.round(saved.width),
      height: Math.round(saved.height)
    }
  }

  const defaultW = Math.max(PDF_WIN_MIN_WIDTH, Math.min(820, Math.round(mainBounds.width * 0.48)))
  const defaultH = Math.max(PDF_WIN_MIN_HEIGHT, mainBounds.height)

  const rightCandidate: WindowBounds = {
    x: mainBounds.x + mainBounds.width,
    y: mainBounds.y,
    width: defaultW,
    height: defaultH
  }
  if (workAreas.some((a) => rightCandidate.x >= a.x && rightCandidate.x + rightCandidate.width <= a.x + a.width && rightCandidate.y >= a.y - 20)) {
    return clampToArea(rightCandidate, findContainingArea(rightCandidate, workAreas)!)
  }

  const leftCandidate: WindowBounds = {
    x: mainBounds.x - defaultW,
    y: mainBounds.y,
    width: defaultW,
    height: defaultH
  }
  if (workAreas.some((a) => leftCandidate.x >= a.x && leftCandidate.x + leftCandidate.width <= a.x + a.width && leftCandidate.y >= a.y - 20)) {
    return clampToArea(leftCandidate, findContainingArea(leftCandidate, workAreas)!)
  }

  const hostArea = findContainingArea(mainBounds, workAreas)
  const cascaded: WindowBounds = {
    x: mainBounds.x + 48,
    y: mainBounds.y + 36,
    width: defaultW,
    height: defaultH
  }
  return hostArea ? clampToArea(cascaded, hostArea) : cascaded
}

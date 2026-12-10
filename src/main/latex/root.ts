// Root-file detection for multi-file LaTeX projects (pure functions; unit-tested).

/** Remove LaTeX comments (unescaped % to end of line). */
export function stripComments(src: string): string {
  return src.replace(/(^|[^\\])%.*$/gm, '$1')
}

/** True when the source looks like a compilable document (has \documentclass). */
export function isRootCandidate(src: string): boolean {
  return /\\documentclass\s*[[{]/.test(stripComments(src))
}

/**
 * Parse a "% !TEX root = ../main.tex" magic comment from the first lines of a file.
 * Returns the raw path as written, or null.
 */
export function parseMagicRoot(src: string): string | null {
  const head = src.split(/\r?\n/, 20)
  for (const line of head) {
    const m = /^\s*%\s*!\s*TeX\s+root\s*=\s*(.+?)\s*$/i.exec(line)
    if (m) return m[1]
  }
  return null
}

/**
 * Pick the default root among candidates: prefer main.tex at the top level,
 * then any main.tex, then the shallowest candidate, then alphabetical.
 */
export function pickDefaultRoot(candidates: string[]): string | null {
  if (candidates.length === 0) return null
  const sorted = [...candidates].sort((a, b) => {
    const score = (p: string): number => {
      const base = p.split('/').pop()!.toLowerCase()
      const depth = p.split('/').length - 1
      return (base === 'main.tex' ? 0 : 1000) + depth * 10
    }
    return score(a) - score(b) || a.localeCompare(b)
  })
  return sorted[0]
}

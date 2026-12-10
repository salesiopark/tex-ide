import path from 'node:path'
import fs from 'node:fs/promises'

/** Convert a native relative path to the forward-slash form used across the app. */
export function toPosix(rel: string): string {
  return rel.split(path.sep).join('/')
}

/** True when `target` (absolute) lies inside `root` (absolute). Case-insensitive on Windows. */
export function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * Resolve a project-relative path to an absolute path, refusing anything that
 * escapes the project folder (including through symlinks or junctions).
 */
export async function resolveInProject(root: string, rel: string): Promise<string> {
  if (typeof rel !== 'string' || rel.length === 0) throw new Error('빈 경로입니다.')
  const abs = path.resolve(root, rel)
  if (!isInside(root, abs)) throw new Error(`프로젝트 밖의 경로입니다: ${rel}`)
  // If the file (or its nearest existing parent) is a link, make sure it still points inside.
  let probe = abs
  while (true) {
    try {
      const real = await fs.realpath(probe)
      const realRoot = await fs.realpath(root)
      if (!isInside(realRoot, real)) throw new Error(`프로젝트 밖을 가리키는 링크입니다: ${rel}`)
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      const parent = path.dirname(probe)
      if (parent === probe || !isInside(root, parent)) break
      probe = parent
    }
  }
  return abs
}

import type { Engine, EngineSetting } from '@shared/ipc'
import { stripComments } from '../latex/root'

/**
 * Pick the TeX engine: explicit setting > "% !TEX program = xelatex" in the root >
 * xelatex/lualatex-only packages in the preamble > pdflatex.
 */
export function resolveEngine(setting: EngineSetting, rootSource: string): Engine {
  if (setting !== 'auto') return setting
  for (const line of rootSource.split(/\r?\n/, 30)) {
    const m = /^\s*%\s*!\s*TeX\s+(?:TS-)?program\s*=\s*(\w+)/i.exec(line)
    if (m) {
      const p = m[1].toLowerCase()
      if (p === 'xelatex' || p === 'lualatex' || p === 'pdflatex') return p
    }
  }
  const src = stripComments(rootSource)
  const preamble = src.split(/\\begin\s*\{document\}/)[0]
  if (/\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(luacode|luatexja|luatexko)\b/.test(preamble)) return 'lualatex'
  if (/\\usepackage\s*(\[[^\]]*\])?\s*\{[^}]*\b(fontspec|xeCJK|xltxtra|polyglossia|unicode-math)\b/.test(preamble)) return 'xelatex'
  return 'pdflatex'
}

const COMMON = ['-interaction=nonstopmode', '-file-line-error', '-synctex=1', '--max-print-line=10000']

/** One engine pass (fast preview). */
export function fastCommand(engine: Engine, rootFileName: string): { cmd: string; args: string[] } {
  return { cmd: engine, args: [...COMMON, '--disable-installer', rootFileName] }
}

/** Full build with latexmk (bibtex/biber, reruns). -norc blocks project .latexmkrc (DESIGN.md §8). */
export function fullCommand(engine: Engine, rootFileName: string): { cmd: string; args: string[] } {
  const engineCmd = `${engine} ${COMMON.join(' ')} %O %S`
  const modeFlag = engine === 'pdflatex' ? '-pdf' : engine === 'xelatex' ? '-xelatex' : '-lualatex'
  return {
    cmd: 'latexmk',
    args: ['-norc', modeFlag, `-${engine}=${engineCmd}`, '-interaction=nonstopmode', '-f', rootFileName]
  }
}

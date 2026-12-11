// LaTeX templates for the template bar. Bodies are written as raw LaTeX and converted to
// Monaco snippet syntax by `tex`:
//   $1, $2 … tab stops, $0 final cursor, #{1:default} placeholder, #{TM_SELECTED_TEXT} selection,
//   $$ a literal dollar sign, two leading spaces = one indent level (follows the editor's indent).
export interface LatexTemplate {
  id: string
  label: string
  title: string
  body: string
}

export interface TemplateGroup {
  name: string
  items: LatexTemplate[]
}

function tex(strings: TemplateStringsArray): string {
  return strings.raw
    .join('')
    .split('\n')
    .map((line) =>
      line
        .replace(/\\/g, '\\\\')
        .replace(/\$\$/g, '\\$')
        .replace(/#\{/g, '${')
        .replace(/^((?: {2})+)/, (m) => '\t'.repeat(m.length / 2))
    )
    .join('\n')
}

const t = (id: string, label: string, title: string, body: string): LatexTemplate => ({ id, label, title, body })

export const TEMPLATE_GROUPS: TemplateGroup[] = [
  {
    name: '수식',
    items: [
      t('inline', '$…$', '본문 수식 $…$ (선택한 글을 감쌉니다)', tex`$$#{1:#{TM_SELECTED_TEXT}}$$$0`),
      t('display', '\\[…\\]', '번호 없는 별행 수식 \\[ … \\]', tex`\[
  #{1:#{TM_SELECTED_TEXT}}
\]
$0`),
      t('equation', 'equation', '번호 붙는 수식 equation 환경', tex`\begin{equation}
  #{1:#{TM_SELECTED_TEXT}}
\end{equation}
$0`),
      t('align', 'align', '여러 줄 정렬 수식 align 환경 (& 기준 정렬, \\\\ 줄바꿈)', tex`\begin{align}
  $1 &= $2 \\
  $3 &= $4
\end{align}
$0`),
      t('align*', 'align*', '번호 없는 정렬 수식 align* 환경', tex`\begin{align*}
  $1 &= $2 \\
  $3 &= $4
\end{align*}
$0`),
      t('cases', 'cases', '경우 나누기 cases 환경 (수식 안에서)', tex`\begin{cases}
  $1 & \text{if } $2 \\
  $3 & \text{otherwise}
\end{cases}$0`),
      t('pmatrix', 'matrix', '괄호 행렬 pmatrix 환경 (수식 안에서)', tex`\begin{pmatrix}
  $1 & $2 \\
  $3 & $4
\end{pmatrix}$0`),
      t('frac', '\\frac', '분수 \\frac{분자}{분모}', tex`\frac{$1}{$2}$0`),
      t('sqrt', '\\sqrt', '제곱근 \\sqrt{…}', tex`\sqrt{#{1:#{TM_SELECTED_TEXT}}}$0`),
      t('sum', '\\sum', '합 \\sum_{i=1}^{n}', tex`\sum_{#{1:i=1}}^{#{2:n}} $0`),
      t('int', '\\int', '적분 \\int_{a}^{b} … \\,dx', tex`\int_{#{1:a}}^{#{2:b}} $3 \,d#{4:x}$0`)
    ]
  },
  {
    name: '구조',
    items: [
      t('section', 'section', '절 제목 \\section{…}', tex`\section{#{1:#{TM_SELECTED_TEXT}}}
$0`),
      t('subsection', 'subsection', '소절 제목 \\subsection{…}', tex`\subsection{#{1:#{TM_SELECTED_TEXT}}}
$0`),
      t('itemize', 'itemize', '글머리표 목록 itemize 환경', tex`\begin{itemize}
  \item $1
  \item $2
\end{itemize}
$0`),
      t('enumerate', 'enumerate', '번호 목록 enumerate 환경', tex`\begin{enumerate}
  \item $1
  \item $2
\end{enumerate}
$0`),
      t('figure', 'figure', '그림 figure 환경 (graphicx 패키지 필요)', tex`\begin{figure}[#{1:htbp}]
  \centering
  \includegraphics[width=#{2:0.8}\linewidth]{$3}
  \caption{$4}
  \label{fig:$5}
\end{figure}
$0`),
      t('table', 'table', '표 table + tabular 환경', tex`\begin{table}[#{1:htbp}]
  \centering
  \caption{$2}
  \label{tab:$3}
  \begin{tabular}{#{4:ccc}}
    \hline
    $5 \\
    \hline
  \end{tabular}
\end{table}
$0`),
      t('env', 'begin…end', '임의의 환경 \\begin{…} … \\end{…} (이름을 한 번만 입력)', tex`\begin{#{1:env}}
  #{2:#{TM_SELECTED_TEXT}}
\end{$1}
$0`)
    ]
  },
  {
    name: '서식',
    items: [
      t('textbf', '\\textbf', '굵게 \\textbf{…} (선택한 글을 감쌉니다)', tex`\textbf{#{1:#{TM_SELECTED_TEXT}}}$0`),
      t('emph', '\\emph', '강조(기울임) \\emph{…}', tex`\emph{#{1:#{TM_SELECTED_TEXT}}}$0`),
      t('texttt', '\\texttt', '고정폭 \\texttt{…}', tex`\texttt{#{1:#{TM_SELECTED_TEXT}}}$0`)
    ]
  },
  {
    name: '참조',
    items: [
      t('label', '\\label', '이름표 \\label{…}', tex`\label{$1}$0`),
      t('ref', '\\ref', '참조 \\ref{…}', tex`\ref{$1}$0`),
      t('eqref', '\\eqref', '수식 참조 \\eqref{…} (amsmath)', tex`\eqref{$1}$0`),
      t('cite', '\\cite', '문헌 인용 \\cite{…}', tex`\cite{$1}$0`)
    ]
  }
]

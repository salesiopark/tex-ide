# TeX IDE

LaTeX 소스를 편집하면서 PDF를 실시간으로 확인하고, AI 대화창에서 소스를 바로 수정하는 데스크톱 IDE.
설계: [docs/DESIGN.md](docs/DESIGN.md) (§8 "검토 반영"이 최신 결정)

## 요구 사항
- Windows 10/11, Node.js 22+
- MiKTeX (`pdflatex`, `xelatex`, `latexmk`이 PATH에 있어야 함) + Perl(latexmk용, 예: Strawberry Perl)

## 실행
```powershell
npm install
# npm 11은 설치 스크립트를 막을 수 있습니다. Electron 실행 파일이 없으면:
node node_modules/electron/install.js

npm run dev                      # 개발 모드
npm run build; npx electron .    # 빌드 후 실행
npx electron . --project=samples/demo   # 특정 프로젝트 폴더로 시작
```

## 테스트
```powershell
npm test          # 단위 테스트 (로그 파서, 루트 파일 감지, 엔진 선택, 경로 매핑)
npm run typecheck
```

## 구현 현황
- [x] 1단계: 분할 화면, 파일 트리, Monaco(LaTeX), 저장(EOL 유지), 루트 파일, BufferMirror
- [x] 2단계: 실시간 미리보기 — `%TEMP%\texide\<hash>` 미러 컴파일, 직렬 큐(빠른/정식), pdf.js 뷰어(보이는 페이지만 렌더, 깜빡임 없는 교체, 스크롤 유지), 로그 파서 → 문제 패널/편집기 마커
- [x] 3단계: SyncTeX 양방향(커서 → PDF 강조, PDF 더블클릭 → 소스), 외부 파일 변경 감지(깨끗한 버퍼는 다시 읽기, 수정 중인 버퍼는 충돌 표시), 루트 자동 전환(`% !TEX root`), 손상된 `.aux` 자동 복구
- [ ] 4단계: AI 대화 (보류 — 사용자 요청으로 AI 창을 화면에서 뺐습니다)
- [ ] 5단계: AI 편집
- [ ] 6단계: 다듬기

## 동작 방식 요약
- 화면: 왼쪽에 파일 트리·편집창과 그 아래 문제 패널, 오른쪽에 PDF 미리보기가 위아래 전체를 차지합니다. 경계선은 끌어서 크기를 바꿀 수 있습니다.
- 메뉴: **파일** — 폴더 열기(`Ctrl+O`), 저장(`Ctrl+S`), 모두 저장(`Ctrl+Shift+S`), 컴파일(`F5`), PDF 인쇄(`Ctrl+P`), 끝내기 / **보기** — PDF 색 반전(`Ctrl+Shift+D`), 개발자 도구(`F12`).
- PDF 인쇄: 현재 미리보기 PDF의 모든 쪽을 200dpi 이미지로 만들어 Windows 인쇄 대화상자를 엽니다(용지 크기는 PDF 첫 쪽 기준). PDF 창의 "🖨 인쇄" 버튼도 같습니다.
- PDF 확대/축소: PDF 창에서 `Ctrl+마우스 휠`(마우스 아래 지점을 중심으로), 또는 머리줄의 −/+ 버튼. 가운데 배율 버튼을 누르면 폭 맞춤으로 돌아갑니다.
- PDF 이동: PDF 창에서 왼쪽 버튼을 누른 채 끌면 화면이 손으로 잡은 듯 움직입니다(상하좌우). 더블클릭은 그대로 소스 이동입니다.
- LaTeX 템플릿 줄: 툴바 아래 줄의 버튼(수식 · 구조 · 서식 · 참조)을 누르면 편집 중인 커서 위치에 `align`, `equation`, `figure`, `\frac` 같은 틀이 들어갑니다. Tab 으로 다음 빈칸으로 옮겨 가고, 글을 선택한 뒤 누르면(`\textbf`, `$…$`, `equation` 등) 선택한 글을 감쌉니다. `begin…end` 는 환경 이름을 한 번만 입력하면 끝 줄도 같이 바뀝니다. Ctrl+Z 로 한 번에 되돌립니다.
- PDF 색 반전: PDF 창의 "◐ 반전" 버튼(또는 `Ctrl+Shift+D`)으로 어두운 배경에 밝은 글씨로 봅니다. 설정은 유지되며 인쇄에는 적용되지 않습니다.
- 편집창 글자 크기: `Ctrl+마우스 휠`(또는 `Ctrl+=` / `Ctrl+-`, `Ctrl+0`은 기본값 14)로 조절하며, 다음 실행 때도 유지됩니다.
- 입력을 멈추고 약 0.6초 뒤 **빠른 컴파일**(선택한 엔진 1회 실행)이 돌아갑니다. 저장하면 **정식 컴파일**(`latexmk -norc`)이 돌아갑니다.
- 저장하지 않은 버퍼는 프로젝트 폴더가 아니라 임시 미러에만 쓰입니다. 프로젝트 폴더에는 빌드 산출물이 생기지 않습니다.
- 엔진 "자동": `% !TEX program = xelatex` 주석 → `fontspec`/`xeCJK` 등이 있으면 xelatex → 그 외 pdflatex.
- 루트 파일: 툴바에서 고정한 파일 → 마지막으로 연 루트 문서(`\documentclass`가 있는 파일) 또는 `% !TEX root = ...`가 가리키는 파일 → 자동 감지(`main.tex` 우선) 순서.
- SyncTeX: 편집기에서 `Ctrl+Alt+J`(또는 우클릭 메뉴, PDF 창의 "⇢ 커서 위치")로 PDF 위치를 강조합니다. PDF를 더블클릭하면 해당 소스 줄로 이동합니다.
- 외부 변경: git·다른 편집기로 파일이 바뀌면 트리를 갱신하고 다시 컴파일합니다. 저장하지 않은 편집이 있는 파일은 노란 막대로 알리고, "디스크 내용 불러오기"(되돌리기 가능) 또는 "내 편집 유지"를 고르게 합니다.
- 빠른 컴파일이 깨진 `.aux` 때문에 실패하면(`\begin{document}` 줄 오류) `.aux`를 한 번 지우고 정식 컴파일을 다시 돌립니다.

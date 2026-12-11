# TeX IDE 설계 문서

LaTeX 소스를 편집하면서 결과 PDF를 실시간으로 확인하고, AI 대화창에서 LaTeX 소스를 직접 수정할 수 있는 데스크톱 IDE.

- 실행 환경: Windows 11, Node.js, MiKTeX (`pdflatex`, `xelatex`, `latexmk`, `synctex` 설치됨)
- 핵심 기능 1: 편집 중 실시간 결과 확인
- 핵심 기능 2: AI 대화창에서 LaTeX 소스를 바로 수정

## 0. 핵심 결정

| 항목 | 선택 | 이유 |
|---|---|---|
| 앱 형태 | Electron + React + TypeScript | 로컬 TeX 호출 가능, Monaco/pdf.js/Anthropic SDK가 같은 생태계 |
| 편집기 | Monaco Editor | diff, 마커, undo 스택 제어 |
| 컴파일 | latexmk (MiKTeX) + SyncTeX | bibtex/biber 재실행 자동, 소스↔PDF 연결 |
| 미리보기 | pdf.js | 스크롤/줌 유지, 깜빡임 없는 교체 |
| AI | Anthropic TS SDK, Messages API + 직접 작성한 도구 루프 | 4절 참고 |

**원칙: 단일 진실 원천(Single Source of Truth) = 편집기의 메모리 버퍼.** 사용자 타이핑과 AI 수정이 같은 버퍼를 고치고, 컴파일도 그 버퍼 스냅샷을 읽는다. 따라서 AI 수정이 저장 전에도 즉시 미리보기에 반영되고 Ctrl+Z로 되돌릴 수 있다.

## 1. 화면 구성 (4열, 크기 조절 가능)

```
┌────────────────────────────────────────────────────────────────────┐
│ [▶ 컴파일] [엔진: pdfLaTeX ▾] [자동 컴파일 ●]      상태: ✓ 0.9s     │
├──────────┬────────────────────────┬───────────────────┬────────────┤
│ 파일 트리 │  편집창 (Monaco, 탭)    │  PDF 미리보기      │ AI 대화창   │
├──────────┴────────────────────────┴───────────────────┴────────────┤
│ 문제/로그 패널 (접이식) — ch1.tex:42 Undefined control sequence [AI로 고치기] │
└────────────────────────────────────────────────────────────────────┘
```

- `react-resizable-panels`로 크기 조절, 레이아웃 저장. 좁은 화면에서는 AI 창을 접을 수 있음.

## 2. 프로세스 구조

```
Renderer (React UI)                         Main (Node.js)
 ├ FileTree          ── IPC ──►  FileService    (fs, chokidar로 외부 변경 감지)
 ├ Editor (Monaco)   ── IPC ──►  CompileService (latexmk 실행·대기열·취소)
 ├ PdfViewer (pdf.js)◄────────   SyncTeXService (위치 연결)
 ├ ChatPanel         ── IPC ──►  AIService      (Anthropic SDK, 도구 루프)
 └ DocumentStore  ◄── applyEdit IPC ── (AI의 편집 도구 호출)
     (열린 버퍼 = 기준 내용)
```

- API 키는 main 프로세스에만 둔다 (Electron `safeStorage`로 암호화 저장). renderer에 노출하지 않는다.
- AI 루프는 main에서 돌고, `edit_file` 호출은 IPC로 renderer 버퍼에 적용 후 결과를 돌려받는다.

## 3. 실시간 미리보기 파이프라인

```
타이핑 → debounce(500ms) → 스냅샷 → 빠른 컴파일 → PDF 교체 / 오류 마커
                                   ↘ 저장 시 정식 컴파일(latexmk 전체)
```

1. **스냅샷:** 저장하지 않은 버퍼(.tex/.bib/.sty)만 `.texide/shadow/`에 쓰고, 이미지 등 바이너리는 `TEXINPUTS=shadow;프로젝트루트;`로 원본에서 찾게 한다. 자동 저장 없이 실시간 컴파일 가능.
   - ⚠️ MiKTeX에서 `TEXINPUTS`가 graphicx 이미지 경로까지 처리하는지 1단계에서 검증 필요.
2. **두 단계 컴파일:**
   - 빠른 단계(타이핑 중): `pdflatex` 1회, `-interaction=nonstopmode -file-line-error -synctex=1`, bib/재실행 생략.
   - 정식 단계(저장/수동): `latexmk -pdf`(또는 `-xelatex`)로 참조·목차까지 완성.
3. **가속:** 프리앰블 사전 컴파일(mylatexformat, 프리앰블 해시 변경 시에만 `.fmt` 재생성). 대형 문서는 `\includeonly` 옵션.
4. **대기열:** 컴파일 중 편집이 오면 "다음 1회 예약"만 한다(최신 요청으로 합침). 강제 종료는 .aux 손상 위험이 있어 기본값 아님. 필요 시 Windows `taskkill /T /F`로 프로세스 트리 종료.
5. **표시:** 숨겨진 레이어에 먼저 렌더 후 교체(깜빡임 제거). 페이지/스크롤/줌 유지. 실패 시 마지막 성공 PDF 유지 + 오류 배지.
6. **오류:** `file:line: message` 로그 파싱 → Monaco 마커 + 문제 패널. 각 오류에 [AI로 고치기].
7. **SyncTeX:** 커서→PDF 강조, PDF 더블클릭→소스 줄 이동. 초기에는 `synctex view/edit` CLI, 느리면 `.synctex.gz` JS 파싱.
8. **(선택) 수식 즉시 미리보기:** 커서가 수식 안이면 KaTeX 팝업.

목표: 일반 논문 분량에서 타이핑 멈춘 후 약 1~2초 내 PDF 갱신 (구현 후 측정).

## 4. AI 대화창 → 소스 직접 수정

### Messages API + 직접 작성한 루프를 쓰는 이유
- 도구가 디스크가 아니라 편집기 버퍼를 고쳐야 실시간 미리보기/undo/diff가 된다.
- Managed Agents는 클라우드 샌드박스라 로컬 버퍼 접근 불가, Claude Agent SDK는 디스크를 직접 고쳐 버퍼·undo를 우회한다. 사용자 승인 단계를 넣기도 직접 루프가 쉽다.

### 도구

| 도구 | 동작 |
|---|---|
| `list_files()` | 프로젝트 트리 |
| `read_file(path, start?, end?)` | 버퍼 내용(저장 안 된 변경 포함), 줄번호 포함 |
| `search(query, regex?)` | 프로젝트 전체 검색 |
| `edit_file(path, old_str, new_str)` | `old_str`이 정확히 1회 일치해야 적용. 0회/복수면 오류+현재 내용 반환 |
| `create_file(path, content)` | 새 파일 |
| `compile()` | 컴파일 후 오류/경고 요약 반환 → 자체 수정 반복 |
| (선택) `view_page(n)` | PDF 페이지 이미지로 레이아웃 확인 |

줄번호 대신 내용 기준(str_replace) 수정: AI 작업 중 사용자가 타이핑해 줄이 밀려도 위치가 유지된다.

### 적용 흐름
1. `edit_file` → main → IPC → renderer가 `model.pushEditOperations`로 적용 (undo 스택에 남음).
2. **기본: 즉시 적용 + 강조.** 바뀐 부분 초록 배경, 덩어리별 ↶ 되돌리기. 적용 즉시 재컴파일 → AI 수정 결과가 바로 PDF에 보인다. 설정으로 "승인 후 적용" 모드 제공.
3. AI 한 턴의 수정 = 하나의 변경 묶음. 대화창에 "이 턴 전체 되돌리기".
4. 문맥 주입: 활성 파일, 커서/선택 영역, 최근 컴파일 오류. 프로젝트 전체는 넣지 않고 `read_file`로 읽게 한다.
5. Ctrl+K 인라인 편집: 선택 영역 + 지시 → 같은 파이프라인, 선택 영역 한정.

### API 설정
- 모델 `claude-opus-5-5` 기본(설정 변경 가능), `output_config.effort` 조절, `thinking: {type: "adaptive"}`.
- 스트리밍. 편집 도구에 `eager_input_streaming: true` + 적용 전 zod 검증.
- 프롬프트 캐싱: 시스템 프롬프트·도구 정의는 고정해 앞에, 선택 영역·오류 등 변하는 문맥은 마지막 사용자 메시지에.
- `stop_reason` 확인(`refusal`, `max_tokens`), `fallbacks: "default"` 기본 사용.
- 인증: 개발 중 `ant auth login` 또는 `ANTHROPIC_API_KEY`, 배포판은 설정 화면 입력 → `safeStorage`.

### 보안
- 도구 경로는 프로젝트 루트 밖 접근 차단.
- 컴파일은 shell-escape 비활성 상태로만 실행 (`\write18` 차단).

## 5. 폴더 구조

```
ide-tex/
  electron/
    main.ts, preload.ts
    services/ files.ts, compile.ts, synctex.ts, latexLog.ts
    ai/ client.ts, tools.ts, loop.ts, prompt.ts
  src/                      # renderer
    layout/ AppLayout.tsx
    components/ FileTree, Editor, PdfViewer, ChatPanel, ProblemsPanel
    store/ documents.ts, chat.ts   (zustand)
  shared/ ipc.ts            # main↔renderer 타입
```

라이브러리: `electron-vite`, `react`, `zustand`, `monaco-editor`, `pdfjs-dist`, `react-resizable-panels`, `chokidar`, `@anthropic-ai/sdk`, `zod`

## 6. 구현 순서

1. 골격: Electron + React, 4분할 레이아웃, 폴더 열기/파일 트리, Monaco(LaTeX 하이라이트), 저장
2. 실시간 미리보기: shadow 스냅샷, debounce 컴파일, pdf.js 교체, 오류 마커
3. 완성도: SyncTeX 양방향, 스크롤 유지, 프리앰블 캐시, 2단계 컴파일
4. AI 대화: 스트리밍 채팅, `read_file`/`search`/`list_files`
5. AI 편집: `edit_file` 버퍼 적용, 강조/되돌리기, `compile` 도구 자체 수정 반복
6. 다듬기: Ctrl+K 인라인 편집, KaTeX 팝업, 대화 기록 저장, 설정 화면

## 7. 위험 요소
- MiKTeX 패키지 자동 설치 창이 nonstopmode에서도 컴파일을 멈출 수 있음 → "항상 설치" 설정 또는 타임아웃 처리.
- Windows에서 `child.kill()`은 하위 프로세스를 못 죽임 → `taskkill /T`.
- 대형 문서 → 빠른 단계 + `\includeonly`.

## 8. 검토 반영 (2026-12-11, agy `gemini-4-neon-high` 검토 + 실측)

이 절은 위 1~7절보다 우선한다. [실측] = 이 PC에서 직접 테스트로 확인, [agy] = 검토 의견 채택.

### 컴파일
- **[실측] `TEXINPUTS` 방식 폐기.** shadow + `TEXINPUTS`에서 `\includegraphics{./figs/fig1}`이 실패했다(`\graphicspath` + 이름만 쓰면 성공). → **전체 미러 방식**으로 변경:
  - 미러 위치: 프로젝트 밖, `%TEMP%\texide\<8자 해시>\` (짧은 경로). Y:는 OneDrive 폴더의 subst이므로 프로젝트 안에 두면 OneDrive가 빌드 산출물을 동기화한다.
  - 스냅샷: 프로젝트 트리를 복사-동기화(텍스트 소스는 매번, 그 외 파일은 mtime/size가 바뀔 때만) 후 dirty 버퍼를 덮어쓴다. `.git`, `node_modules`, 빌드 산출물은 제외. 미러의 `.aux/.toc/.bbl/.synctex.gz`는 지우지 않는다.
  - 컴파일은 미러 안에서 `-output-directory` 없이 제자리 실행 → `./`, `../`, `\include` aux, bibtex/biber 모두 네이티브 동작. 로그/SyncTeX 경로는 `미러 접두사 ↔ 프로젝트 접두사` 치환(구분자 `\`/`/`와 대소문자 정규화 후).
  - (참고: 정션·하드링크도 이 PC에서는 동작했지만 기본값은 복사로 한다.)
- **[실측] latexmk 유지.** Strawberry Perl이 PATH에 있어 동작한다. **[agy] 항상 `-norc`** 로 실행(프로젝트 `.latexmkrc`의 Perl 코드 실행 차단).
- **[실측] 로그 줄바꿈:** MiKTeX는 `max_print_line` 환경 변수를 무시하고 **`--max-print-line=10000` 플래그**만 적용된다. `.log` 파일을 파싱한다(stdout 아님).
- **[실측] MiKTeX `[MPM]AutoInstall=1`.** 빠른 컴파일에만 `--disable-installer`를 붙여 네트워크 설치로 멈추는 것을 막고, 정식 컴파일은 MiKTeX 설정을 따른다.
- **[agy] 루트 파일:** ① 사용자가 고정한 루트 → ② `% !TEX root = ...` → ③ `\documentclass`가 있는 파일 자동 탐지(`main.tex` 우선). 툴바에 표시.
- **[agy] 단일 직렬 컴파일 큐:** 빠른/정식/AI 컴파일이 하나의 큐를 공유. 대기 슬롯 1개, 정식 요청이 오면 대기 중인 빠른 요청을 승격.
- **[agy] 빠른 단계도 선택된 엔진** 사용(xelatex 선택 시 xelatex).
- **[agy] PDF는 메모리로 읽어 `Uint8Array`로 전달** → Windows 파일 잠금 회피.
- **[agy] `mylatexformat` 프리앰블 캐시는 범위에서 제외**(나중에 실험 기능).

### 구조
- **[agy] Main에 `BufferMirror`:** renderer가 버퍼 변경을 `(path, revision, content)`로 main에 단방향 동기화. 컴파일·`read_file`·`search`는 main에서 처리. main→renderer 역방향 RPC는 `applyEdit` 하나(+ 선택적 `view_page`).
- **[agy] 보안:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`. 경로 검사는 `path.relative` + 대소문자 무시 + `realpath`. `spawn`은 `shell: false`.
- **[agy] 외부 변경:** clean 버퍼는 자동 리로드, dirty 버퍼는 배너로 선택.

### AI 편집
- **[agy]** AI 편집 앞뒤로 `pushStackElement()`. 덩어리/턴 되돌리기는 `undo()`가 아니라 decoration으로 추적한 범위를 원래 텍스트로 되돌리는 새 편집.
- **[agy]** `old_str` 매칭은 LF 정규화 후 수행, 파일의 원래 EOL 보존.
- **[agy]** 닫힌 파일 편집은 숨은 Monaco 모델을 만들어 같은 경로로 처리.
- **[agy]** `compile()`은 `edit_file`이 반환한 revision 이상이 반영된 스냅샷으로만 실행. 도구 루프 최대 라운드 제한 + 중지 버튼. `read_file` 기본 줄 수 제한, `create_file`은 기존 파일 덮어쓰기 금지.
- **API 설정은 Anthropic 공식 문서 기준 유지**(agy의 "검증되지 않음" 지적은 설치된 SDK 타입 검사로 확인): `fallbacks: "default"`는 beta 엔드포인트 + `server-side-fallback-2026-07-01` 헤더 필요, effort는 명시(Opus 5.5 기본값이 `medium`), forced `tool_choice` 사용 불가, `response.content`를 그대로 이어 붙이고 이전 턴은 수정하지 않음(커서·오류 같은 턴별 문맥은 새 사용자 메시지에만). 인증은 개발 중 `ant auth login`/환경 변수, 배포판은 설정 화면 키 + `safeStorage`.

### 편집기/뷰어
- **[agy]** Monaco는 CDN이 아니라 로컬 패키지로 로드(`loader.config({ monaco })`) + Vite 워커 설정. LaTeX는 Monarch 토크나이저로 시작.
- **[agy]** pdf.js 워커는 로컬 번들, `cmaps/`·`standard_fonts/` 로컬 제공(한글 PDF). 보이는 페이지만 렌더, 페이지별 오프스크린 렌더 후 교체, `(페이지, 페이지 내 비율)` 앵커로 스크롤 복원, 이전 문서 `destroy()`.

### 구현 순서 변경
0. (완료) 기술 검증 — 위 [실측] 항목
1. 골격: Electron(보안 옵션) + 4분할 + 파일 트리 + Monaco(Monarch LaTeX) + 저장 + 루트 파일 + BufferMirror
2. 실시간 미리보기: 미러 스냅샷 + 직렬 큐 + pdf.js(가상화·스왑·앵커) + 로그 파서/마커
3. 정식 컴파일(latexmk -norc) + SyncTeX(경로 치환) + 외부 변경 배너
4. AI 대화 + 최소 설정 화면(API 키, 모델)
5. AI 편집 + compile 도구 + 되돌리기
6. 다듬기(Ctrl+K, KaTeX, 기록 저장 등)

### 화면 구성 변경 (2026-12-11, 사용자 요청)
- AI 대화창을 화면에서 뺐습니다. §1의 4열 배치 대신: 왼쪽 = [파일 트리 | 편집창] 위, 문제 패널 아래 / 오른쪽 = PDF 미리보기(위아래 전체).
- 편집창 글자 크기는 Ctrl+휠, Ctrl+= / Ctrl+- / Ctrl+0으로 바꾸고 localStorage에 저장합니다.
- 4·5단계(AI 대화·편집)는 보류입니다.

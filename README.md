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
- [x] 1단계: 4분할 화면, 파일 트리, Monaco(LaTeX), 저장(EOL 유지), 루트 파일, BufferMirror
- [x] 2단계: 실시간 미리보기 — `%TEMP%\texide\<hash>` 미러 컴파일, 직렬 큐(빠른/정식), pdf.js 뷰어(보이는 페이지만 렌더, 깜빡임 없는 교체, 스크롤 유지), 로그 파서 → 문제 패널/편집기 마커
- [ ] 3단계: SyncTeX 양방향, 외부 파일 변경 감지
- [ ] 4단계: AI 대화
- [ ] 5단계: AI 편집
- [ ] 6단계: 다듬기

## 동작 방식 요약
- 입력을 멈추고 약 0.6초 뒤 **빠른 컴파일**(선택한 엔진 1회 실행)이 돌아갑니다. 저장하면 **정식 컴파일**(`latexmk -norc`)이 돌아갑니다.
- 저장하지 않은 버퍼는 프로젝트 폴더가 아니라 임시 미러에만 쓰입니다. 프로젝트 폴더에는 빌드 산출물이 생기지 않습니다.
- 엔진 "자동": `% !TEX program = xelatex` 주석 → `fontspec`/`xeCJK` 등이 있으면 xelatex → 그 외 pdflatex.

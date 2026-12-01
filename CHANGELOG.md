# Changelog

이 프로젝트의 사용자에게 보이는 변화를 적는다. 형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)를 따르고, 버전은 [SemVer](https://semver.org/lang/ko/)를 따른다.

- **사장님께**: 업데이트 안내 창에 그대로 나오는 쉬운 말. 전문용어 금지. 한 줄에 하나씩 `- `로 시작.
- **개발**: 개발자용 변경 내역.

## [Unreleased]

### 사장님께

- 업데이트를 설치하기 전에 데이터를 자동으로 백업해요.

### 개발

- 저장소·명령 계층(M2): SQLite 스키마와 마이그레이션(업데이트 후 첫 실행 시 자동 백업), 명령 검증·미리보기·지난 날짜/발행 달 확인·실행 취소·다시 실행(`packages/commands`), Rust 저장(`apply_mutations`, `load_state`, `backup_now`)
- 계산 엔진(`packages/engine`) 구현: 배달 달력, 청구 라인, 조정·끝전, 잔액(FIFO), 지난 날짜 잠금 비교. `TEST_CASES.md` TC01~TC36 자동 테스트

## [0.1.1] - 2026-12-01

### 사장님께

- 첫 화면에 지금 쓰는 버전이 나오고, [업데이트 확인] 버튼으로 새 버전이 있는지 바로 확인할 수 있어요.

### 개발

- 수동 업데이트 확인(`checkNow`): 확인 중·최신·연결 안 됨 상태를 항상 표시. 자동 확인은 기존대로 조용히 동작
- 로컬 미리보기용 `.claude/launch.json`은 git에서 제외

## [0.1.0] - 2026-12-01

### 사장님께

- 시원국반찬 빌링 첫 화면이 생겼어요.
- 새 버전이 나오면 앱이 알려 드리고, 버튼 한 번으로 업데이트돼요.

### 개발

- pnpm 모노레포 스캐폴딩 (apps/desktop, packages/engine·commands·receipt)
- Tauri 2 + React 빈 앱, 자동 업데이트(tauri-plugin-updater) 연결
- CI(`ci.yml`), 릴리즈(`release.yml`), 버전 동기화·CHANGELOG 추출 스크립트

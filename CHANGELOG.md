# Changelog

이 프로젝트의 사용자에게 보이는 변화를 적는다. 형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)를 따르고, 버전은 [SemVer](https://semver.org/lang/ko/)를 따른다.

- **사장님께**: 업데이트 안내 창에 그대로 나오는 쉬운 말. 전문용어 금지. 한 줄에 하나씩 `- `로 시작.
- **개발**: 개발자용 변경 내역.

## [Unreleased]

### 사장님께

### 개발

## [0.1.0] - 2026-12-01

### 사장님께

- 시원국반찬 빌링 첫 화면이 생겼어요.
- 새 버전이 나오면 앱이 알려 드리고, 버튼 한 번으로 업데이트돼요.

### 개발

- pnpm 모노레포 스캐폴딩 (apps/desktop, packages/engine·commands·receipt)
- Tauri 2 + React 빈 앱, 자동 업데이트(tauri-plugin-updater) 연결
- CI(`ci.yml`), 릴리즈(`release.yml`), 버전 동기화·CHANGELOG 추출 스크립트

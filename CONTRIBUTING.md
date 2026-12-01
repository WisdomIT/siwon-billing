# CONTRIBUTING — 기여·브랜치·릴리즈 규칙

사람과 코딩 에이전트 모두 이 규칙을 따른다. 릴리즈 빌드와 자동 업데이트의 세부 구현은 [docs/RELEASE_UPDATE.md](docs/RELEASE_UPDATE.md)에 있다.

## 1. 브랜치 전략

```
feature/*  ─┐
fix/*      ─┼─▶ dev ──(릴리즈 PR)──▶ main ──▶ 자동 빌드 → GitHub Release(초안) → 게시 → 사용자 자동 업데이트
docs/*     ─┘                         ▲
hotfix/* ─────────────────────────────┘ (긴급 시, 이후 main → dev 역병합)
```

| 브랜치 | 용도 | 규칙 |
|---|---|---|
| `main` | **배포된 상태**. main에 들어간 커밋 = 릴리즈 | 직접 push 금지. `dev` 또는 `hotfix/*`에서 오는 PR만 |
| `dev` | 개발 통합 브랜치. 다음 릴리즈 후보 | 직접 push 금지. PR + CI 통과 필수 |
| `feature/<주제>` | 기능 개발 | `dev`에서 분기, `dev`로 PR |
| `fix/<주제>` | 버그 수정(일반) | `dev`에서 분기, `dev`로 PR |
| `docs/<주제>` | 문서만 변경 | `dev`에서 분기 |
| `hotfix/<주제>` | 배포된 버전의 긴급 수정 | `main`에서 분기, `main`으로 PR, 머지 후 **main → dev 역병합 필수** |

브랜치 이름은 영어 소문자·하이픈: `feature/day-override-grid`, `fix/rounding-negative`.

## 2. 일반 작업 흐름

```bash
git switch dev && git pull
git switch -c feature/store-day-move
# 작업 + 테스트
git commit -m "feat(engine): 가게 일정 대체 배달 처리"
git push -u origin feature/store-day-move
# GitHub에서 dev로 PR
```

- PR은 작게. 하나의 PR = 하나의 목적.
- `dev`로의 머지는 **Squash merge**(기능 단위로 커밋 하나).
- PR 설명에 무엇을/왜, 테스트 방법, 관련 문서(TEST_CASES ID 등)를 적는다.

## 3. 커밋 메시지

[Conventional Commits](https://www.conventionalcommits.org/) 형식. 설명은 한국어로 써도 된다.

```
<type>(<scope>): <설명>

[본문: 왜 바꿨는지]
```

| type | 의미 |
|---|---|
| `feat` | 기능 추가 |
| `fix` | 버그 수정 |
| `docs` | 문서 |
| `test` | 테스트만 |
| `refactor` | 동작 변화 없는 구조 변경 |
| `perf` | 성능 |
| `build` / `ci` | 빌드·CI 설정 |
| `chore` | 기타 |

scope 예: `engine`, `commands`, `receipt`, `ui`, `db`, `assistant`, `updater`, `backup`.
DB 스키마를 바꾸면 본문에 `MIGRATION: 0003_xxx` 표기.

## 4. 릴리즈 절차 (dev → main)

1. `dev`가 안정적인지 확인(CI 통과, 수동 점검 체크리스트 통과).
2. `dev`에서 버전 올리기:
   ```bash
   pnpm release:version 1.3.0   # package.json, tauri.conf.json, Cargo.toml 동기화 + CHANGELOG 머리 추가
   ```
3. `CHANGELOG.md`의 해당 버전에 **"사장님께"** 섹션을 쉬운 말로 작성(업데이트 안내 창에 그대로 표시됨).
4. `chore(release): v1.3.0` 커밋 → `dev`에 push.
5. **`dev` → `main` PR** 생성. 제목: `release: v1.3.0`. 머지 방식은 **Merge commit**(squash 금지: dev와 main 이력을 맞추기 위함).
6. main에 머지되면 `release.yml`이 자동으로:
   - 버전 태그 `v1.3.0`이 없으면 빌드(Windows/macOS) → 서명된 업데이트 파일 + `latest.json` 생성 → **초안(draft) Release** 생성
7. 초안 Release의 설치 파일로 **실제 PC에서 점검**(설치/업데이트/마이그레이션/백업).
8. 문제 없으면 Release를 **게시(Publish)**. 이 순간부터 부모님 PC 앱이 업데이트를 감지한다.
9. 문제가 있으면 초안을 삭제하고 `dev`에서 고친 뒤 패치 버전으로 다시 진행.

> 초안 상태에서는 `releases/latest`에 잡히지 않으므로 사용자에게 배포되지 않는다. **게시가 곧 배포 승인**이다.

## 5. 핫픽스

```bash
git switch main && git pull
git switch -c hotfix/receipt-crash
# 수정 + 테스트, 패치 버전 올리기 (예: 1.3.1), CHANGELOG
# main으로 PR → 머지 → 자동 빌드 → 점검 → 게시
git switch dev && git pull && git merge origin/main   # 역병합 (PR로 해도 됨)
```

## 6. 버전 규칙 (SemVer)

| 올리는 자리 | 언제 |
|---|---|
| MAJOR (`2.0.0`) | 백업 호환이 깨지는 등 큰 변화 (가능한 피한다) |
| MINOR (`1.3.0`) | 기능 추가, DB 마이그레이션 포함 변경 |
| PATCH (`1.3.1`) | 버그 수정, 문구 수정 |

- 버전의 단일 출처는 `apps/desktop/src-tauri/tauri.conf.json`의 `version`. 나머지는 스크립트로 맞춘다. CI가 불일치를 검사한다.
- 계산 결과가 바뀌는 엔진 변경은 최소 MINOR로 올리고 CHANGELOG에 명시한다(발행된 청구서는 스냅샷이라 영향 없음).

## 7. PR 체크리스트

PR 템플릿(`.github/pull_request_template.md`)에 아래를 넣는다.

- [ ] CI 통과 (lint, typecheck, test, cargo clippy)
- [ ] 엔진/명령 변경 시 테스트 추가·갱신, `TEST_CASES.md` 반영
- [ ] DB 스키마 변경 시 마이그레이션 파일 추가, 기존 백업 복원 테스트
- [ ] 금액은 정수, 날짜는 `YYYY-MM-DD` 문자열 (AGENTS.md 절대 규칙)
- [ ] 데이터 변경은 명령 계층 경유
- [ ] 영수증에 내부 메모 노출 없음
- [ ] UI 문구에 전문용어 없음
- [ ] 결정 사항은 `docs/HISTORY.md`에 기록
- [ ] 사용자에게 보이는 변화는 `CHANGELOG.md`(Unreleased)에 기록

## 8. CI 구성

| 워크플로 | 트리거 | 내용 |
|---|---|---|
| `ci.yml` | `dev`·`main` 대상 PR, `dev` push | pnpm install → lint → typecheck → vitest → cargo fmt/clippy/test → 버전 일치 검사 |
| `ci.yml` (main 대상 PR 추가 잡) | `main` 대상 PR | Windows에서 `tauri build` 리허설(서명 없이) |
| `release.yml` | `main` push | 태그 없으면 빌드·서명·초안 Release (RELEASE_UPDATE.md) |

## 9. 저장소 설정 (최초 1회)

- 브랜치 보호: `main`, `dev` — PR 필수, CI 필수, force push 금지.
- `main`: "Require linear history" 끄기(merge commit 사용).
- Secrets: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (RELEASE_UPDATE.md §2).
- 기본 브랜치: `dev` (PR 기본 대상이 dev가 되도록).

## 10. 하지 말 것

- `main`에 직접 커밋, 태그 수동 생성(자동화와 충돌)
- 이미 게시된 Release의 파일 교체 (새 패치 버전으로)
- 업데이트 서명 키를 저장소나 로컬 평문 파일에 커밋
- 실제 고객 데이터(`*.db`, 백업 파일)를 커밋 — `.gitignore`에 `*.db`, `backups/` 포함

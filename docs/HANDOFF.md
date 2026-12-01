# HANDOFF — 이관 문서

작성일: 2026-12-01
상태: **M0 진행 중** — v0.1.0 게시 완료(Windows·macOS 실행 확인), v0.1.1로 앱 내 자동 업데이트 확인 중

## 1. 이 프로젝트를 한 문단으로

부모님 반찬가게는 가정·회사 고객에게 정해진 요일(예: 월/수/금, 화/목)마다 반찬을 배달하고 월말에 한꺼번에 받는다. 휴일·가게 휴업·고객 요청 때문에 실제 배달일이 규칙과 자주 달라지고, 월 중간에 요일 패턴·인분·단가가 바뀌기도 하며, 계산이 끝난 뒤 추가금·할인이 붙기도 한다. 아버지가 이걸 손으로 계산하고 수금하면서 스트레스를 많이 받는다. 이 앱은 **바뀐 것만 입력하면** 정확한 금액과 고객이 납득할 수 있는 영수증이 나오게 하는 것이 목표다.

## 2. 이전 시도가 실패한 이유 (가장 중요)

예전에 한 번 구현을 시도했다가 포기했다. 막힌 지점은 **월 중간의 패턴·가격 변경**이었다.

> 예: 월/수/금으로 받던 집이 수요일 당일 "화/목으로 바꿔 주세요"라고 하면, 수요일은 넣나? 이번 주부터 적용하나? 가격이 중간에 바뀌면?

이 문제를 "주 단위/월 단위로 몇 회인지" 계산하려 했기 때문에 경우의 수가 폭발했다. 이번 설계의 해법은 다음과 같다.

- 규칙은 **시작일(effective_from)이 붙은 버전**으로 쌓는다.
- 달력은 **날짜 하나하나**에 대해 "그날 유효한 버전"을 찾아 독립적으로 판단한다.
- 그러면 "변경이 걸친 주"는 특별한 경우가 아니라 날짜별 결과가 이어 붙은 것일 뿐이다.
- 사람이 결정할 것은 **"언제부터 적용하나(시작일)"** 하나로 줄어들고, 앱은 그 주의 전/후 미리보기를 보여준다.

자세한 내용은 `BILLING_LOGIC.md` §3, §4.

## 3. 확정된 요구사항

| # | 요구사항 | 근거 문서 |
|---|---|---|
| R1 | 고객별 요일 패턴으로 정기 배달 | DOMAIN, BILLING_LOGIC |
| R2 | 휴일·가게 휴업 시 취소 또는 다른 날로 대체 | BILLING_LOGIC §5 |
| R3 | 고객 요청으로 특정일 제외 / 추가 | BILLING_LOGIC §6 |
| R4 | 금액 = Σ(그날 수량 × 그날 단가). 가정은 1회, 회사는 인분 | BILLING_LOGIC §2 |
| R5 | 기본 단가 + 고객별 단가, 둘 다 기간별 변경 가능 | BILLING_LOGIC §4 |
| R6 | 회사 고객은 요일별 기본 인분이 있고 날마다 바뀔 수 있음 | BILLING_LOGIC §3, §6 |
| R7 | 계산 후 추가금·할인(정액·정률) 반영 | BILLING_LOGIC §8 |
| R8 | 모든 값은 유동적으로 바꿀 수 있어야 함 | PRINCIPLES |
| R9 | 영수증이 고객 눈에 문제없어야 함(검산 가능) | RECEIPT |
| R10 | 입력이 가장 간편해야 함(바뀐 것만 입력) | UX |
| R11 | 까다로운 변경은 AI 도우미가 도움 | ASSISTANT |
| R12 | 서버 없는 로컬 앱, 외부 통신은 도우미만 | STORAGE_BACKUP |
| R13 | 쉬운 백업·복원 | STORAGE_BACKUP |
| R14 | 수금(입금) 관리, 미수금 이월 | BILLING_LOGIC §10 |
| R15 | Git 관리: `dev`에서 작업 → `main` 머지로 릴리즈 | CONTRIBUTING |
| R16 | Git 릴리즈 시 앱 자동 업데이트 | RELEASE_UPDATE |

## 4. 현재 상태

- [x] 요구사항 정리
- [x] 계산 모델 설계 (버전 + 날짜별 해석 + 예외 우선순위)
- [x] 수량(인분) 모델 통합
- [x] 영수증 표현 원칙
- [x] 문서화 (이 문서 세트)
- [x] Git 브랜치·릴리즈·자동 업데이트 방식
- [x] 저장소 생성(공개, 기본 브랜치 `dev`), 프로젝트 이름 확정(시원국반찬 빌링 / siwon-billing)
- [x] M0 모노레포 스캐폴딩: `apps/desktop`(Tauri 2 + React 19 + Vite), `packages/engine`·`commands`·`receipt`(빈 패키지)
- [x] M0 자동 업데이트 연결: `tauri-plugin-updater`·`tauri-plugin-process`, 시작 30초 후·6시간마다 확인, 안내 창(`apps/desktop/src/updater/`)
- [x] M0 `ci.yml`, `release.yml`, 버전 동기화(`pnpm release:version`)·검사(`pnpm check:versions`)·CHANGELOG 추출 스크립트, PR 템플릿, CHANGELOG
- [x] M0 업데이터 서명 키 생성(`~/.tauri/siwon-billing.key`), Secrets 등록, 공개키 반영
- [x] M0 `main`/`dev` 브랜치 보호: PR 필수(승인 0명), CI 필수, force push·삭제 금지. 관리자는 우회 가능(릴리즈 버전 커밋을 `dev`에 push하기 위함)
- [x] M0 v0.1.0 빌드·서명·초안 Release 생성 (Windows MSI·NSIS, macOS universal dmg, `latest.json` 서명 포함)
- [x] M0 v0.1.0 실제 PC 설치 점검(Windows·macOS) → 게시 (2026-12-01)
- [ ] M0 v0.1.1 릴리즈로 앱 내 자동 업데이트 실제 동작 확인 ← **다음**
- [ ] M1 계산 엔진

## 5. 다음 할 일 (순서대로)

1. **서명 키(사람이 직접)**: `pnpm --filter desktop tauri signer generate -w ~/.tauri/siwon-billing.key` → `gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/siwon-billing.key`, 비밀번호는 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` → 공개키(`~/.tauri/siwon-billing.key.pub` 내용)를 `apps/desktop/src-tauri/tauri.conf.json`의 `plugins.updater.pubkey`에 반영. **완료(2026-12-01).** 개인키·비밀번호는 두 곳 이상에 보관할 것.
2. ~~브랜치 보호~~ 완료. 필수 체크: `lint · typecheck · test`, `cargo fmt · clippy · test` (+ `main`은 Windows 빌드 리허설). 잡 이름을 바꾸면 보호 규칙도 같이 바꿀 것.
3. ~~`pnpm release:version 0.1.0` → `dev → main` PR~~ 완료. 초안 Release `v0.1.0` 설치 파일로 실제 PC 점검 → **게시(Publish)**. Windows는 NSIS(`*-setup.exe`)로 설치 권장(사용자 계정 설치라 업데이트 때 관리자 확인 창 없음).
4. 0.1.1 릴리즈 → 설치된 0.1.0에서 업데이트 안내·설치·재시작 확인. **이것이 M0 완료 조건.**
5. **M1**: `packages/engine` 타입 정의 → `TEST_CASES.md`를 vitest로(먼저 실패 상태) → `resolveVersion` → `buildCalendar` → `buildChargeLines` → `buildInvoiceDraft`.
6. 남은 업데이터 작업(M2 이후): 설치 전 DB 백업(`useAutoUpdate`의 `beforeInstall`에 `backup_now` 연결), "다음에 켤 때" 자동 설치, 마감·발행 중 미루기(`isBusy`), 설정 > 정보 화면.

알려진 문제:

- 2026-12-01 Windows CI에서 `nsis_tauri_utils.zip` 해시 불일치로 2회 연속 실패 후 3회째 통과. 러너에서 PowerShell·curl로 받은 파일은 기대 해시와 일치했음(원인 미확정, 일시적 전달 오류로 추정). 재발하면 먼저 재실행. 해시 검사는 끄지 말 것.
- GitHub Actions의 Node 20 지원 종료 경고: `actions/checkout`·`setup-node`·`pnpm/action-setup`을 최신 메이저로 올려야 함(아직 경고만).

로컬 개발: Rust는 Homebrew `rustup`으로 설치됨. 셸 PATH에 `/opt/homebrew/opt/rustup/bin` 추가 필요. 실행은 `pnpm dev`.

## 6. 미결 사항 (Open Questions)

구현은 **기본값**으로 하고, 설정으로 바꿀 수 있게 둔다. 확정되면 HISTORY에 기록.

| # | 질문 | 기본값 |
|---|---|---|
| Q1 | 부모님 PC 운영체제? (윈도우/맥) | 윈도우 우선 빌드, 맥도 지원 |
| Q2 | 대체일에 이미 그 고객의 배달이 있으면? (합산/무시) | **수량 합산 + 검토 표시** |
| Q3 | 끝전 정리 단위와 방식 | 정리 안 함(0). 설정: 10/100/1000원 내림 |
| Q4 | 당일 변경 마감 시각 | 09:00 |
| Q5 | 주말 배달 여부 | 패턴에 토/일 허용(막지 않음) |
| Q6 | 부가세 표시 필요 여부 (회사 거래명세서) | 표시 안 함. 세무사 확인 필요 |
| Q7 | 영수증 전달 방식 (인쇄/카톡 이미지/문자) | PDF + PNG 둘 다 생성 |
| Q8 | 고정 월정액 고객이 있는가 | 없음으로 가정. 있으면 조정 항목으로 처리 가능 |
| Q9 | 정률 할인의 적용 기준 | 배달 소계에만 적용 (추가금 제외) |
| Q10 | 입금 방식 기록 범위 (현금/계좌/카드) | 자유 선택 목록 |
| Q11 | 공휴일 데이터 갱신 방식 | 연도별 JSON 동봉 + 수동 편집 화면 |
| Q12 | 도우미 LLM 제공자와 API 키 관리 주체 | Anthropic API, 키는 OS 키체인 저장 |
| Q13 | ~~소스 저장소 공개 여부~~ **확정(D27)**: 공개 저장소 하나로 운영 | — |
| Q14 | OS 코드 서명(Windows 인증서, Apple 공증) 도입 여부 | 도입 안 함. 최초 설치는 직접 |

## 7. 주의할 함정

- "수요일에 바꿔 달라는 전화"는 **시작일 선택 UI + 당일 마감 시각**으로 해결한다. 특수 로직을 만들지 말 것.
- 단가가 월 중간에 바뀌면 영수증 줄이 자동으로 나뉜다. 이것은 버그가 아니라 의도다.
- "이번 달만 깎아 주기"는 가격 버전이 아니라 **조정 항목**이다. 반대로 "앞으로 계속"은 가격 버전이다.
- 0인분 = 미배달. 0원 배달(무료 제공)과 구분한다(0원은 단가 예외로 표현).
- 지난 날짜에 영향을 주는 변경은 잠금 규칙에 걸린다(`BILLING_LOGIC.md` §9).

# 시원국반찬 빌링 (siwon-billing)

부모님이 운영하는 반찬가게의 **월 회원(가정·회사) 배달 정산·영수증·수금**을 돕는 로컬 데스크톱 앱.

매달 말 아버지가 손으로 하던 일을 대신한다.

1. 고객별로 이번 달에 며칠, 몇 인분이 들어갔는지 센다
2. 단가를 곱해 금액을 내고, 추가금·할인을 반영한다
3. 고객이 봐도 이상하지 않은 영수증(가정) 또는 거래명세서(회사)를 만든다
4. 누가 냈고 누가 안 냈는지(미수금) 관리한다

## 한 줄 요약

> 규칙(패턴·인분·단가)은 **시작일이 붙은 버전**으로 쌓고, 달력은 **날짜마다 독립적으로** 계산하며, 사람은 **바뀐 것만** 입력하고, 영수증은 **보이는 줄만으로 검산 가능**해야 한다.

## 제약 조건

| 항목 | 결정 |
|---|---|
| 실행 형태 | 서버 없는 로컬 앱 (Tauri + React + TypeScript + SQLite) |
| 외부 통신 | 앱 내 AI 도우미의 LLM API 호출만 허용 |
| 데이터 | SQLite 파일 1개. 자동 백업, 원클릭 백업/복원 |
| 배포 | Git `dev` → `main` 머지 시 자동 빌드, GitHub Release 게시 시 앱 자동 업데이트 |
| 사용자 | 50~60대 가게 사장님. 컴퓨터에 익숙하지 않다고 가정 |
| 금액 | 원 단위 정수만 사용 (부동소수 금지) |

## 문서 지도

| 문서 | 내용 | 언제 읽나 |
|---|---|---|
| [AGENTS.md](AGENTS.md) | 코딩 에이전트 작업 규칙 | **작업 시작 전 반드시** |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 브랜치(feature → dev → main), 커밋, 릴리즈 절차 | 커밋·PR·릴리즈 전 |
| [docs/RELEASE_UPDATE.md](docs/RELEASE_UPDATE.md) | 자동 빌드, GitHub Release, 앱 자동 업데이트 | 릴리즈·업데이터 작업 시 |
| [docs/HANDOFF.md](docs/HANDOFF.md) | 현재 상태, 다음 할 일, 미결 사항 | 작업 시작 전 |
| [docs/PRINCIPLES.md](docs/PRINCIPLES.md) | 설계 원칙 (판단이 애매할 때 기준) | 설계 결정 시 |
| [docs/DOMAIN.md](docs/DOMAIN.md) | 용어집과 도메인 개념 | 처음 한 번 |
| [docs/BILLING_LOGIC.md](docs/BILLING_LOGIC.md) | 계산 엔진 로직 전체 (의사코드 포함) | 엔진 구현 시 |
| [docs/DATA_MODEL.md](docs/DATA_MODEL.md) | SQLite 스키마 | DB 작업 시 |
| [docs/COMMANDS.md](docs/COMMANDS.md) | 모든 변경을 담는 명령 계층, 실행 취소 | 기능 구현 시 |
| [docs/RECEIPT.md](docs/RECEIPT.md) | 영수증·거래명세서 표현 규칙 | 출력물 구현 시 |
| [docs/UX.md](docs/UX.md) | 입력 화면 설계 | UI 구현 시 |
| [docs/ASSISTANT.md](docs/ASSISTANT.md) | 앱 내 AI 도우미 설계 | 도우미 구현 시 |
| [docs/STORAGE_BACKUP.md](docs/STORAGE_BACKUP.md) | 로컬 저장, 백업·복원, 마이그레이션 | 저장소 작업 시 |
| [docs/TEST_CASES.md](docs/TEST_CASES.md) | 기대값이 정해진 시나리오 | 엔진 테스트 작성 시 |
| [docs/ROADMAP.md](docs/ROADMAP.md) | 마일스톤 | 계획 시 |
| [docs/HISTORY.md](docs/HISTORY.md) | 배경, 이전 실패 원인, 결정 기록 | 맥락이 필요할 때 |

## 용어 주의

- **도우미(Assistant)**: 앱 안에서 사장님을 돕는 AI 기능
- **에이전트(Agent)**: 이 저장소에서 코드를 작성하는 코딩 AI

두 단어를 섞어 쓰지 않는다.

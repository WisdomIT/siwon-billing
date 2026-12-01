## 무엇을 / 왜

<!-- 변경 내용과 이유. 관련 문서·TEST_CASES ID -->

## 테스트 방법

## 체크리스트

- [ ] CI 통과 (lint, typecheck, test, cargo clippy)
- [ ] 엔진/명령 변경 시 테스트 추가·갱신, `docs/TEST_CASES.md` 반영
- [ ] DB 스키마 변경 시 마이그레이션 파일 추가, 기존 백업 복원 테스트
- [ ] 금액은 정수, 날짜는 `YYYY-MM-DD` 문자열 (AGENTS.md 절대 규칙)
- [ ] 데이터 변경은 명령 계층 경유
- [ ] 영수증에 내부 메모 노출 없음
- [ ] UI 문구에 전문용어 없음
- [ ] 결정 사항은 `docs/HISTORY.md`에 기록
- [ ] 사용자에게 보이는 변화는 `CHANGELOG.md`(Unreleased)에 기록

# RELEASE_UPDATE — 릴리즈 빌드와 자동 업데이트

목표: **main에 머지 → 자동 빌드 → 점검 후 게시 → 부모님 PC 앱이 알아서 업데이트.** 부모님은 버튼 한 번 누르는 것 외에 아무것도 하지 않는다.

## 1. 구조

```
main push
  └─ release.yml
       ├─ version 읽기 (tauri.conf.json)
       ├─ 태그 v<version> 이미 있으면 종료
       └─ 빌드 매트릭스 (windows / macos)
            └─ tauri-action
                 ├─ 설치 파일 (.msi/.exe, .dmg)
                 ├─ 업데이트 파일 + .sig (서명)
                 ├─ latest.json (버전, 노트, 플랫폼별 URL·서명)
                 └─ 초안 Release 생성 + 태그
사람이 점검 → Release 게시
  └─ https://github.com/<owner>/<repo>/releases/latest/download/latest.json 갱신
앱 (tauri-plugin-updater)
  └─ 시작 시 + 6시간마다 latest.json 확인 → 새 버전이면 안내 → 백업 → 설치 → 재시작 → 마이그레이션
```

Tauri 2의 공식 업데이터(`tauri-plugin-updater`)와 `tauri-apps/tauri-action`을 사용한다. 별도 업데이트 서버는 필요 없다(GitHub Releases가 그 역할).

## 2. 서명 키 (최초 1회)

업데이트 파일은 Tauri 서명 키로 서명하고, 앱은 내장된 공개키로 검증한다. 키를 잃어버리면 **기존 설치본이 더 이상 업데이트를 받을 수 없다.**

```bash
pnpm tauri signer generate -w ~/.tauri/siwon-billing.key
```

- 개인키 → GitHub Secrets `TAURI_SIGNING_PRIVATE_KEY`, 비밀번호 → `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
- 공개키 → `tauri.conf.json`의 `plugins.updater.pubkey`
- 개인키는 비밀번호 관리자 등 **두 곳 이상에 안전하게 보관**. 저장소에 절대 커밋 금지.

## 3. 설정

`apps/desktop/src-tauri/tauri.conf.json` (요지)

```json
{
  "version": "1.0.0",
  "bundle": {
    "createUpdaterArtifacts": true,
    "targets": ["msi", "nsis", "dmg", "app"]
  },
  "plugins": {
    "updater": {
      "pubkey": "<공개키 내용>",
      "endpoints": [
        "https://github.com/<owner>/<release-repo>/releases/latest/download/latest.json"
      ],
      "windows": { "installMode": "passive" }
    }
  }
}
```

권한(`src-tauri/capabilities/default.json`)에 `updater:default`, `process:allow-restart` 추가.
Rust: `tauri-plugin-updater`, `tauri-plugin-process` 등록.

### 비공개 저장소라면

`releases/latest/download/...`는 **공개 접근**이 가능해야 앱이 받을 수 있다. 소스를 비공개로 둘 거면:

- 소스 저장소(비공개)와 **배포 전용 공개 저장소**(예: `siwon-billing-releases`, 파일만 올라감)를 분리하고
- tauri-action의 `owner`/`repo` 입력으로 배포 저장소에 Release를 만든다(이때 그 저장소에 쓰기 권한이 있는 토큰을 Secret으로 사용).

어느 쪽으로 할지는 HANDOFF의 Open Question Q13.

## 4. release.yml (초안)

```yaml
name: release
on:
  push:
    branches: [main]

jobs:
  check:
    runs-on: ubuntu-latest
    outputs:
      version: ${{ steps.v.outputs.version }}
      exists: ${{ steps.t.outputs.exists }}
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - id: v
        run: echo "version=$(jq -r .version apps/desktop/src-tauri/tauri.conf.json)" >> "$GITHUB_OUTPUT"
      - id: t
        run: |
          if git rev-parse "v${{ steps.v.outputs.version }}" >/dev/null 2>&1; then
            echo "exists=true" >> "$GITHUB_OUTPUT"; else echo "exists=false" >> "$GITHUB_OUTPUT"; fi

  build:
    needs: check
    if: needs.check.outputs.exists == 'false'
    permissions: { contents: write }
    strategy:
      fail-fast: false
      matrix:
        include:
          - platform: windows-latest
            args: ''
          - platform: macos-latest
            args: '--target universal-apple-darwin'
    runs-on: ${{ matrix.platform }}
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }
      - uses: dtolnay/rust-toolchain@stable
        with:
          targets: ${{ matrix.platform == 'macos-latest' && 'aarch64-apple-darwin,x86_64-apple-darwin' || '' }}
      - uses: swatinem/rust-cache@v2
        with: { workspaces: 'apps/desktop/src-tauri -> target' }
      - run: pnpm install --frozen-lockfile
      - run: pnpm test            # 엔진 테스트 최종 확인
      - id: notes
        shell: bash
        run: node scripts/extract-changelog.mjs "${{ needs.check.outputs.version }}" > notes.md
      - uses: tauri-apps/tauri-action@v0
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}
          TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY_PASSWORD }}
        with:
          projectPath: apps/desktop
          tagName: v__VERSION__
          releaseName: '시원국반찬 빌링 v__VERSION__'
          releaseBodyPath: notes.md
          releaseDraft: true
          prerelease: false
          args: ${{ matrix.args }}
```

- 태그는 tauri-action이 Release와 함께 만든다. **사람이 태그를 직접 만들지 않는다.**
- `GITHUB_TOKEN`으로 만든 태그는 다른 워크플로를 트리거하지 않으므로, 빌드를 태그 트리거가 아니라 main push 트리거 + 태그 존재 검사로 설계했다.
- `latest.json`의 `notes`에는 CHANGELOG의 "사장님께" 섹션만 넣는다(`extract-changelog.mjs`가 분리). 액션 버전·입력 이름은 구현 시점의 tauri-action 문서로 확인할 것.

## 5. 앱 내 업데이트 흐름

```ts
import { check } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';

async function checkForUpdate({ silent }: { silent: boolean }) {
  const update = await check().catch(() => null);   // 오프라인이면 조용히 무시
  if (!update) return;
  if (isBusy()) return deferUntilIdle();             // 마감·발행·복원 중이면 미룸
  const ok = await showUpdateDialog(update.version, update.body); // "사장님께" 문구
  if (!ok) return;
  await invoke('backup_now', { reason: `pre-update-v${update.version}` });
  await update.downloadAndInstall(onProgress);
  await relaunch();
}
```

규칙:

- 확인 시점: 앱 시작 30초 후, 이후 6시간마다. 네트워크 실패는 사용자에게 알리지 않는다.
- **작업 중에는 끼어들지 않는다.** 마감·발행·복원·미리보기 중이면 끝난 뒤 안내.
- 안내 창:
  ```
  새 버전(1.3.0)이 나왔어요.
  · 회사 거래명세서에 담당자 이름이 나옵니다
  · 25일 같은 공휴일을 미리 알려 드려요
  [지금 업데이트 (1분)]   [다음에 켤 때]
  ```
  "다음에 켤 때"를 고르면 다음 실행 직후 자동 설치(설정으로 끌 수 있음).
- 설치 전에 **반드시 DB 백업.** 설치 후 첫 실행에서 마이그레이션 전에 한 번 더 백업(STORAGE_BACKUP.md).
- 설정 > 정보: 현재 버전, [업데이트 확인] 버튼, 최근 업데이트 내역.

## 6. 문제 발생 시 (롤백)

- 업데이트 파일은 서명 검증에 실패하면 설치되지 않는다.
- 새 버전에 버그가 있으면: **고친 패치 버전을 다시 배포**하는 것이 원칙(앞으로만 간다).
- 데이터가 문제면: 업데이트 직전 백업(`pre-update-vX`)으로 복원 + 이전 버전 설치 파일(GitHub Releases에 남아 있음)로 재설치. 이 절차를 사장님용 1장짜리 안내로 만들어 둔다.
- 마이그레이션 실패 시 앱은 자동 롤백 후 "업데이트 중 문제가 생겼어요. 데이터는 안전합니다. 아드님께 연락해 주세요" 안내 + 로그 파일 위치 표시.

## 7. 코드 서명 (운영체제)

Tauri 업데이트 서명과 별개로 OS 서명이 없으면:

- **Windows**: 최초 설치 시 SmartScreen "알 수 없는 게시자" 경고가 뜬다(한 번 "실행" 누르면 됨). 자동 업데이트는 동작한다.
- **macOS**: 공증되지 않은 앱은 최초 실행 시 차단된다(시스템 설정에서 허용 필요). 공증하려면 Apple Developer 계정이 필요하다.

부모님 PC가 하나라면 최초 설치는 직접 해 드리고 OS 서명은 나중에 고민해도 된다(Open Question Q14).

## 8. 점검 체크리스트 (게시 전)

- [ ] 깨끗한 PC(또는 VM)에 새로 설치 → 실행
- [ ] 이전 버전 설치 + 실제와 비슷한 테스트 DB → 앱 내 업데이트 → 마이그레이션 성공
- [ ] 업데이트 전 백업 파일 생성 확인, 그 백업으로 복원 확인
- [ ] 이번 달 청구서 미리보기 금액이 업데이트 전과 같음(엔진 변경이 의도된 경우 제외)
- [ ] 발행된 지난 청구서 재출력이 이전과 동일
- [ ] 업데이트 안내 창 문구 확인

// 사용법: pnpm release:version 1.3.0
// 1) 모든 버전 파일 동기화  2) CHANGELOG의 Unreleased 내용을 새 버전 머리 아래로 옮김
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readVersions, TAURI_CONF, writeVersion } from './version-files.mjs';

const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error('사용법: pnpm release:version <MAJOR.MINOR.PATCH>');
  process.exit(1);
}

const current = readVersions()[TAURI_CONF];
const cmp = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};
const CHANGELOG = 'CHANGELOG.md';
const changelog = readFileSync(CHANGELOG, 'utf8');
const alreadyReleased = changelog.includes(`## [${version}]`);
// 첫 릴리즈(0.1.0)처럼 같은 버전이라도 CHANGELOG에 아직 없으면 허용
if (cmp(version, current) < 0 || (cmp(version, current) === 0 && alreadyReleased)) {
  console.error(`새 버전(${version})은 현재 버전(${current})보다 커야 합니다.`);
  process.exit(1);
}

writeVersion(version);

// Cargo.lock 의 패키지 버전도 갱신 (cargo가 없으면 건너뜀)
try {
  execFileSync('cargo', ['update', '-p', 'siwon-billing', '--offline'], {
    cwd: 'apps/desktop/src-tauri',
    stdio: 'ignore',
  });
} catch {
  console.warn('cargo update 실패: Cargo.lock 은 다음 cargo 빌드 때 갱신됩니다.');
}

const marker = '## [Unreleased]';
const idx = changelog.indexOf(marker);
if (idx === -1) {
  console.error(`${CHANGELOG}에 "${marker}" 머리가 없습니다.`);
  process.exit(1);
}
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date());
const template = `${marker}\n\n### 사장님께\n\n### 개발\n\n## [${version}] - ${today}`;
const afterMarker = changelog.slice(idx + marker.length);
writeFileSync(CHANGELOG, changelog.slice(0, idx) + template + afterMarker);

// JSON.stringify 결과를 저장소 포맷(prettier)에 맞춘다
execFileSync(
  'pnpm',
  ['exec', 'prettier', '--write', TAURI_CONF, 'package.json', 'apps/desktop/package.json'],
  {
    stdio: 'ignore',
  },
);

console.log(`버전 ${current} → ${version}. CHANGELOG의 "사장님께" 문구를 확인하세요.`);

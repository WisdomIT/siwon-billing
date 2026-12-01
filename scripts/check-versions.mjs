// CI: 모든 파일의 버전이 tauri.conf.json과 같은지 검사
import { readVersions, TAURI_CONF } from './version-files.mjs';

const versions = readVersions();
const expected = versions[TAURI_CONF];
const mismatched = Object.entries(versions).filter(([, v]) => v !== expected);

if (mismatched.length > 0) {
  console.error(`버전 불일치 (기준 ${TAURI_CONF} = ${expected}):`);
  for (const [file, v] of mismatched) console.error(`  ${file}: ${v}`);
  console.error('pnpm release:version <버전> 으로 맞추세요.');
  process.exit(1);
}
console.log(`버전 일치: ${expected}`);

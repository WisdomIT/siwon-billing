// 사용법: node scripts/extract-changelog.mjs 1.3.0
// CHANGELOG에서 해당 버전의 "사장님께" 섹션만 출력 (업데이트 안내 창·Release 노트용)
import { readFileSync } from 'node:fs';

const version = process.argv[2];
if (!version) {
  console.error('사용법: node scripts/extract-changelog.mjs <버전>');
  process.exit(1);
}

const lines = readFileSync('CHANGELOG.md', 'utf8').split('\n');
const start = lines.findIndex((l) => l.startsWith(`## [${version}]`));
if (start === -1) {
  console.error(`CHANGELOG.md에 ${version} 항목이 없습니다.`);
  process.exit(1);
}
let end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
if (end === -1) end = lines.length;
const section = lines.slice(start + 1, end);

const owner = section.findIndex((l) => l.trim() === '### 사장님께');
let out = [];
if (owner !== -1) {
  let ownerEnd = section.findIndex((l, i) => i > owner && l.startsWith('### '));
  if (ownerEnd === -1) ownerEnd = section.length;
  out = section.slice(owner + 1, ownerEnd);
}
const text = out.join('\n').trim();
console.log(text || '작은 개선과 오류 수정이 들어 있어요.');

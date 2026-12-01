// 버전이 기록되는 파일 목록. 단일 출처는 tauri.conf.json (CONTRIBUTING.md §6)
import { readFileSync, writeFileSync } from 'node:fs';

export const TAURI_CONF = 'apps/desktop/src-tauri/tauri.conf.json';
export const CARGO_TOML = 'apps/desktop/src-tauri/Cargo.toml';
export const PACKAGE_JSONS = ['package.json', 'apps/desktop/package.json'];

const CARGO_VERSION_RE = /^(\[package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m;

export function readVersions() {
  const versions = {};
  versions[TAURI_CONF] = JSON.parse(readFileSync(TAURI_CONF, 'utf8')).version;
  for (const p of PACKAGE_JSONS) versions[p] = JSON.parse(readFileSync(p, 'utf8')).version;
  const cargo = readFileSync(CARGO_TOML, 'utf8').match(CARGO_VERSION_RE);
  versions[CARGO_TOML] = cargo ? cargo[2] : null;
  return versions;
}

function setJsonVersion(path, version) {
  const json = JSON.parse(readFileSync(path, 'utf8'));
  json.version = version;
  writeFileSync(path, JSON.stringify(json, null, 2) + '\n');
}

export function writeVersion(version) {
  setJsonVersion(TAURI_CONF, version);
  for (const p of PACKAGE_JSONS) setJsonVersion(p, version);
  const cargo = readFileSync(CARGO_TOML, 'utf8');
  if (!CARGO_VERSION_RE.test(cargo))
    throw new Error(`${CARGO_TOML}에서 [package] version을 찾지 못했습니다`);
  writeFileSync(CARGO_TOML, cargo.replace(CARGO_VERSION_RE, `$1${version}$3`));
}

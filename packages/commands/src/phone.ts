/**
 * 전화번호·사업자번호 형식 통일. 누가 어떻게 적든 같은 모양으로 저장한다.
 * 입력 중에도 같은 함수로 하이픈을 넣어 보여 준다(화면).
 *
 * 010-1234-5678 · 011-123-4567 · 02-123-4567 · 02-1234-5678 · 031-123-4567 · 031-1234-5678
 * 070-1234-5678 · 0505-123-4567 · 1588-1234 · 사업자 123-45-67890
 */

const digitsOf = (s: string) => s.replace(/\D/g, '');

/** 숫자만 뽑아 한국 전화번호 모양으로. 입력 중(덜 쓴 번호)에도 자연스럽게 나눈다. */
export function formatPhone(input: string): string {
  const d = digitsOf(input).slice(0, 12);
  if (!d) return '';
  // 대표번호 15xx·16xx·18xx: 4-4
  if (/^1[5-9]/.test(d)) return d.length <= 4 ? d : `${d.slice(0, 4)}-${d.slice(4, 8)}`;
  // 서울 02: 2-3-4 / 2-4-4
  if (d.startsWith('02')) {
    if (d.length <= 2) return d;
    if (d.length <= 5) return `02-${d.slice(2)}`;
    if (d.length <= 9) return `02-${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
    return `02-${d.slice(2, 6)}-${d.slice(6, 10)}`;
  }
  // 0505 등 4자리 국번(평생번호): 4-3/4-4
  if (/^050[2-9]/.test(d)) {
    if (d.length <= 4) return d;
    if (d.length <= 7) return `${d.slice(0, 4)}-${d.slice(4)}`;
    if (d.length <= 11) return `${d.slice(0, 4)}-${d.slice(4, d.length - 4)}-${d.slice(-4)}`;
    return `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8, 12)}`;
  }
  // 휴대폰·지역번호·070: 3-3-4 / 3-4-4
  if (d.startsWith('0')) {
    if (d.length <= 3) return d;
    if (d.length <= 6) return `${d.slice(0, 3)}-${d.slice(3)}`;
    if (d.length <= 10) return `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`;
    return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7, 11)}`;
  }
  // 그 밖(국번 없는 번호 등): 3-4 / 4-4
  if (d.length <= 4) return d;
  if (d.length <= 8) return `${d.slice(0, d.length - 4)}-${d.slice(-4)}`;
  return d;
}

/** 사업자등록번호 123-45-67890 */
export function formatBizNo(input: string): string {
  const d = digitsOf(input).slice(0, 10);
  if (d.length <= 3) return d;
  if (d.length <= 5) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`;
}

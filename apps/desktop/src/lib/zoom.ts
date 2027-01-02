/**
 * 화면 배율: 화면 전체(글자·단추·표)를 함께 키우거나 줄인다.
 * 가게 데이터가 아니라 이 컴퓨터에만 저장한다(백업·복원·실행 취소와 무관).
 * 단축키로는 바뀌지 않고 설정 화면에서만 바꾼다.
 */
export const ZOOM_LEVELS = [80, 90, 100, 110, 125, 150] as const;
export type ZoomLevel = (typeof ZOOM_LEVELS)[number];

const KEY = 'siwon.zoom';
const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** 저장된 글자를 배율로. 목록에 없는 값은 100% */
export function parseZoom(raw: string | null): ZoomLevel {
  const n = Number(raw);
  return ZOOM_LEVELS.find((z) => z === n) ?? 100;
}

export function savedZoom(): ZoomLevel {
  try {
    return parseZoom(window.localStorage.getItem(KEY));
  } catch {
    return 100;
  }
}

/** 배율을 화면에 적용한다. 앱에서는 웹뷰 배율, 브라우저 미리보기에서는 CSS 배율 */
export async function applyZoom(zoom: ZoomLevel): Promise<void> {
  if (inTauri) {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    await getCurrentWebview().setZoom(zoom / 100);
    return;
  }
  document.documentElement.style.setProperty('zoom', zoom === 100 ? '' : String(zoom / 100));
}

/** 배율을 저장하고 바로 적용한다 */
export async function setZoom(zoom: ZoomLevel): Promise<void> {
  try {
    window.localStorage.setItem(KEY, String(zoom));
  } catch {
    // 저장하지 못해도 이번 실행에는 적용한다
  }
  await applyZoom(zoom);
}

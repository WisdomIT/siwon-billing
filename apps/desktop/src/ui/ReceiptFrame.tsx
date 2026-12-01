import { useEffect, useRef, useState } from 'react';

/** 영수증 HTML(@siwon/receipt)을 종이처럼 보여 준다. 폭이 좁으면 비율대로 줄인다. */
const SHEET_WIDTH = 720;

export function ReceiptFrame({ html, title }: { html: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(900);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry?.contentRect.width ?? SHEET_WIDTH;
      setScale(Math.min(1, w / SHEET_WIDTH));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const measure = () => {
    const doc = frame.current?.contentDocument;
    // documentElement는 iframe 높이보다 작아지지 않으므로 body로 잰다
    if (doc) setHeight(doc.body.scrollHeight);
  };

  return (
    <div className="receipt-box" ref={box} style={{ height: height * scale }}>
      <iframe
        ref={frame}
        title={title}
        srcDoc={html}
        onLoad={measure}
        sandbox="allow-same-origin"
        style={{ width: SHEET_WIDTH, height, transform: `scale(${scale})` }}
      />
    </div>
  );
}

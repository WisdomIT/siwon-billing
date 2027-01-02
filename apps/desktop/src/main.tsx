import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import 'pretendard/dist/web/variable/pretendardvariable.css';
import 'react-day-picker/style.css';
import './index.css';
import { applyZoom, savedZoom } from './lib/zoom';

// 저장해 둔 화면 배율을 먼저 적용한다(실패해도 앱은 100%로 열린다)
void applyZoom(savedZoom()).catch(() => undefined);

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';

//serif is only the wordmark, seals, share card and the serif option; ~230kb of css that shouldn't block first paint
const serifFont = document.createElement('link');
serifFont.rel = 'stylesheet';
serifFont.href = 'https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@500;600&display=swap';
document.head.appendChild(serifFont);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' })
      .catch(() => {});
  });
}

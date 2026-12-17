import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';

import './styles/tokens.css';
import './styles/layout.css';

import { registerSW } from 'virtual:pwa-register';
import { TwrCtrlApp } from './ui/app.ts';

const statusChip = document.getElementById('pwa-status-chip');

registerSW({
  immediate: true,
  onOfflineReady() {
    if (statusChip) {
      statusChip.textContent = 'OFFLINE OK';
    }
  },
  onRegisteredSW() {
    if (statusChip && navigator.onLine === false) {
      statusChip.textContent = 'TRYB OFFLINE';
    }
  },
});

window.addEventListener('offline', () => {
  if (statusChip) statusChip.textContent = 'TRYB OFFLINE';
});
window.addEventListener('online', () => {
  if (statusChip) statusChip.textContent = 'OFFLINE OK';
});

new TwrCtrlApp();

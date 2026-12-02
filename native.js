import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { alertDialog } from './dialogs.js';
import { initUpdater } from './updater.js';
import { initMobileUpdater } from './mobileupdate.js';

// Всё здесь — только для ПК: на телефоне нет кнопок окна, «Поверх окон» и автообновлений
// (там обновления приходят новым APK).
if (document.documentElement.dataset.platform === 'desktop') initDesktop();
else if ('__TAURI_INTERNALS__' in window) initMobileUpdater(); // на телефоне — обновления через APK с GitHub

function initDesktop() {
  // Перед установкой обновления app.js немедленно сохраняет заметки (событие klever:flush).
  initUpdater({ beforeInstall: () => window.dispatchEvent(new Event('klever:flush')) });

  const appWindow = getCurrentWindow();
  const showWindowError = error => alertDialog({ title: 'Действие с окном не выполнено', text: String(error) });

  document.querySelector('#minimizeWindow')?.addEventListener('click', () => appWindow.minimize().catch(showWindowError));
  document.querySelector('#maximizeWindow')?.addEventListener('click', () => appWindow.toggleMaximize().catch(showWindowError));
  document.querySelector('#closeWindow')?.addEventListener('click', () => appWindow.close().catch(showWindowError));

  // Fallback for Windows: drag anywhere on the calm upper panel except controls.
  document.querySelector('.toolbar')?.addEventListener('mousedown', event => {
    if (event.button !== 0 || event.target.closest('button, input, select, textarea, [contenteditable="true"]')) return;
    appWindow.startDragging().catch(showWindowError);
  });

  const pinButton = document.querySelector('#pinWindowButton');
  pinButton?.addEventListener('click', () => {
    // app.js changes the visual state first; mirror that state to the native window.
    invoke('set_always_on_top', { enabled: pinButton.classList.contains('active') }).catch(error => {
      alertDialog({ title: 'Режим «Поверх окон» не изменён', text: String(error) });
    });
  });

  // При запуске восстанавливаем режим «Поверх окон».
  try {
    const settings = JSON.parse(localStorage.getItem('klever-notes-v1'))?.settings || {};
    if (settings.topmost) invoke('set_always_on_top', { enabled: true }).catch(() => {});
  } catch {}
}

import { getCurrentWindow } from '@tauri-apps/api/window';
import { alertDialog } from './dialogs.js';
import { initUpdater } from './updater.js';
import { initMobileUpdater } from './mobileupdate.js';
import { isMini, flushMini } from './mini.js';

// Тестовая сборка (scripts/test-build.ps1) не ищет обновления: иначе она предложила бы поставить обычный Клевер.
const isTest = import.meta.env?.VITE_KLEVER_TEST === '1';
if (isTest) {
  document.querySelector('#appVersionText').closest('.update-settings').querySelectorAll('#checkUpdatesButton, .check-row:has(#autoUpdateInput)').forEach(el => el.remove());
  document.querySelector('#appVersionText').textContent = `Тестовая сборка ${import.meta.env.VITE_KLEVER_BUILD || ''}, не обновляется`;
}

// Всё здесь — только для ПК: на телефоне нет кнопок окна, маленького окна и автообновлений
// (там обновления приходят новым APK).
if (document.documentElement.dataset.platform === 'desktop') initDesktop();
else if (!isTest && '__TAURI_INTERNALS__' in window) initMobileUpdater(); // на телефоне — обновления через APK с GitHub

function initDesktop() {
  // Перед установкой обновления app.js немедленно сохраняет заметки (событие klever:flush).
  if (!isMini && !isTest) initUpdater({ beforeInstall: () => window.dispatchEvent(new Event('klever:flush')) });

  const appWindow = getCurrentWindow();
  const showWindowError = error => alertDialog({ title: 'Действие с окном не выполнено', text: String(error) });

  document.querySelector('#minimizeWindow')?.addEventListener('click', () => appWindow.minimize().catch(showWindowError));
  document.querySelector('#maximizeWindow')?.addEventListener('click', () => appWindow.toggleMaximize().catch(showWindowError));
  if (!isMini) { // маленькое окно закрывается само (mini.js)
    document.querySelector('#closeWindow')?.addEventListener('click', () => appWindow.close().catch(showWindowError));
    // Перед закрытием программы дописываем набранное в обоих окнах; после обработчика окно закрывается.
    appWindow.onCloseRequested(async () => {
      try { await flushMini(); window.dispatchEvent(new Event('klever:flush')); } catch { /* закрытию ничего не мешает */ }
    });
  }

  // Fallback for Windows: drag anywhere on the calm upper panel except controls.
  const dragFrom = event => {
    if (event.button !== 0 || event.target.closest('button, input, select, textarea, [contenteditable="true"]')) return;
    appWindow.startDragging().catch(showWindowError);
  };
  document.querySelector('.toolbar')?.addEventListener('mousedown', dragFrom);
  if (isMini) document.querySelector('.format-bar')?.addEventListener('mousedown', dragFrom); // в маленьком окне верхняя полоска узкая
}

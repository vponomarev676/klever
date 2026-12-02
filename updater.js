// Автообновления: проверка раз в день, окно «Доступна версия», загрузка с прогрессом, перезапуск.
import { check } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { getVersion } from '@tauri-apps/api/app';
import { confirmDialog } from './dialogs.js';

const PREFS_KEY = 'klever-updater';
const DAY = 24 * 60 * 60 * 1000;
const $ = s => document.querySelector(s);

function loadPrefs() { try { return { auto: true, ...JSON.parse(localStorage.getItem(PREFS_KEY)) }; } catch { return { auto: true }; } }
function savePrefs(patch) { const prefs = { ...loadPrefs(), ...patch }; try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} return prefs; }
const formatMb = bytes => `${(bytes / 1048576).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} МБ`;

const dialog = $('#updateDialog');
const els = {
  kicker: $('#updateKicker'), title: $('#updateTitle'), subtitle: $('#updateSubtitle'), notes: $('#updateNotes'),
  progress: $('#updateProgress'), bar: $('#updateBar'), progressText: $('#updateProgressText'),
  actions: $('#updateActions'), skip: $('#updateSkipButton'), later: $('#updateLaterButton'), now: $('#updateNowButton'), close: $('#updateCloseButton'),
};
let installing = false;
let pending = null;

// Во время установки окно закрыть нельзя (Esc тоже).
dialog.addEventListener('cancel', event => { if (installing) event.preventDefault(); });
const closeDialog = () => { if (!installing) dialog.close(); };
els.close.onclick = closeDialog;
els.later.onclick = closeDialog;
els.skip.onclick = () => { if (pending) savePrefs({ skipped: pending.version }); closeDialog(); };

function showUpdate(update, currentVersion) {
  pending = update;
  installing = false;
  els.kicker.textContent = 'ОБНОВЛЕНИЕ';
  els.title.textContent = `Доступна версия ${update.version}`;
  els.subtitle.textContent = `Сейчас установлена ${currentVersion}. Заметки и фото сохранятся.`;
  els.notes.textContent = update.body?.trim() || 'Исправления и улучшения.';
  els.notes.classList.remove('hidden');
  els.progress.classList.add('hidden');
  els.actions.classList.remove('hidden');
  els.close.classList.remove('hidden');
  els.now.disabled = false;
  dialog.showModal();
}

export function initUpdater({ beforeInstall }) {
  const versionText = $('#appVersionText');
  const autoInput = $('#autoUpdateInput');
  const checkButton = $('#checkUpdatesButton');
  let currentVersion = '';

  getVersion().then(async version => {
    currentVersion = version;
    versionText.textContent = `Версия ${version}`;
    // После обновления один раз показываем «Что нового».
    const prefs = loadPrefs();
    if (prefs.installed?.version === version) {
      savePrefs({ installed: null });
      confirmDialog({ kicker: 'ОБНОВЛЕНИЕ УСТАНОВЛЕНО', title: `Что нового в ${version}`, text: prefs.installed.notes || 'Исправления и улучшения.', okText: 'Отлично', showCancel: false });
    }
  }).catch(() => { versionText.textContent = 'Версия неизвестна'; });

  autoInput.checked = loadPrefs().auto !== false;
  autoInput.onchange = () => savePrefs({ auto: autoInput.checked });

  async function runCheck(manual) {
    if (installing) return;
    savePrefs({ lastCheck: Date.now() });
    if (manual) { checkButton.disabled = true; checkButton.textContent = 'Проверяем…'; }
    try {
      const update = await check({ timeout: 15000 });
      if (!update) {
        if (manual) confirmDialog({ kicker: 'ОБНОВЛЕНИЯ', title: 'У вас последняя версия', text: `Клевер ${currentVersion} — самая новая версия.`, okText: 'Понятно', showCancel: false });
        return;
      }
      if (!manual && loadPrefs().skipped === update.version) return;
      showUpdate(update, currentVersion);
    } catch (error) {
      if (manual) confirmDialog({ kicker: 'ОБНОВЛЕНИЯ', title: 'Не удалось проверить', text: `Проверьте подключение к интернету и попробуйте позже.\n${error?.message || error}`, okText: 'Понятно', showCancel: false, danger: true });
    } finally {
      if (manual) { checkButton.disabled = false; checkButton.textContent = 'Проверить обновления'; }
    }
  }

  checkButton.onclick = () => runCheck(true);

  els.now.onclick = async () => {
    if (!pending || installing) return;
    installing = true;
    els.actions.classList.add('hidden');
    els.close.classList.add('hidden');
    els.notes.classList.add('hidden');
    els.progress.classList.remove('hidden');
    els.kicker.textContent = 'ЗАГРУЗКА';
    els.subtitle.textContent = 'Не закрывайте Клевер — после установки он перезапустится сам.';
    els.bar.style.width = '0%';
    try {
      beforeInstall?.();
      savePrefs({ installed: { version: pending.version, notes: pending.body || '' }, skipped: null });
      let total = 0, done = 0;
      await pending.downloadAndInstall(event => {
        if (event.event === 'Started') { total = event.data.contentLength || 0; els.progressText.textContent = total ? `Скачано 0 из ${formatMb(total)}` : 'Скачиваем…'; }
        if (event.event === 'Progress') {
          done += event.data.chunkLength;
          if (total) { els.bar.style.width = `${Math.min(100, 100 * done / total).toFixed(1)}%`; els.progressText.textContent = `Скачано ${formatMb(done)} из ${formatMb(total)}`; }
          else els.progressText.textContent = `Скачано ${formatMb(done)}`;
        }
        if (event.event === 'Finished') { els.bar.style.width = '100%'; els.progressText.textContent = 'Устанавливаем…'; }
      });
      els.progressText.textContent = 'Перезапускаем…';
      await relaunch();
    } catch (error) {
      installing = false;
      savePrefs({ installed: null });
      els.kicker.textContent = 'ОШИБКА';
      els.title.textContent = 'Обновление не установлено';
      els.subtitle.textContent = `${error?.message || error}`;
      els.progress.classList.add('hidden');
      els.actions.classList.remove('hidden');
      els.close.classList.remove('hidden');
      els.now.textContent = 'Повторить';
    }
  };

  // Автопроверка: через 8 секунд после запуска и не чаще раза в сутки.
  setTimeout(() => {
    const prefs = loadPrefs();
    if (prefs.auto !== false && Date.now() - (prefs.lastCheck || 0) > DAY) runCheck(false);
  }, 8000);
}

// Обновления на телефоне. Плагин автообновлений Tauri на Android не работает, поэтому:
// раз в день спрашиваем GitHub о последнем релизе, и если там есть APK поновее — показываем окно.
// Кнопка «Скачать» открывает APK в браузере; после загрузки Android сам предложит установить
// поверх старой версии (заметки сохраняются).
import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { confirmDialog } from './dialogs.js';

const API = 'https://api.github.com/repos/vponomarev676/klever/releases/latest';
const PREFS_KEY = 'klever-mobile-updater';
const DAY = 24 * 60 * 60 * 1000;
const $ = s => document.querySelector(s);

function loadPrefs() { try { return { auto: true, ...JSON.parse(localStorage.getItem(PREFS_KEY)) }; } catch { return { auto: true }; } }
function savePrefs(patch) { const prefs = { ...loadPrefs(), ...patch }; try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} return prefs; }
const formatMb = bytes => `${(bytes / 1048576).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} МБ`;

/** 0.3.10 > 0.3.9 — сравниваем по числам, а не как строки. */
export function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number), pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0; }
  return false;
}

async function latestRelease() {
  const response = await fetch(API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
  if (!response.ok) throw new Error(response.status === 404 ? 'На GitHub пока нет опубликованных версий' : `GitHub ответил: ${response.status}`);
  const release = await response.json();
  const apk = (release.assets || []).find(asset => /\.apk$/i.test(asset.name));
  return { version: String(release.tag_name || '').replace(/^v/, ''), notes: release.body || '', apk };
}

export function initMobileUpdater() {
  const versionText = $('#appVersionText');
  const autoInput = $('#autoUpdateInput');
  const checkButton = $('#checkUpdatesButton');
  const dialog = $('#updateDialog');
  const ui = {
    kicker: $('#updateKicker'), title: $('#updateTitle'), subtitle: $('#updateSubtitle'), notes: $('#updateNotes'),
    progress: $('#updateProgress'), actions: $('#updateActions'), skip: $('#updateSkipButton'), later: $('#updateLaterButton'), now: $('#updateNowButton'), close: $('#updateCloseButton'),
  };
  let current = '';
  let pending = null;

  getVersion().then(version => {
    current = version;
    versionText.textContent = `Версия ${version}`;
    const prefs = loadPrefs();
    // Первый запуск после обновления — «Что нового»
    if (prefs.waiting && !newer(prefs.waiting.version, version)) {
      savePrefs({ waiting: null });
      if (prefs.waiting.version === version) confirmDialog({ kicker: 'ОБНОВЛЕНИЕ УСТАНОВЛЕНО', title: `Что нового в ${version}`, text: prefs.waiting.notes || 'Исправления и улучшения.', okText: 'Отлично', showCancel: false });
    }
  }).catch(() => { versionText.textContent = 'Версия неизвестна'; });

  autoInput.checked = loadPrefs().auto !== false;
  autoInput.onchange = () => savePrefs({ auto: autoInput.checked });

  const close = () => dialog.close();
  ui.close.onclick = close;
  ui.later.onclick = close;
  ui.skip.onclick = () => { if (pending) savePrefs({ skipped: pending.version }); close(); };
  ui.now.onclick = async () => {
    if (!pending?.apk) return;
    savePrefs({ waiting: { version: pending.version, notes: pending.notes } });
    try {
      await openUrl(pending.apk.browser_download_url);
      ui.subtitle.textContent = 'Загрузка началась в браузере. Когда файл скачается, нажмите на него и выберите «Установить» — заметки сохранятся.';
      ui.now.textContent = 'Скачать ещё раз';
    } catch (error) {
      ui.subtitle.textContent = `Не удалось открыть загрузку: ${error?.message || error}`;
    }
  };

  function show(release) {
    pending = release;
    ui.kicker.textContent = 'ОБНОВЛЕНИЕ';
    ui.title.textContent = `Доступна версия ${release.version}`;
    ui.subtitle.textContent = `Сейчас установлена ${current}. APK ${release.apk.size ? `(${formatMb(release.apk.size)}) ` : ''}скачается в браузере, потом Android предложит установить его поверх — заметки сохранятся. Если телефон спросит разрешение на установку из браузера — разрешите.`;
    ui.notes.textContent = release.notes.trim() || 'Исправления и улучшения.';
    ui.notes.classList.remove('hidden');
    ui.progress.classList.add('hidden');
    ui.actions.classList.remove('hidden');
    ui.close.classList.remove('hidden');
    ui.now.disabled = false;
    ui.now.textContent = 'Скачать и установить';
    dialog.showModal();
  }

  async function run(manual) {
    savePrefs({ lastCheck: Date.now() });
    if (manual) { checkButton.disabled = true; checkButton.textContent = 'Проверяем…'; }
    try {
      const release = await latestRelease();
      if (!current) current = await getVersion();
      if (!release.apk || !newer(release.version, current)) {
        if (manual) confirmDialog({ kicker: 'ОБНОВЛЕНИЯ', title: 'У вас последняя версия', text: release.apk || !newer(release.version, current) ? `Клевер ${current} — самая новая версия.` : `Версия ${release.version} уже вышла, но файл для телефона к ней ещё не загружен.`, okText: 'Понятно', showCancel: false });
        return;
      }
      if (!manual && loadPrefs().skipped === release.version) return;
      show(release);
    } catch (error) {
      if (manual) confirmDialog({ kicker: 'ОБНОВЛЕНИЯ', title: 'Не удалось проверить', text: `Проверьте подключение к интернету и попробуйте позже.\n${error?.message || error}`, okText: 'Понятно', showCancel: false, danger: true });
    } finally {
      if (manual) { checkButton.disabled = false; checkButton.textContent = 'Проверить обновления'; }
    }
  }
  checkButton.onclick = () => run(true);

  // Автопроверка через 8 секунд после запуска, не чаще раза в сутки.
  setTimeout(() => {
    const prefs = loadPrefs();
    if (prefs.auto !== false && Date.now() - (prefs.lastCheck || 0) > DAY) run(false);
  }, 8000);
}

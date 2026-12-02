// Синхронизация заметок по Wi-Fi между ПК и телефоном.
// ПК — «точка синхронизации» (маленький сервер в Rust, см. lansync.rs), телефон подключается к нему
// по адресу и коду. Обе стороны в итоге получают одинаковый набор заметок:
// из двух версий одной заметки побеждает более свежая, удаления передаются «метками удаления».
import { listImageIds, getImageData, putImageData } from './images.js';

const isTauri = '__TAURI_INTERNALS__' in window;
let tauri = null;
async function api() {
  if (!tauri) {
    const [{ invoke }, { listen }] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/api/event')]);
    tauri = { invoke, listen };
  }
  return tauri;
}

const emptyDeleted = () => ({ notes: {}, folders: {}, expenses: {} });

/** Объединение двух наборов данных. Результат не зависит от того, какая сторона первая. */
export function mergeData(a, b) {
  const deleted = emptyDeleted();
  for (const kind of ['notes', 'folders', 'expenses']) {
    for (const source of [a.deleted?.[kind], b.deleted?.[kind]]) {
      for (const [id, at] of Object.entries(source || {})) deleted[kind][id] = Math.max(deleted[kind][id] || 0, at);
    }
  }
  const pick = (listA, listB, kind) => {
    const map = new Map();
    for (const item of [...(listA || []), ...(listB || [])]) {
      const have = map.get(item.id);
      if (!have || (item.updatedAt || 0) > (have.updatedAt || 0)) map.set(item.id, item);
    }
    // Удалено позже последнего изменения — значит, удалено.
    return [...map.values()].filter(item => !(deleted[kind][item.id] >= (item.updatedAt || 0)));
  };
  let folders = pick(a.folders, b.folders, 'folders');
  if (!folders.length) folders = [{ id: 'notes', name: 'Заметки', updatedAt: 0 }];
  // Порядок папок: как у первой стороны, новые — в конце.
  const order = new Map((a.folders || []).map((f, i) => [f.id, i]));
  folders.sort((x, y) => (order.get(x.id) ?? 1e9) - (order.get(y.id) ?? 1e9));
  const fallback = folders.find(f => f.id === 'notes') || folders[0];
  const folderIds = new Set(folders.map(f => f.id));
  const notes = pick(a.notes, b.notes, 'notes').map(n => (folderIds.has(n.folderId) ? n : { ...n, folderId: fallback.id }));
  notes.sort((x, y) => (y.updatedAt || 0) - (x.updatedAt || 0));
  const expenses = pick(a.expenses, b.expenses, 'expenses').sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
  return { folders, notes, expenses, deleted };
}

const imageIdsIn = data => {
  const ids = new Set();
  for (const note of data.notes) for (const m of (note.content || '').matchAll(/data-img-id="([^"]+)"/g)) ids.add(m[1]);
  return ids;
};
const newPin = () => String(Math.floor(100000 + Math.random() * 900000));
const when = ts => {
  if (!ts) return '';
  const d = new Date(ts), today = new Date();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === today.toDateString() ? `сегодня, ${time}` : `${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}, ${time}`;
};
const esc = text => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * @param mobile        телефон (клиент) или ПК (сервер)
 * @param settings      объект state.settings — сюда сохраняются адрес, код и время синхронизации
 * @param getData       () => { folders, notes, deleted }
 * @param applyData     (data) => void — принять объединённые данные
 * @param refreshImages () => void — перерисовать фото после загрузки
 * @param save          () => void — сохранить настройки
 * @param mount         куда вставить раздел в окне настроек
 */
export function initSync({ mobile, settings, getData, applyData, refreshImages, save, mount }) {
  const box = document.createElement('div');
  box.className = 'update-settings sync-settings';
  mount.before(box);
  if (!isTauri) { box.innerHTML = '<strong>Синхронизация по Wi-Fi</strong><small class="muted">Работает в приложении Клевер</small>'; return {}; }
  return mobile ? initClient(box, { settings, getData, applyData, refreshImages, save }) : initServer(box, { settings, getData, applyData, refreshImages, save });
}

// ================= ПК: сервер =================
// Телефон держит с ПК «открытую линию» (/wait): как только на ПК что-то сохранили, ПК сразу
// отвечает на неё, и телефон забирает изменения — без ожидания и опросов.
const ONLINE_MS = 45000; // телефон «на связи», если обращался за последние 45 секунд
const WAIT_MS = 25000;   // сколько держим «открытую линию»

function initServer(box, { settings, getData, applyData, refreshImages, save }) {
  settings.lanSync ??= { enabled: false, pin: newPin(), last: 0 };
  const cfg = settings.lanSync;
  cfg.devices ??= {}; // id → { name, lastSync }
  let info = null, unlisten = null, error = '', flash = '';
  const seen = new Map(); // id → когда телефон последний раз обращался (только пока приложение открыто)

  // Журнал изменений на ПК: версия растёт при каждом сохранении. Изменения, пришедшие с телефона,
  // помечаются им, чтобы не будить этот же телефон зря (а другие телефоны — будить).
  let version = 1;
  const changes = []; // { v, origin }
  const waiters = new Set();
  let origin = null; // кто сейчас вносит изменения (id телефона) — null значит «сам ПК»
  const bump = () => {
    version++;
    changes.push({ v: version, origin });
    if (changes.length > 200) changes.splice(0, changes.length - 200);
    for (const wake of [...waiters]) wake();
  };
  const changedFor = (device, since) => changes.some(c => c.v > since && c.origin !== device);
  let ownSave = 0; // сохранения настроек синхронизации — не изменения заметок
  const saveSettings = () => { ownSave++; try { save(); } finally { ownSave--; } };
  window.addEventListener('klever:saved', () => { if (!ownSave && cfg.enabled) bump(); });

  // ---- значок в углу окна ----
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.className = 'sync-chip';
  chip.title = 'Синхронизация с телефоном';
  chip.onclick = () => document.querySelector('#settingsButton')?.click();
  document.querySelector('#pinWindowButton')?.before(chip);

  const devices = () => Object.entries(cfg.devices).map(([id, d]) => ({ id, ...d, online: Date.now() - (seen.get(id) || 0) < ONLINE_MS }));

  function paintChip() {
    const list = devices();
    const online = list.filter(d => d.online);
    chip.hidden = !cfg.enabled;
    chip.classList.toggle('online', online.length > 0);
    chip.innerHTML = `<span class="sync-dot"></span>${online.length ? (online.length > 1 ? `Телефоны на связи: ${online.length}` : 'Телефон на связи') : list.length ? 'Телефон не в сети' : 'Ждём телефон'}`;
  }

  function draw() {
    const list = devices().sort((a, b) => (b.lastSync || 0) - (a.lastSync || 0));
    box.innerHTML = `
      <div class="update-row">
        <div><strong>Синхронизация с телефоном</strong><small>${cfg.enabled ? (cfg.last ? `Последняя: ${when(cfg.last)}` : 'Ждём телефон…') : 'По Wi-Fi, без интернета и облака'}</small></div>
        <label class="switch"><input type="checkbox" id="lanSyncToggle" ${cfg.enabled ? 'checked' : ''}><span></span></label>
      </div>
      ${error ? `<p class="sync-error">${esc(error)}</p>` : ''}
      ${cfg.enabled && info ? `
        <div class="sync-pair">
          <div><span>Адрес</span><b>${esc(info.ip ? (info.port && info.port !== 47821 ? `${info.ip}:${info.port}` : info.ip) : 'не найден')}</b></div>
          <div><span>Код</span><b>${esc(cfg.pin)}</b></div>
          <button type="button" class="toolbar-button" id="lanNewPin" title="Подключённым телефонам нужно будет ввести новый код">Новый код</button>
        </div>
        ${list.length ? `<div class="sync-devices">${list.map(d => `
          <div class="sync-device ${d.online ? 'online' : ''}">
            <span class="sync-dot"></span>
            <div><b>${esc(d.name || 'Телефон')}</b><small>${d.online ? 'На связи' : 'Не в сети'}${d.lastSync ? ` · синхронизация ${when(d.lastSync)}` : ''}</small></div>
            <button type="button" class="icon-button sync-forget" data-forget="${esc(d.id)}" title="Убрать из списка">×</button>
          </div>`).join('')}</div>` : ''}
        <div class="sync-actions">
          <button type="button" class="toolbar-button" id="lanSyncNow">⇅ Синхронизировать сейчас</button>
          ${flash ? `<small class="sync-flash">${esc(flash)}</small>` : ''}
        </div>
        <small class="sync-hint">На телефоне: Настройки → «Синхронизация по Wi-Fi» → введите адрес и код. Телефон и компьютер должны быть в одной Wi-Fi сети. Если Windows спросит про доступ к сети — нажмите «Разрешить». Правки с компьютера приходят на телефон сразу, пока Клевер открыт на обоих.</small>` : ''}`;
    box.querySelector('#lanSyncToggle').onchange = e => { cfg.enabled = e.target.checked; saveSettings(); cfg.enabled ? start() : stop(); };
    box.querySelector('#lanNewPin')?.addEventListener('click', () => { cfg.pin = newPin(); saveSettings(); draw(); });
    box.querySelector('#lanSyncNow')?.addEventListener('click', () => {
      window.dispatchEvent(new Event('klever:flush'));
      origin = null; bump();
      const online = devices().filter(d => d.online).length;
      flash = online ? 'Отправили телефону — он заберёт изменения за пару секунд' : 'Телефон сейчас не на связи. Откройте Клевер на телефоне — он синхронизируется сам.';
      draw(); setTimeout(() => { flash = ''; draw(); }, 5000);
    });
    box.querySelectorAll('[data-forget]').forEach(button => button.onclick = () => { delete cfg.devices[button.dataset.forget]; seen.delete(button.dataset.forget); saveSettings(); draw(); paintChip(); });
    paintChip();
  }

  function touchDevice(device) {
    if (!device?.id) return;
    const known = cfg.devices[device.id];
    seen.set(device.id, Date.now());
    if (!known || (device.name && known.name !== device.name)) { cfg.devices[device.id] = { ...known, name: device.name || known?.name || 'Телефон' }; saveSettings(); draw(); }
    paintChip();
  }

  async function handle(path, body) {
    let request = {};
    try { request = JSON.parse(body || '{}'); } catch { return { error: 'Непонятный запрос' }; }
    if (String(request.pin || '') !== cfg.pin) return { error: 'Неверный код. Посмотрите код в настройках Клевера на компьютере.' };
    const device = request.device?.id || null;
    touchDevice(request.device);
    if (path === '/hello') return { ok: true, version };
    if (path === '/wait') {
      // «Открытая линия»: отвечаем, как только на ПК появятся изменения (или через 25 с — тогда телефон переспросит).
      const since = Number(request.since) || 0;
      if (since > version) return { ok: true, version, changed: true }; // ПК перезапускали — пусть телефон синхронизируется
      if (!changedFor(device, since)) {
        await new Promise(resolve => {
          const wake = () => { if (changedFor(device, since)) done(); };
          const done = () => { clearTimeout(timer); waiters.delete(wake); resolve(); };
          const timer = setTimeout(done, WAIT_MS);
          waiters.add(wake);
        });
      }
      touchDevice(request.device);
      return { ok: true, version, changed: changedFor(device, since) };
    }
    if (path === '/sync') {
      window.dispatchEvent(new Event('klever:flush'));
      const merged = mergeData(getData(), request.data || {});
      origin = device;
      try { applyData(merged); } finally { origin = null; }
      cfg.last = Date.now();
      if (device) cfg.devices[device] = { ...cfg.devices[device], name: request.device.name || cfg.devices[device]?.name || 'Телефон', lastSync: cfg.last };
      saveSettings(); draw();
      window.dispatchEvent(new CustomEvent('klever:synced', { detail: 'Синхронизировано с телефоном' }));
      return { ok: true, data: merged, images: await listImageIds(), version };
    }
    if (path === '/image/get') return { ok: true, data: await getImageData(request.id) };
    if (path === '/image/put') { await putImageData(request.id, request.data); refreshImages(); return { ok: true }; }
    return { error: 'Неизвестный запрос' };
  }

  async function start() {
    error = '';
    try {
      const { invoke, listen } = await api();
      unlisten ??= await listen('lan-sync-request', async ({ payload }) => {
        let reply;
        try { reply = await handle(payload.path, payload.body); } catch (e) { reply = { error: String(e?.message || e) }; }
        invoke('lan_sync_reply', { id: payload.id, body: JSON.stringify(reply) });
      });
      info = await invoke('lan_sync_start', {});
    } catch (e) { error = String(e?.message || e); cfg.enabled = false; saveSettings(); }
    draw();
  }
  async function stop() { info = null; for (const wake of [...waiters]) wake(); try { (await api()).invoke('lan_sync_stop'); } catch {} draw(); }

  // «На связи / не в сети» меняется со временем — обновляем значок и список.
  setInterval(() => { paintChip(); if (box.closest('dialog')?.open && !box.contains(document.activeElement)) draw(); }, 10000);

  draw();
  if (cfg.enabled) start();
  return { refresh: draw };
}

// ================= Телефон: клиент =================
function initClient(box, { settings, getData, applyData, refreshImages, save }) {
  settings.lanSync ??= { address: '', pin: '', last: 0 };
  const cfg = settings.lanSync;
  let busy = false, status = '', isError = false, lastFail = 0, again = false, timer = 0;
  // Сохранения, которые делает сама синхронизация, новую синхронизацию не запускают (иначе — бесконечный круг).
  let quietDepth = 0;
  const quiet = fn => { quietDepth++; try { return fn(); } finally { quietDepth--; } };
  const saveQuiet = () => quiet(save);

  function draw() {
    box.innerHTML = `
      <div class="update-row"><div><strong>Синхронизация по Wi-Fi</strong><small></small></div></div>
      <div class="sync-fields">
        <label class="setting-label">Адрес компьютера<input id="lanAddress" inputmode="decimal" autocomplete="off" placeholder="например, 192.168.1.5" value="${esc(cfg.address)}"></label>
        <label class="setting-label">Код<input id="lanPin" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="6 цифр" value="${esc(cfg.pin)}"></label>
      </div>
      <button type="button" class="sync-button" id="lanSyncNow"></button>
      <small class="sync-hint">Адрес и код показаны на компьютере: Настройки → «Синхронизация с телефоном». Дальше всё синхронизируется само — после каждого сохранения и раз в полминуты, пока приложение открыто.</small>`;
    paint();
    box.querySelector('#lanAddress').onchange = e => { cfg.address = e.target.value.trim(); saveQuiet(); };
    box.querySelector('#lanPin').onchange = e => { cfg.pin = e.target.value.trim(); saveQuiet(); };
    box.querySelector('#lanSyncNow').onclick = () => {
      cfg.address = box.querySelector('#lanAddress').value.trim();
      cfg.pin = box.querySelector('#lanPin').value.trim();
      saveQuiet(); run(false);
    };
  }
  // Обновляем только строку состояния и кнопку — поля ввода не трогаем, чтобы не сбить набор.
  function paint() {
    const small = box.querySelector('.update-row small');
    small.textContent = status || (cfg.last ? `Последняя: ${when(cfg.last)}` : 'С Клевером на компьютере');
    small.classList.toggle('sync-error-text', isError);
    const button = box.querySelector('#lanSyncNow');
    button.disabled = busy;
    button.textContent = busy ? 'Синхронизируем…' : '⇅ Синхронизировать';
  }
  const setStatus = (text, error = false) => { status = text; isError = error; paint(); };

  // Чтобы на компьютере было видно, какой телефон подключён
  cfg.deviceId ??= crypto.randomUUID();
  const model = (navigator.userAgent.match(/Android[^;)]*;\s*([^;)]+?)(?:\sBuild|\))/) || [])[1];
  const device = { id: cfg.deviceId, name: model && !/^(K|wv)$/i.test(model.trim()) ? model.trim() : 'Телефон' };
  let version = 0; // версия данных на ПК, которую телефон уже забрал

  async function call(path, payload) {
    const { invoke } = await api();
    const reply = JSON.parse(await invoke('lan_request', { address: cfg.address, path, body: JSON.stringify({ pin: cfg.pin, device, ...payload }) }));
    if (reply.error) throw new Error(reply.error);
    return reply;
  }

  async function run(silent) {
    if (!cfg.address || !cfg.pin) { if (!silent) setStatus('Введите адрес и код с компьютера', true); return; }
    if (busy) { again = true; return; } // идёт синхронизация — повторим сразу после неё
    busy = true; again = false; setStatus(silent ? status : 'Подключаемся…');
    try {
      if (!silent) { await call('/hello', {}); setStatus('Обмениваемся заметками…'); }
      quiet(() => window.dispatchEvent(new Event('klever:flush')));
      const reply = await call('/sync', { data: getData() });
      // Пока шёл ответ, на телефоне могли что-то дописать — объединяем ещё раз, свежие правки не теряются.
      quiet(() => applyData(mergeData(getData(), reply.data)));
      if (reply.version) version = reply.version;
      // Фото: скачиваем недостающие на телефон и отправляем недостающие на компьютер.
      const needed = imageIdsIn(reply.data);
      const local = new Set(await listImageIds());
      const remote = new Set(reply.images || []);
      const down = [...needed].filter(id => !local.has(id) && remote.has(id));
      const up = [...needed].filter(id => local.has(id) && !remote.has(id));
      let done = 0;
      for (const id of down) {
        setStatus(`Фото: ${++done} из ${down.length + up.length}`);
        const { data } = await call('/image/get', { id });
        if (data) await putImageData(id, data);
      }
      for (const id of up) {
        setStatus(`Фото: ${++done} из ${down.length + up.length}`);
        const data = await getImageData(id);
        if (data) await call('/image/put', { id, data });
      }
      if (down.length) refreshImages();
      cfg.last = Date.now(); saveQuiet(); lastFail = 0;
      busy = false; setStatus(`Готово: ${when(cfg.last)}`);
      window.dispatchEvent(new CustomEvent('klever:synced', { detail: 'Сохранено и синхронизировано' }));
    } catch (e) {
      busy = false; lastFail = Date.now(); again = false;
      setStatus(String(e?.message || e), true);
    }
    if (again) run(true);
  }

  // Автоматически: после каждого сохранения (через пару секунд, когда перестали печатать),
  // при запуске и при возвращении в приложение.
  // Если компьютер недоступен — не долбим его, пробуем снова не раньше чем через 30 секунд.
  const auto = (delay = 2500) => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (Date.now() - lastFail < 30000) return; run(true); }, delay);
  };
  window.addEventListener('klever:saved', () => { if (!quietDepth) auto(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { auto(300); watch(); } });

  // «Открытая линия» с ПК: запрос висит, пока на компьютере ничего не изменилось. Как только там
  // сохранили заметку — ПК отвечает, и телефон сразу забирает изменения.
  let watching = false;
  async function watch() {
    if (watching) return;
    watching = true;
    try {
      while (document.visibilityState === 'visible' && cfg.address && cfg.pin) {
        if (Date.now() - lastFail < 30000) { await sleep(5000); continue; }
        try {
          const reply = await call('/wait', { since: version });
          if (reply.changed) { await run(true); while (busy) await sleep(300); }
        } catch { lastFail = Date.now(); await sleep(5000); }
      }
    } finally { watching = false; }
  }
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  draw();
  auto(1500);
  setTimeout(watch, 4000); // после первой синхронизации
  return { run };
}

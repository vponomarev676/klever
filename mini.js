// Маленькое окно заметки, которое держится поверх остальных программ (кнопка с булавкой, только ПК).
// Оно открывает ту же страницу, но показывает один редактор: стили — по data-window="mini".
// Хранилище пишет только основное окно. Маленькое присылает ему правки, основное присылает свои обратно.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { alertDialog } from './dialogs.js';

export const isMini = document.documentElement.dataset.window === 'mini';
const native = '__TAURI_INTERNALS__' in window;
const channel = new BroadcastChannel('klever-mini');
const send = (type, data = {}) => channel.postMessage({ type, ...data });
const stampOf = note => (note ? JSON.stringify([note.id, note.title, note.content]) : '');
const copy = note => ({ ...note });

/** Ждёт ответ другого окна, но не дольше ms: зависшее окно не должно мешать закрытию. */
function answer(type, ms = 500) {
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); channel.removeEventListener('message', check); resolve(); };
    const check = ({ data }) => { if (data.type === type) done(); };
    const timer = setTimeout(done, ms);
    channel.addEventListener('message', check);
  });
}

let hostOpen = false;
/** Забирает из маленького окна последние правки (перед закрытием программы). */
export async function flushMini() {
  if (!hostOpen) return;
  const ready = answer('flushed');
  send('flush');
  await ready;
}

/**
 * Основное окно.
 * @param applyNote  принять правку из маленького окна; false — такой заметки больше нет
 * @param pickNote   какую заметку открыть, если сейчас ни одна не открыта
 */
export function initMiniHost({ button, settings, save, getNote, currentNote, pickNote, applyNote }) {
  settings.mini ??= {};
  const mini = settings.mini;
  let sent = '';

  const paint = () => {
    button.classList.toggle('active', hostOpen);
    button.setAttribute('aria-pressed', String(hostOpen));
    button.title = hostOpen ? 'Закрыть маленькое окно' : 'Открыть заметку в маленьком окне поверх остальных';
    button.setAttribute('aria-label', button.title);
  };
  const setOpen = open => { hostOpen = open; mini.open = open; paint(); };
  const show = note => { sent = stampOf(note); send('show', { note: copy(note), theme: settings.theme, palette: settings.palette }); };

  async function open(note) {
    mini.note = note.id;
    setOpen(true);
    save(); // маленькое окно при запуске читает заметку из хранилища
    try {
      if (native) await invoke('open_mini', { rect: mini.rect || null });
      else window.open('?mini', 'klever-mini', 'width=360,height=440'); // проверка в обычном браузере
    } catch (error) {
      setOpen(false); save();
      alertDialog({ title: 'Маленькое окно не открылось', text: String(error) });
    }
  }

  button.addEventListener('click', () => {
    const current = currentNote();
    if (!hostOpen) { open(current || getNote(mini.note) || pickNote()); return; }
    if (current && current.id !== mini.note) { mini.note = current.id; show(current); save(); return; } // другая заметка — показываем её
    send('close');
  });

  channel.addEventListener('message', ({ data }) => {
    if (data.rect) mini.rect = data.rect;
    if (data.type === 'opened') { const note = getNote(mini.note); setOpen(true); if (note) show(note); else send('close', { discard: true }); }
    if (data.note) {
      mini.note = data.note.id;
      sent = stampOf(data.note);
      if (applyNote(data.note)) { if (save()) send('saved'); } else send('close', { discard: true });
    }
    if (data.type === 'closing') { setOpen(false); save(); send('bye'); }
  });
  if (native) listen('mini-closed', () => { if (hostOpen) { setOpen(false); save(); } });

  // Заметку изменили здесь или она пришла с телефона — показываем и в маленьком окне.
  window.addEventListener('klever:saved', () => {
    if (!hostOpen) return;
    const note = getNote(mini.note);
    if (!note) send('close', { discard: true });
    else if (stampOf(note) !== sent) { sent = stampOf(note); send('update', { note: copy(note) }); }
  });
  window.addEventListener('klever:theme', () => { if (hostOpen) send('update', { theme: settings.theme, palette: settings.palette }); });

  delete settings.topmost; // раньше поверх окон закреплялась вся программа
  const last = getNote(mini.note);
  if (mini.open && last && native) open(last); else setOpen(false);
}

/** Маленькое окно. flush — дописать набранное, что вызовет sendNote. */
export function initMiniWindow({ getNote, showNote, setTheme, flush, onSaved }) {
  const appWindow = native ? getCurrentWindow() : null;
  let known = '';
  let leaving = false;
  let gone = false; // заметку удалили: её правки обратно не отправляем

  const rect = async () => {
    if (!appWindow) return null;
    try {
      const [at, size] = await Promise.all([appWindow.outerPosition(), appWindow.innerSize()]);
      return at.x <= -30000 ? null : [at.x, at.y, size.width, size.height]; // −32000 — окно свёрнуто
    } catch { return null; }
  };
  const destroy = () => (appWindow ? appWindow.destroy() : window.close());
  async function leave() {
    if (leaving) return;
    leaving = true;
    flush();
    const bye = answer('bye');
    send('closing', { rect: await rect() });
    await bye;
    await destroy();
  }

  channel.addEventListener('message', async ({ data }) => {
    if (data.type === 'show' || data.type === 'update') {
      if (data.type === 'show') flush(); // дописываем прежнюю заметку
      if (data.theme) setTheme(data.theme, data.palette);
      if (data.note && stampOf(data.note) !== stampOf(getNote())) { known = stampOf(data.note); showNote(data.note); }
      else if (data.note) known = stampOf(data.note);
    }
    if (data.type === 'saved') onSaved();
    if (data.type === 'flush') { flush(); send('flushed', { rect: await rect() }); }
    if (data.type === 'close') { gone = Boolean(data.discard); leave(); }
  });
  document.querySelector('#closeWindow').addEventListener('click', leave);
  appWindow?.onCloseRequested(event => { event.preventDefault(); leave(); });
  window.addEventListener('blur', flush);
  send('opened');

  return {
    sendNote() {
      const note = getNote();
      if (!note || gone || stampOf(note) === known) return;
      known = stampOf(note);
      send('note', { note: copy(note) });
    },
  };
}

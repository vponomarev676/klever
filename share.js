// «Поделиться заметкой»: заметка целиком — текст, задачи со сроками и фото — упаковывается в один файл
// (*.klever.json). На другом устройстве файл открывают в Клевере, и там появляется такая же заметка.
// На телефоне файл уходит через системное «Поделиться» (мост window.KleverShare, см. ShareBridge.kt),
// а полученный файл можно открыть прямо из мессенджера. На ПК файл сохраняется в «Загрузки».
import { getImageData, putImageData } from './images.js';
import { sanitizeHtml, validImageData } from './sanitize.js';
import { alertDialog } from './dialogs.js';

const FORMAT = 'klever-note';
const MAX_LENGTH = 40_000_000; // символов в файле: с запасом на заметку с десятком фото
const IMG_ID = /data-img-id="([^"]+)"/g;

const bridge = () => (window.KleverShare && typeof window.KleverShare.send === 'function' ? window.KleverShare : null);
const fail = text => alertDialog({ kicker: 'ЗАМЕТКА ИЗ ФАЙЛА', title: 'Не удалось добавить заметку', text });

/** Собирает файл заметки: { format, version, note: { title, content }, images: { id: data:-URL } }. */
export async function packNote(note) {
  const images = {};
  for (const [, id] of (note.content || '').matchAll(IMG_ID)) {
    if (id in images) continue;
    const data = await getImageData(id).catch(() => null);
    if (data) images[id] = data;
  }
  return JSON.stringify({ format: FORMAT, version: 1, note: { title: note.title || '', content: note.content || '' }, images });
}

/**
 * Разбирает файл заметки. Содержимое пришло с чужого устройства, поэтому HTML очищается,
 * а фото получают новые id — файл не может подменить фото, которые уже есть в приложении.
 * Возвращает { title, content } или бросает Error с понятным текстом.
 */
export async function unpackNote(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Файл пустой.');
  if (text.length > MAX_LENGTH) throw new Error('Файл слишком большой.');
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Это не файл заметки Клевера.'); }
  if (!data || data.format !== FORMAT || !data.note || typeof data.note !== 'object') throw new Error('Это не файл заметки Клевера.');
  if (Number(data.version) > 1) throw new Error('Файл создан в более новой версии Клевера. Обновите приложение.');
  let content = sanitizeHtml(typeof data.note.content === 'string' ? data.note.content : '');
  const images = data.images && typeof data.images === 'object' ? data.images : {};
  const renamed = new Map();
  for (const [, id] of content.matchAll(IMG_ID)) {
    if (renamed.has(id)) continue;
    const fresh = crypto.randomUUID();
    renamed.set(id, fresh);
    const image = Object.prototype.hasOwnProperty.call(images, id) ? images[id] : null;
    if (validImageData(image)) await putImageData(fresh, image).catch(() => {});
  }
  content = content.replace(IMG_ID, (whole, id) => `data-img-id="${renamed.get(id)}"`);
  const title = (typeof data.note.title === 'string' ? data.note.title : '').slice(0, 300) || 'Без названия';
  return { title, content };
}

const fileName = title => `${(title || 'Заметка').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Заметка'}.klever.json`;

/**
 * @param addNote ({ title, content }) => void — добавляет заметку и открывает её
 * @param flush () => void — переносит набранный в редакторе текст в заметку перед отправкой
 */
export function initShare({ addNote, flush = () => {} }) {
  const input = document.createElement('input');
  input.type = 'file';
  input.hidden = true;
  document.body.append(input);

  async function importText(text) {
    try { addNote(await unpackNote(text)); }
    catch (error) { fail(error?.message || String(error)); }
  }

  input.onchange = async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > MAX_LENGTH) return fail('Файл слишком большой.');
    importText(await file.text().catch(() => ''));
  };

  // Телефон: файл заметки открыли из другого приложения — Android передал его в MainActivity.
  function takeIncoming() {
    try {
      const text = bridge()?.takeIncoming?.();
      if (text) importText(text);
    } catch {}
  }
  if (bridge()) {
    // Файл читается в фоне, поэтому спрашиваем дважды: сразу и чуть позже.
    const check = () => { setTimeout(takeIncoming, 300); setTimeout(takeIncoming, 1800); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    check();
  }

  return {
    /** Отправить заметку: на телефоне — системное «Поделиться», на ПК — сохранить файл. */
    async share(note) {
      if (!note) return;
      flush();
      try {
        const json = await packNote(note);
        if (json.length > MAX_LENGTH) throw new Error('В заметке слишком много фото — файл получается слишком большим.');
        const name = fileName(note.title);
        const native = bridge();
        if (native) {
          if (!native.send(name, json)) throw new Error('Не получилось открыть окно «Поделиться».');
          return;
        }
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = name;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        alertDialog({ kicker: 'ПОДЕЛИТЬСЯ', title: 'Файл заметки сохранён', okText: 'Готово',
          text: `«${name}» лежит в папке «Загрузки». Отправьте его на другое устройство и откройте там в Клевере кнопкой «Добавить заметку из файла» — она рядом с заголовком «Заметки».` });
      } catch (error) {
        alertDialog({ kicker: 'ПОДЕЛИТЬСЯ', title: 'Не удалось поделиться заметкой', text: error?.message || String(error) });
      }
    },
    /** Выбрать файл заметки и добавить её. */
    pickFile() { input.click(); },
  };
}

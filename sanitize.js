// Очистка данных, пришедших с другого устройства при синхронизации.
// Заметка — это HTML, который вставляется в страницу. Всё, что пришло по сети, считаем недоверенным:
// убираем из него исполняемое (скрипты, обработчики событий, опасные ссылки) и проверяем форму данных.
// Вторая линия защиты — CSP в tauri.conf.json: даже пропущенный скрипт не выполнится.

// Элементы, которые удаляются целиком вместе с содержимым.
const DROP = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'portal',
  'link', 'meta', 'base', 'form', 'input', 'select', 'option', 'textarea', 'template', 'noscript',
  'audio', 'video', 'source', 'track', 'math',
  'foreignobject', 'use', 'animate', 'animatemotion', 'animatetransform', 'set',
]);
// Атрибуты, которые не нужны заметке и могут загрузить или выполнить чужое.
const DROP_ATTRS = new Set([
  'srcdoc', 'srcset', 'action', 'formaction', 'ping', 'background', 'poster', 'data', 'manifest',
  'id', 'name', 'form', // id и name могли бы подменить элементы самого приложения
]);
const SAFE_LINK = /^(https?:|mailto:)/i;
const SAFE_IMAGE = /^(data:image\/|blob:|https?:)/i;
const BAD_STYLE = /url\s*\(|expression|@import|behavior|binding/i;
// Пробелы и управляющие символы браузер в адресах пропускает: «java\nscript:» — тоже скрипт.
const squash = value => value.replace(/[\u0000- \u007f-\u009f]/g, '');

function cleanTree(root) {
  for (const el of [...root.querySelectorAll('*')]) {
    if (!el.isConnected && !root.contains(el)) continue; // уже удалён вместе с родителем
    const tag = el.localName.toLowerCase();
    if (DROP.has(tag)) { el.remove(); continue; }
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const value = squash(attr.value);
      let keep = true;
      if (name.startsWith('on') || DROP_ATTRS.has(name)) keep = false;
      else if (name === 'href' || name === 'xlink:href') keep = tag === 'a' && SAFE_LINK.test(value);
      else if (name === 'src') keep = tag === 'img' && SAFE_IMAGE.test(value);
      else if (name === 'style') keep = !BAD_STYLE.test(attr.value);
      if (!keep) el.removeAttribute(attr.name);
    }
  }
}

const cache = new Map(); // исходный HTML → очищенный: при каждой синхронизации приходят все заметки

/** Возвращает HTML заметки без исполняемого содержимого. Обычная заметка возвращается без изменений. */
export function sanitizeHtml(html) {
  if (typeof html !== 'string' || !html) return '';
  const known = cache.get(html);
  if (known !== undefined) return known;
  let out = html;
  // Два прохода: после первой очистки и повторного разбора разметка не должна «собраться» во что-то новое.
  for (let pass = 0; pass < 2; pass++) {
    const doc = new DOMParser().parseFromString(out, 'text/html'); // разбор без загрузки и выполнения
    cleanTree(doc.body);
    out = doc.body.innerHTML;
  }
  if (cache.size > 3000) cache.clear();
  cache.set(html, out);
  cache.set(out, out);
  return out;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const validId = id => typeof id === 'string' && ID.test(id);
const text = (value, max) => (typeof value === 'string' ? value : value == null ? '' : String(value)).slice(0, max);
const stamp = value => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const list = value => (Array.isArray(value) ? value.filter(item => item && typeof item === 'object' && validId(item.id)) : []);

function stamps(source) {
  const out = {};
  if (source && typeof source === 'object') {
    for (const [id, at] of Object.entries(source)) if (validId(id) && stamp(at)) out[id] = stamp(at);
  }
  return out;
}

/**
 * Проверяет набор данных с другого устройства: { folders, notes, expenses, deleted }.
 * Записи с неправильным id отбрасываются (id попадает в разметку списков), тексты приводятся к строкам,
 * HTML заметок очищается.
 */
export function sanitizeData(data) {
  const src = data && typeof data === 'object' ? data : {};
  // Приводим к нужному типу только те поля, что есть в записи: лишние поля меняли бы запись,
  // и устройства считали бы её изменившейся при каждой синхронизации.
  const fix = (item, rules) => {
    const out = { ...item };
    for (const [key, rule] of Object.entries(rules)) if (key in item) out[key] = rule(item[key]);
    return out;
  };
  const folders = list(src.folders).map(f => fix(f, { name: v => text(v, 60) || 'Без названия', updatedAt: stamp }));
  const notes = list(src.notes).map(n => fix(n, {
    title: v => text(v, 300),
    folderId: v => (validId(v) ? v : 'notes'),
    content: sanitizeHtml,
    body: v => text(v, 2_000_000),
    updatedAt: stamp,
    pinned: Boolean,
  }));
  const expenses = list(src.expenses).map(e => fix(e, {
    title: v => text(v, 200),
    category: v => text(v, 40),
    date: v => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '1970-01-01'),
    amount: v => (Number.isFinite(Number(v)) ? Number(v) : 0),
    createdAt: stamp,
    updatedAt: stamp,
  }));
  const deleted = { notes: stamps(src.deleted?.notes), folders: stamps(src.deleted?.folders), expenses: stamps(src.deleted?.expenses) };
  return { folders, notes, expenses, deleted };
}

/** Фото при синхронизации передаётся как data:-URL картинки — ничего другого не принимаем. */
export const validImageData = value => typeof value === 'string' && /^data:image\/[a-z0-9.+-]+[;,]/i.test(value);

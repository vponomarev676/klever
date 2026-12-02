// Фото в заметках. Сами картинки лежат в IndexedDB, а в тексте заметки остаётся только
// <img data-img-id="…">. Иначе base64 за пару фото переполнял localStorage (≈5 МБ),
// и заметка переставала сохраняться.
const DB_NAME = 'klever-images';
const STORE = 'images';
const MAX_SIDE = 1920;
const QUALITY = 0.85;
const urls = new Map();
let dbPromise;

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function run(mode, action) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE, mode);
    const request = action(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

const canvasToBlob = (canvas, type) => new Promise(resolve => canvas.toBlob(resolve, type, QUALITY));

/** Уменьшает большое фото до 1920 px по длинной стороне и пережимает в WebP/JPEG. */
async function compress(file) {
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file; // анимацию и вектор не трогаем
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = (await canvasToBlob(canvas, 'image/webp')) || (await canvasToBlob(canvas, 'image/jpeg'));
  return blob && (blob.size < file.size || scale < 1) ? blob : file;
}

/** Сохраняет файл картинки и возвращает HTML для вставки в редактор. */
export async function storeImage(file) {
  const blob = await compress(file);
  const id = crypto.randomUUID();
  await run('readwrite', store => store.put(blob, id));
  urls.set(id, URL.createObjectURL(blob));
  return `<img class="note-image" data-img-id="${id}" src="${urls.get(id)}" alt="">`;
}

/** Подставляет src всем картинкам заметки (после открытия заметки). */
export async function hydrateImages(root) {
  for (const img of root.querySelectorAll('img[data-img-id]')) {
    const id = img.dataset.imgId;
    if (!urls.has(id)) {
      const blob = await run('readonly', store => store.get(id)).catch(() => null);
      if (!blob) { img.classList.add('missing'); img.alt = 'Изображение не найдено'; continue; }
      urls.set(id, URL.createObjectURL(blob));
    }
    img.src = urls.get(id);
  }
}

/** Картинки, вставленные готовым HTML (из браузера, Word) как data:-URL, переносим в базу. */
export async function adoptInlineImages(root) {
  let changed = false;
  for (const img of root.querySelectorAll('img[src^="data:image/"]:not([data-img-id])')) {
    try {
      const blob = await (await fetch(img.src)).blob();
      const holder = document.createElement('div');
      holder.innerHTML = await storeImage(blob);
      img.replaceWith(holder.firstChild);
      changed = true;
    } catch { img.remove(); changed = true; }
  }
  return changed;
}

/** HTML заметки для сохранения: без временных blob:-ссылок. */
export function serializeContent(root) {
  const copy = root.cloneNode(true);
  copy.querySelectorAll('img[data-img-id]').forEach(img => { img.removeAttribute('src'); img.classList.remove('missing'); });
  // Временные классы анимаций в заметку не сохраняем
  copy.querySelectorAll('.task-enter,.check-pop,.flash').forEach(el => el.classList.remove('task-enter', 'check-pop', 'flash'));
  return copy.innerHTML;
}

// ---- Для синхронизации: список фото, выгрузка и загрузка одного фото как data:-URL ----
export async function listImageIds() { return (await run('readonly', store => store.getAllKeys()).catch(() => [])).map(String); }
export async function getImageData(id) {
  const blob = await run('readonly', store => store.get(id)).catch(() => null);
  if (!blob) return null;
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob); });
}
export async function putImageData(id, dataUrl) {
  const blob = await (await fetch(dataUrl)).blob();
  await run('readwrite', store => store.put(blob, id));
  if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
}

/** Удаляет из базы картинки, на которые больше не ссылается ни одна заметка. */
export async function cleanupImages(notes) {
  const used = new Set();
  for (const note of notes) for (const match of (note.content || '').matchAll(/data-img-id="([^"]+)"/g)) used.add(match[1]);
  const keys = await run('readonly', store => store.getAllKeys()).catch(() => []);
  const unused = keys.filter(key => !used.has(key) && !urls.has(key)); // только что добавленные не трогаем
  if (unused.length) await run('readwrite', store => { unused.forEach(key => store.delete(key)); }).catch(() => {});
}

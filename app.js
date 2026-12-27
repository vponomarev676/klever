import { icon } from './icons.js'; // первым: ставит иконки в разметку страницы
import { replay, animateNewTasks } from './animations.js'; // до остальных: плавное закрытие окон
import { initBugReport } from './bugreport.js';
import { initSync } from './sync.js';
import { confirmDialog, alertDialog } from './dialogs.js';
import { showMenu, hideMenu } from './contextmenu.js';
import { initBackNavigation } from './backnav.js';
import { initTaskDrag, moveTask } from './taskdrag.js';
import { createNoteSlider } from './slider.js';
import { storeImage, hydrateImages, adoptInlineImages, serializeContent, cleanupImages } from './images.js';
import { createCalendar } from './calendar.js';
import { createClock } from './clock.js';
import { createExpenses } from './expenses.js';
import { initReminders } from './reminders.js';
import { initWidget } from './widget.js';
import { isMini, initMiniHost, initMiniWindow } from './mini.js';
const STORAGE_KEY = 'klever-notes-v1';
const CALENDAR_ICON = icon('calendar', 14);
const PHOTO_ICON = icon('photo', 15);
const CHECK_ICON = icon('check', 14), DELETE_ICON = icon('close', 14);
const PHOTO_BUTTON = `<button class="task-photo" data-task-photo="true" type="button" title="Прикрепить фото" aria-label="Прикрепить фото">${PHOTO_ICON}</button>`;
const DRAG_HANDLE = '<button class="task-drag" data-task-drag="true" type="button" title="Перетащить задачу" aria-label="Перетащить задачу">' + icon('drag', 14) + '</button>';
// Стрелочка справа от задачи: раскрывает «дополнение» — поясняющий текст под задачей.
const MORE_BUTTON = '<button class="task-more" data-task-more="true" type="button" title="Дополнение к задаче" aria-label="Дополнение к задаче">' + icon('right', 15) + '</button>';
const newId = () => crypto.randomUUID();
const pad = n => String(n).padStart(2, '0');
const sample = {
  folders: [{ id: 'notes', name: 'Заметки' }, { id: 'ideas', name: 'Идеи' }],
  notes: [{ id: 'welcome', folderId: 'notes', title: 'Добро пожаловать в Клевер', body: '# Первые шаги\n\n- [ ] Создать первую заметку\n- [ ] Добавить срок задаче\n- [ ] Закрепить заметку поверх окон', updatedAt: Date.now(), pinned: true }],
  settings: { theme: 'system' }, activeFolder: 'notes', activeNote: 'welcome'
};
let state = load();
let miniLink = null; // связь маленького окна с основным (см. mini.js)
state.expenses ??= []; // расходы по дням (см. expenses.js)
// Корзина: удалённые заметки хранятся 30 дней (только на этом устройстве)
state.trash = (state.trash || []).filter(n => Date.now() - (n.deletedAt || 0) < 30 * 86400000);
let renderingEditor = false; // заметка перерисовывается целиком — новые задачи не анимируем
let editorDirty = false, editorDirtyNote = null, editorNoteId = null; // editorNoteId — какая заметка сейчас в редакторе // набранный текст ещё не скопирован в заметку (см. commitEditor)
let saveTimer;
const $ = (s) => document.querySelector(s);
const els = { folderList: $('#folderList'), noteList: $('#noteList'), search: $('#searchInput'), title: $('#noteTitle'), editor: $('#editor'), breadcrumb: $('#breadcrumb'), indicator: $('#saveIndicator'), settings: $('#settingsView'), theme: $('#themeSelect'), pin: $('#pinWindowButton') };
function taskHtml(label = 'Новая задача', done = false) { return `<div class="task ${done ? 'done' : ''}" data-task="true" contenteditable="false">${DRAG_HANDLE}<button class="task-check" data-task-toggle="true" type="button" title="Отметить как готовую">${done ? CHECK_ICON : ''}</button><span class="task-label" data-task-label="true" title="Нажмите, чтобы изменить">${escapeHtml(label)}</span>${MORE_BUTTON}<button class="task-due" data-task-due="" type="button" title="Добавить дату и время" aria-label="Добавить дату и время">${CALENDAR_ICON}</button>${PHOTO_BUTTON}<button class="task-delete" data-task-delete="true" type="button" title="Удалить задачу" aria-label="Удалить задачу">${DELETE_ICON}</button></div>`; }
function normalizeTasks(content) { const box = document.createElement('div'); box.innerHTML = content || ''; box.querySelectorAll('button.task').forEach(old => { const replacement = document.createElement('div'); replacement.innerHTML = taskHtml(old.textContent.trim() || 'Новая задача', old.classList.contains('done')); old.replaceWith(replacement.firstChild); }); repairTasks(box); box.querySelectorAll('[data-task]').forEach(task => { task.classList.remove('task-enter', 'check-pop'); syncTaskNote(task); }); return box.innerHTML; }
// Починка задач. У исправной задачи кнопки идут в строгом порядке и без собственных стилей.
// Задача ломается, например, при копировании и вставке: браузер записывает в буфер текущие стили каждой
// кнопки, а кнопки удаления, срока и фото в этот момент скрыты (видны только при наведении) — после вставки
// они оставались скрытыми навсегда. Такую задачу собираем заново, сохраняя название, отметку, срок,
// дополнение и фото. Исправные задачи не трогаем, чтобы текст заметки не менялся зря.
function taskHealthy(task) {
  // Список — внутри функции: она вызывается при загрузке заметок, раньше, чем выполняются объявления ниже по файлу.
  const TASK_PARTS = ['task-drag', 'task-check', 'task-label', 'task-more', 'task-due', 'task-photo', 'task-delete'];
  if (task.hasAttribute('style')) return false;
  const kids = [...task.children];
  for (let i = 0; i < TASK_PARTS.length; i++) {
    const kid = kids[i];
    if (!kid || !(kid.classList.contains(TASK_PARTS[i]) || (TASK_PARTS[i] === 'task-label' && kid.classList.contains('task-edit')))) return false;
  }
  if (!kids.slice(TASK_PARTS.length).every(kid => kid.matches('.task-note,.task-note-edit,.task-photos'))) return false;
  return !task.querySelector('[style]:not(.task-note-edit)'); // поле дополнения само задаёт себе высоту
}
function rebuildTask(old) {
  const labelEl = old.querySelector('.task-label,[data-task-label],.task-edit');
  let label = (labelEl?.value ?? labelEl?.textContent ?? '').trim();
  if (!label) { const copy = old.cloneNode(true); copy.querySelectorAll('button,svg,.task-note,.task-note-edit,.task-photos').forEach(el => el.remove()); label = copy.textContent.trim(); }
  const holder = document.createElement('div');
  holder.innerHTML = taskHtml(label || 'Без названия', old.classList.contains('done'));
  const task = holder.firstChild;
  const due = old.querySelector('[data-task-due]')?.dataset.taskDue;
  if (due) task.querySelector('[data-task-due]').dataset.taskDue = due;
  const noteEl = old.querySelector('.task-note,.task-note-edit');
  const noteText = (noteEl?.value ?? noteEl?.textContent ?? '').replace(/\s+$/, '');
  if (noteText.trim()) {
    const note = document.createElement('div'); note.className = 'task-note'; note.dataset.taskNote = 'true'; note.title = 'Нажмите, чтобы изменить'; note.textContent = noteText;
    task.append(note);
    if (old.classList.contains('note-open')) task.classList.add('note-open');
  }
  const photos = [...old.querySelectorAll('img[data-img-id]')];
  if (photos.length) {
    const box = document.createElement('div'); box.className = 'task-photos';
    photos.forEach(img => { img.removeAttribute('style'); box.append(img); });
    task.append(box);
  }
  old.replaceWith(task);
  syncTaskNote(task);
  return task;
}
/** Чинит все повреждённые задачи внутри root. Возвращает true, если что-то изменилось. */
function repairTasks(root) {
  let changed = false;
  // Задача не может лежать внутри другой задачи — внутренние разбираем первыми.
  for (const task of [...root.querySelectorAll('[data-task]')].reverse()) {
    if (!task.isConnected && !root.contains(task)) continue;
    if (!taskHealthy(task)) { rebuildTask(task); changed = true; }
  }
  return changed;
}
// Дополнение хранится в <div class="task-note"> внутри задачи; класс has-note подсвечивает стрелочку.
function syncTaskNote(task) { if (!task.isConnected) task.querySelectorAll('.task-note-edit').forEach(area => area.remove()); const note = task.querySelector('.task-note'); const has = Boolean(note?.textContent.trim()); if (note && !has) note.remove(); task.classList.toggle('has-note', has); if (!has) task.classList.remove('note-open'); }
function toggleTaskNote(task, open = !task.classList.contains('note-open')) { if (!task) return; if (!open) { task.classList.remove('note-open'); saveEditor(); return; } task.classList.add('note-open'); if (!task.querySelector('.task-note')) editTaskNote(task); else saveEditor(); }
function editTaskNote(task) { if (!task || task.querySelector('.task-note-edit')) return; task.classList.add('note-open'); const note = task.querySelector('.task-note'); const area = document.createElement('textarea'); area.className = 'task-note-edit'; area.rows = 2; area.placeholder = 'Дополнение к задаче…'; area.setAttribute('aria-label', 'Дополнение к задаче'); area.value = note?.textContent || ''; const fit = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; }; area.oninput = fit; if (note) note.replaceWith(area); else task.insertBefore(area, task.querySelector('.task-photos')); fit(); area.focus(); area.setSelectionRange(area.value.length, area.value.length);
  const finish = (cancel = false) => { if (!area.isConnected) return; const text = (cancel ? note?.textContent || '' : area.value).replace(/\s+$/, ''); if (text.trim()) { const next = document.createElement('div'); next.className = 'task-note'; next.dataset.taskNote = 'true'; next.title = 'Нажмите, чтобы изменить'; next.textContent = text; area.replaceWith(next); } else area.remove(); syncTaskNote(task); saveEditor(); };
  area.onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); finish(true); } if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); finish(); } }; area.onblur = () => finish(); }
// Дата и время задачи хранятся в data-task-due (формат YYYY-MM-DDTHH:mm, местное время).
function formatDue(value) { const date = new Date(value); if (Number.isNaN(date.getTime())) return ''; const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); const day = new Date(date); day.setHours(0,0,0,0); const today = new Date(); today.setHours(0,0,0,0); const diff = Math.round((day - today) / 86400000); if (diff === 0) return `Сегодня, ${time}`; if (diff === 1) return `Завтра, ${time}`; if (diff === -1) return `Вчера, ${time}`; const opts = { day: 'numeric', month: 'short' }; if (date.getFullYear() !== today.getFullYear()) opts.year = 'numeric'; return `${date.toLocaleDateString('ru-RU', opts)}, ${time}`; }
// Кнопки задачи лежат в самой заметке, поэтому в старых заметках там прежние иконки. Меняем их только на экране:
// в заметку новые попадут при следующей правке, а синхронизация не увидит лишних изменений.
function refreshTaskIcons(root = els.editor) { const set = (button, html) => { if (button) button.innerHTML = html; }; root.querySelectorAll('[data-task]').forEach(task => { set(task.querySelector('[data-task-toggle]'), task.classList.contains('done') ? CHECK_ICON : ''); set(task.querySelector('[data-task-drag]'), icon('drag', 14)); set(task.querySelector('[data-task-more]'), icon('right', 15)); set(task.querySelector('[data-task-photo]'), PHOTO_ICON); set(task.querySelector('[data-task-delete]'), DELETE_ICON); }); }
function refreshDueChips(root = els.editor) { const now = Date.now(); root.querySelectorAll('[data-task-due]').forEach(chip => { const value = chip.dataset.taskDue; const task = chip.closest('[data-task]'); const has = Boolean(value) && !Number.isNaN(new Date(value).getTime()); chip.classList.toggle('has-date', has); chip.classList.toggle('overdue', has && !task?.classList.contains('done') && new Date(value).getTime() < now); chip.innerHTML = has ? `${CALENDAR_ICON}<span>${escapeHtml(formatDue(value))}</span>` : CALENDAR_ICON; chip.title = has ? 'Изменить дату и время' : 'Добавить дату и время'; }); }
function load() { try { const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || structuredClone(sample); const inboxIndex=saved.folders?.findIndex(folder=>folder.id==='inbox') ?? -1; if(inboxIndex>=0){ const hasNotesFolder=saved.folders.some(folder=>folder.id==='notes'); if(hasNotesFolder) saved.folders.splice(inboxIndex,1); else saved.folders[inboxIndex]={id:'notes',name:'Заметки'}; saved.notes.forEach(note=>{if(note.folderId==='inbox')note.folderId='notes';}); if(saved.activeFolder==='inbox')saved.activeFolder='notes'; } saved.notes.forEach(n => { n.content = normalizeTasks(n.content || markdown(n.body || '')); }); return saved; } catch { return structuredClone(sample); } }
let quotaWarned=false;
// Галочка в углу: появляется, когда правка сохранилась, и сама пропадает. Без правок (открыли другую заметку) не показываем.
let edited=false, savedTimer=0;
function showSaved(){ els.indicator.classList.add('visible'); clearTimeout(savedTimer); savedTimer=setTimeout(()=>els.indicator.classList.remove('visible'),1100); }
function persist() { commitEditor(); if(isMini){ miniLink?.sendNote(); return; } try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); quotaWarned=false; window.dispatchEvent(new Event('klever:saved')); if(edited){ edited=false; showSaved(); } return true; } catch (error) { if(!quotaWarned){ quotaWarned=true; alertDialog({ kicker:'СОХРАНЕНИЕ', title:'Не удалось сохранить', text:`Хранилище заметок переполнено или недоступно. Последние изменения могут потеряться.\n${error?.message || error}` }); } } }
window.addEventListener('klever:flush', () => { clearTimeout(saveTimer); persist(); });
// Метки удаления: чтобы при синхронизации удалённая заметка/папка не «воскресала» с другого устройства.
function markDeleted(kind,id){ state.deleted ??= { notes:{}, folders:{} }; state.deleted[kind] ??= {}; state.deleted[kind][id]=Date.now(); }
function scheduleSave() { edited=true; clearTimeout(saveTimer); saveTimer = setTimeout(persist, 350); }
function currentNote() { return state.notes.find(n => n.id === state.activeNote); }
function escapeHtml(text) { const div = document.createElement('div'); div.textContent = text; return div.innerHTML; }
function folderIcon() { return icon('folder').replace('class="icon"', 'class="icon folder-icon"'); }
function markdown(md) { let h = escapeHtml(md); h = h.replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>'); h = h.replace(/^### (.*)$/gm, '<h3>$1</h3>').replace(/^## (.*)$/gm, '<h2>$1</h2>').replace(/^# (.*)$/gm, '<h1>$1</h1>'); h = h.replace(/^&gt; (.*)$/gm, '<blockquote>$1</blockquote>'); h = h.replace(/^- \[([ xX])\] (.*)$/gm, (_, done, text) => taskHtml(text, done.toLowerCase() === 'x')).replace(/^- (.*)$/gm, '<li>$1</li>'); h = h.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>'); h = h.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>').replace(/_(.*?)_/g, '<em>$1</em>').replace(/`([^`]+)`/g, '<code>$1</code>'); return h.replace(/\n{2,}/g, '</p><p>').replace(/\n/g, '<br>'); }
function plainText(html) { const box = document.createElement('div'); box.innerHTML = html; return box.textContent || ''; }
// Поиск ищет сразу во всех папках; «Корзина» — отдельный раздел со списком удалённых заметок.
const TRASH='__trash', TRASH_DAYS=30;
const inTrash=()=>state.activeFolder===TRASH;
const folderName=id=>state.folders.find(f=>f.id===id)?.name||'Заметки';
const matches=(n,q)=>`${n.title} ${plainText(n.content || n.body)}`.toLowerCase().includes(q);
function listedNotes(q){ if(inTrash()) return (state.trash||[]).filter(n=>!q||matches(n,q)).sort((a,b)=>b.deletedAt-a.deletedAt); return state.notes.filter(n=>(q||n.folderId===state.activeFolder)&&(!q||matches(n,q))).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.updatedAt-a.updatedAt); }
// Строка списка: название, дата и начало текста. Текст берём из разметки заметки, поэтому запоминаем его до следующей правки.
const snippets=new Map();
function snippetOf(n){ const saved=snippets.get(n.id); if(saved&&saved.content===n.content) return saved.text; const text=cardParts(n,'').text.replace(/^• /,'').slice(0,90); snippets.set(n.id,{content:n.content,text}); return text; }
function noteRow(n,q){ return `<button class="nav-item note-row ${n.id===state.activeNote?'active':''}" data-note="${n.id}"><span class="nav-label">${escapeHtml(n.title||'Без названия')}</span>${n.pinned?icon('starOn',14):''}<span class="note-row-sub"><time>${rowDate(n.updatedAt)}</time>${escapeHtml(q?folderName(n.folderId):snippetOf(n)||'Пустая заметка')}</span></button>`; }
// Над заметкой — папка и дата правки: название и так крупно стоит ниже.
function crumb(n){ return `${folderName(n.folderId)} · изменена ${noteDate(n.updatedAt)}`; }
function rowDate(ts){ const d=new Date(ts), now=new Date(); return d.toDateString()===now.toDateString()?d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):d.toLocaleDateString('ru-RU',d.getFullYear()===now.getFullYear()?{day:'numeric',month:'short'}:{day:'2-digit',month:'2-digit',year:'2-digit'}); }
function render() {
  commitEditor(); // несохранённый набор — в заметку, прежде чем перерисовать редактор
  const q = els.search.value.trim().toLowerCase();
  const trashCount=(state.trash||[]).length;
  els.folderList.innerHTML = state.folders.map(f => `<button class="nav-item ${f.id === state.activeFolder && !q ? 'active' : ''}" data-folder="${f.id}">${folderIcon(f)}<span class="nav-label">${escapeHtml(f.name)}</span><span class="muted">${state.notes.filter(n => n.folderId === f.id).length}</span></button>`).join('')
    + (trashCount ? `<button class="nav-item trash-item ${inTrash() ? 'active' : ''}" data-trash-open>${icon('trash')}<span class="nav-label">Корзина</span><span class="muted">${trashCount}</span></button>` : '');
  const notes = listedNotes(q);
  els.noteList.innerHTML = inTrash() ? '<p class="muted" style="padding:8px">Заметки в корзине — справа</p>' : notes.length ? notes.map(n => noteRow(n,q)).join('') : `<p class="muted" style="padding:8px">${q ? 'Ничего не найдено' : 'Нет заметок'}</p>`;
  $('.notes-heading span').textContent = q ? 'Найдено во всех папках' : 'Заметки';
  const note = inTrash() ? null : currentNote();
  const overview=$('#folderOverview'), editorWrap=$('#editorWrap');
  if (!note) { els.title.value=''; els.editor.innerHTML=''; editorNoteId=null; els.title.disabled=true; els.editor.contentEditable='false'; editorWrap.classList.add('hidden'); overview.classList.remove('hidden'); renderFolderOverview(overview, notes, q); return; }
  editorWrap.classList.remove('hidden'); overview.classList.add('hidden');
  els.title.disabled=false; els.editor.contentEditable='true'; els.title.value=note.title; renderingEditor=true; els.editor.innerHTML=note.content || markdown(note.body); editorNoteId=note.id; queueMicrotask(()=>{ renderingEditor=false; }); refreshTaskIcons(); refreshDueChips(); hydrateImages(els.editor); els.breadcrumb.textContent=crumb(note);
}
// Открытая папка без выбранной заметки: карточки заметок, из которых можно выбрать нужную.
function noteDate(ts){ const d=new Date(ts); const today=new Date(); return d.toDateString()===today.toDateString()?`сегодня, ${d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}`:d.toLocaleDateString('ru-RU',{day:'numeric',month:'short',year:d.getFullYear()===today.getFullYear()?undefined:'numeric'}); }
// Подсветка найденного слова в тексте карточки
function highlight(text,q){ const safe=escapeHtml(text); if(!q) return safe; const re=new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),'gi'); return safe.replace(re,m=>`<mark>${m}</mark>`); }
function cardParts(n,q){ const box=document.createElement('div'); box.innerHTML=n.content||''; const tasks=box.querySelectorAll('[data-task]'); const done=box.querySelectorAll('[data-task].done').length;
  // Для поиска текст задач тоже нужен — берём их названия
  box.querySelectorAll('[data-task]').forEach(t=>t.replaceWith(` • ${t.querySelector('.task-label')?.textContent||''} `)); box.querySelectorAll('img,.task-photos').forEach(el=>el.remove()); box.querySelectorAll('p,div,h1,h2,h3,li,blockquote,pre,br').forEach(el=>el.after(' '));
  let text=(box.textContent||'').replace(/\s+/g,' ').trim();
  if(q){ const i=text.toLowerCase().indexOf(q); if(i>50) text='…'+text.slice(i-40); } // показываем кусок рядом с найденным
  return { tasks:tasks.length, done, text:text.slice(0,160), photos:(n.content||'').match(/data-img-id=/g)?.length||0 }; }
function renderFolderOverview(root, notes, q){
  if(inTrash()) return renderTrash(root, notes);
  const folder=state.folders.find(f=>f.id===state.activeFolder); els.breadcrumb.textContent=q?'Поиск':folder?.name||'Заметки';
  const cards=notes.map((n,index)=>{ const p=cardParts(n,q);
    return `<button type="button" class="note-card" style="--i:${Math.min(index,12)}" data-note="${n.id}"><span class="note-card-title">${n.pinned?`<span class="note-card-pin">${icon('starOn',16)}</span>`:''}${highlight(n.title||'Без названия',q)}</span><span class="note-card-text">${p.text?highlight(p.text,q):'<span class="muted">Пустая заметка</span>'}</span><span class="note-card-meta">${q?`<span class="note-card-folder">${icon('folder',15)} ${escapeHtml(folderName(n.folderId))}</span>`:''}<span>${noteDate(n.updatedAt)}</span>${p.tasks?`<span>${icon('checkbox',15)} ${p.done}/${p.tasks}</span>`:''}${p.photos?`<span>${icon('photo',15)} ${p.photos}</span>`:''}</span></button>`; }).join('');
  root.innerHTML=q
    ? `<div class="overview-head"><div><span class="dialog-kicker">ПОИСК ПО ВСЕМ ПАПКАМ</span><h2>«${escapeHtml(els.search.value.trim())}»</h2><p class="muted">${notes.length?`Найдено заметок: ${notes.length}`:'Ничего не найдено — попробуйте другое слово'}</p></div><button type="button" class="toolbar-button" data-search-clear>Сбросить поиск</button></div><div class="note-cards">${cards}</div>`
    : `<div class="overview-head"><div><span class="dialog-kicker">ПАПКА</span><h2>${escapeHtml(folder?.name||'Заметки')}</h2><p class="muted">${notes.length?`Заметок: ${notes.length} — выберите, какую открыть`:'В папке пока нет заметок'}</p></div><button type="button" class="new-note overview-new" data-overview-new>${icon('plus')} Новая заметка</button></div><div class="note-cards">${cards}</div>`; }
function renderTrash(root, notes){ els.breadcrumb.textContent='Корзина';
  const cards=notes.map((n,index)=>{ const p=cardParts(n,''); const left=Math.max(0,TRASH_DAYS-Math.floor((Date.now()-n.deletedAt)/86400000));
    return `<div class="note-card trash-card" style="--i:${Math.min(index,12)}"><span class="note-card-title">${escapeHtml(n.title||'Без названия')}</span><span class="note-card-text">${p.text?escapeHtml(p.text):'<span class="muted">Пустая заметка</span>'}</span><span class="note-card-meta"><span>${icon('folder',15)} ${escapeHtml(folderName(n.folderId))}</span><span>удалена ${noteDate(n.deletedAt)}</span><span>${left?`ещё ${left} дн.`:'удалится сегодня'}</span></span><span class="trash-actions"><button type="button" class="toolbar-button" data-trash-restore="${n.id}">${icon('restore',16)} Восстановить</button><button type="button" class="toolbar-button danger-text" data-trash-delete="${n.id}">Удалить навсегда</button></span></div>`; }).join('');
  root.innerHTML=`<div class="overview-head"><div><span class="dialog-kicker">КОРЗИНА</span><h2>Удалённые заметки</h2><p class="muted">${notes.length?`Хранятся ${TRASH_DAYS} дней, потом удаляются сами. Их можно вернуть.`:'Корзина пуста'}</p></div>${notes.length?'<button type="button" class="toolbar-button danger-text" data-trash-empty>Очистить корзину</button>':''}</div><div class="note-cards">${cards}</div>`; }
function restoreFromTrash(id){ const item=(state.trash||[]).find(n=>n.id===id); if(!item) return; const { deletedAt, ...note }=item; if(!state.folders.some(f=>f.id===note.folderId)) note.folderId=state.folders[0].id;
  note.updatedAt=Date.now(); // свежее метки удаления — при синхронизации заметка вернётся и на другом устройстве
  state.trash=state.trash.filter(n=>n.id!==id); state.notes.unshift(note); if(!state.trash.length) state.activeFolder=note.folderId; persist(); render(); }
async function deleteForever(id){ const item=(state.trash||[]).find(n=>n.id===id); if(!item) return; const ok=await confirmDialog({kicker:'КОРЗИНА',title:'Удалить навсегда?',text:`Заметка «${item.title||'Без названия'}» будет удалена без возможности восстановления.`,okText:'Удалить навсегда',cancelText:'Оставить',danger:true}); if(!ok) return; state.trash=state.trash.filter(n=>n.id!==id); if(!state.trash.length) state.activeFolder=state.folders[0].id; persist(); render(); }
async function emptyTrash(){ const n=(state.trash||[]).length; if(!n) return; const ok=await confirmDialog({kicker:'КОРЗИНА',title:'Очистить корзину?',text:`Заметок в корзине: ${n}. Они будут удалены без возможности восстановления.`,okText:'Очистить',cancelText:'Оставить',danger:true}); if(!ok) return; state.trash=[]; state.activeFolder=state.folders[0].id; persist(); render(); }
document.addEventListener('click',e=>{ const r=e.target.closest('[data-trash-restore]'); if(r) return restoreFromTrash(r.dataset.trashRestore); const d=e.target.closest('[data-trash-delete]'); if(d) return deleteForever(d.dataset.trashDelete); if(e.target.closest('[data-trash-empty]')) return emptyTrash(); if(e.target.closest('[data-trash-open]')){ state.activeFolder=TRASH; state.activeNote=null; els.search.value=''; if(view!=='notes') setView('notes'); else render(); persist(); setDrawer(false); } if(e.target.closest('[data-search-clear]')){ els.search.value=''; render(); } });
document.addEventListener('click',e=>{ const card=e.target.closest('#folderOverview [data-note]'); if(card){ selectNote(card.dataset.note); return; } if(e.target.closest('[data-overview-new]')) createNote(); });
// Вкладки «Заметки» и «Календарь»
let view='notes';
const calendar=createCalendar({ root:$('#calendarView'), getNotes:()=>state.notes, getFolders:()=>state.folders, openTask, toggleTask:toggleCalendarTask, addTask:openDayTask,
  getExpenses:()=>state.expenses, openExpenses:day=>expensesUI.open(day), getMode:()=>state.settings.calendarMode||'tasks',
  getPeriod:()=>state.settings.expensePeriod||'month', setPeriod:value=>{ state.settings.expensePeriod=value; persist(); },
  getBudget:()=>state.settings.expenseBudget||0, setBudget:value=>{ state.settings.expenseBudget=value; persist(); expensesUI.refresh(); calendar.render(); } });
function setView(next){ commitEditor(); view=next; document.body.dataset.view=next; paintSections(); if(next==='calendar'){ els.breadcrumb.textContent=state.settings.calendarMode==='expenses'?'Расходы':'Календарь'; calendar.render(); } else if(next==='settings') openSettings(); else render(); }
// Разделы. «Расходы» живут на вкладке календаря, её режим хранится в settings.calendarMode.
function paintSections(){ const now=view!=='calendar'?view:state.settings.calendarMode==='expenses'?'expenses':'calendar'; document.querySelectorAll('[data-section]').forEach(tab=>{ const active=tab.dataset.section===now; tab.classList.toggle('active',active); if(active) tab.setAttribute('aria-current','page'); else tab.removeAttribute('aria-current'); }); }
document.querySelector('.view-tabs').onclick=e=>{ const section=e.target.closest('[data-section]')?.dataset.section; if(!section) return; setDrawer(false);
  if(section==='notes'){ if(view==='notes'&&isMobile&&(state.activeNote||inTrash())){ if(inTrash()) state.activeFolder=state.folders[0].id; state.activeNote=null; render(); persist(); } else if(view!=='notes') setView('notes'); return; } // на телефоне повторное нажатие ведёт к списку
  state.settings.calendarMode=section==='expenses'?'expenses':'tasks'; setView('calendar'); persist(); };
// Правка задач заметки из календаря, не открывая её. Редактор перечитает заметку при возврате в «Заметки».
function editNoteContent(note,change){ commitEditor(); const box=document.createElement('div'); box.innerHTML=note.content||''; if(change(box)===false) return; note.content=serializeContent(box); note.updatedAt=Date.now(); edited=true; persist(); }
function toggleCalendarTask(task){ const note=state.notes.find(n=>n.id===task.noteId); if(!note) return calendar.render();
  editNoteContent(note,box=>{ const same=el=>el?.querySelector('[data-task-due]')?.dataset.taskDue===task.due&&el.querySelector('.task-label')?.textContent.trim()===task.label; const all=[...box.querySelectorAll('[data-task]')]; const el=same(all[task.index])?all[task.index]:all.find(same); if(!el) return false;
    const done=!task.done, toggle=el.querySelector('[data-task-toggle]'); el.classList.toggle('done',done); toggle.innerHTML=done?CHECK_ICON:''; toggle.title=done?'Отметить как незавершённую':'Отметить как готовую'; });
  calendar.render(); }
// Новая задача из календаря всегда лежит в заметке: в выбранной или в «Делах», которые создаются при первой надобности.
const dayTask={ dialog:$('#dayTaskDialog'), name:$('#dayTaskName'), date:$('#dayTaskDate'), time:$('#dayTaskTime'), note:$('#dayTaskNote') };
function openDayTask(day){ const now=new Date(), isToday=now.toDateString()===day.toDateString();
  dayTask.name.value=''; dayTask.date.value=`${day.getFullYear()}-${pad(day.getMonth()+1)}-${pad(day.getDate())}`; dayTask.time.value=isToday?(now.getHours()<23?`${pad(now.getHours()+1)}:00`:'23:59'):'09:00';
  const own=state.notes.find(n=>n.id===state.settings.calendarNote)||state.notes.find(n=>n.title==='Дела');
  dayTask.note.innerHTML=(state.notes.some(n=>n.title==='Дела')?'':'<option value="">Дела (новая заметка)</option>')+state.notes.map(n=>`<option value="${n.id}">${escapeHtml(n.title||'Без названия')}</option>`).join('');
  dayTask.note.value=own?.id||''; dayTask.dialog.showModal(); setTimeout(()=>dayTask.name.focus(),0); }
$('#dayTaskForm').onsubmit=e=>{ e.preventDefault(); const label=dayTask.name.value.trim(); if(!label){ dayTask.name.focus(); return; }
  let note=state.notes.find(n=>n.id===dayTask.note.value);
  if(!note){ note={id:newId(),folderId:state.folders[0].id,title:'Дела',content:'',updatedAt:Date.now(),pinned:false}; state.notes.unshift(note); }
  state.settings.calendarNote=note.id;
  editNoteContent(note,box=>{ const holder=document.createElement('div'); holder.innerHTML=taskHtml(label); const el=holder.firstChild; el.querySelector('[data-task-due]').dataset.taskDue=`${dayTask.date.value}T${dayTask.time.value||'09:00'}`; const last=[...box.children].filter(c=>c.matches('[data-task]')).at(-1); if(last) last.after(el); else { box.append(el); el.insertAdjacentHTML('afterend','<p><br></p>'); } });
  const [y,m,d]=dayTask.date.value.split('-').map(Number); dayTask.dialog.close(); renderNoteList(); calendar.showDay(new Date(y,m-1,d)); };
$('#dayTaskClose').onclick=$('#dayTaskCancel').onclick=()=>dayTask.dialog.close();
dayTask.dialog.addEventListener('click',e=>{ if(e.target===dayTask.dialog) dayTask.dialog.close(); });
function openTask(task){ if(!task) return; state.activeNote=task.noteId; const n=currentNote(); if(!n) return; state.activeFolder=n.folderId; persist(); setView('notes'); const target=[...els.editor.querySelectorAll('[data-task]')].find(t=>t.querySelector('[data-task-due]')?.dataset.taskDue===task.due && t.querySelector('.task-label')?.textContent.trim()===task.label); if(target){ target.scrollIntoView({block:'center',behavior:'smooth'}); target.classList.add('flash'); setTimeout(()=>target.classList.remove('flash'),1600); } }
function selectNote(id) { state.activeNote=id; const n=currentNote(); state.activeFolder=n.folderId; if(view!=='notes') setView('notes'); else render(); persist(); } // без фокуса: на телефоне не выскакивает клавиатура
function createNote() { if(view!=='notes') setView('notes'); if(inTrash()||!state.folders.some(f=>f.id===state.activeFolder)) state.activeFolder=state.folders[0].id; els.search.value=''; const note={id:newId(),folderId:state.activeFolder,title:'Без названия',content:'<p><br></p>',updatedAt:Date.now(),pinned:false}; state.notes.unshift(note); state.activeNote=note.id; render(); persist(); els.title.select(); }
// Цитата, заголовок и код работают как переключатели: повторное нажатие возвращает обычный текст.
function currentBlock(tag){ const sel=document.getSelection(); let node=sel.anchorNode; if(!node||!els.editor.contains(node)) return null; if(node.nodeType!==1) node=node.parentElement; const block=node.closest(tag); return block&&els.editor.contains(block)?block:null; }
function unwrapBlock(block){ const sel=document.getSelection(); const anchor=sel.anchorNode, offset=sel.anchorOffset; const frag=document.createDocumentFragment(); const hasBlocks=[...block.childNodes].some(n=>n.nodeType===1&&/^(P|DIV|H[1-6]|UL|OL|PRE|BLOCKQUOTE)$/.test(n.tagName)); if(hasBlocks){ while(block.firstChild) frag.appendChild(block.firstChild); } else { const p=document.createElement('p'); while(block.firstChild) p.appendChild(block.firstChild); if(!p.childNodes.length) p.innerHTML='<br>'; frag.appendChild(p); } block.replaceWith(frag); if(anchor&&els.editor.contains(anchor)){ try{ const r=document.createRange(); r.setStart(anchor,Math.min(offset,anchor.nodeType===3?anchor.length:anchor.childNodes.length)); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }catch{} } }
function toggleBlock(tag){ const block=currentBlock(tag); if(block) unwrapBlock(block); else document.execCommand('formatBlock', false, tag); }
function insertFormat(button) { const n=currentNote(); if (!n) return; els.editor.focus(); const prefix=button.dataset.prefix, wrap=button.dataset.wrap; if (wrap === '**') document.execCommand('bold'); else if (wrap === '_') document.execCommand('italic'); else if (wrap === '`') toggleBlock('pre'); else if (prefix === '# ') toggleBlock('h2'); else if (prefix === '- ') document.execCommand('insertUnorderedList'); else if (prefix === '> ') toggleBlock('blockquote'); else if (prefix === '- [ ] ') insertTasks(); n.content=serializeContent(els.editor); n.updatedAt=Date.now(); scheduleSave(); }
// Enter в цитате: новая строка остаётся в той же цитате, а не начинает вторую рядом.
// Enter на пустой последней строке выходит из цитаты в обычный текст.
els.editor.addEventListener('beforeinput',e=>{
  if(e.inputType!=='insertParagraph'||e.target!==els.editor||e.defaultPrevented) return;
  const quote=currentBlock('blockquote'), sel=document.getSelection(); if(!quote||currentBlock('li')) return;
  e.preventDefault();
  if(!sel.isCollapsed||!onEmptyLastLine(quote,sel)){ document.execCommand('insertLineBreak'); return; }
  if(quote.textContent.trim()){ document.execCommand('delete'); document.execCommand('insertParagraph'); }
  const last=currentBlock('blockquote'), line=currentBlock('blockquote > p, blockquote > div');
  // Цитата из вставленных абзацев: наружу выходит только пустая строка, остальное остаётся цитатой.
  if(line&&line.parentElement.children.length>1){ line.parentElement.after(line); placeCaret(line,false); } else if(last) unwrapBlock(last);
  saveEditor(); });
function onEmptyLastLine(block,sel){ const part=(toCaret)=>{ const r=document.createRange(); r.selectNodeContents(block); if(toCaret) r.setEnd(sel.anchorNode,sel.anchorOffset); else r.setStart(sel.anchorNode,sel.anchorOffset); const box=document.createElement('div'); box.append(r.cloneContents()); return box; };
  const before=part(true), after=part(false); if(after.textContent.trim()||after.querySelectorAll('br').length>1||after.querySelector('img')) return false;
  let tail=before.lastChild; while(tail&&(tail.nodeType===3?!tail.textContent:tail.lastChild)) tail=tail.nodeType===3?tail.previousSibling:tail.lastChild;
  return !tail||tail.nodeName==='BR'||(!before.textContent.trim()&&!before.querySelector('img')); }
// Кнопка чек-листа: если текст уже написан (выделен или в текущей строке) — он становится названием задачи.
// Несколько строк — несколько задач. Пустая строка — обычная «Новая задача».
// Повторное нажатие работает как переключатель: задача снова становится обычным текстом
// (название — строкой, дополнение — строкой ниже, фото остаются под ними).
let lastTask=null; // задача, которой коснулись последней (курсор внутрь задачи поставить нельзя)
els.editor.addEventListener('pointerdown',e=>{ lastTask=e.target.closest('[data-task]'); });
els.editor.addEventListener('keydown',e=>{ if(!e.target.closest?.('.task-edit,.task-note-edit')) lastTask=null; });
// Backspace/Delete рядом с задачей: браузер по умолчанию удаляет всю задачу (она «нередактируемая»).
// Вместо этого убираем только пустую строку, а задача остаётся на месте.
function placeCaret(el, atEnd){ const r=document.createRange(); r.selectNodeContents(el); r.collapse(!atEnd); const s=document.getSelection(); s.removeAllRanges(); s.addRange(r); }
// Пустой ли узел верхнего уровня (пустая строка, одинокий перенос или пустой текст)
const blankNode=n=>n&&(n.nodeType===3?!n.textContent.trim():n.nodeType===1&&!n.matches('[data-task]')&&(n.tagName==='BR'||(!(n.textContent||'').trim()&&!n.querySelector('img,[data-task]'))));
const isTask=n=>n?.nodeType===1&&n.matches('[data-task]');
function sibling(n,dir){ let s=dir<0?n.previousSibling:n.nextSibling; while(s&&s.nodeType===3&&!s.textContent.trim()&&s!==n) s=dir<0?s.previousSibling:s.nextSibling; return s; }
els.editor.addEventListener('keydown',e=>{ if((e.key==='Backspace'||e.key==='Delete')&&e.target===els.editor) guardTaskDelete(e,e.key==='Backspace'); });
// Клавиатуры Android часто не присылают keydown для ⌫ — ловим само удаление
els.editor.addEventListener('beforeinput',e=>{ if(e.target!==els.editor||e.defaultPrevented) return; if(e.inputType==='deleteContentBackward'||e.inputType==='deleteWordBackward') guardTaskDelete(e,true); else if(e.inputType==='deleteContentForward'||e.inputType==='deleteWordForward') guardTaskDelete(e,false); });
function guardTaskDelete(e,back){
  const sel=document.getSelection(); if(!sel.rangeCount) return;
  const range=sel.getRangeAt(0);
  if(!sel.isCollapsed){ // выделение, задевающее задачу, задачи не удаляет — только текст
    if([...els.editor.querySelectorAll('[data-task]')].some(t=>range.intersectsNode(t))&&!range.toString().trim()){ e.preventDefault(); }
    return; }
  // Узел верхнего уровня, в котором стоит курсор (или соседи, если курсор прямо в редакторе)
  let node, prev, next;
  if(range.startContainer===els.editor){
    const kids=els.editor.childNodes, i=range.startOffset;
    node=null; prev=kids[i-1]||null; next=kids[i]||null;
    while(prev&&prev.nodeType===3&&!prev.textContent.trim()) prev=prev.previousSibling;
    while(next&&next.nodeType===3&&!next.textContent.trim()) next=next.nextSibling;
    if(back&&blankNode(prev)&&!isTask(prev)){ node=prev; prev=sibling(node,-1); }
    else if(!back&&blankNode(next)){ node=next; next=sibling(node,1); }
  } else {
    node=range.startContainer; while(node.parentNode!==els.editor) node=node.parentNode;
    if(isTask(node)) return;
    prev=sibling(node,-1); next=sibling(node,1);
    const probe=document.createRange(); probe.selectNodeContents(node);
    if(back){ probe.setEnd(range.startContainer,range.startOffset); } else { probe.setStart(range.startContainer,range.startOffset); }
    const edge=!probe.toString()&&!(probe.cloneContents().querySelector?.('img'));
    if(!edge) return; // курсор внутри текста — обычное удаление символа
  }
  const neighbour=back?prev:next;
  if(!isTask(neighbour)) return;
  // Рядом задача: браузер удалил бы её целиком. Не даём.
  e.preventDefault();
  if(!node||!blankNode(node)) return;
  // Пустую строку между задачами убираем; последнюю строку под задачами оставляем, чтобы было где писать.
  const other=back?next:prev;
  if(!other) return;
  const caretTarget=[...els.editor.children].slice([...els.editor.children].indexOf(other.nodeType===1?other:other.parentElement)).find(el=>!isTask(el)&&el!==node);
  node.remove();
  if(caretTarget) placeCaret(caretTarget,false);
  saveEditor(); lastTask=null;
}
function untask(task){ const label=task.querySelector('.task-label,.task-edit'); const text=(label?.value ?? label?.textContent ?? '').trim(); const note=task.querySelector('.task-note,.task-note-edit'); const noteText=(note?.value ?? note?.textContent ?? '').trim(); const parts=[]; const p=document.createElement('p'); p.textContent=text; if(!text) p.innerHTML='<br>'; parts.push(p); noteText.split(/\r?\n/).filter(s=>s.trim()).forEach(line=>{ const q=document.createElement('p'); q.textContent=line; parts.push(q); }); const imgs=[...task.querySelectorAll('.task-photos img')]; if(imgs.length){ const box=document.createElement('p'); imgs.forEach(img=>box.appendChild(img)); parts.push(box); } task.replaceWith(...parts); return p; }
function caretToEnd(node){ const sel=document.getSelection(); const r=document.createRange(); r.selectNodeContents(node); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
function removeTaskAtCaret(){ const sel=document.getSelection();
  if(sel.rangeCount&&!sel.isCollapsed){ const range=sel.getRangeAt(0); const hit=[...els.editor.querySelectorAll('[data-task]')].filter(t=>range.intersectsNode(t)); if(hit.length){ let last; hit.forEach(t=>{ last=untask(t); }); caretToEnd(last); return true; } }
  if(lastTask?.isConnected&&els.editor.contains(lastTask)){ const p=untask(lastTask); lastTask=null; caretToEnd(p); return true; }
  // Курсор на строке под задачей задачу не убирает — кнопка добавит новую.
  return false; }
function insertTasks(){ if(removeTaskAtCaret()) return; const sel=document.getSelection(); const lines=t=>t.split(/\r?\n/).map(s=>s.trim()).filter(Boolean); const caretAfter=node=>{ const r=document.createRange(); r.setStart(node,0); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); };
  if(sel.rangeCount&&!sel.isCollapsed&&els.editor.contains(sel.anchorNode)){ const list=lines(sel.toString()); if(list.length){ document.execCommand('insertHTML',false,`${list.map(l=>taskHtml(l)).join('')}<p><br></p>`); return; } }
  let block=sel.anchorNode&&els.editor.contains(sel.anchorNode)?(sel.anchorNode.nodeType===1?sel.anchorNode:sel.anchorNode.parentElement).closest('p,h1,h2,h3,li,blockquote,div:not([data-task])'):null;
  if(block&&(block===els.editor||!els.editor.contains(block))) block=null;
  if(!block&&sel.anchorNode&&els.editor.contains(sel.anchorNode)&&(sel.anchorNode.textContent||'').trim()){ document.execCommand('formatBlock',false,'p'); const a=sel.anchorNode; block=(a.nodeType===1?a:a.parentElement).closest('p'); if(block&&!els.editor.contains(block)) block=null; }
  const list=block?lines(block.innerText||block.textContent||''):[];
  if(!block||!list.length||block.closest('[data-task]')){ document.execCommand('insertHTML',false,`${taskHtml()}<p><br></p>`); return; }
  const holder=document.createElement('div'); holder.innerHTML=list.map(l=>taskHtml(l)).join(''); const after=document.createElement('p'); after.innerHTML='<br>';
  const target=block.tagName==='LI'&&block.parentElement.children.length===1?block.parentElement:block;
  if(block.tagName==='LI'&&target===block){ const ul=block.parentElement; const items=[...ul.children]; const idx=items.indexOf(block); const rest=items.slice(idx+1); block.remove(); const tail=rest.length?document.createElement(ul.tagName):null; rest.forEach(li=>tail.appendChild(li)); ul.after(...holder.childNodes, after, ...(tail?[tail]:[])); if(!ul.children.length) ul.remove(); }
  else target.replaceWith(...holder.childNodes, after);
  caretAfter(after); }
function applyTheme() { document.documentElement.dataset.theme = state.settings.theme === 'system' ? '' : state.settings.theme; document.documentElement.dataset.palette = state.settings.palette || 'violet'; }
$('#newNoteButton').onclick=createNote;
const folderDialog=$('#folderDialog'), folderForm=$('#folderForm'), folderNameInput=$('#folderNameInput'), folderNameError=$('#folderNameError');
let renamingFolder=null; // папка, которую переименовываем; null — создаём новую
function openFolderDialog(folder=null){ renamingFolder=folder; $('#folderDialogTitle').textContent=folder?'Переименовать папку':'Новая папка'; $('#folderDialogText').textContent=folder?`Сейчас папка называется «${folder.name}».`:'Название потом можно изменить.'; $('#folderSubmitButton').textContent=folder?'Сохранить':'Создать папку'; folderNameInput.value=folder?.name||''; folderNameError.classList.add('hidden'); folderDialog.showModal(); setTimeout(()=>{folderNameInput.focus();folderNameInput.select();},0); }
async function deleteFolder(folder){ if(state.folders.length<=1){ confirmDialog({kicker:'ПАПКИ',title:'Это последняя папка',text:'Хотя бы одна папка должна остаться. Создайте другую папку, а потом удалите эту.',okText:'Понятно',showCancel:false}); return; }
  const notes=state.notes.filter(n=>n.folderId===folder.id); const target=state.folders.find(f=>f.id!==folder.id&&f.id==='notes')||state.folders.find(f=>f.id!==folder.id);
  const text=notes.length?`Заметки из неё (${notes.length}) не пропадут — они переедут в папку «${target.name}».`:'Папка пустая.';
  const ok=await confirmDialog({kicker:'УДАЛЕНИЕ ПАПКИ',title:`Удалить «${folder.name}»?`,text,okText:'Удалить папку',cancelText:'Оставить',danger:true}); if(!ok||!state.folders.includes(folder)) return;
  notes.forEach(n=>{n.folderId=target.id;n.updatedAt=Date.now();}); state.folders=state.folders.filter(f=>f!==folder); markDeleted('folders',folder.id); if(state.activeFolder===folder.id){ state.activeFolder=target.id; } persist(); render(); }
function closeFolderDialog(){ folderDialog.close(); }
$('#newFolderButton').onclick=()=>openFolderDialog();
$('#cancelFolderButton').onclick=closeFolderDialog;
$('#cancelFolderButtonSecondary').onclick=closeFolderDialog;
folderForm.onsubmit=event=>{ event.preventDefault(); const name=folderNameInput.value.trim(); if(!name){folderNameError.classList.remove('hidden');folderNameInput.focus();return;} if(renamingFolder){ renamingFolder.name=name; renamingFolder.updatedAt=Date.now(); renamingFolder=null; persist(); render(); closeFolderDialog(); return; } const f={id:newId(),name,updatedAt:Date.now()};state.folders.push(f);state.activeFolder=f.id;createNote();persist();closeFolderDialog(); };
els.folderList.onclick=e=>{const b=e.target.closest('[data-folder]');if(b){state.activeFolder=b.dataset.folder; state.activeNote=null; els.search.value=''; /* открываем папку со списком, а не последнюю заметку */ if(view!=='notes')setView('notes');else render();persist();}};
els.noteList.onclick=e=>{const b=e.target.closest('[data-note]');if(b)selectNote(b.dataset.note);};
let searchTimer=0; els.search.oninput=()=>{ clearTimeout(searchTimer); searchTimer=setTimeout(render,180); }; // ищем, когда пауза в наборе, а не на каждую букву
els.title.oninput=()=>{const n=currentNote();n.title=els.title.value;n.updatedAt=Date.now();els.breadcrumb.textContent=crumb(n);scheduleSave();renderNoteList();};
function renderNoteList(){ if(inTrash()) return; const q=els.search.value.trim().toLowerCase(); const notes=listedNotes(q); els.noteList.innerHTML=notes.length?notes.map(n=>noteRow(n,q)).join(''):`<p class="muted" style="padding:8px">${q?'Ничего не найдено':'Нет заметок'}</p>`; }
// Набор текста: раньше на каждую букву копировалась вся заметка (тормозило на длинных заметках).
// Теперь помечаем «есть изменения», а копию делаем один раз — при сохранении, перед перерисовкой или синхронизацией.
function commitEditor(){ if(!editorDirty) return; editorDirty=false; const n=state.notes.find(x=>x.id===editorDirtyNote); editorDirtyNote=null; if(n&&n.id===editorNoteId) n.content=serializeContent(els.editor); } // в редакторе всё ещё эта заметка — забираем текст
els.editor.oninput=e=>{ if(e.target.closest?.('.task-edit,.task-note-edit')) return; const n=currentNote(); if(!n) return; editorDirty=true; editorDirtyNote=n.id; n.updatedAt=Date.now(); scheduleSave(); }; // поля названия/дополнения сохраняются сами при выходе
// Телефон может «убить» свёрнутое приложение — сохраняем сразу, как только его свернули.
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='hidden'){ clearTimeout(saveTimer); persist(); } });
// Кнопки панели не забирают фокус у текста: на телефоне клавиатура остаётся открытой
document.querySelector('.format-bar').addEventListener('mousedown',e=>{ if(e.target.closest('button')) e.preventDefault(); });
document.querySelector('.format-bar').onclick=e=>{const b=e.target.closest('[data-wrap],[data-prefix]');if(b)insertFormat(b);};
function saveEditor() { const n=currentNote(); if (!n) return; editorDirty=false; n.content=serializeContent(els.editor); n.updatedAt=Date.now(); scheduleSave(); }
// Фото: вставка из буфера (Ctrl+V), перетаскивание файлов и кнопка на панели.
const imageFiles=list=>[...(list||[])].filter(file=>file.type.startsWith('image/'));
async function insertImages(files, range){ const n=currentNote(); if(!n||!files.length) return; let html=''; for(const file of files){ try{ html+=await storeImage(file); }catch(error){ alertDialog({kicker:'ФОТО',title:'Не удалось добавить фото',text:`Файл «${file.name||'из буфера'}» не получилось прочитать.\n${error?.message||error}`}); } } if(!html) return; if(currentNote()!==n) return; els.editor.focus(); const sel=document.getSelection(); if(range){ sel.removeAllRanges(); sel.addRange(range); } else if(!els.editor.contains(sel.anchorNode)){ const end=document.createRange(); end.selectNodeContents(els.editor); end.collapse(false); sel.removeAllRanges(); sel.addRange(end); } document.execCommand('insertHTML',false,`${html}<p><br></p>`); saveEditor(); }
els.editor.addEventListener('paste',e=>{ const files=imageFiles(e.clipboardData?.files); if(files.length){ e.preventDefault(); const sel=document.getSelection(); insertImages(files, sel.rangeCount?sel.getRangeAt(0).cloneRange():null); return; } // HTML с картинками в base64 переносим в базу после вставки
  setTimeout(async()=>{ if(await adoptInlineImages(els.editor)) saveEditor(); },0); });
// Вставленные и перетащенные задачи чиним сразу (см. repairTasks), не дожидаясь следующего открытия заметки.
els.editor.addEventListener('input',e=>{ if((e.inputType==='insertFromPaste'||e.inputType==='insertFromDrop')&&repairTasks(els.editor)){ refreshDueChips(); saveEditor(); } });
els.editor.addEventListener('dragover',e=>{ if([...(e.dataTransfer?.items||[])].some(item=>item.kind==='file')) e.preventDefault(); });
els.editor.addEventListener('drop',e=>{ const files=imageFiles(e.dataTransfer?.files); if(!files.length) return; e.preventDefault(); const dropTask=e.target.closest?.('[data-task]'); if(dropTask){ attachTaskPhotos(dropTask,files); return; } const pos=document.caretRangeFromPoint?.(e.clientX,e.clientY); insertImages(files,pos); });
const imageInput=$('#imageInput');
$('#insertImageButton').onclick=()=>{ imageInput._task=null; const sel=document.getSelection(); imageInput._range=els.editor.contains(sel.anchorNode)&&sel.rangeCount?sel.getRangeAt(0).cloneRange():null; imageInput.click(); };
imageInput.onchange=()=>{ const files=imageFiles(imageInput.files); if(imageInput._task) attachTaskPhotos(imageInput._task,files); else insertImages(files, imageInput._range); imageInput._task=null; imageInput.value=''; };
// Фото у задач чек-листа: миниатюры под задачей, клик — просмотр.
function pickTaskPhotos(task){ imageInput._task=task; imageInput.click(); }
async function attachTaskPhotos(task, files){ if(!files.length||!task.isConnected) return; let html=''; for(const file of files){ try{ html+=await storeImage(file); }catch(error){ alertDialog({kicker:'ФОТО',title:'Не удалось добавить фото',text:`Файл «${file.name||'из буфера'}» не получилось прочитать.\n${error?.message||error}`}); } } if(!html||!task.isConnected) return; let box=task.querySelector('.task-photos'); if(!box){ box=document.createElement('div'); box.className='task-photos'; task.appendChild(box); } box.insertAdjacentHTML('beforeend',html); saveEditor(); }
function removePhoto(img){ const box=img.closest('.task-photos'); img.remove(); if(box&&!box.querySelector('img')) box.remove(); saveEditor(); }
const viewer=$('#imageViewer'), viewerImg=$('#imageViewerImg');
function openViewer(img){ viewerImg.src=img.src; viewer.showModal(); }
viewer.addEventListener('click',()=>viewer.close());
// Старые заметки, где фото уже лежат в base64, переводим на новое хранение и чистим неиспользуемые картинки.
if(!isMini) (async()=>{ let changed=false; for(const note of state.notes){ if(!note.content?.includes('src="data:image/')) continue; const box=document.createElement('div'); box.innerHTML=note.content; if(await adoptInlineImages(box)){ note.content=serializeContent(box); changed=true; } } if(changed){ persist(); render(); } cleanupImages([...state.notes, ...(state.trash||[])]); })(); // фото заметок из корзины не трогаем
async function openDeleteTaskDialog(task){ const name=task.querySelector('.task-label')?.textContent || 'Без названия'; const ok=await confirmDialog({ kicker:'УДАЛЕНИЕ ЗАДАЧИ', title:'Удалить задачу?', text:`Задача «${name}» будет удалена из заметки. Это действие нельзя отменить.`, okText:'Удалить задачу', cancelText:'Оставить', danger:true }); if(ok&&task.isConnected){task.remove();saveEditor();} }
function editTaskLabel(label) { const task = label.closest('[data-task]'); if (!task || task.querySelector('.task-edit')) return; const input=document.createElement('input'); input.className='task-edit'; input.value=label.textContent.trim(); input.setAttribute('aria-label','Название задачи'); label.replaceWith(input); input.focus(); input.select(); const finish=(cancel=false)=>{ const next=document.createElement('span'); next.className='task-label'; next.dataset.taskLabel='true'; next.title='Нажмите, чтобы изменить'; next.textContent=cancel ? label.textContent : (input.value.trim() || 'Без названия'); input.replaceWith(next); saveEditor(); }; input.onkeydown=event=>{ if(event.key==='Enter'){event.preventDefault();finish();} if(event.key==='Escape'){event.preventDefault();finish(true);} }; input.onblur=()=>finish(); }
const dueDialog=$('#taskDueDialog'), dueForm=$('#taskDueForm'), dueDateInput=$('#taskDueDate'), dueTimeInput=$('#taskDueTime'), dueTaskName=$('#taskDueName'); let dueChip=null;
function openDueDialog(chip){ dueChip=chip; const task=chip.closest('[data-task]'); dueTaskName.textContent=`«${task.querySelector('.task-label')?.textContent || 'Без названия'}»`; const current=chip.dataset.taskDue; let date=current?new Date(current):null; if(!date||Number.isNaN(date.getTime())){ date=new Date(); date.setHours(date.getHours()+1,0,0,0); } dueDateInput.value=`${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`; dueTimeInput.value=`${pad(date.getHours())}:${pad(date.getMinutes())}`; $('#clearTaskDueButton').classList.toggle('hidden',!current); dueDialog.showModal(); setTimeout(()=>dueDateInput.focus(),0); }
function closeDueDialog(){ dueChip=null; dueDialog.close(); }
function setDue(value){ if(dueChip?.isConnected){ dueChip.dataset.taskDue=value; refreshDueChips(); saveEditor(); } closeDueDialog(); }
dueForm.onsubmit=e=>{ e.preventDefault(); if(!dueDateInput.value){dueDateInput.focus();return;} setDue(`${dueDateInput.value}T${dueTimeInput.value||'09:00'}`); };
$('#clearTaskDueButton').onclick=()=>setDue('');
$('#cancelTaskDueButton').onclick=closeDueDialog; $('#cancelTaskDueButtonSecondary').onclick=closeDueDialog;
dueDialog.addEventListener('click',e=>{ if(e.target===dueDialog) closeDueDialog(); });
setInterval(()=>{ refreshDueChips(); if(view==='calendar') calendar.render(); },60000); // просрочка и «Сегодня/Завтра» обновляются без перезапуска
function toggleTask(task){ const toggle=task.querySelector('[data-task-toggle]'); task.classList.toggle('done'); const done=task.classList.contains('done'); if(done) replay(task,'check-pop'); toggle.innerHTML=done?CHECK_ICON:''; toggle.title=done?'Отметить как незавершённую':'Отметить как готовую'; refreshDueChips(); saveEditor(); }
els.editor.onclick=e=>{ const toggle=e.target.closest('[data-task-toggle]'); const remove=e.target.closest('[data-task-delete]'); const label=e.target.closest('[data-task-label]'); const due=e.target.closest('[data-task-due]'); if(toggle){ e.preventDefault(); toggleTask(toggle.closest('[data-task]')); return; } if(due){ e.preventDefault(); openDueDialog(due); return; } const more=e.target.closest('[data-task-more]'); if(more){ e.preventDefault(); toggleTaskNote(more.closest('[data-task]')); return; } const noteText=e.target.closest('[data-task-note]'); if(noteText){ e.preventDefault(); editTaskNote(noteText.closest('[data-task]')); return; } if(e.target.closest('.task-note-edit')) return; const photoBtn=e.target.closest('[data-task-photo]'); if(photoBtn){ e.preventDefault(); pickTaskPhotos(photoBtn.closest('[data-task]')); return; } const taskImg=e.target.closest('.task-photos img'); if(taskImg){ e.preventDefault(); if(taskImg.src) openViewer(taskImg); return; } if(remove){ e.preventDefault(); openDeleteTaskDialog(remove.closest('[data-task]')); return; } if(label){ e.preventDefault(); editTaskLabel(label); } };
$('#deleteNoteButton').onclick=()=>deleteNote(currentNote());
async function deleteNote(n){if(!n)return;const ok=await confirmDialog({ kicker:'УДАЛЕНИЕ ЗАМЕТКИ', title:'Удалить заметку?', text:`Заметка «${n.title || 'Без названия'}» переместится в корзину. Её можно восстановить в течение ${TRASH_DAYS} дней.`, okText:'В корзину', cancelText:'Оставить', danger:true });if(ok&&state.notes.includes(n)){state.notes=state.notes.filter(x=>x.id!==n.id);state.trash=[{...n,deletedAt:Date.now()},...(state.trash||[])];markDeleted('notes',n.id);if(state.activeNote===n.id)state.activeNote=null;persist();render();}}
// Настройки — такой же раздел, как «Календарь». Тема и цвета сохраняются сразу при выборе.
function openSettings(){ els.theme.value=state.settings.theme; const palette=$(`#paletteOptions [value="${state.settings.palette||'violet'}"]`)||$('#paletteOptions input'); palette.checked=true; els.breadcrumb.textContent='Настройки'; els.settings.scrollTop=0; }
$('#settingsButton').onclick=()=>{ setDrawer(false); if(view!=='settings') setView('settings'); };
els.theme.onchange=$('#paletteOptions').onchange=()=>{ state.settings.theme=els.theme.value; state.settings.palette=$('#paletteOptions :checked').value; applyTheme(); persist(); window.dispatchEvent(new Event('klever:theme')); };
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='n'){e.preventDefault();createNote();}});
// Контекстное меню (ПКМ)
const ICONS=Object.fromEntries(['cut','copy','paste','select','bold','italic','task','check','calendar','photo','up','down','edit','trash','open','star','plus','folder','settings'].map(name=>[name,icon(name)])); ICONS.clear=icon('close'); ICONS.notes=icon('note');
function textItems(target){ const isField=target.matches('input:not([readonly]),textarea'); const editable=isField||Boolean(target.closest('[contenteditable="true"]')); const hasSelection=isField?target.selectionStart!==target.selectionEnd:!document.getSelection().isCollapsed; return [ {label:'Вырезать',icon:ICONS.cut,hint:'Ctrl+X',disabled:!editable||!hasSelection,action:()=>document.execCommand('cut')}, {label:'Копировать',icon:ICONS.copy,hint:'Ctrl+C',disabled:!hasSelection,action:()=>document.execCommand('copy')}, {label:'Вставить',icon:ICONS.paste,hint:'Ctrl+V',disabled:!editable,action:()=>pasteInto(target)}, {label:'Выделить всё',icon:ICONS.select,hint:'Ctrl+A',action:()=>{ if(isField) target.select(); else { target.closest('[contenteditable="true"]')?.focus(); document.execCommand('selectAll'); } }} ]; }
async function pasteInto(target){ const isField=target.matches('input,textarea'); const sel=document.getSelection(); const range=!isField&&sel.rangeCount?sel.getRangeAt(0).cloneRange():null; let text; try{ text=await navigator.clipboard.readText(); }catch{ alertDialog({kicker:'БУФЕР ОБМЕНА',title:'Не удалось вставить',text:'Нет доступа к буферу обмена. Нажмите Ctrl+V.'}); return; } if(!text) return; if(isField){ target.focus(); target.setRangeText(text,target.selectionStart,target.selectionEnd,'end'); target.dispatchEvent(new Event('input',{bubbles:true})); } else { els.editor.focus(); if(range){ sel.removeAllRanges(); sel.addRange(range); } document.execCommand('insertText',false,text); } }
const formatButton=sel=>document.querySelector(`.format-bar [${sel}]`);
const isMobile=document.documentElement.dataset.platform==='mobile';
document.addEventListener('contextmenu',e=>{
  if(document.body.classList.contains('task-dragging')||e.target.closest('[data-task-drag]')){ e.preventDefault(); return; } // долгое нажатие на ручку — это перетаскивание
  // На телефоне долгое нажатие на текст должно открывать системное меню выделения (копировать/вставить).
  if(isMobile&&(e.target.matches('input,textarea')||(e.target.closest('[contenteditable="true"]')&&!e.target.closest('[data-task],img')))) return;
  e.preventDefault();
  const t=e.target; let items=[];
  const task=t.closest('#editor [data-task]'), noteBtn=t.closest('[data-note]'), folderBtn=t.closest('[data-folder]');
  const img=t.closest('#editor img');
  if(img){ items=[ img.closest('.task-photos')&&img.src&&{label:'Открыть',icon:ICONS.open,action:()=>openViewer(img)}, {label:'Удалить фото',icon:ICONS.trash,danger:true,action:()=>removePhoto(img)} ]; }
  else if(task&&!t.closest('.task-edit,.task-note-edit')){ const done=task.classList.contains('done'); const chip=task.querySelector('[data-task-due]'); const hasDue=Boolean(chip?.dataset.taskDue); const list=[...els.editor.querySelectorAll('[data-task]')], pos=list.indexOf(task); items=[ {label:done?'Вернуть в работу':'Отметить выполненной',icon:ICONS.check,action:()=>toggleTask(task)}, {label:'Переместить выше',icon:ICONS.up,disabled:pos<=0,action:()=>{ if(moveTask(els.editor,task,-1)) saveEditor(); }}, {label:'Переместить ниже',icon:ICONS.down,disabled:pos>=list.length-1,action:()=>{ if(moveTask(els.editor,task,1)) saveEditor(); }}, {label:hasDue?'Изменить дату и время':'Добавить дату и время',icon:ICONS.calendar,action:()=>openDueDialog(chip)}, hasDue&&{label:'Убрать срок',icon:ICONS.clear,action:()=>{chip.dataset.taskDue='';refreshDueChips();saveEditor();}}, {label:task.classList.contains('has-note')?'Изменить дополнение':'Добавить дополнение',icon:ICONS.edit,action:()=>editTaskNote(task)}, {label:'Прикрепить фото',icon:ICONS.photo,action:()=>pickTaskPhotos(task)}, {label:'Переименовать',icon:ICONS.edit,action:()=>editTaskLabel(task.querySelector('[data-task-label]'))}, '-', {label:'Удалить задачу',icon:ICONS.trash,danger:true,action:()=>openDeleteTaskDialog(task)} ]; }
  else if(t.matches('input,textarea')||t.closest('[contenteditable="true"]')){ items=textItems(t); if(t.closest('#editor')&&els.editor.isContentEditable) items.push('-',{label:'Жирный',icon:ICONS.bold,hint:'Ctrl+B',action:()=>insertFormat(formatButton('data-wrap="**"'))},{label:'Курсив',icon:ICONS.italic,hint:'Ctrl+I',action:()=>insertFormat(formatButton('data-wrap="_"'))},{label:'Добавить задачу',icon:ICONS.task,action:()=>insertFormat(formatButton('data-prefix="- [ ] "'))}); }
  else if(noteBtn){ const n=state.notes.find(x=>x.id===noteBtn.dataset.note); if(n) items=[ {label:'Открыть',icon:ICONS.open,action:()=>selectNote(n.id)}, {label:n.pinned?'Открепить':'Закрепить наверху',icon:ICONS.star,action:()=>{n.pinned=!n.pinned;n.updatedAt=Date.now();persist();render();}}, '-', {label:'Удалить заметку',icon:ICONS.trash,danger:true,action:()=>deleteNote(n)} ]; }
  else if(folderBtn){ const folder=state.folders.find(f=>f.id===folderBtn.dataset.folder); if(folder) items=[ {label:'Открыть папку',icon:ICONS.folder,action:()=>folderBtn.click()}, {label:'Новая заметка в папке',icon:ICONS.plus,action:()=>{state.activeFolder=folder.id;createNote();}}, {label:'Переименовать',icon:ICONS.edit,action:()=>openFolderDialog(folder)}, '-', {label:'Удалить папку',icon:ICONS.trash,danger:true,action:()=>deleteFolder(folder)} ]; }
  else if(isMini||t.closest('dialog')){ items=[]; }
  else { items=[ {label:'Новая заметка',icon:ICONS.plus,hint:'Ctrl+N',action:createNote}, {label:'Новая папка',icon:ICONS.folder,action:openFolderDialog}, '-', view!=='notes'?{label:'Перейти к заметкам',icon:ICONS.notes,action:()=>setView('notes')}:{label:'Открыть календарь',icon:ICONS.calendar,action:()=>setView('calendar')}, {label:'Настройки',icon:ICONS.settings,action:()=>$('#settingsButton').click()} ]; }
  showMenu(e.clientX,e.clientY,items);
});
const noteScroll=$('#noteScroll');
initTaskDrag({ editor:els.editor, scroller:noteScroll, onChange:saveEditor });
const slider=createNoteSlider({ scroller:noteScroll, content:$('#editorWrap'), host:$('#noteSlider') });
let shownNoteId=null; // при открытии другой заметки — в начало
const baseRender=render;
render=function(){ baseRender(); if(state.activeNote!==shownNoteId){ shownNoteId=state.activeNote; noteScroll.scrollTop=0; replay(state.activeNote?$('#editorWrap'):$('#folderOverview'),'view-enter'); } slider.refresh(); };
animateNewTasks(els.editor,()=>renderingEditor);
// Телефон: боковая панель выезжает по кнопке ☰ и закрывается после выбора.
const menuButton=$('#menuButton'), sidebarEl=$('#sidebar'), drawerBackdrop=$('#drawerBackdrop');
function setDrawer(open){ document.body.classList.toggle('drawer-open',open); menuButton.setAttribute('aria-expanded',String(open)); }
menuButton.onclick=()=>setDrawer(!document.body.classList.contains('drawer-open'));
drawerBackdrop.onclick=()=>setDrawer(false);
// Телефон: пока открыта клавиатура, нижняя полоса разделов прячется. Клавиатуру узнаём по высоте страницы:
// фокус в поле остаётся и после того, как её убрали кнопкой «Назад».
if(isMobile){ let full=innerHeight, width=innerWidth; addEventListener('resize',()=>{ if(innerWidth!==width){ width=innerWidth; full=innerHeight; } full=Math.max(full,innerHeight); const open=innerHeight<full-150; document.documentElement.classList.toggle('keyboard-open',open); if(open) requestAnimationFrame(keepCaretVisible); }); }
// Клавиатура сжала экран: строка с курсором должна остаться над панелью форматирования
function keepCaretVisible(){ if(!els.editor.contains(document.activeElement)) return; const sel=document.getSelection(); let box=document.activeElement!==els.editor?document.activeElement.getBoundingClientRect():null;
  if(!box&&sel.rangeCount){ box=sel.getRangeAt(0).getBoundingClientRect(); if(!box.height){ const node=sel.focusNode; box=(node.nodeType===1?node:node.parentElement).getBoundingClientRect(); } }
  if(!box) return; const limit=document.querySelector('.format-bar').getBoundingClientRect().top-12; if(box.bottom>limit) noteScroll.scrollTop+=box.bottom-limit; }
// Свайп пальцем слева направо открывает меню, справа налево — закрывает.
if(isMobile){ let sw=null;
  document.addEventListener('touchstart',e=>{ const t=e.touches[0]; if(e.touches.length!==1||document.body.classList.contains('task-dragging')||document.querySelector('dialog[open]')||e.target.closest('input,textarea,.note-slider,[data-task-drag]')){ sw=null; return; } const open=document.body.classList.contains('drawer-open'); if(!open&&t.clientX>innerWidth*0.45){ sw=null; return; } sw={x:t.clientX,y:t.clientY,open,done:false}; },{passive:true});
  document.addEventListener('touchmove',e=>{ if(!sw||sw.done) return; const t=e.touches[0]; const dx=t.clientX-sw.x, dy=t.clientY-sw.y; if(Math.abs(dy)>40&&Math.abs(dy)>Math.abs(dx)){ sw=null; return; } if(Math.abs(dx)<60||Math.abs(dy)>Math.abs(dx)*0.6) return; if(!document.getSelection().isCollapsed&&!sw.open){ sw=null; return; } if(dx>0&&!sw.open){ sw.done=true; setDrawer(true); } else if(dx<0&&sw.open){ sw.done=true; setDrawer(false); } },{passive:true});
  document.addEventListener('touchend',()=>{ sw=null; },{passive:true}); }
sidebarEl.addEventListener('click',e=>{ if(e.target.closest('[data-note],[data-folder],.view-tab,#newNoteButton,#settingsButton')) setDrawer(false); });
// Новая папка тоже закрывает панель, но после ввода названия
folderForm.addEventListener('submit',()=>setDrawer(false));
// «Назад» на телефоне закрывает по очереди: меню ПКМ → окно → боковое меню → календарь, расходы или настройки; на заметках — выход.
// Из корзины и из результатов поиска «Назад» возвращает в обычную папку, а не закрывает приложение.
const backNav = isMobile ? initBackNavigation({ layers:[
  { isOpen:()=>!document.querySelector('.context-menu')?.hidden, close:hideMenu },
  { isOpen:()=>document.body.classList.contains('drawer-open'), close:()=>setDrawer(false) },
  { isOpen:()=>view!=='notes', close:()=>setView('notes') },
  { isOpen:()=>view==='notes'&&!inTrash()&&Boolean(currentNote()), close:()=>{ state.activeNote=null; persist(); render(); } }, // из заметки — к списку папки
  { isOpen:()=>view==='notes'&&inTrash(), close:()=>{ state.activeFolder=state.folders.find(f=>f.id==='notes')?.id||state.folders[0].id; state.activeNote=null; persist(); render(); } },
  { isOpen:()=>view==='notes'&&Boolean(els.search.value.trim()), close:()=>{ els.search.value=''; render(); } },
] }) : null;
// Слои «корзина» и «поиск» меняются без смены классов — сообщаем об этом кнопке «Назад» сами.
const baseRender2=render; render=function(){ baseRender2(); if(view==='settings') els.breadcrumb.textContent='Настройки'; backNav?.sync(); };
// Незавершённые задачи со сроком из всех заметок — для точек на больших часах
function dueTasks(){ const out=[]; for(const n of state.notes){ if(!/data-task-due="\d/.test(n.content||'')) continue; const box=document.createElement('div'); box.innerHTML=n.id===state.activeNote&&view==='notes'?els.editor.innerHTML:n.content; box.querySelectorAll('[data-task]:not(.done)').forEach(t=>{ const due=t.querySelector('[data-task-due]')?.dataset.taskDue; if(!due) return; out.push({ noteId:n.id, due, label:t.querySelector('.task-label')?.textContent.trim()||'Без названия', date:new Date(due) }); }); } return out; }
// Синхронизация по Wi-Fi: ПК — сервер, телефон — клиент
if(!isMini) initSync({ mobile:isMobile, settings:state.settings, mount:$('#reportBugButton').closest('.update-settings'), save:persist,
  getData:()=>({ folders:state.folders, notes:state.notes, expenses:state.expenses, deleted:state.deleted||{notes:{},folders:{},expenses:{}} }),
  applyData:data=>{ commitEditor(); const before=currentNote()?.content; const editing=els.editor.contains(document.activeElement)||document.activeElement===els.title||document.activeElement===els.editor;
    // Ничего не поменялось — ничего не делаем (раньше каждая синхронизация пересобирала все заметки и сохраняла всё заново)
    const old=new Map(state.notes.map(n=>[n.id,n]));
    const expenses=data.expenses||state.expenses;
    const same=data.notes.length===state.notes.length&&data.notes.every(n=>{ const o=old.get(n.id); return o&&o.updatedAt===n.updatedAt&&o.title===n.title&&o.folderId===n.folderId&&o.pinned===n.pinned; })
      && JSON.stringify(data.folders)===JSON.stringify(state.folders) && expenses.length===state.expenses.length && expenses.every((e,i)=>e.id===state.expenses[i]?.id&&e.updatedAt===state.expenses[i]?.updatedAt)
      && JSON.stringify(data.deleted||{})===JSON.stringify(state.deleted||{});
    if(same) return;
    // Заметки, удалённые на другом устройстве, кладём в корзину и здесь — вдруг удалили по ошибке
    const incoming=new Set(data.notes.map(n=>n.id)); const gone=state.notes.filter(n=>!incoming.has(n.id)&&data.deleted?.notes?.[n.id]);
    if(gone.length) state.trash=[...gone.map(n=>({...n,deletedAt:Date.now()})),...(state.trash||[]).filter(t=>!gone.some(g=>g.id===t.id))];
    // Разбираем HTML только у заметок, которые реально изменились
    state.folders=data.folders; state.notes=data.notes.map(n=>{ const o=old.get(n.id); return o&&o.updatedAt===n.updatedAt&&o.content===n.content ? o : {...n, content:normalizeTasks(n.content||markdown(n.body||''))}; }); state.deleted=data.deleted; state.expenses=expenses; expensesUI?.refresh();
    if(!inTrash()&&!state.folders.some(f=>f.id===state.activeFolder)) state.activeFolder=state.folders[0].id;
    if(state.activeNote&&!state.notes.some(n=>n.id===state.activeNote)) state.activeNote=null;
    persist();
    if(view==='calendar') calendar.render();
    else if(editing&&currentNote()&&currentNote().content===before) renderNoteList(); // не сбиваем набор текста
    else render(); },
  refreshImages:()=>{ if(currentNote()) hydrateImages(els.editor); } });
// Напоминания о сроках задач (настройка — в разделе «Настройки»)
if(!isMini) initReminders({ settings:state.settings, getNotes:()=>state.notes, save:persist, mount:$('#appVersionText').closest('.update-settings') });
// Виджет «Ближайшие задачи» на главном экране телефона
if(!isMini) initWidget({ getNotes:()=>state.notes });
// Расходы: зелёная карточка над часами
var expensesUI=createExpenses({ mount:$('#clock'), getExpenses:()=>state.expenses, beforeOpen:()=>setDrawer(false),
  getBudget:()=>state.settings.expenseBudget||0, openMonth:date=>{ state.settings.calendarMode='expenses'; calendar.showExpenses(date); setView('calendar'); persist(); },
  add:item=>{ state.expenses.push(item); persist(); expensesUI.refresh(); if(view==='calendar') calendar.render(); },
  remove:item=>{ state.expenses=state.expenses.filter(e=>e!==item); markDeleted('expenses',item.id); persist(); expensesUI.refresh(); if(view==='calendar') calendar.render(); } });
applyTheme();
if(isMini) startMini();
else {
  createClock($('#clock'),{ getTasks:dueTasks, openTask, beforeOpen:()=>setDrawer(false) }); initBugReport(); setView('notes');
  if(!isMobile) startMiniHost();
}
// Маленькое окно поверх остальных: здесь — одна заметка, хранит её основное окно.
function startMini(){
  document.querySelectorAll('[data-tauri-drag-region]').forEach(el=>el.removeAttribute('data-tauri-drag-region')); // двойной щелчок не должен разворачивать окно
  const showNote=note=>{ editorDirty=false; const old=state.notes.find(n=>n.id===note.id); if(old) Object.assign(old,note); else state.notes.unshift(note); state.activeNote=note.id; state.activeFolder=note.folderId; render(); };
  state.activeNote=state.settings.mini?.note||null; const first=currentNote(); if(first) state.activeFolder=first.folderId;
  setView('notes');
  miniLink=initMiniWindow({ getNote:currentNote, showNote, setTheme:(theme,palette)=>{ state.settings.theme=theme; state.settings.palette=palette; applyTheme(); }, flush:()=>{ clearTimeout(saveTimer); persist(); }, onSaved:showSaved });
}
function startMiniHost(){
  window.addEventListener('blur',()=>{ if(editorDirty){ clearTimeout(saveTimer); persist(); } }); // перешли в маленькое окно — оно уже должно видеть набранное
  initMiniHost({ button:els.pin, settings:state.settings, save:persist, getNote:id=>state.notes.find(n=>n.id===id), currentNote:()=>view==='notes'&&!inTrash()?currentNote():null,
    pickNote:()=>{ createNote(); return currentNote(); },
    applyNote:note=>{ const mine=state.notes.find(n=>n.id===note.id);
      if(!mine){ if(state.deleted?.notes?.[note.id]) return false; state.notes.unshift(note); render(); return true; } // создали в маленьком окне (Ctrl+N)
      if(editorDirtyNote===note.id) editorDirty=false; // в маленьком окне правка новее
      mine.title=note.title; mine.content=note.content; mine.updatedAt=note.updatedAt;
      if(view==='calendar') calendar.render(); else if(mine===currentNote()||!currentNote()) render(); else renderNoteList();
      return true; } });
}

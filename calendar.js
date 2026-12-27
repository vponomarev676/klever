// Вкладка «Календарь»: месячная сетка с задачами чек-листов, у которых задан срок.
// На той же вкладке открывается раздел «Расходы» (см. expensesview.js).
import { icon } from './icons.js';
import { dayTitle } from './expenses.js';
import { createExpensesView } from './expensesview.js';
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MAX_PILLS = document.documentElement.dataset.platform === 'mobile' ? 3 : 2; // на телефоне это точки, на ПК — названия
const MAX_SIDE = 6; // сколько просроченных и ближайших задач показывать в карточке
// Цвет задачи — по папке её заметки, в порядке папок (переменные --cat-* в design.css)
const FOLDER_COLORS = ['transport', 'shop', 'food', 'home', 'fun', 'other'];

const dayKey = date => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const startOfDay = date => { const d = new Date(date); d.setHours(0, 0, 0, 0); return d; };
const escapeHtml = text => { const div = document.createElement('div'); div.textContent = text; return div.innerHTML; };
const timeText = date => date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

function collectTasks(notes) {
  const box = document.createElement('div');
  const tasks = [];
  for (const note of notes) {
    box.innerHTML = note.content || '';
    box.querySelectorAll('[data-task]').forEach((task, index) => {
      const due = task.querySelector('[data-task-due]')?.dataset.taskDue;
      const date = due ? new Date(due) : null;
      if (!date || Number.isNaN(date.getTime())) return;
      tasks.push({
        noteId: note.id,
        folderId: note.folderId,
        index, // какая по счёту задача в заметке
        noteTitle: note.title || 'Без названия',
        label: task.querySelector('.task-label')?.textContent.trim() || 'Без названия',
        done: task.classList.contains('done'),
        due,
        date,
      });
    });
  }
  return tasks.sort((a, b) => a.date - b.date);
}

/**
 * mode: 'tasks' — задачи со сроком, 'expenses' — раздел «Расходы».
 */
export function createCalendar({ root, getNotes, getFolders = () => [], openTask, toggleTask = () => {}, addTask = () => {}, getExpenses = () => [], openExpenses = () => {}, getBudget = () => 0, setBudget = () => {}, getPeriod = () => 'month', setPeriod = () => {}, getMode = () => 'tasks' }) {
  const today = () => startOfDay(new Date());
  let month = new Date(today().getFullYear(), today().getMonth(), 1);
  let selected = today();

  root.innerHTML = `
    <div class="calendar-page">
      <div class="calendar-head">
        <h2 class="calendar-title" data-cal-title></h2>
        <div class="calendar-nav">
          <button class="calendar-arrow" type="button" data-cal-prev title="Предыдущий месяц" aria-label="Предыдущий месяц">${icon('left')}</button>
          <button class="calendar-arrow" type="button" data-cal-next title="Следующий месяц" aria-label="Следующий месяц">${icon('right')}</button>
          <button class="toolbar-button" type="button" data-cal-today>Сегодня</button>
        </div>
      </div>
      <div class="calendar-body">
        <div class="calendar-main">
          <div class="calendar-weekdays">${WEEKDAYS.map(d => `<span>${d}</span>`).join('')}</div>
          <div class="calendar-grid" data-cal-grid></div>
        </div>
        <aside class="calendar-agenda" data-cal-agenda></aside>
      </div>
    </div>
    <div class="money" data-cal-money></div>`;

  const titleEl = root.querySelector('[data-cal-title]');
  const gridEl = root.querySelector('[data-cal-grid]');
  const agendaEl = root.querySelector('[data-cal-agenda]');
  const expensesView = createExpensesView({ root: root.querySelector('[data-cal-money]'), getExpenses, openDay: openExpenses, getBudget, setBudget, getPeriod, setPeriod });

  function render() {
    const mode = getMode() === 'expenses' ? 'expenses' : 'tasks';
    if (root.dataset.mode !== mode) root.scrollTop = 0; // у разделов общая прокрутка
    root.dataset.mode = mode;
    if (mode === 'expenses') return expensesView.render();
    const tasks = collectTasks(getNotes());
    const byDay = new Map();
    tasks.forEach(task => { const key = dayKey(task.date); if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(task); });
    const now = Date.now();
    const folders = getFolders();
    const folderOf = task => folders.findIndex(f => f.id === task.folderId);
    const colorOf = task => `var(--cat-${FOLDER_COLORS[Math.max(0, folderOf(task)) % FOLDER_COLORS.length]})`;
    const stateOf = task => (task.done ? 'done' : task.date.getTime() < now ? 'overdue' : '');
    const todayKey = dayKey(today());
    const selectedKey = dayKey(selected);

    titleEl.textContent = `${MONTHS[month.getMonth()]} ${month.getFullYear()}`;
    // Сетка начинается с понедельника; недели целиком из чужого месяца не показываем.
    const first = new Date(month);
    first.setDate(1 - ((month.getDay() + 6) % 7));
    const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const weeks = Math.ceil(((month.getDay() + 6) % 7 + daysInMonth) / 7);
    gridEl.style.setProperty('--weeks', weeks);
    let cells = '';
    for (let i = 0; i < weeks * 7; i++) {
      const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
      const key = dayKey(day);
      const dayTasks = byDay.get(key) || [];
      const classes = ['calendar-day'];
      if (day.getMonth() !== month.getMonth()) classes.push('outside');
      if (key === todayKey) classes.push('today');
      if (key === selectedKey) classes.push('selected');
      if (day.getDay() === 0 || day.getDay() === 6) classes.push('weekend');
      const pills = dayTasks.slice(0, MAX_PILLS).map(task => `<span class="calendar-pill ${stateOf(task)}" style="--tag:${colorOf(task)}">${escapeHtml(task.label)}</span>`).join('');
      const more = dayTasks.length > MAX_PILLS ? `<span class="calendar-more">ещё ${dayTasks.length - MAX_PILLS}</span>` : '';
      const label = `${day.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}${dayTasks.length ? `, задач: ${dayTasks.length}` : ''}`;
      cells += `<button type="button" class="${classes.join(' ')}" data-day="${day.getFullYear()}-${day.getMonth()}-${day.getDate()}" aria-label="${label}"><span class="calendar-num">${day.getDate()}</span>${dayTasks.length ? `<span class="calendar-tasks">${pills}${more}</span>` : ''}</button>`;
    }
    gridEl.innerHTML = cells;

    // Карточка дня: его задачи, ниже — просроченное и ближайшее из остальных дней
    const selectedTasks = byDay.get(selectedKey) || [];
    const others = tasks.filter(task => !task.done && dayKey(task.date) !== selectedKey);
    const overdue = others.filter(task => task.date.getTime() < now).reverse();
    const upcoming = others.filter(task => task.date.getTime() >= now);
    const shown = [];
    const row = (task, when) => {
      const id = shown.push(task) - 1;
      const folder = folders[folderOf(task)]?.name;
      return `<div class="day-task ${stateOf(task)}" style="--tag:${colorOf(task)}">
        <button type="button" class="day-check" data-check="${id}" role="checkbox" aria-checked="${task.done}" aria-label="Готово: ${escapeHtml(task.label).replace(/"/g, '&quot;')}">${task.done ? icon('check', 14) : ''}</button>
        <button type="button" class="day-open" data-agenda="${id}" title="Открыть заметку">
          <span class="agenda-body"><span class="agenda-label">${escapeHtml(task.label)}</span><span class="agenda-note">${escapeHtml(task.noteTitle)}${folder ? ` · ${escapeHtml(folder)}` : ''}</span></span>
          <span class="agenda-time">${when}</span>
        </button>
      </div>`;
    };
    const shortDate = date => date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(date.getFullYear() !== today().getFullYear() && { year: '2-digit' }) });
    const section = (title, count, body) => `<section class="agenda-group"><h3><span>${title}</span>${count ? `<small>${count}</small>` : ''}</h3>${body}</section>`;
    const group = (title, list) => (list.length
      ? section(title, list.length > MAX_SIDE ? `${MAX_SIDE} из ${list.length}` : list.length, list.slice(0, MAX_SIDE).map(task => row(task, shortDate(task.date))).join(''))
      : '');
    const done = selectedTasks.filter(task => task.done).length;
    const progress = selectedTasks.length ? `<div class="day-progress"><span style="width:${(done / selectedTasks.length * 100).toFixed(1)}%"></span></div>` : '';
    const empty = tasks.length ? 'На этот день задач нет' : 'Нажмите «+», чтобы добавить задачу. Здесь же появятся задачи со сроком из заметок.';
    agendaEl.innerHTML = `<div class="day-head"><div><h3>${dayTitle(selected)}</h3>${selectedTasks.length ? `<small>Готово ${done} из ${selectedTasks.length}</small>` : ''}</div>
        <button type="button" class="day-add" data-day-add title="Добавить задачу" aria-label="Добавить задачу на этот день">${icon('plus')}</button></div>${progress}`
      + (selectedTasks.map(task => row(task, timeText(task.date))).join('') || `<p class="agenda-empty">${empty}</p>`)
      + group('Просрочено', overdue) + group('Ближайшие', upcoming);
    agendaEl.onclick = event => {
      if (event.target.closest('[data-day-add]')) return addTask(selected);
      const check = event.target.closest('[data-check]');
      if (check) {
        toggleTask(shown[Number(check.dataset.check)]);
        agendaEl.querySelector(`[data-check="${check.dataset.check}"]`)?.focus({ preventScroll: true });
        return;
      }
      const item = event.target.closest('[data-agenda]');
      if (item) openTask(shown[Number(item.dataset.agenda)]);
    };
  }

  gridEl.addEventListener('click', event => {
    const cell = event.target.closest('[data-day]');
    if (!cell) return;
    const [y, m, d] = cell.dataset.day.split('-').map(Number);
    selected = new Date(y, m, d);
    if (m !== month.getMonth()) month = new Date(y, m, 1);
    render();
    gridEl.querySelector('.selected')?.focus({ preventScroll: true });
  });
  root.querySelector('[data-cal-prev]').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); render(); };
  root.querySelector('[data-cal-next]').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); render(); };
  root.querySelector('[data-cal-today]').onclick = () => showDay(today());

  const showDay = date => { selected = startOfDay(date); month = new Date(selected.getFullYear(), selected.getMonth(), 1); render(); };

  return { render, showDay, showExpenses: expensesView.showMonth };
}

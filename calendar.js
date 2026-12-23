// Вкладка «Календарь»: месячная сетка с задачами чек-листов, у которых задан срок, или с расходами.
import { icon } from './icons.js';
import { CATEGORIES } from './expenses.js';
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const MAX_PILLS = 2;

const dayKey = date => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
const startOfDay = date => { const d = new Date(date); d.setHours(0, 0, 0, 0); return d; };
const escapeHtml = text => { const div = document.createElement('div'); div.textContent = text; return div.innerHTML; };
const timeText = date => date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

function collectTasks(notes) {
  const box = document.createElement('div');
  const tasks = [];
  for (const note of notes) {
    box.innerHTML = note.content || '';
    box.querySelectorAll('[data-task]').forEach(task => {
      const due = task.querySelector('[data-task-due]')?.dataset.taskDue;
      const date = due ? new Date(due) : null;
      if (!date || Number.isNaN(date.getTime())) return;
      tasks.push({
        noteId: note.id,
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

const pad2 = n => String(n).padStart(2, '0');
const isoKey = date => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
const money = n => `${(Math.round(n * 100) / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} грн`;
const moneyShort = n => (n >= 1000 ? `${(n / 1000).toLocaleString('ru-RU', { maximumFractionDigits: n >= 10000 ? 0 : 1 })}к` : String(Math.round(n)));

/**
 * mode: 'tasks' — задачи со сроком, 'expenses' — расходы по дням.
 */
export function createCalendar({ root, getNotes, openTask, getExpenses = () => [], openExpenses = () => {}, openStats = () => {}, getMode = () => 'tasks', setMode = () => {} }) {
  const today = () => startOfDay(new Date());
  let month = new Date(today().getFullYear(), today().getMonth(), 1);
  let selected = today();

  root.innerHTML = `
    <div class="calendar-main">
      <div class="calendar-head">
        <div class="calendar-head-left">
          <h2 class="calendar-title" data-cal-title></h2>
          <div class="calendar-mode" role="tablist" aria-label="Что показывать">
            <button type="button" role="tab" data-cal-mode="tasks">Задачи</button>
            <button type="button" role="tab" data-cal-mode="expenses">Расходы</button>
          </div>
        </div>
        <div class="calendar-nav">
          <button class="toolbar-button" type="button" data-cal-today>Сегодня</button>
          <button class="calendar-arrow" type="button" data-cal-prev title="Предыдущий месяц" aria-label="Предыдущий месяц">${icon('left')}</button>
          <button class="calendar-arrow" type="button" data-cal-next title="Следующий месяц" aria-label="Следующий месяц">${icon('right')}</button>
        </div>
      </div>
      <div class="calendar-weekdays">${WEEKDAYS.map(d => `<span>${d}</span>`).join('')}</div>
      <div class="calendar-grid" data-cal-grid></div>
    </div>
    <aside class="calendar-agenda">
      <span class="dialog-kicker" data-cal-kicker>ЗАДАЧИ НА ДЕНЬ</span>
      <h3 class="agenda-title" data-cal-agenda-title></h3>
      <div class="agenda-list" data-cal-agenda></div>
    </aside>`;

  const titleEl = root.querySelector('[data-cal-title]');
  const gridEl = root.querySelector('[data-cal-grid]');
  const agendaTitleEl = root.querySelector('[data-cal-agenda-title]');
  const agendaEl = root.querySelector('[data-cal-agenda]');

  function render() {
    const mode = getMode() === 'expenses' ? 'expenses' : 'tasks';
    root.dataset.mode = mode;
    root.querySelectorAll('[data-cal-mode]').forEach(b => { const on = b.dataset.calMode === mode; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    if (mode === 'expenses') return renderExpenses();
    root.querySelector('[data-cal-kicker]').textContent = 'ЗАДАЧИ НА ДЕНЬ';
    const tasks = collectTasks(getNotes());
    const byDay = new Map();
    tasks.forEach(task => { const key = dayKey(task.date); if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(task); });
    const now = Date.now();
    const todayKey = dayKey(today());
    const selectedKey = dayKey(selected);

    titleEl.textContent = `${MONTHS[month.getMonth()]} ${month.getFullYear()}`;
    // Сетка всегда начинается с понедельника и занимает 6 недель, чтобы высота не прыгала.
    const first = new Date(month);
    first.setDate(1 - ((month.getDay() + 6) % 7));
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
      const key = dayKey(day);
      const dayTasks = byDay.get(key) || [];
      const classes = ['calendar-day'];
      if (day.getMonth() !== month.getMonth()) classes.push('outside');
      if (key === todayKey) classes.push('today');
      if (key === selectedKey) classes.push('selected');
      if (day.getDay() === 0 || day.getDay() === 6) classes.push('weekend');
      const pills = dayTasks.slice(0, MAX_PILLS).map(task => {
        const state = task.done ? 'done' : task.date.getTime() < now ? 'overdue' : '';
        return `<span class="calendar-pill ${state}">${escapeHtml(task.label)}</span>`;
      }).join('');
      const more = dayTasks.length > MAX_PILLS ? `<span class="calendar-more">ещё ${dayTasks.length - MAX_PILLS}</span>` : '';
      const label = `${day.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}${dayTasks.length ? `, задач: ${dayTasks.length}` : ''}`;
      cells += `<button type="button" class="${classes.join(' ')}" data-day="${day.getFullYear()}-${day.getMonth()}-${day.getDate()}" aria-label="${label}"><span class="calendar-num">${day.getDate()}</span>${pills}${more}</button>`;
    }
    gridEl.innerHTML = cells;

    const isToday = selectedKey === todayKey;
    const dateText = selected.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    agendaTitleEl.textContent = isToday ? `Сегодня, ${dateText.split(', ')[1] || dateText}` : dateText[0].toUpperCase() + dateText.slice(1);
    const selectedTasks = byDay.get(selectedKey) || [];
    agendaEl.innerHTML = selectedTasks.length
      ? selectedTasks.map((task, index) => {
          const state = task.done ? 'done' : task.date.getTime() < now ? 'overdue' : '';
          return `<button type="button" class="agenda-item ${state}" data-agenda="${index}">
            <span class="agenda-time">${timeText(task.date)}</span>
            <span class="agenda-body"><span class="agenda-label">${escapeHtml(task.label)}</span><span class="agenda-note">${escapeHtml(task.noteTitle)}</span></span>
          </button>`;
        }).join('')
      : '<p class="agenda-empty">На этот день задач нет.<br>Добавьте срок задаче в заметке — нажмите значок календаря рядом с ней.</p>';
    agendaEl.onclick = event => {
      const item = event.target.closest('[data-agenda]');
      if (item) openTask(selectedTasks[Number(item.dataset.agenda)]);
    };
  }

  // ---- Режим «Расходы»: в клетках — сумма за день, справа — список трат выбранного дня ----
  function gridStart() { const first = new Date(month); first.setDate(1 - ((month.getDay() + 6) % 7)); return first; }
  function renderExpenses() {
    const list = getExpenses();
    const byDay = new Map();
    for (const e of list) byDay.set(e.date, (byDay.get(e.date) || 0) + (Number(e.amount) || 0));
    const todayKey = dayKey(today());
    const selectedKey = dayKey(selected);
    const prefix = `${month.getFullYear()}-${pad2(month.getMonth() + 1)}-`;
    const monthSum = list.filter(e => e.date?.startsWith(prefix)).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    titleEl.innerHTML = `${MONTHS[month.getMonth()]} ${month.getFullYear()}<span class="calendar-month-sum">${monthSum ? `за месяц ${money(monthSum)}` : 'расходов нет'}</span>`;
    const first = gridStart();
    const max = Math.max(1, ...[...byDay.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v));
    let cells = '';
    for (let i = 0; i < 42; i++) {
      const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i);
      const key = dayKey(day);
      const sum = byDay.get(isoKey(day)) || 0;
      const classes = ['calendar-day'];
      if (day.getMonth() !== month.getMonth()) classes.push('outside');
      if (key === todayKey) classes.push('today');
      if (key === selectedKey) classes.push('selected');
      if (day.getDay() === 0 || day.getDay() === 6) classes.push('weekend');
      if (sum) classes.push('has-expense');
      // Чем больше потратили, тем насыщеннее зелёный фон клетки
      const level = sum ? Math.max(.12, Math.min(1, sum / max)) : 0;
      cells += `<button type="button" class="${classes.join(' ')}" style="--spend:${level.toFixed(2)}" data-day="${day.getFullYear()}-${day.getMonth()}-${day.getDate()}" aria-label="${day.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}${sum ? `, потрачено ${money(sum)}` : ''}"><span class="calendar-num">${day.getDate()}</span>${sum ? `<span class="calendar-pill expense"><span class="pill-full">${money(sum)}</span><span class="pill-short">${moneyShort(sum)}</span></span>` : ''}</button>`;
    }
    gridEl.innerHTML = cells;

    root.querySelector('[data-cal-kicker]').textContent = 'РАСХОДЫ ЗА ДЕНЬ';
    const isToday = selectedKey === todayKey;
    const dateText = selected.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    agendaTitleEl.textContent = isToday ? `Сегодня, ${dateText.split(', ')[1] || dateText}` : dateText[0].toUpperCase() + dateText.slice(1);
    const items = list.filter(e => e.date === isoKey(selected)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const total = items.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    agendaEl.innerHTML = `${items.length ? `
        <div class="agenda-expense-total"><span>Итого</span><b>${money(total)}</b></div>
        ${items.map(e => { const c = CATEGORIES.find(x => x.id === e.category) || CATEGORIES.at(-1); return `<div class="agenda-item expense"><span class="agenda-icon">${c.icon}</span><span class="agenda-body"><span class="agenda-label">${escapeHtml(e.title || c.label)}</span><span class="agenda-note">${escapeHtml(c.label)}</span></span><b class="agenda-amount">${money(Number(e.amount) || 0)}</b></div>`; }).join('')}`
      : '<p class="agenda-empty">В этот день расходов нет.</p>'}
      <button type="button" class="agenda-add-expense" data-cal-add-expense>${icon('plus')} ${items.length ? 'Изменить расходы дня' : 'Добавить расход'}</button>
      <button type="button" class="expense-stats-link" data-cal-stats>${icon('chart')} Статистика и бюджет за месяц</button>`;
    agendaEl.onclick = event => {
      if (event.target.closest('[data-cal-add-expense]')) openExpenses(isoKey(selected));
      if (event.target.closest('[data-cal-stats]')) openStats(month);
    };
  }

  root.querySelectorAll('[data-cal-mode]').forEach(b => b.onclick = () => { setMode(b.dataset.calMode); render(); });

  gridEl.addEventListener('click', event => {
    const cell = event.target.closest('[data-day]');
    if (!cell) return;
    const [y, m, d] = cell.dataset.day.split('-').map(Number);
    selected = new Date(y, m, d);
    if (m !== month.getMonth()) month = new Date(y, m, 1);
    render();
  });
  root.querySelector('[data-cal-prev]').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); render(); };
  root.querySelector('[data-cal-next]').onclick = () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); render(); };
  root.querySelector('[data-cal-today]').onclick = () => { selected = today(); month = new Date(selected.getFullYear(), selected.getMonth(), 1); render(); };

  return { render };
}

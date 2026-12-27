// Раздел «Расходы»: итог за день, неделю или месяц, траты по дням, список записей, категории и бюджет.
// Живёт внутри вкладки календаря (см. calendar.js), записи добавляются в окне дня из expenses.js.
import { icon } from './icons.js';
import { CATEGORIES, categoryOf, budgetBar, dateKey, dayTitle, esc, keyToDate, money } from './expenses.js';

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const sumOf = items => items.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
const addDays = (date, n) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
const dayMonth = date => date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

// Период: названия для кнопок и стрелок. Границы считает rangeOf.
const PERIODS = {
  day: { label: 'День', prev: 'Предыдущий день', next: 'Следующий день', empty: 'В этот день расходов нет', before: 'Накануне' },
  week: { label: 'Неделя', prev: 'Предыдущая неделя', next: 'Следующая неделя', empty: 'За эту неделю расходов нет', before: 'Неделей раньше' },
  month: { label: 'Месяц', prev: 'Предыдущий месяц', next: 'Следующий месяц' },
};

/** Первый и последний день периода, в который попадает date. Неделя — с понедельника. */
function rangeOf(period, date) {
  if (period === 'month') return { start: new Date(date.getFullYear(), date.getMonth(), 1), end: new Date(date.getFullYear(), date.getMonth() + 1, 0) };
  if (period === 'week') { const start = addDays(date, -((date.getDay() + 6) % 7)); return { start, end: addDays(start, 6) }; }
  const day = addDays(date, 0);
  return { start: day, end: day };
}

function titleOf(period, { start, end }) {
  if (period === 'month') return `${MONTHS[start.getMonth()]} ${start.getFullYear()}`;
  const year = end.getFullYear() !== new Date().getFullYear() ? ` ${end.getFullYear()}` : '';
  if (period === 'day') return dayTitle(start) + year;
  return (start.getMonth() === end.getMonth() ? `${start.getDate()}–${dayMonth(end)}` : `${dayMonth(start)} – ${dayMonth(end)}`) + year;
}

export function createExpensesView({ root, getExpenses, openDay, getBudget, setBudget, getPeriod, setPeriod }) {
  let anchor = new Date(); // день, вокруг которого показан период
  let budgetDirty = false; // пока человек вводит бюджет, перерисовка не должна стереть набранное

  // Шапка не перерисовывается, чтобы фокус оставался на стрелках
  root.innerHTML = `
    <div class="calendar-head">
      <h2 class="calendar-title" data-money-title></h2>
      <div class="calendar-nav">
        <button class="calendar-arrow" type="button" data-money-prev>${icon('left')}</button>
        <button class="calendar-arrow" type="button" data-money-next>${icon('right')}</button>
        <button class="expense-add" type="button" data-money-add>${icon('plus', 16)} Добавить расход</button>
      </div>
    </div>
    <div class="money-periods" role="group" aria-label="Период">${Object.entries(PERIODS).map(([id, p]) => `<button type="button" data-money-period="${id}">${p.label}</button>`).join('')}</div>
    <div class="money-body" data-money-body></div>`;
  const $ = selector => root.querySelector(selector);
  const body = $('[data-money-body]');
  const period = () => (PERIODS[getPeriod()] ? getPeriod() : 'month');
  const itemsIn = ({ start, end }) => { const from = dateKey(start), to = dateKey(end); return getExpenses().filter(e => e.date >= from && e.date <= to); };
  const hasToday = ({ start, end }) => { const key = dateKey(new Date()); return key >= dateKey(start) && key <= dateKey(end); };

  function summary({ kind, range, total, days }) {
    const facts = [];
    const current = hasToday(range);
    const month = range.start.getMonth();
    if (kind !== 'day') {
      const perDay = total / (current ? days.findIndex(d => dateKey(d) === dateKey(new Date())) + 1 : days.length);
      facts.push(`<div><dt>В среднем в день</dt><dd>${money(Math.round(perDay))}</dd></div>`);
      if (kind === 'month' && current) facts.push(`<div><dt>Прогноз на месяц</dt><dd>${money(Math.round(perDay * days.length))}</dd></div>`);
    }
    const before = rangeOf(kind, addDays(range.start, -1));
    const prev = sumOf(itemsIn(before));
    if (prev > 0) {
      const diff = Math.round((total / prev - 1) * 100);
      const now = kind === 'month' ? `в ${MONTHS_IN[month]} ` : kind === 'week' ? 'теперь ' : '';
      const note = kind === 'day' ? '' : ` <small>${now}${diff === 0 ? 'столько же' : `на ${Math.abs(diff)}% ${diff < 0 ? 'меньше' : 'больше'}`}</small>`;
      facts.push(`<div><dt>${kind === 'month' ? `В ${MONTHS_IN[before.start.getMonth()]}` : PERIODS[kind].before}</dt><dd>${money(prev)}${note}</dd></div>`);
    }
    return `<div class="money-summary"><p class="money-total"><span>Потрачено</span><b>${money(total)}</b></p><dl class="money-facts">${facts.join('')}</dl></div>`;
  }

  // Неделя — семь столбцов с суммами и датами, месяц — столбцы без подписей.
  function daysChart({ kind, byDay, days }) {
    const week = kind === 'week';
    const sums = days.map(day => sumOf(byDay.get(dateKey(day)) || []));
    const max = Math.max(...sums);
    const top = days[sums.indexOf(max)];
    const tipEdge = week ? 1 : 4; // подсказка у крайних столбцов не должна выходить за край
    const bars = days.map((day, i) => {
      const key = dateKey(day), sum = sums[i];
      const text = `${dayMonth(day)}: ${sum ? money(sum) : 'расходов нет'}`;
      const edge = i < tipEdge ? 'tip-start' : i >= days.length - tipEdge ? 'tip-end' : '';
      return `<button type="button" class="money-day ${key === dateKey(new Date()) ? 'today' : ''} ${edge}" data-money-day="${key}" data-tip="${text}" aria-label="${text}">
        <span class="money-track">${week && sum ? `<span class="money-day-sum">${Math.round(sum).toLocaleString('ru-RU')}</span>` : ''}<span class="money-bar" style="--part:${sum ? Math.max(.03, sum / max).toFixed(3) : 0}"></span></span>
        ${week ? `<span class="money-day-num"><span>${day.toLocaleDateString('ru-RU', { weekday: 'short' })}</span>${day.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '')}</span>` : ''}
      </button>`;
    }).join('');
    return `<section class="money-section"><h3>По дням${max ? ` <small>больше всего ${top.getDate()}-го: ${money(max)}</small>` : ''}</h3><div class="money-chart ${kind}">${bars}</div></section>`;
  }

  // День — кольцо по категориям. Порядок и цвет категорий постоянные, подписи рядом повторяют порядок кольца.
  function dayDonut(items, total) {
    const parts = CATEGORIES.map(c => ({ ...c, sum: sumOf(items.filter(e => categoryOf(e.category).id === c.id)) })).filter(c => c.sum > 0);
    const gap = parts.length > 1 ? .8 : 0;
    let from = 0;
    const share = c => `${Math.round(c.sum / total * 100) || '<1'}%`;
    const arcs = parts.map(c => {
      const size = c.sum / total * 100, start = from;
      from += size;
      return `<circle class="donut-part" data-money-cat="${c.id}" style="--cat:var(--cat-${c.id})" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="${Math.max(.6, size - gap).toFixed(2)} 100" stroke-dashoffset="${(-start - gap / 2).toFixed(2)}"/>`;
    }).join('');
    const top = parts.reduce((a, b) => (b.sum > a.sum ? b : a));
    return `<section class="money-section"><h3>На что потрачено</h3><div class="money-donut">
      <div class="donut-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><g transform="rotate(-90 60 60)">${arcs}</g></svg><p data-donut-center><b>${share(top)}</b><span>${top.label}</span></p></div>
      <div class="donut-legend">${parts.map(c => `<button type="button" data-money-cat="${c.id}" data-share="${share(c)}" data-label="${c.label}"><i style="--cat:var(--cat-${c.id})"></i><span>${c.label}</span><b>${money(c.sum)}</b><small>${share(c)}</small></button>`).join('')}</div>
    </div></section>`;
  }
  // Наведение или нажатие на часть кольца либо подпись показывает её долю в середине
  function pickCategory(target) {
    const id = target.closest('[data-money-cat]')?.dataset.moneyCat;
    if (!id) return;
    const row = body.querySelector(`.donut-legend [data-money-cat="${id}"]`);
    body.querySelectorAll('[data-money-cat]').forEach(el => el.classList.toggle('dim', el.dataset.moneyCat !== id));
    const center = $('[data-donut-center]');
    center.firstElementChild.textContent = row.dataset.share;
    center.lastElementChild.textContent = row.dataset.label;
  }

  function dayGroups(byDay, single) {
    return [...byDay.keys()].sort().reverse().map(key => {
      const items = byDay.get(key).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      const head = single ? `<span>Записи</span><span>${items.length}</span>` : `<span>${dayTitle(keyToDate(key))}</span><span>${money(sumOf(items))}</span>`;
      return `<section class="money-group">
        <h3>${head}</h3>
        ${items.map(e => { const c = categoryOf(e.category); return `<button type="button" class="money-row" data-money-day="${esc(key)}" title="Открыть расходы этого дня">
          <span class="money-row-icon">${c.icon}</span><span class="money-row-title">${esc(e.title || c.label)}</span>${e.title ? `<span class="money-row-cat">${c.label}</span>` : ''}<b>${money(Number(e.amount) || 0)}</b>
        </button>`; }).join('')}
      </section>`;
    }).join('');
  }

  // Бюджет всегда месячный: для дня и недели берём месяц, в котором они находятся
  function budgetBlock() {
    const now = new Date();
    const range = rangeOf('month', anchor);
    const total = sumOf(itemsIn(range)), isCurrent = hasToday(range), daysInMonth = range.end.getDate();
    const budget = Number(getBudget()) || 0;
    let status = 'Задайте сумму, и здесь будет видно, сколько осталось.';
    if (budget && total > budget) status = `<span class="over">Перерасход ${money(total - budget)}</span>`;
    else if (budget) {
      const perDay = Math.floor((budget - total) / (daysInMonth - now.getDate() + 1));
      status = `Осталось ${money(budget - total)}${isCurrent ? `, это ${money(perDay)} в день до конца месяца` : ''}`;
    }
    return `<section class="money-section"><h3><label for="moneyBudget">Бюджет на месяц</label></h3>
      <div class="money-budget"><input id="moneyBudget" data-money-budget inputmode="decimal" autocomplete="off" placeholder="Не задан" value="${budget || ''}"><span>грн</span></div>
      ${budget ? budgetBar(total, budget) : ''}
      <p class="money-hint">${status}</p></section>`;
  }

  function categories(items, total) {
    const list = CATEGORIES.map(c => ({ ...c, sum: sumOf(items.filter(e => categoryOf(e.category).id === c.id)) }))
      .filter(c => c.sum > 0).sort((a, b) => b.sum - a.sum);
    return `<section class="money-section"><h3>По категориям</h3>${list.map(c => `
      <div class="money-cat"><span class="money-cat-name">${c.label}</span><b>${money(c.sum)}</b><span class="money-cat-part">${Math.round(c.sum / total * 100)}%</span>
        <span class="money-cat-bar"><span style="width:${(c.sum / list[0].sum * 100).toFixed(1)}%"></span></span></div>`).join('')}</section>`;
  }

  function render() {
    if (budgetDirty) return;
    const kind = period();
    const range = rangeOf(kind, anchor);
    $('[data-money-title]').textContent = titleOf(kind, range);
    root.querySelectorAll('[data-money-period]').forEach(b => { const on = b.dataset.moneyPeriod === kind; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); });
    for (const side of ['prev', 'next']) { const b = $(`[data-money-${side}]`); b.title = PERIODS[kind][side]; b.setAttribute('aria-label', b.title); }
    const items = itemsIn(range);
    const byDay = new Map();
    for (const e of items) byDay.set(e.date, [...(byDay.get(e.date) || []), e]);
    const days = [];
    for (let day = range.start; day <= range.end; day = addDays(day, 1)) days.push(day);
    const data = { kind, range, byDay, days, total: sumOf(items) };
    const filled = data.total > 0;
    const empty = `<p class="money-empty">${kind === 'month' ? `В ${MONTHS_IN[range.start.getMonth()]} расходов нет` : PERIODS[kind].empty}</p>`;
    // У пустой недели график остаётся: по нажатию на день можно добавить расход
    const chart = kind === 'week' || (kind === 'month' && filled) ? daysChart(data) : filled ? dayDonut(items, data.total) : '';
    body.innerHTML = `
      <div class="money-main">${filled ? summary(data) : empty}${chart}${filled ? dayGroups(byDay, kind === 'day') : ''}</div>
      <aside class="money-side">${budgetBlock()}${filled && kind !== 'day' ? categories(items, data.total) : ''}</aside>`;

    const input = $('[data-money-budget]');
    input.oninput = () => { budgetDirty = true; };
    input.onchange = () => {
      budgetDirty = false;
      const value = Number(input.value.replace(/\s/g, '').replace(',', '.'));
      setBudget(Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
    };
    input.onblur = () => { budgetDirty = false; };
    input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } };
  }

  const show = date => { const today = new Date(); anchor = hasToday(rangeOf(period(), date)) ? today : date; render(); };
  const shift = n => { const { start, end } = rangeOf(period(), anchor); show(rangeOf(period(), n < 0 ? addDays(start, -1) : addDays(end, 1)).start); };
  $('[data-money-prev]').onclick = () => shift(-1);
  $('[data-money-next]').onclick = () => shift(1);
  root.querySelectorAll('[data-money-period]').forEach(b => { b.onclick = () => { setPeriod(b.dataset.moneyPeriod); render(); }; });
  // Новая запись — на сегодня, а в другом периоде на его первый день
  $('[data-money-add]').onclick = () => { const range = rangeOf(period(), anchor); openDay(dateKey(hasToday(range) ? new Date() : range.start)); };
  body.onpointerover = e => pickCategory(e.target);
  body.onpointerleave = () => body.querySelectorAll('.dim').forEach(el => el.classList.remove('dim'));
  body.onclick = e => { pickCategory(e.target); const day = e.target.closest('[data-money-day]'); if (day) openDay(day.dataset.moneyDay); };

  return { render, showMonth(date) { setPeriod('month'); anchor = date; } };
}

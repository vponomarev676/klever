// Расходы: зелёная карточка над часами, окно «Расходы за день» и данные для календаря.
// Каждая запись: { id, date:'YYYY-MM-DD', amount, title, category, createdAt, updatedAt }.
import { icon } from './icons.js';

export const CATEGORIES = [
  { id: 'food', label: 'Еда', icon: icon('food') },
  { id: 'transport', label: 'Транспорт', icon: icon('transport') },
  { id: 'shop', label: 'Покупки', icon: icon('shop') },
  { id: 'fun', label: 'Развлечения', icon: icon('fun') },
  { id: 'home', label: 'Дом', icon: icon('home') },
  { id: 'other', label: 'Другое', icon: icon('other') },
];
const categoryOf = id => CATEGORIES.find(c => c.id === id) || CATEGORIES.at(-1);

const pad = n => String(n).padStart(2, '0');
export const dateKey = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
export const keyToDate = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const money = n => `${(Math.round(n * 100) / 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} грн`;
/** Коротко для клетки календаря на телефоне: 1250 → «1,3к». */
export const moneyShort = n => (n >= 1000 ? `${(n / 1000).toLocaleString('ru-RU', { maximumFractionDigits: n >= 10000 ? 0 : 1 })}к` : String(Math.round(n)));
const esc = text => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const dayTotal = (list, key) => list.filter(e => e.date === key).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
export const monthTotal = (list, year, month) => {
  const prefix = `${year}-${pad(month + 1)}-`;
  return list.filter(e => e.date?.startsWith(prefix)).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
};

/**
 * @param mount        перед каким элементом поставить карточку (часы)
 * @param getExpenses  () => массив расходов
 * @param add          (expense) => void
 * @param remove       (expense) => void
 * @param beforeOpen   закрыть меню на телефоне и т. п.
 */
export function createExpenses({ mount, getExpenses, add, remove, beforeOpen = () => {}, getBudget = () => 0, setBudget = () => {} }) {
  // ---- карточка в боковой панели ----
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'expense-card';
  card.title = 'Расходы за сегодня';
  mount.before(card);

  function paintCard() {
    const list = getExpenses();
    const now = new Date();
    const today = dayTotal(list, dateKey(now));
    const month = monthTotal(list, now.getFullYear(), now.getMonth());
    const budget = Number(getBudget()) || 0;
    card.innerHTML = `
      <span class="expense-card-icon" aria-hidden="true">${icon('wallet', 22)}</span>
      <span class="expense-card-text">
        <span class="expense-card-label">Расходы сегодня</span>
        <span class="expense-card-sum">${money(today)}</span>
        <span class="expense-card-month">${budget ? `${money(month)} из ${money(budget)}` : `За месяц: ${money(month)}`}</span>
      </span>
      <span class="expense-card-add" aria-hidden="true">${icon('plus', 16)}</span>
      ${budget ? budgetBar(month, budget) : ''}`;
  }
  // Полоска бюджета: зелёная, ближе к лимиту — оранжевая, сверх — красная
  function budgetBar(spent, budget) {
    const part = spent / budget;
    const state = part >= 1 ? 'over' : part >= .8 ? 'near' : '';
    return `<span class="budget-bar ${state}"><span style="width:${Math.min(100, part * 100).toFixed(1)}%"></span></span>`;
  }

  // ---- окно «Расходы за день» ----
  const dialog = document.createElement('dialog');
  dialog.className = 'glass-dialog expense-dialog';
  dialog.innerHTML = `
    <div class="expense-head">
      <button type="button" class="calendar-arrow" data-exp-prev aria-label="Предыдущий день">${icon('left')}</button>
      <div class="expense-head-text"><span class="dialog-kicker">РАСХОДЫ</span><h2 data-exp-title></h2></div>
      <button type="button" class="calendar-arrow" data-exp-next aria-label="Следующий день">${icon('right')}</button>
      <button type="button" class="icon-button" data-exp-close aria-label="Закрыть">${icon('close')}</button>
    </div>
    <button type="button" class="expense-stats-link" data-exp-stats>${icon('chart')} Статистика и бюджет за месяц</button>
    <div class="expense-total"><span>Итого за день</span><b data-exp-total></b></div>
    <div class="expense-list" data-exp-list></div>
    <form class="expense-form" data-exp-form>
      <div class="expense-cats" data-exp-cats>${CATEGORIES.map(c => `<button type="button" class="expense-cat" data-cat="${c.id}"><span>${c.icon}</span>${c.label}</button>`).join('')}</div>
      <div class="expense-inputs">
        <input class="expense-amount" data-exp-amount inputmode="decimal" autocomplete="off" placeholder="Сумма, грн" aria-label="Сумма">
        <input class="expense-title" data-exp-what autocomplete="off" placeholder="На что (необязательно)" aria-label="На что">
        <button type="submit" class="expense-add">Добавить</button>
      </div>
      <p class="expense-error hidden" data-exp-error>Введите сумму — например, 350</p>
    </form>`;
  document.body.appendChild(dialog);
  const $ = s => dialog.querySelector(s);
  let day = dateKey(new Date());
  let category = 'food';

  function paintCats() { dialog.querySelectorAll('[data-cat]').forEach(b => b.classList.toggle('active', b.dataset.cat === category)); }

  function paintDialog() {
    const list = getExpenses().filter(e => e.date === day).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const date = keyToDate(day);
    const isToday = day === dateKey(new Date());
    const text = date.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    $('[data-exp-title]').textContent = isToday ? `Сегодня, ${text.split(', ')[1] || text}` : text[0].toUpperCase() + text.slice(1);
    $('[data-exp-total]').textContent = money(list.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    $('[data-exp-list]').innerHTML = list.length
      ? list.map(e => { const c = categoryOf(e.category); return `
        <div class="expense-item">
          <span class="expense-item-icon" title="${esc(c.label)}">${c.icon}</span>
          <span class="expense-item-body"><span class="expense-item-title">${esc(e.title || c.label)}</span><span class="expense-item-meta">${esc(c.label)}${e.createdAt ? ` · ${new Date(e.createdAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : ''}</span></span>
          <b class="expense-item-sum">${money(Number(e.amount) || 0)}</b>
          <button type="button" class="icon-button expense-item-delete" data-exp-delete="${esc(e.id)}" title="Удалить" aria-label="Удалить">${icon('close')}</button>
        </div>`; }).join('')
      : '<p class="expense-empty">В этот день расходов нет</p>';
  }

  function open(key = dateKey(new Date())) {
    beforeOpen();
    day = key;
    $('[data-exp-error]').classList.add('hidden');
    paintCats(); paintDialog();
    dialog.showModal();
    // На телефоне клавиатуру сразу не открываем — пусть человек сначала увидит список.
    if (document.documentElement.dataset.platform !== 'mobile') setTimeout(() => $('[data-exp-amount]').focus(), 50);
  }

  card.onclick = () => open();
  $('[data-exp-close]').onclick = () => dialog.close();
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  const shift = n => { const d = keyToDate(day); d.setDate(d.getDate() + n); day = dateKey(d); paintDialog(); };
  $('[data-exp-prev]').onclick = () => shift(-1);
  $('[data-exp-next]').onclick = () => shift(1);
  $('[data-exp-cats]').onclick = e => { const b = e.target.closest('[data-cat]'); if (b) { category = b.dataset.cat; paintCats(); } };
  $('[data-exp-list]').onclick = e => {
    const b = e.target.closest('[data-exp-delete]');
    if (!b) return;
    const item = getExpenses().find(x => x.id === b.dataset.expDelete);
    if (item) remove(item);
  };
  $('[data-exp-form]').onsubmit = e => {
    e.preventDefault();
    const raw = $('[data-exp-amount]').value.replace(/\s/g, '').replace(',', '.');
    const amount = Number(raw);
    if (!raw || !Number.isFinite(amount) || amount <= 0) { $('[data-exp-error]').classList.remove('hidden'); $('[data-exp-amount]').focus(); return; }
    $('[data-exp-error]').classList.add('hidden');
    const now = Date.now();
    add({ id: crypto.randomUUID(), date: day, amount: Math.round(amount * 100) / 100, title: $('[data-exp-what]').value.trim(), category, createdAt: now, updatedAt: now });
    $('[data-exp-amount]').value = ''; $('[data-exp-what]').value = '';
    $('[data-exp-amount]').focus();
  };

  // ---- окно «Статистика»: категории за месяц, сравнение с прошлым, бюджет ----
  const stats = document.createElement('dialog');
  stats.className = 'glass-dialog expense-dialog expense-stats';
  document.body.appendChild(stats);
  let statsMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
  const MONTHS_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];

  function paintStats() {
    const list = getExpenses();
    const y = statsMonth.getFullYear(), m = statsMonth.getMonth();
    const prefix = `${y}-${pad(m + 1)}-`;
    const items = list.filter(e => e.date?.startsWith(prefix));
    const total = items.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const prevDate = new Date(y, m - 1, 1);
    const prev = monthTotal(list, prevDate.getFullYear(), prevDate.getMonth());
    const now = new Date();
    const isCurrent = y === now.getFullYear() && m === now.getMonth();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const daysPassed = isCurrent ? now.getDate() : daysInMonth;
    const perDay = daysPassed ? total / daysPassed : 0;
    const budget = Number(getBudget()) || 0;
    const byCat = CATEGORIES.map(c => ({ ...c, sum: items.filter(e => (categoryOf(e.category).id) === c.id).reduce((s, e) => s + (Number(e.amount) || 0), 0) }))
      .filter(c => c.sum > 0).sort((a, b) => b.sum - a.sum);
    const max = Math.max(1, ...byCat.map(c => c.sum));
    let compare = '';
    if (prev > 0 && total > 0) {
      const diff = Math.round((total / prev - 1) * 100);
      const inMonth = MONTHS_IN[prevDate.getMonth()];
      compare = diff === 0 ? 'Столько же, сколько в прошлом месяце' : diff < 0 ? `На ${-diff}% меньше, чем в ${inMonth}` : `На ${diff}% больше, чем в ${inMonth}`;
    }
    const forecast = isCurrent && total > 0 ? perDay * daysInMonth : 0;
    stats.innerHTML = `
      <div class="expense-head">
        <button type="button" class="calendar-arrow" data-st-prev aria-label="Предыдущий месяц">${icon('left')}</button>
        <div class="expense-head-text"><span class="dialog-kicker">СТАТИСТИКА</span><h2>${MONTHS[m][0].toUpperCase() + MONTHS[m].slice(1)} ${y}</h2></div>
        <button type="button" class="calendar-arrow" data-st-next aria-label="Следующий месяц">${icon('right')}</button>
        <button type="button" class="icon-button" data-st-close aria-label="Закрыть">${icon('close')}</button>
      </div>
      <div class="expense-total"><span>Потрачено за месяц</span><b>${money(total)}</b></div>
      <div class="stats-facts">
        <div><span>В среднем в день</span><b>${money(Math.round(perDay))}</b></div>
        ${forecast ? `<div><span>Прогноз на месяц</span><b>${money(Math.round(forecast))}</b></div>` : ''}
        <div><span>Прошлый месяц</span><b>${money(prev)}</b></div>
      </div>
      ${compare ? `<p class="stats-compare ${total > prev ? 'up' : 'down'}">${icon(total > prev ? 'trendUp' : 'trendDown')} ${compare}</p>` : ''}
      <div class="stats-budget">
        <div class="stats-budget-row"><span>Бюджет на месяц</span>
          <span class="stats-budget-edit"><input data-st-budget inputmode="decimal" placeholder="не задан" value="${budget || ''}"><span>грн</span></span>
        </div>
        ${budget ? `${budgetBar(total, budget)}<small class="stats-budget-left ${total > budget ? 'over' : ''}">${total > budget ? `Перерасход ${money(total - budget)}` : `Осталось ${money(budget - total)}${isCurrent ? ` · можно тратить ~${money(Math.max(0, Math.floor((budget - total) / Math.max(1, daysInMonth - now.getDate() + 1))))} в день` : ''}`}</small>` : '<small class="stats-budget-left">Задайте сумму — карточка расходов покажет, сколько осталось</small>'}
      </div>
      <div class="stats-cats">${byCat.length ? byCat.map(c => `
        <div class="stats-cat">
          <span class="stats-cat-icon">${c.icon}</span>
          <span class="stats-cat-body"><span class="stats-cat-top"><span>${c.label}</span><b>${money(c.sum)}</b></span><span class="stats-cat-bar"><span style="width:${(c.sum / max * 100).toFixed(1)}%"></span></span></span>
          <span class="stats-cat-part">${Math.round(c.sum / total * 100)}%</span>
        </div>`).join('') : '<p class="expense-empty">В этом месяце расходов нет</p>'}</div>`;
    stats.querySelector('[data-st-close]').onclick = () => stats.close();
    stats.querySelector('[data-st-prev]').onclick = () => { statsMonth = new Date(y, m - 1, 1); paintStats(); };
    stats.querySelector('[data-st-next]').onclick = () => { statsMonth = new Date(y, m + 1, 1); paintStats(); };
    const budgetInput = stats.querySelector('[data-st-budget]');
    budgetInput.onchange = () => {
      const value = Number(budgetInput.value.replace(/\s/g, '').replace(',', '.'));
      setBudget(Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
      paintStats(); paintCard();
    };
    budgetInput.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); budgetInput.blur(); } };
  }
  function openStats(month = new Date()) {
    beforeOpen();
    statsMonth = new Date(month.getFullYear(), month.getMonth(), 1);
    paintStats();
    stats.showModal();
  }
  stats.addEventListener('click', e => { if (e.target === stats) stats.close(); });
  $('[data-exp-stats]').onclick = () => openStats(keyToDate(day));

  // Перерисовать всё после изменений (в том числе пришедших синхронизацией)
  function refresh() { paintCard(); if (dialog.open) paintDialog(); if (stats.open && !stats.contains(document.activeElement)) paintStats(); }
  paintCard();
  // В полночь «сегодня» меняется
  setInterval(paintCard, 60000);
  return { open, refresh, openStats };
}

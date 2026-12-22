// Аналоговые часы в левом нижнем углу. По нажатию открываются большие часы,
// на циферблате которых точками отмечены сроки задач на ближайшие 12 часов.
const HOUR = 3600000;

function faceSvg(extra = '') {
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const major = i % 5 === 0, quarter = i % 15 === 0;
    if (!major && !extra) return '';
    return `<line class="clock-tick ${quarter ? 'major' : major ? '' : 'minor'}" x1="50" y1="${quarter ? 8 : major ? 9 : 11}" x2="50" y2="${quarter ? 16 : major ? 13 : 12.6}" transform="rotate(${i * 6} 50 50)"/>`;
  }).join('');
  return `
    <svg class="clock-face" viewBox="0 0 100 100" role="img" aria-label="Часы">
      <circle class="clock-rim" cx="50" cy="50" r="46"/>
      ${ticks}
      ${extra}
      <g data-due-dots></g>
      <line class="clock-hand hour" data-hand="hour" x1="50" y1="50" x2="50" y2="28"/>
      <line class="clock-hand minute" data-hand="minute" x1="50" y1="50" x2="50" y2="17"/>
      <line class="clock-hand second" data-hand="second" x1="50" y1="60" x2="50" y2="14"/>
      <circle class="clock-pin" cx="50" cy="50" r="3"/>
    </svg>`;
}

// Углы стрелок с учётом миллисекунд — секундная стрелка идёт плавно, без рывков.
function angles(now) {
  const s = now.getSeconds() + now.getMilliseconds() / 1000;
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  return { hour: h * 30, minute: m * 6, second: s * 6 };
}
function setHands(svg, a, k = 1) {
  for (const hand of ['hour', 'minute', 'second']) {
    svg.querySelector(`[data-hand="${hand}"]`).setAttribute('transform', `rotate(${(a[hand] * k).toFixed(3)} 50 50)`);
  }
}
const easeOut = t => 1 - Math.pow(1 - t, 3);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const esc = text => String(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const timeOf = date => date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

/**
 * @param root      контейнер маленьких часов
 * @param getTasks  () => [{ noteId, label, due, date }] — незавершённые задачи со сроком
 * @param openTask  открыть задачу в заметке
 * @param beforeOpen вызывается перед открытием больших часов (например, закрыть меню на телефоне)
 */
export function createClock(root, { getTasks = () => [], openTask = () => {}, beforeOpen = () => {} } = {}) {
  root.innerHTML = `${faceSvg()}
    <div class="clock-text">
      <span class="clock-time" data-clock-time></span>
      <span class="clock-date" data-clock-date></span>
    </div>`;
  root.setAttribute('role', 'button');
  root.tabIndex = 0;
  root.title = 'Открыть большие часы';
  const svg = root.querySelector('svg');
  const timeEl = root.querySelector('[data-clock-time]');
  const dateEl = root.querySelector('[data-clock-date]');

  // Большие часы — отдельное окно в стиле приложения.
  const dialog = document.createElement('dialog');
  dialog.className = 'glass-dialog big-clock-dialog';
  dialog.innerHTML = `
    <div class="big-clock">
      <div class="big-clock-face">${faceSvg('<circle class="clock-ring" cx="50" cy="50" r="40.5" pathLength="120" transform="rotate(-90 50 50)"/>')}</div>
      <div class="big-clock-time" data-big-time></div>
      <div class="big-clock-date" data-big-date></div>
      <div class="big-clock-list" data-big-list></div>
      <button type="button" class="big-clock-close" data-big-close autofocus>Закрыть</button>
    </div>`;
  document.body.appendChild(dialog);
  const bigSvg = dialog.querySelector('svg');
  const dotsEl = bigSvg.querySelector('[data-due-dots]');
  const listEl = dialog.querySelector('[data-big-list]');
  let shown = [];

  function renderTasks(now) {
    const all = getTasks().filter(t => t.date instanceof Date && !Number.isNaN(t.date.getTime()));
    const soon = all.filter(t => t.date - now >= 0 && t.date - now <= 12 * HOUR).sort((a, b) => a.date - b.date);
    const overdue = all.filter(t => t.date < now && now - t.date <= 24 * HOUR).sort((a, b) => b.date - a.date);
    shown = [...overdue, ...soon];
    // Точка ставится на циферблате там, где будет часовая стрелка в момент срока.
    dotsEl.innerHTML = soon.map((t, i) => {
      const h = (t.date.getHours() % 12) + t.date.getMinutes() / 60;
      const a = (h * 30 - 90) * Math.PI / 180;
      const x = 50 + Math.cos(a) * 40.5, y = 50 + Math.sin(a) * 40.5;
      const close = t.date - now <= HOUR;
      return `<circle class="due-dot ${close ? 'soon' : ''}" style="animation-delay:${450 + i * 70}ms" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="3.4" data-index="${overdue.length + i}"><title>${esc(t.label)} — ${timeOf(t.date)}</title></circle>`;
    }).join('');
    const row = (t, i, kind) => `<button type="button" class="big-clock-task ${kind}" data-index="${i}"><span class="big-clock-dot"></span><span class="big-clock-label">${esc(t.label)}</span><span class="big-clock-when">${kind === 'overdue' ? 'просрочено · ' : ''}${timeOf(t.date)}</span></button>`;
    listEl.innerHTML = shown.length
      ? `<div class="big-clock-head">Сроки на ближайшие 12 часов</div>${overdue.map((t, i) => row(t, i, 'overdue')).join('')}${soon.map((t, i) => row(t, overdue.length + i, t.date - now <= HOUR ? 'soon' : '')).join('')}`
      : '<div class="big-clock-empty">В ближайшие 12 часов сроков нет</div>';
  }

  let lastSecond = -1, intro = 0;
  // Текст обновляем раз в секунду, стрелки — каждый кадр.
  function updateText(now) {
    const time = timeOf(now);
    const date = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
    timeEl.textContent = time;
    dateEl.textContent = date[0].toUpperCase() + date.slice(1);
    svg.setAttribute('aria-label', `Сейчас ${time}`);
    if (dialog.open) {
      dialog.querySelector('[data-big-time]').textContent = now.toLocaleTimeString('ru-RU');
      dialog.querySelector('[data-big-date]').textContent = dateEl.textContent;
      if (now.getSeconds() === 0) renderTasks(now);
    }
  }
  let lastSmall = 0;
  function frame(stamp) {
    const now = new Date();
    const a = angles(now);
    if (reducedMotion()) { a.second = Math.floor(a.second / 6) * 6; }
    // Маленьким часам хватает ~20 кадров в секунду — на глаз так же плавно, а нагрузки втрое меньше.
    if (stamp - lastSmall >= 48 || reducedMotion()) { lastSmall = stamp; setHands(svg, a); }
    if (dialog.open) {
      // При открытии стрелки плавно «докручиваются» от 12 часов до текущего времени.
      const k = intro ? easeOut(Math.min(1, (stamp - intro) / 900)) : 1;
      if (k >= 1) intro = 0;
      setHands(bigSvg, a, k);
    }
    if (now.getSeconds() !== lastSecond) { lastSecond = now.getSeconds(); updateText(now); }
    // На телефоне маленькие часы спрятаны в закрытом меню — тогда не тратим батарею на 60 кадров в секунду.
    const hidden = document.documentElement.dataset.platform === 'mobile' && !dialog.open && !document.body.classList.contains('drawer-open');
    if (hidden) setTimeout(() => requestAnimationFrame(frame), 1000 - now.getMilliseconds());
    else if (!dialog.open) setTimeout(() => requestAnimationFrame(frame), 45); // не будим браузер на каждый кадр
    else requestAnimationFrame(frame);
  }

  function open() {
    beforeOpen();
    renderTasks(new Date());
    intro = reducedMotion() ? 0 : performance.now();
    setHands(bigSvg, angles(new Date()), intro ? 0 : 1);
    dialog.showModal();
    updateText(new Date());
  }
  root.addEventListener('click', open);
  root.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  dialog.addEventListener('click', e => {
    const item = e.target.closest('[data-index]');
    if (item) { const task = shown[Number(item.dataset.index)]; dialog.close(); openTask(task); return; }
    if (e.target.closest('[data-big-close]') || e.target === dialog) dialog.close();
  });

  updateText(new Date());
  requestAnimationFrame(frame);
}

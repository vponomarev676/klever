// Ползунок прокрутки заметки: крупный бегунок, метки заголовков и задач, переход по клику.
export function createNoteSlider({ scroller, content, host }) {
  host.innerHTML = `
    <div class="slider-track" data-track>
      <div class="slider-marks" data-marks></div>
      <div class="slider-thumb" data-thumb></div>
    </div>
    <span class="slider-bubble" data-bubble></span>
    <div class="slider-tip" data-tip></div>`;
  const tip = host.querySelector('[data-tip]');
  const track = host.querySelector('[data-track]');
  const thumb = host.querySelector('[data-thumb]');
  const marks = host.querySelector('[data-marks]');
  const bubble = host.querySelector('[data-bubble]');
  let frame = 0;

  const maxScroll = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const offsetOf = el => el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;

  function layout() {
    frame = 0;
    const max = maxScroll();
    host.classList.toggle('hidden', max < 8);
    if (max < 8) return;
    const trackH = track.clientHeight;
    const thumbH = Math.max(40, Math.round(trackH * scroller.clientHeight / scroller.scrollHeight));
    // Позиция через top, а не transform: у бегунка нет отдельного слоя, и рядом не остаётся «следов».
    const top = Math.round((trackH - thumbH) * scroller.scrollTop / max);
    thumb.style.height = `${thumbH}px`;
    thumb.style.top = `${top}px`;
    bubble.style.top = `${top + thumbH / 2}px`;
    bubble.textContent = `${Math.round(100 * scroller.scrollTop / max)}%`;
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(layout); };

  function buildMarks() {
    const total = scroller.scrollHeight || 1;
    const items = [...content.querySelectorAll('h1, h2, h3, [data-task], img')];
    marks.innerHTML = '';
    for (const el of items) {
      const kind = el.matches('[data-task]') ? 'task' : el.matches('img') ? 'image' : 'heading';
      const text = kind === 'task' ? el.querySelector('.task-label')?.textContent.trim() : kind === 'image' ? 'Фото' : el.textContent.trim();
      const mark = document.createElement('button');
      mark.type = 'button';
      // Свои классы mark-*: класс «task» уже занят задачами чек-листа (их стили растягивали метку в полосу).
      mark.className = `slider-mark mark-${kind}${kind === 'task' && el.classList.contains('done') ? ' is-done' : ''}`;
      mark.style.top = `${Math.min(99.5, 100 * offsetOf(el) / total)}%`;
      mark.dataset.label = text || (kind === 'heading' ? 'Заголовок' : 'Задача');
      mark.setAttribute('aria-label', `Перейти: ${mark.dataset.label}`);
      mark.onpointerenter = () => { tip.textContent = mark.dataset.label; tip.style.top = mark.style.top; tip.classList.add('visible'); };
      mark.onpointerleave = () => tip.classList.remove('visible');
      mark.onclick = event => { event.stopPropagation(); scroller.scrollTo({ top: offsetOf(el) - 16, behavior: 'smooth' }); };
      marks.appendChild(mark);
    }
    schedule();
  }
  let marksTimer;
  // Метки пересчитываем, когда перестали печатать, и в свободное время браузера — чтобы не мешать набору.
  const idle = window.requestIdleCallback || (fn => setTimeout(fn, 0));
  const scheduleMarks = () => { clearTimeout(marksTimer); marksTimer = setTimeout(() => idle(buildMarks, { timeout: 500 }), 400); };

  // Перетаскивание бегунка
  thumb.addEventListener('pointerdown', event => {
    event.preventDefault();
    thumb.setPointerCapture(event.pointerId);
    host.classList.add('dragging');
    const startY = event.clientY;
    const startTop = scroller.scrollTop;
    const ratio = maxScroll() / Math.max(1, track.clientHeight - thumb.offsetHeight);
    const move = e => { scroller.scrollTop = startTop + (e.clientY - startY) * ratio; };
    const up = () => { host.classList.remove('dragging'); thumb.removeEventListener('pointermove', move); thumb.removeEventListener('pointerup', up); thumb.removeEventListener('pointercancel', up); };
    thumb.addEventListener('pointermove', move);
    thumb.addEventListener('pointerup', up);
    thumb.addEventListener('pointercancel', up);
  });
  // Клик по дорожке — перейти в это место заметки
  track.addEventListener('pointerdown', event => {
    if (event.target !== track && event.target !== marks) return;
    const rect = track.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / rect.height;
    scroller.scrollTo({ top: ratio * scroller.scrollHeight - scroller.clientHeight / 2, behavior: 'smooth' });
  });
  // Колесо над ползунком тоже прокручивает заметку
  host.addEventListener('wheel', event => { scroller.scrollTop += event.deltaY; event.preventDefault(); }, { passive: false });

  scroller.addEventListener('scroll', schedule, { passive: true });
  new ResizeObserver(() => { schedule(); scheduleMarks(); }).observe(content);
  new ResizeObserver(schedule).observe(scroller);
  new MutationObserver(scheduleMarks).observe(content, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });

  return { refresh: () => { buildMarks(); layout(); } };
}

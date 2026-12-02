// Перестановка задач чек-листа: тянем за ручку ⋮⋮ (мышью или пальцем).
// Задача двигается «вживую» между другими задачами заметки, у краёв заметка сама прокручивается.
export function initTaskDrag({ editor, scroller, onChange }) {
  let drag = null;

  const tasks = () => [...editor.querySelectorAll('[data-task]')];

  function autoScroll() {
    if (!drag) return;
    const rect = scroller.getBoundingClientRect();
    const edge = 60;
    let speed = 0;
    if (drag.y < rect.top + edge) speed = -Math.ceil((rect.top + edge - drag.y) / 6);
    else if (drag.y > rect.bottom - edge) speed = Math.ceil((drag.y - (rect.bottom - edge)) / 6);
    if (speed) { scroller.scrollTop += speed; reorder(); }
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function reorder() {
    const { task, y } = drag;
    const others = tasks().filter(t => t !== task);
    // Первая задача, середина которой ниже пальца, — ставим перед ней; иначе — после последней.
    const before = others.find(t => { const r = t.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (before) { if (task.nextElementSibling !== before) before.before(task); }
    else if (others.length) { const last = others.at(-1); if (last.nextElementSibling !== task) last.after(task); }
  }

  editor.addEventListener('pointerdown', event => {
    const handle = event.target.closest('[data-task-drag]');
    if (!handle || event.button > 0) return;
    event.preventDefault();
    const task = handle.closest('[data-task]');
    // Захватываем указатель на редакторе, а не на ручке: ручка переезжает в DOM вместе с задачей,
    // и захват на ней сбрасывался бы при первой же перестановке.
    editor.setPointerCapture(event.pointerId);
    drag = { task, handle, y: event.clientY, start: tasks().indexOf(task), frame: 0 };
    task.classList.add('is-dragging');
    document.body.classList.add('task-dragging');
    drag.frame = requestAnimationFrame(autoScroll);
  });
  editor.addEventListener('pointermove', event => {
    if (!drag) return;
    drag.y = event.clientY;
    reorder();
  });
  const finish = () => {
    if (!drag) return;
    cancelAnimationFrame(drag.frame);
    drag.task.classList.remove('is-dragging');
    document.body.classList.remove('task-dragging');
    const moved = tasks().indexOf(drag.task) !== drag.start;
    drag = null;
    if (moved) onChange();
  };
  editor.addEventListener('pointerup', finish);
  editor.addEventListener('pointercancel', finish);
  editor.addEventListener('lostpointercapture', finish);
  // Клик по ручке ничего не должен делать (иначе сработает редактирование названия и т. п.).
  editor.addEventListener('click', event => { if (event.target.closest('[data-task-drag]')) { event.preventDefault(); event.stopPropagation(); } }, true);
}

/** Переставить задачу на одну позицию вверх (-1) или вниз (+1). */
export function moveTask(editor, task, direction) {
  const list = [...editor.querySelectorAll('[data-task]')];
  const index = list.indexOf(task);
  const neighbour = list[index + direction];
  if (!neighbour) return false;
  if (direction < 0) neighbour.before(task); else neighbour.after(task);
  task.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  task.classList.add('flash');
  setTimeout(() => task.classList.remove('flash'), 900);
  return true;
}

// Плавные анимации интерфейса. Если в системе включено «Убрать анимации», всё работает мгновенно.
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- Окна <dialog>: появляются сами по CSS, а закрытие задерживаем до конца анимации ----
const nativeClose = HTMLDialogElement.prototype.close;
const nativeShowModal = HTMLDialogElement.prototype.showModal;

HTMLDialogElement.prototype.close = function (returnValue) {
  if (!this.open) return;
  if (this.dataset.closing) return;
  if (reduced()) return nativeClose.call(this, returnValue);
  this.dataset.closing = '1';
  this.classList.add('is-closing');
  const finish = () => {
    clearTimeout(timer);
    this.removeEventListener('animationend', onEnd);
    if (!this.dataset.closing) return; // окно успели открыть снова
    delete this.dataset.closing;
    this.classList.remove('is-closing');
    nativeClose.call(this, returnValue);
  };
  const onEnd = event => { if (event.target === this) finish(); };
  this.addEventListener('animationend', onEnd);
  const timer = setTimeout(finish, 280);
};

HTMLDialogElement.prototype.showModal = function () {
  if (this.dataset.closing) { delete this.dataset.closing; this.classList.remove('is-closing'); }
  if (this.open) return;
  return nativeShowModal.call(this);
};

/** Перезапустить CSS-анимацию появления на элементе. */
export function replay(el, className) {
  if (!el || reduced()) return;
  el.classList.remove(className);
  void el.offsetWidth; // сброс, чтобы анимация началась заново
  el.classList.add(className);
  el.addEventListener('animationend', () => el.classList.remove(className), { once: true });
}

/**
 * Новые задачи в заметке мягко «выезжают». Перестановка (перетаскивание, «выше/ниже»)
 * и открытие заметки анимацию не запускают.
 */
export function animateNewTasks(editor, isRendering) {
  new MutationObserver(records => {
    if (isRendering() || reduced() || document.body.classList.contains('task-dragging')) return;
    const removed = new Set(records.flatMap(r => [...r.removedNodes]));
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || removed.has(node) || !node.matches('[data-task]')) continue;
        replay(node, 'task-enter');
      }
    }
  }).observe(editor, { childList: true });
}

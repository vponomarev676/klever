// Оформленные под тему окна подтверждения и уведомлений вместо системных confirm()/alert().
const dialog = document.querySelector('#confirmDialog');
const kickerEl = dialog.querySelector('[data-confirm-kicker]');
const titleEl = dialog.querySelector('[data-confirm-title]');
const textEl = dialog.querySelector('[data-confirm-text]');
const okButton = dialog.querySelector('[data-confirm-ok]');
const cancelButton = dialog.querySelector('[data-confirm-cancel]');
let resolveCurrent = null;

function finish(result) {
  if (!resolveCurrent) return;
  const resolve = resolveCurrent;
  resolveCurrent = null;
  if (dialog.open) dialog.close();
  resolve(result);
}

okButton.addEventListener('click', () => finish(true));
cancelButton.addEventListener('click', () => finish(false));
dialog.querySelector('[data-confirm-close]').addEventListener('click', () => finish(false));
dialog.addEventListener('close', () => finish(false)); // Esc
dialog.addEventListener('click', event => { if (event.target === dialog) finish(false); }); // клик по фону

function open({ kicker = '', title, text = '', okText = 'OK', cancelText = 'Отмена', danger = false, showCancel = true }) {
  finish(false);
  kickerEl.textContent = kicker;
  kickerEl.classList.toggle('danger-kicker', danger);
  titleEl.textContent = title;
  textEl.textContent = text;
  okButton.textContent = okText;
  okButton.classList.toggle('danger-action', danger);
  cancelButton.textContent = cancelText;
  cancelButton.classList.toggle('hidden', !showCancel);
  return new Promise(resolve => {
    resolveCurrent = resolve;
    dialog.showModal();
    (showCancel && danger ? cancelButton : okButton).focus();
  });
}

export function confirmDialog(options) {
  return open(options);
}

export function alertDialog({ kicker = 'ОШИБКА', title = 'Что-то пошло не так', text = '', okText = 'Понятно' }) {
  return open({ kicker, title, text, okText, danger: true, showCancel: false });
}

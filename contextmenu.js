// Контекстное меню (ПКМ) в стиле приложения вместо системного меню WebView.
const menu = document.createElement('div');
menu.className = 'context-menu';
menu.setAttribute('role', 'menu');
menu.hidden = true;
document.body.appendChild(menu);
let currentItems = [];

const escapeHtml = text => { const div = document.createElement('div'); div.textContent = text; return div.innerHTML; };

export function hideMenu() {
  if (menu.hidden) return;
  menu.hidden = true;
  currentItems = [];
}

/** items: массив { label, icon?, hint?, danger?, disabled?, action } или '-' для разделителя. */
export function showMenu(x, y, items) {
  currentItems = items.filter(Boolean);
  // Убираем разделители в начале, в конце и подряд.
  currentItems = currentItems.filter((item, i, list) => item !== '-' || (i > 0 && i < list.length - 1 && list[i - 1] !== '-'));
  if (!currentItems.length) return hideMenu();
  menu.innerHTML = currentItems.map((item, index) => item === '-'
    ? '<div class="context-sep" role="separator"></div>'
    : `<button type="button" class="context-item ${item.danger ? 'danger' : ''}" role="menuitem" data-index="${index}" ${item.disabled ? 'disabled' : ''}>
        <span class="context-icon" aria-hidden="true">${item.icon || ''}</span>
        <span class="context-label">${escapeHtml(item.label)}</span>
        ${item.hint ? `<span class="context-hint">${escapeHtml(item.hint)}</span>` : ''}
      </button>`).join('');
  // Открытое модальное окно лежит поверх всего, поэтому меню кладём внутрь него.
  const host = document.querySelector('dialog[open]') || document.body;
  if (menu.parentElement !== host) host.appendChild(menu);
  menu.hidden = false;
  // Не даём меню выйти за край окна.
  const { width, height } = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(6, Math.min(x, innerWidth - width - 6))}px`;
  menu.style.top = `${Math.max(6, Math.min(y, innerHeight - height - 6))}px`;
}

// mousedown не отдаёт фокус меню — выделение текста в редакторе сохраняется.
menu.addEventListener('mousedown', event => event.preventDefault());
menu.addEventListener('click', event => {
  const button = event.target.closest('[data-index]');
  if (!button || button.disabled) return;
  const item = currentItems[Number(button.dataset.index)];
  hideMenu();
  item?.action?.();
});
document.addEventListener('mousedown', event => { if (!menu.contains(event.target)) hideMenu(); }, true);
document.addEventListener('keydown', event => { if (event.key === 'Escape') hideMenu(); }, true);
window.addEventListener('blur', hideMenu);
window.addEventListener('resize', hideMenu);
document.addEventListener('scroll', hideMenu, true);

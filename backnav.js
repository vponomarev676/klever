// Кнопка «Назад» на Android. WebView сначала делает history.back(), и только когда истории
// нет — закрывает приложение. Поэтому, пока открыто окно, меню или календарь, держим одну
// «страховочную» запись в истории: «Назад» снимает её, а мы закрываем верхний слой.
export function initBackNavigation({ layers }) {
  let guard = false;        // есть ли наша запись в истории
  let ignorePop = false;    // popstate от нашего собственного history.back()
  let scheduled = false;
  const dialogOrder = [];   // порядок открытия окон: закрываем последнее

  const anyOpen = () => dialogOrder.length > 0 || layers.some(layer => layer.isOpen());

  function sync() {
    scheduled = false;
    if (anyOpen() && !guard) {
      history.pushState({ kleverGuard: true }, '');
      guard = true;
    } else if (!anyOpen() && guard) {
      // Слой закрыли кнопкой в интерфейсе — убираем лишнюю запись, чтобы следующий «Назад» вышел из приложения.
      guard = false;
      ignorePop = true;
      history.back();
    }
  }
  const scheduleSync = () => { if (!scheduled) { scheduled = true; queueMicrotask(sync); } };

  function closeTopmost() {
    const dialog = dialogOrder.at(-1);
    if (dialog) {
      // Как Esc: окна сами решают, можно ли закрыться (например, во время установки обновления — нельзя).
      const event = new Event('cancel', { cancelable: true });
      dialog.dispatchEvent(event);
      if (!event.defaultPrevented) dialog.close();
      return;
    }
    layers.find(layer => layer.isOpen())?.close();
  }

  window.addEventListener('popstate', () => {
    if (ignorePop) { ignorePop = false; return; }
    guard = false;
    closeTopmost();
    scheduleSync();
  });

  // Следим за окнами <dialog> и прочими слоями.
  new MutationObserver(records => {
    for (const record of records) {
      const el = record.target;
      if (el instanceof HTMLDialogElement && record.attributeName === 'open') {
        const index = dialogOrder.indexOf(el);
        if (el.open && index < 0) dialogOrder.push(el);
        if (!el.open && index >= 0) dialogOrder.splice(index, 1);
      }
    }
    scheduleSync();
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open', 'class', 'data-view', 'hidden'] });

  // Приложение может само сказать «состояние слоёв изменилось» (например, открыли корзину)
  return { sync: scheduleSync };
}

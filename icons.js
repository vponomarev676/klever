// Все иконки интерфейса в одном месте. Сетка 24×24, линия 1.75, скруглённые концы, цвет берётся из текста.
// У предметов (папка, заметка, календарь…) лёгкая заливка тем же цветом, у действий (плюс, стрелки…) только линия.
const SOFT = 'fill="currentColor" fill-opacity=".18"';
const DOT = 'fill="currentColor" stroke="none"';
const p = (d, attrs = '') => `<path ${attrs} d="${d}"/>`;
const soft = d => p(d, SOFT);
const box = (x, y, w, h, r, attrs = SOFT) => `<rect ${attrs} x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`;
const ring = (x, y, r, attrs = '') => `<circle ${attrs} cx="${x}" cy="${y}" r="${r}"/>`;
const dot = (x, y, r = 1.1) => ring(x, y, r, DOT);

const TRAY = 'M4.5 13.5v4a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-4';
const STAR = 'M12 3.5l2.6 5.3 5.9.850-4.25 4.15 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.65l5.9-.85z';
// Шестерёнка: восемь зубцов считаются по кругу, поэтому она ровная.
const GEAR = Array.from({ length: 8 }, (_, i) => [[-13, 6.7], [-9, 8.8], [9, 8.8], [13, 6.7]].map(([a, r]) => {
  const t = (i * 45 + a) * Math.PI / 180;
  return `${(12 + r * Math.sin(t)).toFixed(2)} ${(12 - r * Math.cos(t)).toFixed(2)}`;
}).join('L')).join('L');
// Лист клевера — тот же, что на иконке приложения (src-tauri/icons/icon.svg).
const LEAF = 'M0-8C-22-38-94-68-94-120c0-34 24-56 52-56 20 0 36 11 42 28 6-17 22-28 42-28 28 0 52 22 52 56C94-68 22-38 0-8z';
const CLOVER = `<g transform="translate(12 11.3) scale(.059)" fill="currentColor" stroke="none">${[0, 114, -114].map(a => `<path transform="rotate(${a})" d="${LEAF}"/>`).join('')}<path d="M-11 6h22c0 62 12 104 42 138 6 7 5 16-2 21l-9 7c-7 5-15 4-20-3C2 134-11 84-11 6z"/></g>`;

const SHAPES = {
  clover: CLOVER,
  // Разделы и предметы
  note: soft('M7.5 3.5H14l5 5V18a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 18V6a2.5 2.5 0 0 1 2.5-2.5z') + p('M14 3.5V7a1.5 1.5 0 0 0 1.5 1.5H19M8.5 13h7M8.5 16.5H13'),
  calendar: box(3.5, 5, 17, 15.5, 3) + p('M3.5 10h17M8 3v4M16 3v4') + dot(8, 13.7) + dot(12, 13.7) + dot(16, 13.7) + dot(8, 17) + dot(12, 17),
  photo: box(3.5, 4.5, 17, 15, 3) + dot(8.7, 9.3, 1.6) + p('m4 17 4.2-4a1.5 1.5 0 0 1 2.1 0l2.7 2.7 2-1.9a1.5 1.5 0 0 1 2.1 0l3.3 3.2'),
  folder: soft('M3.5 7A2.5 2.5 0 0 1 6 4.5h3.2a2 2 0 0 1 1.5.700l1.1 1.3a2 2 0 0 0 1.5.700H18a2.5 2.5 0 0 1 2.5 2.5V17a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 17z'),
  trash: soft('M6.5 7l.8 11.2a2.5 2.5 0 0 0 2.5 2.3h4.4a2.5 2.5 0 0 0 2.5-2.3L17.5 7') + p('M4 7h16M9 7V5.5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2V7M10.2 11.5v4.5M13.8 11.5v4.5'),
  settings: soft(`M${GEAR}z`) + ring(12, 12, 2.7),
  search: ring(10.75, 10.75, 6.75, SOFT) + p('m16 16 4.5 4.5'),
  star: soft(STAR), starOn: p(STAR, 'fill="currentColor"'),
  pin: soft('M9 3.5h6l-.8 6 3.3 3.5v1.5h-11V13l3.3-3.5z') + p('M12 14.5V21'),
  wallet: box(3.5, 7, 17, 13, 3) + p('M6 7l9.2-3a1.5 1.5 0 0 1 1.9 1.4V7M20.5 11.5h-3.75a2 2 0 0 0 0 4h3.75'),
  chart: box(3.75, 12, 4, 8, 1.25) + box(10, 4, 4, 16, 1.25) + box(16.25, 8.5, 4, 11.5, 1.25),
  // Действия
  plus: p('M12 5v14M5 12h14'), minus: p('M6 12h12'), close: p('m6.5 6.5 11 11M17.5 6.5l-11 11'),
  maximize: box(6, 6, 12, 12, 2.5, ''), menu: p('M4 7h16M4 12h16M4 17h10'),
  left: p('m14.5 6-6 6 6 6'), right: p('m9.5 6 6 6-6 6'), up: p('M12 19V5M6 11l6-6 6 6'), down: p('M12 5v14M6 13l6 6 6-6'),
  check: p('m5.5 12.5 4.2 4.2L18.5 8'), checkbox: box(4, 4, 16, 16, 4) + p('m8 12.3 2.8 2.8L16 9.5'),
  share: p(`M12 15V3.5M8 7.5l4-4 4 4${TRAY}`), import: p(`M12 3.5V15M8 11l4 4 4-4${TRAY}`),
  restore: p('M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11H9'), sync: p('M7.5 19V4M4 7.5 7.5 4 11 7.5M16.5 5v15M13 16.5l3.5 3.5 3.5-3.5'),
  open: p('M13.5 4H20v6.5M20 4l-8.5 8.5M18 14v3.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 4 17.5v-9A2.5 2.5 0 0 1 6.5 6H10'),
  edit: soft('m4.5 19.5.9-4.1L15.6 5.2a2.1 2.1 0 0 1 3 0l.2.2a2.1 2.1 0 0 1 0 3L8.6 18.6z') + p('m13.5 7.3 3.2 3.2'),
  cut: ring(6, 6.5, 2.5, SOFT) + ring(6, 17.5, 2.5, SOFT) + p('m8 8 11.5 9.5M8 16l11.5-9.5'),
  copy: box(8.5, 8.5, 12, 12, 2.5) + p('M5.5 15.5a2 2 0 0 1-2-2V6A2.5 2.5 0 0 1 6 3.5h7.5a2 2 0 0 1 2 2'),
  paste: p('M9 5H7.5A2.5 2.5 0 0 0 5 7.5V18a2.5 2.5 0 0 0 2.5 2.5h9A2.5 2.5 0 0 0 19 18V7.5A2.5 2.5 0 0 0 16.5 5H15', SOFT) + box(9, 3, 6, 4, 1.5, '') + p('M9 12h6M9 16h4'),
  select: p('M4 8V6.5A2.5 2.5 0 0 1 6.5 4H8M16 4h1.5A2.5 2.5 0 0 1 20 6.5V8M20 16v1.5a2.5 2.5 0 0 1-2.5 2.5H16M8 20H6.5A2.5 2.5 0 0 1 4 17.5V16M8.5 12h7'),
  drag: [6, 12, 18].map(y => dot(9, y, 1.4) + dot(15, y, 1.4)).join(''),
  // Форматирование текста
  bold: p('M7.5 5h5a3.5 3.5 0 0 1 0 7h-5zM7.5 12h6a3.5 3.5 0 0 1 0 7h-6z', 'stroke-width="2.25"'), italic: p('M10 5h8M6 19h8M14 5l-4 14'),
  heading: p('M6.5 5v14M17.5 5v14M6.5 12h11'), code: p('m8 7-5 5 5 5M16 7l5 5-5 5M13.5 5.5l-3 13'),
  quote: soft('M10 13.5H6.5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2H8a2 2 0 0 1 2 2z') + soft('M19.5 13.5H16a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.5a2 2 0 0 1 2 2z') + p('M10 13.5c0 2-1.2 3.2-3.2 3.7M19.5 13.5c0 2-1.2 3.2-3.2 3.7'),
  list: [6.5, 12, 17.5].map(y => dot(5, y, 1.3)).join('') + p('M10 6.5h10M10 12h10M10 17.5h10'),
  task: box(3.5, 4, 6.5, 6.5, 2) + box(3.5, 13.5, 6.5, 6.5, 2) + p('m5.3 7.3 1.1 1.1L8.2 6.2M13.5 7.25h7M13.5 16.75h7'),
  // Расходы
  trendUp: p('m4 16.5 5.5-5.5 3.5 3.5 7-7M15 7.5h5v5'), trendDown: p('m4 7.5 5.5 5.5 3.5-3.5 7 7M15 16.5h5v-5'),
  food: p('M7 11v9.5M4.5 3.5V8A2.5 2.5 0 0 0 7 10.5 2.5 2.5 0 0 0 9.5 8V3.5M7 3.5V8') + soft('M18.5 14.5V3.5c-2.7 1-4.2 3.8-4.2 7.5v3.5z') + p('M18.5 14.5v6'),
  transport: box(4.5, 4, 15, 13.5, 3) + p('M4.5 11.5h15M7.5 17.5V20M16.5 17.5V20') + dot(8.2, 14.5) + dot(15.8, 14.5),
  shop: soft('M6 8h12l1 10a2.3 2.3 0 0 1-2.3 2.5H7.3A2.3 2.3 0 0 1 5 18z') + p('M8.5 11V7a3.5 3.5 0 0 1 7 0v4'),
  fun: soft('M7.5 6.5h9a4.5 4.5 0 0 1 4.4 3.7l.7 4.6a2.5 2.5 0 0 1-4.5 1.9L15.5 15h-7l-1.6 1.7a2.5 2.5 0 0 1-4.5-1.9l.7-4.6a4.5 4.5 0 0 1 4.4-3.7z') + p('M8.3 9v3.5M6.55 10.75h3.5') + dot(14.8, 11.8) + dot(17, 9.7),
  home: soft('m4 11 6.5-6.2a2.2 2.2 0 0 1 3 0L20 11v7a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18z') + p('M9.5 20.5V15.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5v5'),
  other: ring(12, 12, 8.5, SOFT) + dot(8, 12) + dot(12, 12) + dot(16, 12),
};

/** HTML иконки. Размер по умолчанию 18, в кнопках его задают стили. */
export function icon(name, size = 18) {
  if (!SHAPES[name]) throw new Error(`Нет иконки «${name}»`);
  return `<svg class="icon" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${SHAPES[name]}</g></svg>`;
}
export const iconNames = Object.keys(SHAPES);

// Иконки в самой странице: <i data-icon="имя"></i>.
document.querySelectorAll('[data-icon]').forEach(el => { el.outerHTML = icon(el.dataset.icon); });

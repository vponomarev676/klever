// «Сообщить об ошибке»: собирает описание, версию, систему и последние ошибки программы
// и открывает готовую заявку на GitHub (или копирует текст отчёта).
const REPO_ISSUES = 'https://github.com/vponomarev676/klever/issues/new';
const MAX_ERRORS = 15;
const recentErrors = [];

function remember(message) {
  recentErrors.push(`${new Date().toLocaleTimeString('ru-RU')} ${String(message).slice(0, 400)}`);
  if (recentErrors.length > MAX_ERRORS) recentErrors.shift();
}
window.addEventListener('error', event => remember(`${event.message} (${event.filename?.split('/').pop() || '?'}:${event.lineno || 0})`));
window.addEventListener('unhandledrejection', event => remember(`Promise: ${event.reason?.message || event.reason}`));

async function appVersion() {
  try { const { getVersion } = await import('@tauri-apps/api/app'); return await getVersion(); } catch { return 'неизвестна'; }
}

function systemInfo() {
  const ua = navigator.userAgent;
  const windows = /Windows NT 10/.test(ua) ? 'Windows 10/11' : (ua.match(/Windows NT [\d.]+/)?.[0] || navigator.platform);
  const webview = ua.match(/Edg\/([\d.]+)/)?.[1] || ua.match(/Chrome\/([\d.]+)/)?.[1] || '?';
  return `${windows}, WebView ${webview}, экран ${screen.width}×${screen.height}, окно ${innerWidth}×${innerHeight}`;
}

async function buildReport(description) {
  return [
    '### Что случилось',
    description.trim() || '(описание не заполнено)',
    '',
    '### Сведения',
    `- Версия Клевера: ${await appVersion()}`,
    `- Система: ${systemInfo()}`,
    `- Тема: ${document.documentElement.dataset.theme || 'как в системе'}`,
    '',
    '### Последние ошибки программы',
    recentErrors.length ? '```\n' + recentErrors.join('\n') + '\n```' : 'нет',
  ].join('\n');
}

async function openUrl(url) {
  try { const { openUrl: open } = await import('@tauri-apps/plugin-opener'); await open(url); }
  catch { window.open(url, '_blank', 'noopener'); }
}

export function initBugReport() {
  const dialog = document.querySelector('#bugDialog');
  const text = document.querySelector('#bugText');
  const error = document.querySelector('#bugError');
  const status = document.querySelector('#bugStatus');
  const close = () => dialog.close();

  document.querySelector('#reportBugButton').onclick = () => {
    text.value = '';
    error.classList.add('hidden');
    status.textContent = '';
    document.querySelector('#bugErrorsCount').textContent = recentErrors.length ? `Будут приложены последние ошибки программы: ${recentErrors.length}.` : 'Ошибок программы за этот запуск не было.';
    dialog.showModal();
    setTimeout(() => text.focus(), 0);
  };
  document.querySelector('#bugCloseButton').onclick = close;
  document.querySelector('#bugCancelButton').onclick = close;

  document.querySelector('#bugCopyButton').onclick = async () => {
    const report = await buildReport(text.value);
    try { await navigator.clipboard.writeText(report); status.textContent = 'Отчёт скопирован — его можно вставить в письмо или сообщение.'; }
    catch { status.textContent = 'Не удалось скопировать отчёт.'; }
  };

  document.querySelector('#bugSendButton').onclick = async () => {
    if (!text.value.trim()) { error.classList.remove('hidden'); text.focus(); return; }
    const report = await buildReport(text.value);
    const title = `Ошибка: ${text.value.trim().split('\n')[0].slice(0, 70)}`;
    // Длинные ссылки браузер может обрезать — оставляем запас.
    const body = report.length > 6000 ? report.slice(0, 6000) + '\n…' : report;
    await openUrl(`${REPO_ISSUES}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}&labels=bug`);
    status.textContent = 'Открыли страницу заявки в браузере — проверьте текст и нажмите «Create» / «Submit new issue».';
  };
}

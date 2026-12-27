// Напоминания о сроках задач чек-листов.
//  • ПК: пока Клевер открыт (можно свернуть), каждые 20 секунд проверяем сроки и показываем уведомление Windows.
//  • Телефон: напоминания заранее ставятся в Android — они придут, даже если приложение закрыто.
// Настройка «Напоминания» (за сколько минут) — в разделе «Настройки», у каждого устройства своя.
const isTauri = '__TAURI_INTERNALS__' in window;
const mobile = document.documentElement.dataset.platform === 'mobile';
const FIRED_KEY = 'klever-reminders-fired';
const SCHEDULED_KEY = 'klever-reminders-scheduled';
const OPTIONS = [
  { value: 'off', label: 'Выключены' },
  { value: '0', label: 'В момент срока' },
  { value: '15', label: 'За 15 минут' },
  { value: '60', label: 'За 1 час' },
  { value: '1440', label: 'За день' },
];
const MAX_SCHEDULED = 40;      // столько ближайших напоминаний держим в Android
const AHEAD = 14 * 86400000;   // и только на 2 недели вперёд

let api = null;
async function plugin() {
  api ??= await import('@tauri-apps/plugin-notification');
  return api;
}

const readJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const writeJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };
const timeOf = date => date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
// Устойчивый числовой id уведомления из текста (Android требует целое число)
const hashId = text => { let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0; return Math.abs(h) || 1; };

function collect(notes) {
  const box = document.createElement('div');
  const out = [];
  for (const note of notes) {
    if (!/data-task-due="\d/.test(note.content || '')) continue;
    box.innerHTML = note.content;
    box.querySelectorAll('[data-task]:not(.done)').forEach(task => {
      const due = task.querySelector('[data-task-due]')?.dataset.taskDue;
      const date = due ? new Date(due) : null;
      if (!date || Number.isNaN(date.getTime())) return;
      out.push({ noteId: note.id, noteTitle: note.title || 'Без названия', label: task.querySelector('.task-label')?.textContent.trim() || 'Задача', due, date });
    });
  }
  return out;
}

function text(task, lead) {
  const when = lead === 0 ? 'Срок — сейчас' : lead >= 1440 ? `Завтра в ${timeOf(task.date)}` : `Срок в ${timeOf(task.date)}`;
  return { title: task.label, body: `${when} · ${task.noteTitle}` };
}

/**
 * @param settings  state.settings (здесь хранится reminderLead)
 * @param getNotes  () => заметки
 * @param save      сохранить настройки
 * @param mount     перед каким элементом поставить настройку в разделе «Настройки»
 */
export function initReminders({ settings, getNotes, save, mount }) {
  settings.reminderLead ??= '15';
  const label = document.createElement('label');
  label.className = 'setting-label';
  label.innerHTML = `Напоминания о задачах<select id="reminderSelect">${OPTIONS.map(o => `<option value="${o.value}">${o.label}</option>`).join('')}</select><small class="setting-hint" id="reminderHint"></small>`;
  mount.before(label);
  const select = label.querySelector('select');
  const hint = label.querySelector('#reminderHint');
  select.value = settings.reminderLead;
  const lead = () => (settings.reminderLead === 'off' ? null : Number(settings.reminderLead));

  function paintHint(extra = '') {
    hint.textContent = extra || (settings.reminderLead === 'off' ? '' : mobile ? 'Придут, даже если приложение закрыто' : 'Работают, пока Клевер открыт (можно свернуть)');
  }
  paintHint();

  async function ensurePermission(ask) {
    if (!isTauri) return false;
    try {
      const { isPermissionGranted, requestPermission } = await plugin();
      if (await isPermissionGranted()) return true;
      if (!ask) return false;
      return (await requestPermission()) === 'granted';
    } catch { return false; }
  }

  select.onchange = async () => {
    settings.reminderLead = select.value;
    save();
    if (select.value !== 'off') {
      const ok = await ensurePermission(true);
      paintHint(ok ? '' : 'Разрешите уведомления для Клевера в настройках телефона/Windows');
    } else paintHint();
    reschedule();
  };

  // ---- ПК (и телефон, пока открыт — на случай, если Android не принял расписание) ----
  async function tick() {
    const minutes = lead();
    if (minutes === null || !isTauri) return;
    if (mobile && readJson(SCHEDULED_KEY, null)?.ok) return; // на телефоне всё делает Android
    const fired = readJson(FIRED_KEY, {});
    const now = Date.now();
    const due = collect(getNotes()).filter(task => {
      const at = task.date.getTime() - minutes * 60000;
      const key = `${task.noteId}|${task.label}|${task.due}|${minutes}`;
      return at <= now && at > now - 10 * 60000 && !fired[key];
    });
    if (!due.length || !(await ensurePermission(false))) return;
    const { sendNotification } = await plugin();
    for (const task of due) {
      sendNotification(text(task, minutes));
      fired[`${task.noteId}|${task.label}|${task.due}|${minutes}`] = now;
    }
    for (const [key, at] of Object.entries(fired)) if (now - at > 3 * 86400000) delete fired[key];
    writeJson(FIRED_KEY, fired);
  }

  // ---- Телефон: расписание в Android ----
  let timer = 0;
  function reschedule() { if (!mobile) return; clearTimeout(timer); timer = setTimeout(scheduleAndroid, 3000); }
  async function scheduleAndroid() {
    if (!mobile || !isTauri) return;
    try {
      const { cancel, sendNotification, Schedule, createChannel, Importance } = await plugin();
      const previous = readJson(SCHEDULED_KEY, null);
      const minutes = lead();
      const now = Date.now();
      const upcoming = minutes === null ? [] : collect(getNotes())
        .map(task => ({ task, at: task.date.getTime() - minutes * 60000 }))
        .filter(x => x.at > now + 5000 && x.at < now + AHEAD)
        .sort((a, b) => a.at - b.at)
        .slice(0, MAX_SCHEDULED);
      // Сроки не менялись (обычный набор текста) — расписание в Android не трогаем.
      const sig = upcoming.map(({ task, at }) => `${at}|${task.label}|${task.noteTitle}`).join('\n');
      if (previous?.ok && previous.sig === sig) return;
      if (previous?.ids?.length) await cancel(previous.ids).catch(() => {});
      if (minutes === null || !(await ensurePermission(false))) { writeJson(SCHEDULED_KEY, { ids: [], ok: false }); return; }
      await createChannel({ id: 'reminders', name: 'Напоминания о задачах', importance: Importance.High, vibration: true }).catch(() => {});
      const ids = [];
      for (const { task, at } of upcoming) {
        const id = hashId(`${task.noteId}|${task.label}|${task.due}|${minutes}`);
        sendNotification({ id, channelId: 'reminders', ...text(task, minutes), schedule: Schedule.at(new Date(at), false, true) });
        ids.push(id);
      }
      writeJson(SCHEDULED_KEY, { ids, ok: true, at: now, sig });
    } catch {
      writeJson(SCHEDULED_KEY, { ids: [], ok: false }); // тогда напоминает сам Клевер, пока открыт
    }
  }

  setInterval(tick, 20000);
  setTimeout(tick, 3000);
  // При первом запуске с включёнными напоминаниями спрашиваем разрешение, если есть задачи со сроком.
  setTimeout(async () => {
    if (lead() !== null && collect(getNotes()).some(t => t.date.getTime() > Date.now())) await ensurePermission(true);
    reschedule();
  }, 2500);
  window.addEventListener('klever:saved', reschedule);
  return { reschedule };
}

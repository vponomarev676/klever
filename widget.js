// Виджет «Ближайшие задачи» на главном экране Android.
// Сам виджет рисует Android (TasksWidget.kt) — без запуска приложения. Заметки при этом лежат внутри
// приложения, поэтому после каждого сохранения мы передаём виджету готовый список: незавершённые
// задачи со сроком, по возрастанию срока. Мост window.KleverWidget подключает MainActivity.kt;
// на ПК и в браузере его нет — тогда этот модуль ничего не делает.
const MAX_TASKS = 30; // виджет показывает меньше, запас нужен, чтобы список не пустел между запусками

function collect(notes) {
  const box = document.createElement('div');
  const out = [];
  for (const note of notes) {
    if (!/data-task-due="\d/.test(note.content || '')) continue;
    box.innerHTML = note.content;
    box.querySelectorAll('[data-task]:not(.done)').forEach(task => {
      const due = task.querySelector('[data-task-due]')?.dataset.taskDue;
      const at = due ? new Date(due).getTime() : NaN;
      if (Number.isNaN(at)) return;
      out.push({
        label: (task.querySelector('.task-label')?.textContent.trim() || 'Без названия').slice(0, 200),
        note: (note.title || 'Без названия').slice(0, 100),
        at,
      });
    });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_TASKS);
}

/** @param getNotes () => заметки */
export function initWidget({ getNotes }) {
  const bridge = window.KleverWidget;
  if (!bridge || typeof bridge.update !== 'function') return;
  let last = null, timer = 0;
  const push = () => {
    try {
      const json = JSON.stringify({ tasks: collect(getNotes()) });
      if (json === last) return; // список не изменился — виджет не трогаем
      bridge.update(json);
      last = json;
    } catch {}
  };
  const schedule = () => { clearTimeout(timer); timer = setTimeout(push, 1500); };
  window.addEventListener('klever:saved', schedule);
  // Приложение свернули — виджет на главном экране должен быть свежим сразу.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { clearTimeout(timer); push(); } });
  setTimeout(push, 1000);
}

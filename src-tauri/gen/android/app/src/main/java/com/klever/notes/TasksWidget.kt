package com.klever.notes

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * Виджет «Ближайшие задачи»: незавершённые задачи со сроком, ближайшие сверху.
 * Список приходит из приложения через WidgetBridge; здесь он только рисуется.
 * Нажатие на виджет открывает Клевер.
 */
class TasksWidget : AppWidgetProvider() {

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) render(context, manager, id)
  }

  // Виджет растянули или сжали — помещается другое число строк.
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
    render(context, manager, id)
  }

  private class Task(val label: String, val note: String, val at: Long)

  companion object {
    const val PREFS = "klever_widget"
    const val KEY_TASKS = "tasks"
    private const val ROW_DP = 44      // высота одной строки
    private const val HEADER_DP = 52   // заголовок и поля
    private const val MAX_ROWS = 10

    /** Перерисовать все виджеты Клевера на главном экране. */
    fun updateAll(context: Context) {
      try {
        val manager = AppWidgetManager.getInstance(context) ?: return
        val ids = manager.getAppWidgetIds(ComponentName(context, TasksWidget::class.java))
        for (id in ids) render(context, manager, id)
      } catch (_: Exception) {
        // Виджет — удобство; его сбой не должен мешать приложению.
      }
    }

    private fun loadTasks(context: Context): List<Task> {
      val json = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_TASKS, null) ?: return emptyList()
      return try {
        val array = JSONObject(json).optJSONArray("tasks") ?: return emptyList()
        val tasks = ArrayList<Task>()
        for (i in 0 until array.length()) {
          val item = array.optJSONObject(i) ?: continue
          val at = item.optLong("at", 0L)
          if (at <= 0L) continue
          tasks.add(Task(item.optString("label", ""), item.optString("note", ""), at))
        }
        tasks.sortedBy { it.at }
      } catch (_: Exception) {
        emptyList()
      }
    }

    private fun render(context: Context, manager: AppWidgetManager, id: Int) {
      val views = RemoteViews(context.packageName, R.layout.widget_tasks)
      val tasks = loadTasks(context)
      val now = System.currentTimeMillis()

      val height = manager.getAppWidgetOptions(id)?.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0) ?: 0
      val rows = if (height <= 0) 3 else ((height - HEADER_DP) / ROW_DP).coerceIn(1, MAX_ROWS)
      val shown = tasks.take(rows)

      views.removeAllViews(R.id.widget_list)
      for (task in shown) {
        val row = RemoteViews(context.packageName, R.layout.widget_task_row)
        val overdue = task.at < now
        row.setTextViewText(R.id.widget_row_label, task.label.ifBlank { context.getString(R.string.widget_untitled) })
        row.setTextViewText(R.id.widget_row_meta, formatDue(context, task.at, now) + " · " + task.note)
        row.setTextColor(R.id.widget_row_meta, context.getColor(if (overdue) R.color.widget_overdue else R.color.widget_muted))
        views.addView(R.id.widget_list, row)
      }

      views.setViewVisibility(R.id.widget_empty, if (tasks.isEmpty()) View.VISIBLE else View.GONE)
      val hidden = tasks.size - shown.size
      views.setViewVisibility(R.id.widget_more, if (hidden > 0) View.VISIBLE else View.GONE)
      if (hidden > 0) views.setTextViewText(R.id.widget_more, context.getString(R.string.widget_more, hidden))

      val open = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val pending = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      views.setOnClickPendingIntent(R.id.widget_root, pending)

      manager.updateAppWidget(id, views)
    }

    private fun startOfDay(time: Long): Long {
      val calendar = Calendar.getInstance()
      calendar.timeInMillis = time
      calendar.set(Calendar.HOUR_OF_DAY, 0)
      calendar.set(Calendar.MINUTE, 0)
      calendar.set(Calendar.SECOND, 0)
      calendar.set(Calendar.MILLISECOND, 0)
      return calendar.timeInMillis
    }

    private fun formatDue(context: Context, at: Long, now: Long): String {
      val time = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(at))
      // Делим с округлением: в сутках перевода часов не ровно 24 часа.
      val days = Math.round((startOfDay(at) - startOfDay(now)) / 86_400_000.0).toInt()
      val day = when (days) {
        0 -> context.getString(R.string.widget_today)
        1 -> context.getString(R.string.widget_tomorrow)
        -1 -> context.getString(R.string.widget_yesterday)
        else -> SimpleDateFormat("d MMM", Locale("ru")).format(Date(at))
      }
      return "$day, $time"
    }
  }
}

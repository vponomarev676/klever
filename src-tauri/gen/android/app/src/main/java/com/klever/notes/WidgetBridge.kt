package com.klever.notes

import android.content.Context
import android.webkit.JavascriptInterface

/**
 * Принимает от интерфейса список ближайших задач и сохраняет его для виджета.
 * Виджет рисуется системой, когда приложение закрыто, поэтому список хранится отдельно от заметок.
 */
class WidgetBridge(private val context: Context) {
  @JavascriptInterface
  fun update(json: String?) {
    if (json == null || json.length > MAX_LENGTH) return
    context.getSharedPreferences(TasksWidget.PREFS, Context.MODE_PRIVATE)
      .edit()
      .putString(TasksWidget.KEY_TASKS, json)
      .apply()
    TasksWidget.updateAll(context)
  }

  private companion object {
    const val MAX_LENGTH = 200_000
  }
}

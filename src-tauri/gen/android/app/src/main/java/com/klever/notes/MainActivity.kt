package com.klever.notes

import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  // Мост для виджета «Ближайшие задачи»: интерфейс передаёт сюда список задач (см. widget.js).
  // Вызывается до загрузки страницы, поэтому window.KleverWidget доступен с первого скрипта.
  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(WidgetBridge(applicationContext), "KleverWidget")
  }

  // Пока приложение было открыто, могло пройти время — обновляем «Сегодня / Завтра / просрочено».
  override fun onPause() {
    super.onPause()
    TasksWidget.updateAll(applicationContext)
  }
}

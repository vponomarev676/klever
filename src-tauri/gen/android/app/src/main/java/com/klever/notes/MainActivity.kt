package com.klever.notes

import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  // Мосты между интерфейсом и Android. Вызывается до загрузки страницы, поэтому они доступны с первого скрипта.
  // KleverWidget — список задач для виджета «Ближайшие задачи» (см. widget.js).
  // Обмен заметками через файл (ShareBridge.kt, share.js) сейчас отключён.
  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(WidgetBridge(applicationContext), "KleverWidget")
  }

  // Пока приложение было открыто, могло пройти время — обновляем «Сегодня / Завтра / просрочено».
  override fun onPause() {
    super.onPause()
    TasksWidget.updateAll(applicationContext)
  }
}

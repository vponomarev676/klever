package com.klever.notes

import android.content.Intent
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Клевер запустили, открыв файл заметки. После восстановления экрана файл повторно не читаем.
    if (savedInstanceState == null) ShareBridge.readIncoming(this, intent)
  }

  // Клевер уже был запущен, и в нём открыли файл заметки.
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    ShareBridge.readIncoming(this, intent)
  }

  // Мосты между интерфейсом и Android. Вызывается до загрузки страницы, поэтому они доступны с первого скрипта.
  // KleverWidget — список задач для виджета «Ближайшие задачи» (см. widget.js).
  // KleverShare — «Поделиться заметкой» (см. share.js).
  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(WidgetBridge(applicationContext), "KleverWidget")
    webView.addJavascriptInterface(ShareBridge(this), "KleverShare")
  }

  // Пока приложение было открыто, могло пройти время — обновляем «Сегодня / Завтра / просрочено».
  override fun onPause() {
    super.onPause()
    TasksWidget.updateAll(applicationContext)
  }
}

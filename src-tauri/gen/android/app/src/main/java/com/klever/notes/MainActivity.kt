package com.klever.notes

import android.os.Bundle
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    fitAboveKeyboard()
  }

  // Приложение рисуется от края до края, поэтому Android сам не сжимает его под клавиатуру, и она закрывает низ экрана.
  // Поднимаем низ страницы на высоту клавиатуры: панель форматирования оказывается прямо над ней.
  // Дальше высоту клавиатуры не передаём, иначе новые версии WebView отступили бы второй раз.
  private fun fitAboveKeyboard() {
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      view.setPadding(0, 0, 0, keyboard)
      if (keyboard == 0) return@setOnApplyWindowInsetsListener insets
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      WindowInsetsCompat.Builder(insets)
        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
        .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(bars.left, bars.top, bars.right, 0))
        .build()
    }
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

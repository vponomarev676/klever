package com.klever.notes

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.webkit.JavascriptInterface
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * «Поделиться заметкой» (см. share.js).
 * send — интерфейс передаёт готовый файл заметки, мы открываем системное окно «Поделиться».
 * takeIncoming — отдаёт интерфейсу файл заметки, который открыли в Клевере из другого приложения.
 */
class ShareBridge(private val activity: Activity) {
  @JavascriptInterface
  fun send(name: String?, json: String?): Boolean {
    if (json.isNullOrEmpty() || json.length > MAX_LENGTH) return false
    return try {
      val dir = File(activity.cacheDir, "shared")
      dir.mkdirs()
      dir.listFiles()?.forEach { it.delete() } // прошлые отправленные файлы больше не нужны
      val safe = (name ?: "").replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]+"), " ").trim().take(80)
      val file = File(dir, if (safe.isEmpty()) "note.klever.json" else safe)
      file.writeText(json, Charsets.UTF_8)
      val uri = FileProvider.getUriForFile(activity, activity.packageName + ".fileprovider", file)
      val intent = Intent(Intent.ACTION_SEND).apply {
        type = MIME
        putExtra(Intent.EXTRA_STREAM, uri)
        clipData = ClipData.newRawUri(file.name, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.runOnUiThread {
        try {
          activity.startActivity(Intent.createChooser(intent, "Поделиться заметкой"))
        } catch (_: Exception) {}
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  @JavascriptInterface
  fun takeIncoming(): String? {
    synchronized(LOCK) {
      val text = incoming
      incoming = null
      return text
    }
  }

  companion object {
    const val MIME = "application/json"
    private const val MAX_LENGTH = 40_000_000
    private const val MAX_BYTES = 64 * 1024 * 1024
    private val LOCK = Any()
    private var incoming: String? = null

    /** Файл заметки открыли в Клевере («Открыть с помощью» или «Поделиться») — читаем его в фоне. */
    fun readIncoming(activity: Activity, intent: Intent?) {
      if (intent == null) return
      if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return // запуск из «Недавних» — файл уже добавлен
      val uri: Uri? = when (intent.action) {
        Intent.ACTION_VIEW -> intent.data
        Intent.ACTION_SEND -> @Suppress("DEPRECATION") (intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
        else -> null
      }
      if (uri == null) return
      val resolver = activity.applicationContext.contentResolver
      Thread {
        try {
          resolver.openInputStream(uri)?.use { input ->
            val out = ByteArrayOutputStream()
            val buffer = ByteArray(64 * 1024)
            while (true) {
              val count = input.read(buffer)
              if (count < 0) break
              out.write(buffer, 0, count)
              if (out.size() > MAX_BYTES) return@Thread // слишком большой файл — не заметка
            }
            val text = String(out.toByteArray(), Charsets.UTF_8)
            synchronized(LOCK) { incoming = text }
          }
        } catch (_: Exception) {}
      }.start()
    }
  }
}

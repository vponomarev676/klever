# «Поделиться заметкой».
# Методы моста вызываются из JavaScript по имени — при сжатии кода их нельзя переименовывать или удалять.
-keepclassmembers class com.klever.notes.ShareBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.klever.notes.ShareBridge { *; }

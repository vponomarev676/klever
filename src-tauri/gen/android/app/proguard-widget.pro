# Виджет «Ближайшие задачи».
# Метод моста вызывается из JavaScript по имени — при сжатии кода его нельзя переименовывать или удалять.
-keepclassmembers class com.klever.notes.WidgetBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.klever.notes.WidgetBridge { *; }
-keep class com.klever.notes.TasksWidget { *; }

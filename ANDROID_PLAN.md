# План: Клевер на Android (Tauri 2)

Tauri 2 умеет собирать под Android тот же фронтенд (HTML/JS/CSS) и тот же Rust-код.
Переписывать приложение не нужно, но часть функций сейчас есть только в Windows, а интерфейс
рассчитан на окно шириной от 760 px. Ниже — что именно мешает и в каком порядке это чинить.

Состояние на 19.11.2026: Android-инструменты на компьютере не установлены
(в Rust есть только цель `x86_64-pc-windows-msvc`, переменные `JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME` пустые).

---

## Этап 0. Подготовка окружения (≈1–2 часа, один раз)

1. **Перенести проект в путь без кириллицы и вне OneDrive**, например `C:\dev\klever`.
   Gradle и Android NDK плохо работают с не-ASCII путями (`Рабочий стол\Новая папка`),
   а OneDrive будет синхронизировать гигабайты сборочных файлов (`target` уже весит ~1,3 ГБ).
2. Установить **Android Studio** → в SDK Manager отметить:
   Android SDK Platform (API 34+), Android SDK Platform-Tools, Build-Tools, Command-line Tools, **NDK (Side by side)**.
3. Прописать переменные среды (PowerShell, затем перезапустить терминал):
   ```powershell
   [Environment]::SetEnvironmentVariable('JAVA_HOME', 'C:\Program Files\Android\Android Studio\jbr', 'User')
   [Environment]::SetEnvironmentVariable('ANDROID_HOME', "$env:LOCALAPPDATA\Android\Sdk", 'User')
   # версия NDK — та, что установилась в $env:LOCALAPPDATA\Android\Sdk\ndk\
   [Environment]::SetEnvironmentVariable('NDK_HOME', "$env:LOCALAPPDATA\Android\Sdk\ndk\<версия>", 'User')
   ```
4. Добавить цели Rust:
   ```powershell
   rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
   ```
5. В проекте: `npx tauri android init` — создаст `src-tauri/gen/android` (Gradle-проект).

**Готово, когда:** `npx tauri android dev` открывает пустое/текущее приложение в эмуляторе.

---

## Этап 1. Rust: отделить функции только для ПК (≈1–2 часа)

Сейчас сборка под Android упадёт — эти зависимости существуют только на десктопе:

| Что | Где | Что сделать |
|---|---|---|
| `window-vibrancy` (акриловый фон Windows) | `Cargo.toml`, `lib.rs` → `apply_acrylic` | Перенести в `[target.'cfg(target_os = "windows")'.dependencies]`, вызов обернуть в `#[cfg(target_os = "windows")]` |
| `tauri-plugin-global-shortcut` (горячая клавиша) | `Cargo.toml`, `lib.rs` → `set_global_shortcut`, `.plugin(...)` | Перенести в `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]`; плагин регистрировать под `#[cfg(desktop)]`; на мобильных команда возвращает `Ok(())` |
| `set_always_on_top` | `lib.rs` | Под `#[cfg(desktop)]`, на мобильных — заглушка |
| Точка входа | `lib.rs` → `pub fn run()` | Добавить `#[cfg_attr(mobile, tauri::mobile_entry_point)]` (`crate-type = ["cdylib", "rlib"]` уже есть) |
| Права | `capabilities/default.json` | Оконные права (`allow-minimize`, `allow-start-dragging`…) вынести в отдельный файл с `"platforms": ["windows", "macOS", "linux"]` |

Набросок `Cargo.toml`:
```toml
[dependencies]
tauri = { version = "2", features = [] }

[target.'cfg(target_os = "windows")'.dependencies]
window-vibrancy = "0.8"

[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]
tauri-plugin-global-shortcut = "2"
```

**Готово, когда:** `npx tauri android build --apk --debug` собирается без ошибок, и Windows-сборка работает как раньше.

---

## Этап 2. Фронтенд: определить платформу (≈1 час)

1. При запуске ставить `document.body.dataset.platform = 'android' | 'desktop'`
   (через `@tauri-apps/plugin-os` или проверкой `navigator.userAgent.includes('Android')`).
2. На Android скрыть: кнопки окна (`.window-controls`), «Поверх окон» (`#pinWindowButton`),
   поле горячей клавиши и заметку про неё в настройках.
3. `native.js`: не вызывать `getCurrentWindow().minimize/startDragging` и `set_global_shortcut` на Android.
4. Прозрачный фон (`html, body { background: transparent }`) на Android даст чёрный экран вместо акрила —
   для `[data-platform="android"]` задать обычный непрозрачный фон темы.

---

## Этап 3. Мобильная вёрстка (≈1–2 дня — самая большая часть)

Сейчас: `body { min-width: 760px }`, сетка `275px + 485px`, окна по 440 px, многие кнопки видны только при наведении мыши.

1. **Убрать `min-width: 760px`**, добавить `@media (max-width: 700px)`:
   - боковая панель → выезжающее меню (кнопка ☰ в шапке) или нижняя навигация «Заметки / Календарь / Папки»;
   - редактор на всю ширину, заголовок 26–28 px вместо 36 px, отступы 16 px.
2. **Окна (`dialog`)**: `width: min(440px, calc(100vw - 32px))`; на телефоне окна-«шторки» снизу.
3. **Наведение не существует** — для `@media (hover: none)` всегда показывать кнопки срока и удаления у задач
   (`.task-due`, `.task-delete`), увеличить зоны нажатия до 40–44 px.
4. **Календарь**: на узком экране клетки без названий задач — только точки-индикаторы; панель «Задачи на день» под сеткой (уже стекается при ширине < 1100 px).
5. **Часы**: на телефоне убрать из сайдбара или показывать в шапке меню компактно.
6. **ПКМ-меню**: на Android срабатывает по долгому нажатию (`contextmenu`), но конфликтует с выделением текста.
   В редакторе оставить системное меню выделения, а своё меню показывать для задач/заметок/папок; на телефоне — в виде нижней шторки.
7. **Клавиатура**: учитывать `visualViewport`, чтобы экранная клавиатура не закрывала текст и окна.
8. Кнопка «Назад» Android должна закрывать открытое окно/меню, а не приложение.

---

## Этап 4. Данные и фото (≈0,5–1 день)

- `localStorage` (заметки) и `IndexedDB` (фото) работают в Android WebView и переживают обновления приложения,
  **но удаляются вместе с приложением**. Нужен экспорт/импорт.
- **Перенос заметок с ПК на телефон**: добавить «Экспорт» (один `.json` с заметками и фото в base64) и «Импорт»
  в настройках. Для работы с файлами — `tauri-plugin-dialog` + `tauri-plugin-fs`.
- Фото на телефоне: кнопка «Вставить фото» (`<input type="file" accept="image/*">`) открывает галерею — проверить на устройстве;
  вставка картинок из буфера (Ctrl+V) на Android почти не встречается, основным способом будет кнопка.
- На потом: перейти с `localStorage` на SQLite (`tauri-plugin-sql`) — надёжнее для большого количества заметок
  и проще синхронизировать.

---

## Этап 5. Полезное для телефона (по желанию)

- Напоминания о сроках задач — `tauri-plugin-notification` (запланированные уведомления).
- Иконки Android уже сгенерированы в `src-tauri/icons/android` — проверить, что `tauri android init` их подхватил.
- Тёмная/светлая тема «Как в системе» уже работает через `prefers-color-scheme`.

---

## Этап 6. Сборка и установка (≈1 час)

```powershell
npx tauri android dev            # эмулятор или телефон по USB (включить отладку по USB)
npx tauri android build --apk    # APK для установки вручную
```
- Для release-APK нужна подпись: создать keystore (`keytool -genkey …`) и прописать его в
  `src-tauri/gen/android/keystore.properties` (ключ не класть в общий доступ).
- Для `dev` на реальном телефоне Vite должен слушать сеть: в `vite.config.js`
  `server: { host: process.env.TAURI_DEV_HOST || false, port: 5173, strictPort: true }`.
- Размер APK: текущий профиль `[profile.release]` (opt-level "s", LTO, strip) подходит и для Android;
  собирать только `aarch64` (`--target aarch64`), чтобы APK был меньше.

---

## Порядок и оценка

| Этап | Время | Результат |
|---|---|---|
| 0. Окружение | 1–2 ч | Пустой Клевер запускается в эмуляторе |
| 1. Rust | 1–2 ч | Сборка под Android без ошибок, Windows не сломан |
| 2. Платформа | 1 ч | Нет кнопок, которые не работают на телефоне |
| 3. Вёрстка | 1–2 дня | Удобно пользоваться на экране 360–430 px |
| 4. Данные | 0,5–1 день | Заметки и фото переносятся с ПК на телефон |
| 5. Плюшки | по желанию | Напоминания о задачах |
| 6. Сборка | 1 ч | Подписанный APK |

Итого базовая версия: **≈3–4 рабочих дня**.

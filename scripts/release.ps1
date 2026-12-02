# Выпуск новой версии Клевера с автообновлением.
# Пример:  powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Version 0.2.1 -Notes "Исправлена вставка фото"
#
# Что делает:
#  1. Ставит номер версии в tauri.conf.json, Cargo.toml и package.json.
#  2. Собирает подписанный установщик (ключ берётся из %USERPROFILE%\.tauri\klever.key).
#  3. Кладёт в release\v<версия>\ три файла для загрузки в GitHub Release:
#       Klever_<версия>_x64-setup.exe, Klever_<версия>_x64-setup.exe.sig, latest.json
#  4. Собирает и подписывает APK для телефона: Klever_<версия>_android.apk (пропустить: -NoAndroid)
param(
  [Parameter(Mandatory = $true)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
  [string]$Notes = 'Исправления и улучшения.',
  [string]$KeyPath = "$env:USERPROFILE\.tauri\klever.key",
  [string]$AndroidKeystore = "$env:USERPROFILE\.android\debug.keystore",
  [switch]$NoAndroid
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$utf8 = New-Object System.Text.UTF8Encoding $false

function Set-FileText($path, $text) { [IO.File]::WriteAllText($path, $text, $utf8) }
function Get-FileText($path) { [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8) }

if (-not (Test-Path $KeyPath)) { throw "Не найден ключ подписи: $KeyPath. Создайте его: npx tauri signer generate -w `"$KeyPath`"" }

# 1. Версия
$confPath = Join-Path $root 'src-tauri\tauri.conf.json'
$conf = Get-FileText $confPath
$conf = [regex]::Replace($conf, '"version":\s*"[^"]+"', "`"version`": `"$Version`"", 1)
Set-FileText $confPath $conf

$cargoPath = Join-Path $root 'src-tauri\Cargo.toml'
$cargo = Get-FileText $cargoPath
$cargo = [regex]::Replace($cargo, '(?m)^version\s*=\s*"[^"]+"', "version = `"$Version`"", 1)
Set-FileText $cargoPath $cargo

$pkgPath = Join-Path $root 'package.json'
$pkg = Get-FileText $pkgPath
$pkg = [regex]::Replace($pkg, '"version":\s*"[^"]+"', "`"version`": `"$Version`"", 1)
Set-FileText $pkgPath $pkg

$endpoint = ([regex]::Match($conf, '"endpoints":\s*\[\s*"([^"]+)"')).Groups[1].Value
if ($endpoint -match 'GITHUB_USER') { Write-Warning 'В tauri.conf.json не указан адрес обновлений (GITHUB_USER). Установщик соберётся, но программы не найдут обновление.' }
$m = [regex]::Match($endpoint, 'github\.com/([^/]+)/([^/]+)/')
$owner = $m.Groups[1].Value; $repo = $m.Groups[2].Value

# 2. Сборка с подписью
$env:TAURI_SIGNING_PRIVATE_KEY = (Get-FileText $KeyPath).Trim()
if (-not $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD) { $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = '' }
Push-Location $root
try { npx tauri build; if ($LASTEXITCODE -ne 0) { throw "Сборка завершилась с ошибкой ($LASTEXITCODE)" } }
finally { Pop-Location; Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue }

# 3. Файлы релиза (латиница в имени — кириллица в ссылках иногда ломает загрузку)
$nsis = Join-Path $root 'src-tauri\target\release\bundle\nsis'
$setup = Get-ChildItem $nsis -Filter "*_${Version}_x64-setup.exe" | Select-Object -First 1
if (-not $setup) { throw "Не найден установщик версии $Version в $nsis" }
$sig = "$($setup.FullName).sig"
if (-not (Test-Path $sig)) { throw "Не найдена подпись $sig (проверьте createUpdaterArtifacts и ключ)" }

$outDir = Join-Path $root "release\v$Version"
New-Item -ItemType Directory -Force $outDir | Out-Null
$fileName = "Klever_${Version}_x64-setup.exe"
Copy-Item $setup.FullName (Join-Path $outDir $fileName) -Force
Copy-Item $sig (Join-Path $outDir "$fileName.sig") -Force

$latest = [ordered]@{
  version  = $Version
  notes    = $Notes
  pub_date = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  platforms = [ordered]@{
    'windows-x86_64' = [ordered]@{
      signature = (Get-FileText $sig).Trim()
      url       = "https://github.com/$owner/$repo/releases/download/v$Version/$fileName"
    }
  }
}
Set-FileText (Join-Path $outDir 'latest.json') ($latest | ConvertTo-Json -Depth 5)

# 4. APK для телефона (телефон сам находит его в релизе и предлагает обновиться).
#    Подпись — всегда одним и тем же ключом, иначе Android не даст поставить новую версию поверх старой.
$fileCount = 3
if (-not $NoAndroid) {
  $sdk = "$env:LOCALAPPDATA\Android\Sdk"
  $env:JAVA_HOME = "$env:LOCALAPPDATA\Android\jdk-17.0.21.1+2"; $env:ANDROID_HOME = $sdk; $env:NDK_HOME = "$sdk\ndk\27.2.12479018"
  $env:Path = "$env:JAVA_HOME\bin;$env:Path"
  if (-not (Test-Path $AndroidKeystore)) { throw "Не найден ключ подписи APK: $AndroidKeystore" }
  Push-Location $root
  try { npx tauri android build --apk --target aarch64; if ($LASTEXITCODE -ne 0) { throw "Сборка APK завершилась с ошибкой ($LASTEXITCODE)" } }
  finally { Pop-Location }
  $bt = "$sdk\build-tools\34.0.0"
  $unsigned = Get-ChildItem (Join-Path $root 'src-tauri\gen\android\app\build\outputs\apk') -Recurse -Filter '*unsigned.apk' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $aligned = Join-Path $env:TEMP 'klever-aligned.apk'
  Remove-Item $aligned -ErrorAction SilentlyContinue
  & "$bt\zipalign.exe" -f 4 $unsigned.FullName $aligned
  $apk = Join-Path $outDir "Klever_${Version}_android.apk"
  & "$bt\apksigner.bat" sign --ks $AndroidKeystore --ks-pass pass:android --ks-key-alias androiddebugkey --out $apk $aligned
  & "$bt\apksigner.bat" verify $apk
  if ($LASTEXITCODE -ne 0) { throw 'APK не прошёл проверку подписи' }
  Remove-Item "$apk.idsig" -ErrorAction SilentlyContinue
  $fileCount = 4
}

Write-Host ''
Write-Host "Готово: $outDir" -ForegroundColor Green
Write-Host "Создайте на GitHub релиз с тегом v$Version в репозитории $owner/$repo и загрузите туда все файлы из этой папки ($fileCount)."

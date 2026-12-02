//! Синхронизация по Wi-Fi без сторонних библиотек.
//!
//! ПК запускает маленький HTTP-сервер в локальной сети. Каждый запрос передаётся в интерфейс
//! (событие `lan-sync-request`), там его обрабатывает JavaScript и возвращает ответ командой
//! `lan_sync_reply`. Телефон ходит на ПК командой `lan_request` — через обычный TCP из Rust,
//! поэтому ограничения WebView (CORS, запрет http) не мешают.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream, ToSocketAddrs, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde_json::json;
use tauri::{AppHandle, Emitter, Runtime, State};

pub const DEFAULT_PORT: u16 = 47821;
const MAX_BODY: usize = 64 * 1024 * 1024; // одно фото или пакет заметок, с запасом

#[derive(Default)]
pub struct LanSync {
    running: Arc<AtomicBool>,
    port: Mutex<u16>,
    next_id: AtomicU64,
    pending: Arc<Mutex<HashMap<u64, mpsc::Sender<String>>>>,
}

/// Адрес компьютера в домашней сети (без реальной отправки пакетов).
fn local_ip() -> Option<String> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.168.0.1:80").or_else(|_| socket.connect("8.8.8.8:80")).ok()?;
    let ip = socket.local_addr().ok()?.ip();
    if ip.is_unspecified() || ip.is_loopback() { None } else { Some(ip.to_string()) }
}

fn find_header_end(data: &[u8]) -> Option<usize> {
    data.windows(4).position(|w| w == b"\r\n\r\n")
}

/// Читает HTTP-запрос: (путь, тело).
fn read_request(stream: &mut TcpStream) -> Result<(String, String), String> {
    let mut data = Vec::new();
    let mut buf = [0u8; 16 * 1024];
    let header_end = loop {
        let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 { return Err("соединение закрыто".into()); }
        data.extend_from_slice(&buf[..n]);
        if let Some(pos) = find_header_end(&data) { break pos; }
        if data.len() > 64 * 1024 { return Err("слишком длинные заголовки".into()); }
    };
    let head = String::from_utf8_lossy(&data[..header_end]).to_string();
    let mut lines = head.lines();
    let first = lines.next().unwrap_or_default();
    let path = first.split_whitespace().nth(1).unwrap_or("/").to_string();
    let length = lines
        .filter_map(|line| line.split_once(':'))
        .find(|(k, _)| k.trim().eq_ignore_ascii_case("content-length"))
        .and_then(|(_, v)| v.trim().parse::<usize>().ok())
        .unwrap_or(0);
    if length > MAX_BODY { return Err("слишком большой запрос".into()); }
    let mut body = data[header_end + 4..].to_vec();
    while body.len() < length {
        let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 { break; }
        body.extend_from_slice(&buf[..n]);
    }
    body.truncate(length);
    Ok((path, String::from_utf8_lossy(&body).to_string()))
}

fn write_response(stream: &mut TcpStream, status: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body.as_bytes());
    let _ = stream.flush();
}

fn handle_connection<R: Runtime>(app: AppHandle<R>, mut stream: TcpStream, next_id: u64, pending: Arc<Mutex<HashMap<u64, mpsc::Sender<String>>>>) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    // Адрес отправителя нужен интерфейсу, чтобы ограничивать подбор кода (см. sync.js).
    let ip = stream.peer_addr().map(|addr| addr.ip().to_string()).unwrap_or_default();
    let (path, body) = match read_request(&mut stream) {
        Ok(request) => request,
        Err(error) => return write_response(&mut stream, "400 Bad Request", &json!({ "error": error }).to_string()),
    };
    let (tx, rx) = mpsc::channel();
    pending.lock().unwrap().insert(next_id, tx);
    let _ = app.emit("lan-sync-request", json!({ "id": next_id, "path": path, "body": body, "ip": ip }));
    match rx.recv_timeout(Duration::from_secs(60)) {
        Ok(reply) => write_response(&mut stream, "200 OK", &reply),
        Err(_) => {
            pending.lock().unwrap().remove(&next_id);
            write_response(&mut stream, "504 Gateway Timeout", r#"{"error":"Клевер на компьютере не ответил"}"#);
        }
    }
}

/// Включить сервер на ПК. Возвращает адрес, который нужно ввести на телефоне.
#[tauri::command]
pub fn lan_sync_start<R: Runtime>(app: AppHandle<R>, state: State<'_, LanSync>, port: Option<u16>) -> Result<serde_json::Value, String> {
    if !state.running.load(Ordering::SeqCst) {
        // Если обычный порт занят (другой программой или второй копией Клевера) — берём следующий свободный.
        let first = port.unwrap_or(DEFAULT_PORT);
        let mut last_error = String::new();
        let mut bound = None;
        for candidate in first..first.saturating_add(10) {
            match TcpListener::bind(("0.0.0.0", candidate)) {
                Ok(listener) => { bound = Some((listener, candidate)); break; }
                Err(e) => last_error = e.to_string(),
            }
        }
        let (listener, port) = bound.ok_or_else(|| format!("Не удалось открыть порт для синхронизации: {last_error}"))?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        *state.port.lock().unwrap() = port;
        state.running.store(true, Ordering::SeqCst);
        let running = state.running.clone();
        let pending = state.pending.clone();
        let counter = Arc::new(AtomicU64::new(state.next_id.fetch_add(1_000_000, Ordering::SeqCst)));
        thread::spawn(move || {
            while running.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        let (app, pending) = (app.clone(), pending.clone());
                        let id = counter.fetch_add(1, Ordering::SeqCst);
                        thread::spawn(move || handle_connection(app, stream, id, pending));
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(120)),
                    Err(_) => thread::sleep(Duration::from_millis(300)),
                }
            }
        });
    }
    let port = *state.port.lock().unwrap();
    Ok(json!({ "ip": local_ip(), "port": port }))
}

#[tauri::command]
pub fn lan_sync_stop(state: State<'_, LanSync>) {
    state.running.store(false, Ordering::SeqCst);
}

/// Ответ интерфейса на запрос телефона.
#[tauri::command]
pub fn lan_sync_reply(state: State<'_, LanSync>, id: u64, body: String) {
    if let Some(tx) = state.pending.lock().unwrap().remove(&id) {
        let _ = tx.send(body);
    }
}

fn request_blocking(address: String, path: String, body: String) -> Result<String, String> {
    let address = address.trim().trim_start_matches("http://").trim_end_matches('/').to_string();
    let with_port = if address.contains(':') { address.clone() } else { format!("{address}:{DEFAULT_PORT}") };
    let target: SocketAddr = with_port
        .to_socket_addrs()
        .map_err(|_| "Неверный адрес компьютера".to_string())?
        .next()
        .ok_or("Неверный адрес компьютера")?;
    let mut stream = TcpStream::connect_timeout(&target, Duration::from_secs(5))
        .map_err(|_| "Компьютер не отвечает. Проверьте, что Клевер открыт на ПК, синхронизация включена и оба устройства в одной Wi-Fi сети.".to_string())?;
    stream.set_read_timeout(Some(Duration::from_secs(90))).ok();
    stream.set_write_timeout(Some(Duration::from_secs(90))).ok();
    let head = format!(
        "POST {path} HTTP/1.1\r\nHost: {with_port}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes()).map_err(|e| e.to_string())?;
    stream.write_all(body.as_bytes()).map_err(|e| e.to_string())?;
    let mut data = Vec::new();
    stream.read_to_end(&mut data).map_err(|e| format!("Связь прервалась: {e}"))?;
    let end = find_header_end(&data).ok_or("Компьютер прислал непонятный ответ")?;
    let status_line = String::from_utf8_lossy(&data[..end]).lines().next().unwrap_or_default().to_string();
    let reply = String::from_utf8_lossy(&data[end + 4..]).to_string();
    if !status_line.contains(" 200 ") {
        return Err(serde_json::from_str::<serde_json::Value>(&reply)
            .ok()
            .and_then(|v| v["error"].as_str().map(str::to_string))
            .unwrap_or(status_line));
    }
    Ok(reply)
}

/// Запрос с телефона на ПК (выполняется в фоне, интерфейс не подвисает).
#[tauri::command]
pub async fn lan_request(address: String, path: String, body: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || request_blocking(address, path, body))
        .await
        .map_err(|e| e.to_string())?
}

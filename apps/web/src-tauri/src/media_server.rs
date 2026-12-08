use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const STREAM_CHUNK_BYTES: usize = 256 * 1024;
static COUNTER: AtomicU64 = AtomicU64::new(1);

#[derive(Clone)]
pub struct MediaServerState {
    pub port: u16,
    pub token: String,
    registry: Arc<RwLock<HashMap<String, PathBuf>>>,
}

impl MediaServerState {
    pub fn start() -> Result<Self, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|e| format!("Failed to bind local media stream server: {}", e))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("Failed to inspect media stream port: {}", e))?
            .port();
        let token = generate_session_token();
        let state = Self {
            port,
            token: token.clone(),
            registry: Arc::new(RwLock::new(HashMap::new())),
        };

        let bg_registry = Arc::clone(&state.registry);
        let bg_token = state.token.clone();

        thread::Builder::new()
            .name("winecut-media-stream".to_string())
            .spawn(move || {
                for incoming in listener.incoming() {
                    match incoming {
                        Ok(stream) => {
                            let reg = Arc::clone(&bg_registry);
                            let tok = bg_token.clone();
                            thread::spawn(move || {
                                handle_client(stream, &reg, &tok);
                            });
                        }
                        Err(_) => {
                            thread::sleep(Duration::from_millis(10));
                        }
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn media stream server thread: {}", e))?;

        Ok(state)
    }

    pub fn register_asset(&self, asset_id: &str, path: &Path) -> Result<String, String> {
        validate_stream_key(asset_id)?;
        let canonical = validate_media_file_path(path)?;
        if let Ok(mut guard) = self.registry.write() {
            guard.insert(asset_id.to_string(), canonical);
        } else {
            return Err("Failed to lock media registry for write".to_string());
        }
        Ok(self.build_url(asset_id))
    }

    pub fn unregister_asset(&self, asset_id: &str) {
        if let Ok(mut guard) = self.registry.write() {
            guard.remove(asset_id);
        }
    }

    pub fn build_url(&self, asset_id: &str) -> String {
        format!(
            "http://127.0.0.1:{}/media/{}?token={}",
            self.port, asset_id, self.token
        )
    }
}

fn generate_session_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(1);
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed) as u128;
    let pid = std::process::id() as u128;
    let stack_probe = (&seq as *const u128) as usize as u128;
    let mixed_a = nanos ^ (pid.rotate_left(37)) ^ stack_probe.rotate_left(13);
    let mixed_b = (nanos.wrapping_mul(6364136223846793005)) ^ seq.rotate_left(19);
    format!("{:016x}{:016x}", mixed_a as u64, mixed_b as u64)
}

pub fn validate_stream_key(key: &str) -> Result<(), String> {
    if key.is_empty() || key.len() > 160 {
        return Err("Invalid asset stream identifier length".to_string());
    }
    if !key
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
    {
        return Err("Asset stream identifier contains unsupported characters".to_string());
    }
    if key.contains("..") {
        return Err("Asset stream identifier cannot contain path segments".to_string());
    }
    Ok(())
}

pub fn is_allowed_media_extension(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "mp4"
            | "mov"
            | "mkv"
            | "webm"
            | "avi"
            | "m4v"
            | "mts"
            | "m2ts"
            | "ts"
            | "mp3"
            | "wav"
            | "aac"
            | "m4a"
            | "ogg"
            | "opus"
            | "flac"
            | "png"
            | "jpg"
            | "jpeg"
            | "webp"
            | "gif"
            | "bmp"
            | "svg"
    )
}

pub fn validate_media_file_path(path: &Path) -> Result<PathBuf, String> {
    if !path.exists() {
        return Err(format!("Media file does not exist: {}", path.display()));
    }
    if !path.is_file() {
        return Err(format!("Media path is not a regular file: {}", path.display()));
    }
    if !is_allowed_media_extension(path) {
        return Err(format!(
            "Unsupported or disallowed file extension for streaming: {}",
            path.display()
        ));
    }
    fs::canonicalize(path)
        .map_err(|e| format!("Failed to resolve media path {}: {}", path.display(), e))
}

fn content_type_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "mkv" => "video/x-matroska",
        "webm" => "video/webm",
        "avi" => "video/x-msvideo",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "aac" | "m4a" => "audio/mp4",
        "ogg" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn parse_byte_range(header: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = header.trim().strip_prefix("bytes=")?;
    // Handle first range only
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;

    if start_s.is_empty() {
        let suffix_len = end_s.trim().parse::<u64>().ok()?;
        if suffix_len == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix_len);
        return Some((start, total_len - 1));
    }

    let start = start_s.trim().parse::<u64>().ok()?;
    if start >= total_len {
        return None;
    }

    let end = if end_s.trim().is_empty() {
        total_len - 1
    } else {
        end_s.trim().parse::<u64>().ok()?.min(total_len - 1)
    };

    if end < start {
        return None;
    }

    Some((start, end))
}

fn write_error_response(stream: &mut TcpStream, status: &str, message: &str) {
    let header = format!(
        "HTTP/1.1 {}\r\nAccess-Control-Allow-Origin: *\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        status,
        message.len(),
        message
    );
    let _ = stream.write_all(header.as_bytes());
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.bytes().zip(b.bytes()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn extract_token_from_query(query: &str) -> Option<&str> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == "token" {
                return Some(v);
            }
        }
    }
    None
}

fn handle_client(
    mut stream: TcpStream,
    registry: &Arc<RwLock<HashMap<String, PathBuf>>>,
    expected_token: &str,
) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));

    let mut reader = match stream.try_clone() {
        Ok(cloned) => BufReader::new(cloned),
        Err(_) => return,
    };

    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() || request_line.is_empty() {
        return;
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_target = parts.next().unwrap_or("");

    let mut range_header: Option<String> = None;
    let mut line = String::new();
    for _ in 0..64 {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {
                let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
                if trimmed.is_empty() {
                    break;
                }
                if let Some((name, val)) = trimmed.split_once(':') {
                    if name.eq_ignore_ascii_case("range") {
                        range_header = Some(val.trim().to_string());
                    }
                }
            }
            Err(_) => break,
        }
    }

    if method == "OPTIONS" {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range, Content-Type\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nConnection: close\r\n\r\n";
        let _ = stream.write_all(resp.as_bytes());
        return;
    }

    if method != "GET" && method != "HEAD" {
        write_error_response(&mut stream, "405 Method Not Allowed", "Method Not Allowed");
        return;
    }

    let (path_part, query_part) = raw_target.split_once('?').unwrap_or((raw_target, ""));
    let provided_token = extract_token_from_query(query_part).unwrap_or("");
    if !constant_time_eq(provided_token, expected_token) {
        write_error_response(&mut stream, "403 Forbidden", "Forbidden");
        return;
    }

    let asset_id = match path_part.strip_prefix("/media/") {
        Some(id) if validate_stream_key(id).is_ok() => id,
        _ => {
            write_error_response(&mut stream, "404 Not Found", "Not Found");
            return;
        }
    };

    let resolved_path = {
        let Ok(guard) = registry.read() else {
            write_error_response(&mut stream, "500 Internal Server Error", "Lock Error");
            return;
        };
        match guard.get(asset_id) {
            Some(p) => p.clone(),
            None => {
                write_error_response(&mut stream, "404 Not Found", "Media not registered");
                return;
            }
        }
    };

    let mut file = match File::open(&resolved_path) {
        Ok(f) => f,
        Err(_) => {
            write_error_response(&mut stream, "404 Not Found", "Media file unavailable");
            return;
        }
    };

    let total_len = match file.metadata() {
        Ok(m) => m.len(),
        Err(_) => {
            write_error_response(&mut stream, "500 Internal Server Error", "Metadata error");
            return;
        }
    };

    let mime = content_type_for_path(&resolved_path);

    if let Some(ref rng) = range_header {
        if let Some((start, end)) = parse_byte_range(rng, total_len) {
            let chunk_len = end - start + 1;
            let header = format!(
                "HTTP/1.1 206 Partial Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nAccept-Ranges: bytes\r\nContent-Type: {}\r\nContent-Range: bytes {}-{}/{}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                mime, start, end, total_len, chunk_len
            );
            if stream.write_all(header.as_bytes()).is_err() {
                return;
            }
            if method == "HEAD" {
                return;
            }
            if file.seek(SeekFrom::Start(start)).is_err() {
                return;
            }
            stream_file_range(&mut file, &mut stream, chunk_len);
            return;
        } else {
            let resp = format!(
                "HTTP/1.1 416 Range Not Satisfiable\r\nAccess-Control-Allow-Origin: *\r\nContent-Range: bytes */{}\r\nConnection: close\r\n\r\n",
                total_len
            );
            let _ = stream.write_all(resp.as_bytes());
            return;
        }
    }

    let header = format!(
        "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges\r\nAccept-Ranges: bytes\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        mime, total_len
    );
    if stream.write_all(header.as_bytes()).is_err() {
        return;
    }
    if method == "HEAD" {
        return;
    }
    stream_file_range(&mut file, &mut stream, total_len);
}

fn stream_file_range(file: &mut File, stream: &mut TcpStream, mut remaining: u64) {
    let mut buf = vec![0u8; STREAM_CHUNK_BYTES];
    while remaining > 0 {
        let to_read = (remaining as usize).min(buf.len());
        match file.read(&mut buf[..to_read]) {
            Ok(0) => break,
            Ok(n) => {
                if stream.write_all(&buf[..n]).is_err() {
                    break;
                }
                remaining -= n as u64;
            }
            Err(_) => break,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn rejects_invalid_token_and_arbitrary_paths() {
        let server = MediaServerState::start().expect("server starts");
        let tmp = std::env::temp_dir().join("winecut_test_stream.mp4");
        fs::write(&tmp, b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ").unwrap();
        server.register_asset("asset-1", &tmp).unwrap();

        // Wrong token -> 403
        let mut conn = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        conn.write_all(b"GET /media/asset-1?token=wrong HTTP/1.1\r\nHost: localhost\r\n\r\n")
            .unwrap();
        let mut out = String::new();
        conn.read_to_string(&mut out).unwrap();
        assert!(out.starts_with("HTTP/1.1 403 Forbidden"), "got: {}", out);

        // Traversal attempt -> 404
        let mut conn2 = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        let req2 = format!(
            "GET /media/..%2Fetc%2Fpasswd?token={} HTTP/1.1\r\nHost: localhost\r\n\r\n",
            server.token
        );
        conn2.write_all(req2.as_bytes()).unwrap();
        let mut out2 = String::new();
        conn2.read_to_string(&mut out2).unwrap();
        assert!(out2.starts_with("HTTP/1.1 404 Not Found"), "got: {}", out2);

        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn streams_exact_206_byte_range() {
        let server = MediaServerState::start().expect("server starts");
        let tmp = std::env::temp_dir().join("winecut_test_range.mp4");
        fs::write(&tmp, b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ").unwrap();
        server.register_asset("asset-range", &tmp).unwrap();

        let mut conn = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
        let req = format!(
            "GET /media/asset-range?token={} HTTP/1.1\r\nHost: localhost\r\nRange: bytes=10-15\r\n\r\n",
            server.token
        );
        conn.write_all(req.as_bytes()).unwrap();
        let mut out = Vec::new();
        conn.read_to_end(&mut out).unwrap();
        let text = String::from_utf8_lossy(&out);
        assert!(text.contains("HTTP/1.1 206 Partial Content"));
        assert!(text.contains("Content-Range: bytes 10-15/36"));
        assert!(text.ends_with("ABCDEF"), "got body tail: {:?}", text);

        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn rejects_non_media_extensions_on_register() {
        let server = MediaServerState::start().expect("server starts");
        let tmp = std::env::temp_dir().join("winecut_secret.txt");
        fs::write(&tmp, b"secret").unwrap();
        let res = server.register_asset("secret", &tmp);
        assert!(res.is_err());
        let _ = fs::remove_file(&tmp);
    }
}

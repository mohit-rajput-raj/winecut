use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, State};

use crate::media_server::MediaServerState;
use crate::project_store::{
    extract_waveform_peaks_on_disk, file_mtime_ms, generate_thumbnail_on_disk,
    NativeMediaImportResult,
};
use crate::storage_manager::{
    ensure_application_data_tree, now_millis, resolve_configured_root, resolve_stock_media_dir,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EncryptedSecretEnvelope {
    v: u32,
    alg: String,
    nonce: String,
    ciphertext: String,
    updated_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PixabayKeyStatus {
    pub configured: bool,
    pub masked_key: Option<String>,
    pub file_path: String,
    pub algorithm: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockMediaItem {
    pub id: String,
    pub provider: String,
    pub category: String,
    pub media_type: String, // "image" | "video" | "audio"
    pub title: String,
    pub tags: Vec<String>,
    pub preview_url: String,
    pub thumbnail_url: Option<String>,
    pub download_url: String,
    pub duration: f64,
    pub width: u32,
    pub height: u32,
    pub author: String,
    pub page_url: String,
    pub file_ext: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StockSearchResponse {
    pub items: Vec<StockMediaItem>,
    pub total: u64,
    pub total_hits: u64,
    pub page: u32,
    pub per_page: u32,
    pub category: String,
    pub query: String,
    pub fetched_at_ms: u64,
    pub rate_limit_remaining: Option<String>,
    pub note: Option<String>,
}

fn secrets_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed resolving app data dir: {}", e))?;
    Ok(dir.join("secrets"))
}

fn pixabay_key_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(secrets_dir(app)?.join("pixabay_key.enc"))
}

fn generate_and_save_master_key(path: &Path) -> Result<Vec<u8>, String> {
    let mut raw = vec![0u8; 32];
    getrandom::getrandom(&mut raw)
        .map_err(|_| "Random entropy failure generating master secret".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating secrets dir: {}", e))?;
    }
    let tmp = path.with_extension("key.tmp");
    fs::write(&tmp, &raw).map_err(|e| format!("Failed writing master key: {}", e))?;
    fs::rename(&tmp, path).map_err(|e| format!("Failed committing master key: {}", e))?;
    Ok(raw)
}

#[derive(Clone)]
struct DerivedSecretKeys {
    enc_key: [u8; 32],
    mac_key: [u8; 32],
}

fn sha256_mac(mac_key: &[u8; 32], domain: &[u8], iv: &[u8], ciphertext: &[u8]) -> [u8; 32] {
    // HMAC-SHA256 (RFC 2104)
    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..32 {
        ipad[i] ^= mac_key[i];
        opad[i] ^= mac_key[i];
    }
    let mut inner = Sha256::new();
    inner.update(&ipad);
    inner.update(domain);
    inner.update(iv);
    inner.update(ciphertext);
    let inner_digest = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(&opad);
    outer.update(&inner_digest);
    let out: [u8; 32] = outer.finalize().into();
    out
}

fn sha256_ctr_xor(enc_key: &[u8; 32], iv: &[u8; 16], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut counter: u64 = 0;
    for chunk in data.chunks(32) {
        let mut hasher = Sha256::new();
        hasher.update(enc_key);
        hasher.update(iv);
        hasher.update(&counter.to_le_bytes());
        let pad = hasher.finalize();
        for (b, k) in chunk.iter().zip(pad.iter()) {
            out.push(b ^ k);
        }
        counter += 1;
    }
    out
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn derive_secret_keys(app: &AppHandle) -> Result<DerivedSecretKeys, String> {
    let dir = secrets_dir(app)?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed creating secrets folder: {}", e))?;
    let master_path = dir.join("winecut_master.key");
    let master = if master_path.exists() {
        let existing = fs::read(&master_path)
            .map_err(|e| format!("Failed reading master secret: {}", e))?;
        if existing.len() == 32 {
            existing
        } else {
            generate_and_save_master_key(&master_path)?
        }
    } else {
        generate_and_save_master_key(&master_path)?
    };

    let machine = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "winecut-host".to_string());
    let user = std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_else(|_| "winecut-user".to_string());

    let mut enc_ctx = Sha256::new();
    enc_ctx.update(&master);
    enc_ctx.update(b"|winecut-pixabay-enc-v2|");
    enc_ctx.update(machine.as_bytes());
    enc_ctx.update(b"|");
    enc_ctx.update(user.as_bytes());
    let enc_key: [u8; 32] = enc_ctx.finalize().into();

    let mut mac_ctx = Sha256::new();
    mac_ctx.update(&master);
    mac_ctx.update(b"|winecut-pixabay-mac-v2|");
    mac_ctx.update(machine.as_bytes());
    mac_ctx.update(b"|");
    mac_ctx.update(user.as_bytes());
    let mac_key: [u8; 32] = mac_ctx.finalize().into();

    Ok(DerivedSecretKeys { enc_key, mac_key })
}

fn encrypt_secret_value(keys: &DerivedSecretKeys, plaintext: &str) -> Result<EncryptedSecretEnvelope, String> {
    let mut iv = [0u8; 16];
    getrandom::getrandom(&mut iv)
        .map_err(|_| "Entropy generation failed for secret IV".to_string())?;
    let cipher = sha256_ctr_xor(&keys.enc_key, &iv, plaintext.as_bytes());
    let tag = sha256_mac(&keys.mac_key, b"winecut-pixabay-secret-v2", &iv, &cipher);
    let mut combined = Vec::with_capacity(cipher.len() + 32);
    combined.extend_from_slice(&cipher);
    combined.extend_from_slice(&tag);

    Ok(EncryptedSecretEnvelope {
        v: 2,
        alg: "SHA256-CTR-HMAC".to_string(),
        nonce: B64.encode(iv),
        ciphertext: B64.encode(&combined),
        updated_at: now_millis(),
    })
}

fn decrypt_secret_value(keys: &DerivedSecretKeys, env: &EncryptedSecretEnvelope) -> Result<String, String> {
    let iv_vec = B64
        .decode(&env.nonce)
        .map_err(|e| format!("Corrupted IV base64: {}", e))?;
    if iv_vec.len() != 16 {
        return Err("Invalid secret IV length".to_string());
    }
    let mut iv = [0u8; 16];
    iv.copy_from_slice(&iv_vec);

    let payload = B64
        .decode(&env.ciphertext)
        .map_err(|e| format!("Corrupted ciphertext base64: {}", e))?;
    if payload.len() < 32 {
        return Err("Truncated encrypted secret envelope".to_string());
    }
    let split_idx = payload.len() - 32;
    let (cipher, tag) = payload.split_at(split_idx);
    let expected_tag = sha256_mac(&keys.mac_key, b"winecut-pixabay-secret-v2", &iv, cipher);
    if !constant_time_eq(tag, &expected_tag) {
        return Err("Failed verifying encrypted Pixabay API key HMAC".to_string());
    }
    let plain = sha256_ctr_xor(&keys.enc_key, &iv, cipher);
    String::from_utf8(plain)
        .map_err(|e| format!("Invalid UTF-8 inside decrypted secret: {}", e))
}

fn mask_secret_key(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.len() <= 8 {
        return "••••••••".to_string();
    }
    let prefix: String = trimmed.chars().take(4).collect();
    let suffix: String = trimmed
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("{}••••••••{}", prefix, suffix)
}

fn read_decrypted_pixabay_key(app: &AppHandle) -> Result<String, String> {
    let enc_path = pixabay_key_file(app)?;
    if !enc_path.exists() {
        return Err("No Pixabay API key saved. Add your Pixabay API key in the Stock tab first.".to_string());
    }
    let raw = fs::read_to_string(&enc_path)
        .map_err(|e| format!("Failed reading encrypted Pixabay key file: {}", e))?;
    let env: EncryptedSecretEnvelope = serde_json::from_str(&raw)
        .map_err(|e| format!("Corrupted encrypted Pixabay key envelope: {}", e))?;
    let key = derive_secret_keys(app)?;
    decrypt_secret_value(&key, &env)
}

#[tauri::command]
pub fn save_encrypted_pixabay_key(
    app: AppHandle,
    api_key: String,
) -> Result<PixabayKeyStatus, String> {
    let clean = api_key.trim();
    if clean.len() < 8 {
        return Err("Please enter a valid Pixabay API key.".to_string());
    }
    let key = derive_secret_keys(&app)?;
    let envelope = encrypt_secret_value(&key, clean)?;
    let enc_path = pixabay_key_file(&app)?;
    if let Some(parent) = enc_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating secrets dir: {}", e))?;
    }
    let json = serde_json::to_string_pretty(&envelope)
        .map_err(|e| format!("Failed serializing key envelope: {}", e))?;
    let tmp = enc_path.with_extension("enc.tmp");
    fs::write(&tmp, json.as_bytes())
        .map_err(|e| format!("Failed writing encrypted key file: {}", e))?;
    fs::rename(&tmp, &enc_path)
        .map_err(|e| format!("Failed finalizing encrypted key file: {}", e))?;

    Ok(PixabayKeyStatus {
        configured: true,
        masked_key: Some(mask_secret_key(clean)),
        file_path: enc_path.to_string_lossy().to_string(),
        algorithm: "SHA256-CTR-HMAC".to_string(),
    })
}

#[tauri::command]
pub fn get_pixabay_key_status(app: AppHandle) -> Result<PixabayKeyStatus, String> {
    let enc_path = pixabay_key_file(&app)?;
    let file_str = enc_path.to_string_lossy().to_string();
    if !enc_path.exists() {
        return Ok(PixabayKeyStatus {
            configured: false,
            masked_key: None,
            file_path: file_str,
            algorithm: "SHA256-CTR-HMAC".to_string(),
        });
    }
    match read_decrypted_pixabay_key(&app) {
        Ok(secret) => Ok(PixabayKeyStatus {
            configured: true,
            masked_key: Some(mask_secret_key(&secret)),
            file_path: file_str,
            algorithm: "SHA256-CTR-HMAC".to_string(),
        }),
        Err(_) => Ok(PixabayKeyStatus {
            configured: false,
            masked_key: None,
            file_path: file_str,
            algorithm: "SHA256-CTR-HMAC".to_string(),
        }),
    }
}

#[tauri::command]
pub fn delete_pixabay_key(app: AppHandle) -> Result<(), String> {
    let enc_path = pixabay_key_file(&app)?;
    if enc_path.exists() {
        fs::remove_file(&enc_path)
            .map_err(|e| format!("Failed removing encrypted Pixabay key: {}", e))?;
    }
    Ok(())
}

fn percent_encode_query(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for &b in input.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else if b == b' ' {
            out.push('+');
        } else {
            out.push('%');
            out.push_str(&format!("{:02X}", b));
        }
    }
    out
}

fn curated_audio_stems(category: &str, query: &str) -> StockSearchResponse {
    let all = vec![
        StockMediaItem {
            id: "stem-bgm-ambient".to_string(),
            provider: "curated-royalty-free".to_string(),
            category: "music".to_string(),
            media_type: "audio".to_string(),
            title: "Cinematic Ambient Pad".to_string(),
            tags: vec!["ambient".into(), "cinematic".into(), "calm".into(), "pad".into(), "background".into()],
            preview_url: "https://cdn.freesound.org/previews/530/530663_11565152-lq.mp3".to_string(),
            thumbnail_url: None,
            download_url: "https://cdn.freesound.org/previews/530/530663_11565152-lq.mp3".to_string(),
            duration: 24.0,
            width: 0,
            height: 0,
            author: "Royalty-Free Stem".to_string(),
            page_url: "https://freesound.org/s/530663/".to_string(),
            file_ext: "mp3".to_string(),
        },
        StockMediaItem {
            id: "stem-bgm-lofi".to_string(),
            provider: "curated-royalty-free".to_string(),
            category: "music".to_string(),
            media_type: "audio".to_string(),
            title: "Chill Lo-Fi Beat Loop".to_string(),
            tags: vec!["lofi".into(), "chill".into(), "beat".into(), "vlog".into(), "music".into()],
            preview_url: "https://cdn.freesound.org/previews/612/612095_5674468-lq.mp3".to_string(),
            thumbnail_url: None,
            download_url: "https://cdn.freesound.org/previews/612/612095_5674468-lq.mp3".to_string(),
            duration: 16.0,
            width: 0,
            height: 0,
            author: "Royalty-Free Stem".to_string(),
            page_url: "https://freesound.org/s/612095/".to_string(),
            file_ext: "mp3".to_string(),
        },
        StockMediaItem {
            id: "stem-sfx-boom".to_string(),
            provider: "curated-royalty-free".to_string(),
            category: "sfx".to_string(),
            media_type: "audio".to_string(),
            title: "Deep Impact Boom".to_string(),
            tags: vec!["boom".into(), "impact".into(), "cinematic".into(), "hit".into(), "transition".into()],
            preview_url: "https://cdn.freesound.org/previews/415/415209_5121236-lq.mp3".to_string(),
            thumbnail_url: None,
            download_url: "https://cdn.freesound.org/previews/415/415209_5121236-lq.mp3".to_string(),
            duration: 2.4,
            width: 0,
            height: 0,
            author: "Royalty-Free SFX".to_string(),
            page_url: "https://freesound.org/s/415209/".to_string(),
            file_ext: "mp3".to_string(),
        },
        StockMediaItem {
            id: "stem-sfx-whoosh".to_string(),
            provider: "curated-royalty-free".to_string(),
            category: "sfx".to_string(),
            media_type: "audio".to_string(),
            title: "Fast Whip Whoosh".to_string(),
            tags: vec!["whoosh".into(), "swoosh".into(), "swipe".into(), "transition".into(), "cut".into()],
            preview_url: "https://cdn.freesound.org/previews/511/511484_6890478-lq.mp3".to_string(),
            thumbnail_url: None,
            download_url: "https://cdn.freesound.org/previews/511/511484_6890478-lq.mp3".to_string(),
            duration: 1.2,
            width: 0,
            height: 0,
            author: "Royalty-Free SFX".to_string(),
            page_url: "https://freesound.org/s/511484/".to_string(),
            file_ext: "mp3".to_string(),
        },
        StockMediaItem {
            id: "stem-sfx-pop".to_string(),
            provider: "curated-royalty-free".to_string(),
            category: "sfx".to_string(),
            media_type: "audio".to_string(),
            title: "UI Pop Notification".to_string(),
            tags: vec!["pop".into(), "click".into(), "bubble".into(), "caption".into(), "ui".into()],
            preview_url: "https://cdn.freesound.org/previews/341/341695_5858296-lq.mp3".to_string(),
            thumbnail_url: None,
            download_url: "https://cdn.freesound.org/previews/341/341695_5858296-lq.mp3".to_string(),
            duration: 0.8,
            width: 0,
            height: 0,
            author: "Royalty-Free SFX".to_string(),
            page_url: "https://freesound.org/s/341695/".to_string(),
            file_ext: "mp3".to_string(),
        },
    ];

    let q_lower = query.trim().to_ascii_lowercase();
    let filtered: Vec<StockMediaItem> = all
        .into_iter()
        .filter(|item| item.category == category)
        .filter(|item| {
            q_lower.is_empty()
                || item.title.to_ascii_lowercase().contains(&q_lower)
                || item.tags.iter().any(|t| t.contains(&q_lower))
        })
        .take(5)
        .collect();

    let count = filtered.len() as u64;
    StockSearchResponse {
        items: filtered,
        total: count,
        total_hits: count,
        page: 1,
        per_page: 5,
        category: category.to_string(),
        query: query.to_string(),
        fetched_at_ms: now_millis(),
        rate_limit_remaining: None,
        note: Some(
            "Pixabay's public REST API only serves Images, Vectors/Illustrations, Videos, and Animations (not Music or Sound Effects). Showing built-in downloadable starter stems matching your search — or import local audio files."
                .to_string(),
        ),
    }
}

#[tauri::command]
pub async fn search_pixabay_stock(
    app: AppHandle,
    category: String,
    query: String,
    page: Option<u32>,
    per_page: Option<u32>,
) -> Result<StockSearchResponse, String> {
    let cat = category.trim().to_ascii_lowercase();
    if cat == "music" || cat == "sfx" {
        return Ok(curated_audio_stems(&cat, &query));
    }

    let api_key = read_decrypted_pixabay_key(&app)?;
    let page_num = page.unwrap_or(1).max(1);
    let count = per_page.unwrap_or(5).clamp(3, 200);
    let trimmed_q = query.trim();
    let safe_q = if trimmed_q.len() > 100 {
        &trimmed_q[..100]
    } else {
        trimmed_q
    };
    let encoded_q = percent_encode_query(safe_q);

    let (endpoint, is_video_endpoint, note) = match cat.as_str() {
        "videos" => (
            format!(
                "https://pixabay.com/api/videos/?key={}&q={}&video_type=film&safesearch=true&per_page={}&page={}",
                percent_encode_query(&api_key),
                encoded_q,
                count,
                page_num
            ),
            true,
            None,
        ),
        "gifs" => (
            format!(
                "https://pixabay.com/api/videos/?key={}&q={}&video_type=animation&safesearch=true&per_page={}&page={}",
                percent_encode_query(&api_key),
                encoded_q,
                count,
                page_num
            ),
            true,
            Some("Pixabay's API has no separate .gif endpoint; showing Pixabay animation loops (MP4) ready for your timeline.".to_string()),
        ),
        _ => (
            format!(
                "https://pixabay.com/api/?key={}&q={}&image_type=photo&safesearch=true&per_page={}&page={}",
                percent_encode_query(&api_key),
                encoded_q,
                count,
                page_num
            ),
            false,
            None,
        ),
    };

    let output = tauri::async_runtime::spawn_blocking(move || {
        crate::new_silent_command("curl")
            .args([
                "-sS",
                "-L",
                "--max-time",
                "20",
                "-A",
                "Winecut/0.2.0",
                "-w",
                "\n__WINECUT_HTTP_STATUS__:%{http_code}",
                &endpoint,
            ])
            .output()
            .map_err(|e| format!("Pixabay request failed (curl): {}", e))
    })
    .await
    .map_err(|e| format!("Pixabay request worker failed: {}", e))??;

    if !output.status.success() {
        let stderr_txt = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Pixabay request failed: {}", stderr_txt.trim()));
    }

    let raw_out = String::from_utf8(output.stdout)
        .map_err(|e| format!("Failed reading Pixabay response body: {}", e))?;
    let (body, status_code) = match raw_out.rsplit_once("\n__WINECUT_HTTP_STATUS__:") {
        Some((b, code)) => (b.to_string(), code.trim().parse::<u16>().unwrap_or(200)),
        None => (raw_out, 200),
    };
    let rate_remaining: Option<String> = None;

    if !(200..300).contains(&status_code) {
        if status_code == 400 && body.to_ascii_lowercase().contains("api key") {
            return Err("Invalid Pixabay API key rejected by Pixabay.".to_string());
        }
        if status_code == 429 {
            return Err("Pixabay rate limit exceeded (100 req/min). Using cached items or try shortly.".to_string());
        }
        return Err(format!("Pixabay API error ({}): {}", status_code, body));
    }

    let parsed: Value = serde_json::from_str(&body)
        .map_err(|e| format!("Failed parsing Pixabay JSON response: {}", e))?;

    let total = parsed["total"].as_u64().unwrap_or(0);
    let total_hits = parsed["totalHits"].as_u64().unwrap_or(0);
    let hits = parsed["hits"].as_array().cloned().unwrap_or_default();

    let mut items = Vec::with_capacity(hits.len());
    for hit in hits {
        let hit_id = hit["id"].as_u64().unwrap_or(0);
        let tags_raw = hit["tags"].as_str().unwrap_or("");
        let tags: Vec<String> = tags_raw
            .split(',')
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect();
        let author = hit["user"].as_str().unwrap_or("Pixabay Creator").to_string();
        let page_url = hit["pageURL"].as_str().unwrap_or("").to_string();

        if is_video_endpoint {
            let v_obj = &hit["videos"];
            // Pick best available video resolution for download (large -> medium -> small -> tiny)
            // and smaller/faster variant for lightweight hover preview.
            let download_variant = ["large", "medium", "small", "tiny"]
                .iter()
                .find_map(|k| {
                    let u = v_obj[*k]["url"].as_str().unwrap_or("");
                    if !u.is_empty() {
                        Some(&v_obj[*k])
                    } else {
                        None
                    }
                });
            let preview_variant = ["tiny", "small", "medium", "large"]
                .iter()
                .find_map(|k| {
                    let u = v_obj[*k]["url"].as_str().unwrap_or("");
                    if !u.is_empty() {
                        Some(&v_obj[*k])
                    } else {
                        None
                    }
                });

            let Some(dl) = download_variant else { continue };
            let dl_url = dl["url"].as_str().unwrap_or("").to_string();
            let pv_url = preview_variant
                .and_then(|p| p["url"].as_str())
                .unwrap_or(&dl_url)
                .to_string();
            let thumb = preview_variant
                .and_then(|p| p["thumbnail"].as_str())
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| {
                    hit["picture_id"]
                        .as_str()
                        .filter(|s| !s.is_empty())
                        .map(|pid| format!("https://i.vimeocdn.com/video/{}_640x360.jpg", pid))
                });

            let title = tags
                .first()
                .cloned()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("Pixabay Clip {}", hit_id));

            items.push(StockMediaItem {
                id: format!("pxb-vid-{}", hit_id),
                provider: "pixabay".to_string(),
                category: cat.clone(),
                media_type: "video".to_string(),
                title,
                tags,
                preview_url: pv_url,
                thumbnail_url: thumb,
                download_url: dl_url,
                duration: hit["duration"].as_f64().unwrap_or(10.0),
                width: dl["width"].as_u64().unwrap_or(1920) as u32,
                height: dl["height"].as_u64().unwrap_or(1080) as u32,
                author,
                page_url,
                file_ext: "mp4".to_string(),
            });
        } else {
            let dl_url = hit["largeImageURL"]
                .as_str()
                .filter(|s| !s.is_empty())
                .or_else(|| hit["webformatURL"].as_str())
                .unwrap_or("")
                .to_string();
            if dl_url.is_empty() {
                continue;
            }
            let pv_url = hit["webformatURL"]
                .as_str()
                .filter(|s| !s.is_empty())
                .unwrap_or(&dl_url)
                .to_string();
            let thumb = hit["previewURL"]
                .as_str()
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .or_else(|| Some(pv_url.clone()));
            let title = tags
                .first()
                .cloned()
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("Pixabay Image {}", hit_id));

            items.push(StockMediaItem {
                id: format!("pxb-img-{}", hit_id),
                provider: "pixabay".to_string(),
                category: "images".to_string(),
                media_type: "image".to_string(),
                title,
                tags,
                preview_url: pv_url,
                thumbnail_url: thumb,
                download_url: dl_url,
                duration: 5.0,
                width: hit["imageWidth"].as_u64().unwrap_or(1920) as u32,
                height: hit["imageHeight"].as_u64().unwrap_or(1080) as u32,
                author,
                page_url,
                file_ext: "jpg".to_string(),
            });
        }
    }

    Ok(StockSearchResponse {
        items,
        total,
        total_hits,
        page: page_num,
        per_page: count,
        category: cat,
        query: query.to_string(),
        fetched_at_ms: now_millis(),
        rate_limit_remaining: rate_remaining,
        note,
    })
}

fn validate_allowed_stock_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") {
        return Err("Only HTTPS stock download URLs are allowed.".to_string());
    }
    let after_scheme = &trimmed["https://".len()..];
    let host = after_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let allowed = ["pixabay.com", "cdn.pixabay.com", "i.vimeocdn.com", "cdn.freesound.org"];
    if allowed
        .iter()
        .any(|d| host == *d || host.ends_with(&format!(".{}", d)))
    {
        Ok(())
    } else {
        Err(format!("Stock download domain not allowlisted: {}", host))
    }
}

fn sanitize_stock_filename(raw: &str) -> String {
    raw.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(64)
        .collect()
}

#[tauri::command]
pub async fn download_stock_media_to_project(
    app: AppHandle,
    media_server: State<'_, MediaServerState>,
    item_id: String,
    title: String,
    download_url: String,
    media_type: String,
    file_ext: Option<String>,
) -> Result<NativeMediaImportResult, String> {
    validate_allowed_stock_url(&download_url)?;
    let root = resolve_configured_root(&app)?;
    let paths = ensure_application_data_tree(&root)?;
    let stock_dir = resolve_stock_media_dir(&app)?;

    let ext = file_ext
        .as_deref()
        .map(|e| e.trim_start_matches('.').to_ascii_lowercase())
        .filter(|e| matches!(e.as_str(), "mp4" | "jpg" | "jpeg" | "png" | "webp" | "mp3" | "wav"))
        .unwrap_or_else(|| match media_type.as_str() {
            "video" => "mp4".to_string(),
            "audio" => "mp3".to_string(),
            _ => "jpg".to_string(),
        });

    let safe_id = sanitize_stock_filename(&item_id);
    let safe_title = sanitize_stock_filename(&title);
    let file_name = if safe_title.is_empty() {
        format!("{}.{}", safe_id, ext)
    } else {
        format!("{}_{}.{}", safe_id, safe_title, ext)
    };

    let target_path = stock_dir.join(&file_name);

    // Download to target_path only if not already cached intact in the chosen stock media folder
    let already_cached = target_path
        .metadata()
        .map(|m| m.is_file() && m.len() > 256)
        .unwrap_or(false);

    if !already_cached {
        let tmp_path = target_path.with_extension("dl.tmp");
        let tmp_str = tmp_path.to_string_lossy().to_string();
        let url_clone = download_url.clone();
        let dl_out = tauri::async_runtime::spawn_blocking(move || {
            crate::new_silent_command("curl")
                .args([
                    "-sS",
                    "-L",
                    "--fail",
                    "--max-time",
                    "120",
                    "-A",
                    "Winecut/0.2.0",
                    "-o",
                    &tmp_str,
                    &url_clone,
                ])
                .output()
                .map_err(|e| format!("Failed downloading stock media (curl): {}", e))
        })
        .await
        .map_err(|e| format!("Stock download worker failed: {}", e))??;

        if !dl_out.status.success() {
            let _ = fs::remove_file(&tmp_path);
            let err_txt = String::from_utf8_lossy(&dl_out.stderr);
            return Err(format!("Stock media download failed: {}", err_txt.trim()));
        }

        let size = tmp_path.metadata().map(|m| m.len()).unwrap_or(0);
        if size == 0 {
            let _ = fs::remove_file(&tmp_path);
            return Err("Downloaded stock file was empty.".to_string());
        }

        fs::rename(&tmp_path, &target_path)
            .map_err(|e| format!("Failed finalizing stock media {}: {}", target_path.display(), e))?;
    }

    let asset_id = format!("stock-{}", safe_id);
    let server_ref = media_server.inner().clone();
    let target_clone = target_path.clone();
    let kind_clone = media_type.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let active_str = target_clone.to_string_lossy().to_string();
        let (file_size_bytes, last_modified_ms) = file_mtime_ms(&target_clone);
        let stream_url = server_ref.register_asset(&asset_id, &target_clone)?;

        let mut duration = if kind_clone == "image" { 5.0 } else { 0.0 };
        let mut width = 0u32;
        let mut height = 0u32;
        let mut fps = 30.0f64;
        let mut has_audio = kind_clone == "audio";
        let mut has_video = kind_clone == "video" || kind_clone == "image";
        let mut audio_channels = 0u32;
        let mut audio_sample_rate = 0u32;
        let mut pix_fmt = None;

        if let Ok(probe) = crate::probe_media_streams_internal(&active_str) {
            if kind_clone != "image" {
                duration = probe["duration"].as_f64().unwrap_or(0.0);
                fps = probe["fps"].as_f64().unwrap_or(30.0);
                has_audio = probe["has_audio"].as_bool().unwrap_or(kind_clone == "audio");
                has_video = probe["has_video"].as_bool().unwrap_or(kind_clone == "video");
                audio_channels = probe["audio_channels"].as_u64().unwrap_or(0) as u32;
                audio_sample_rate = probe["audio_sample_rate"].as_u64().unwrap_or(0) as u32;
                pix_fmt = probe["pix_fmt"].as_str().map(|s| s.to_string());
            }
            width = probe["width"].as_u64().unwrap_or(0) as u32;
            height = probe["height"].as_u64().unwrap_or(0) as u32;
        }

        let (thumbnail_path, thumbnail_stream_url) = generate_thumbnail_on_disk(
            &target_clone,
            &kind_clone,
            &asset_id,
            &paths,
            &server_ref,
        );
        let (waveform_path, waveform_peaks) = extract_waveform_peaks_on_disk(
            &target_clone,
            &asset_id,
            has_audio,
            duration,
            &paths,
        );

        Ok(NativeMediaImportResult {
            asset_id,
            name: if title.trim().is_empty() {
                file_name
            } else {
                title
            },
            original_path: active_str.clone(),
            managed_path: Some(active_str.clone()),
            active_path: active_str,
            storage_mode: "copied".to_string(),
            stream_url,
            thumbnail_path,
            thumbnail_stream_url,
            waveform_path,
            waveform_peaks,
            file_size_bytes,
            last_modified_ms,
            duration: duration.max(if kind_clone == "image" { 5.0 } else { 0.5 }),
            width,
            height,
            fps,
            has_audio,
            audio_channels,
            audio_sample_rate,
            has_video,
            pix_fmt,
        })
    })
    .await
    .map_err(|e| format!("Stock import worker failed: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_ctr_hmac_roundtrip_and_tamper_detection() {
        let keys = DerivedSecretKeys {
            enc_key: [7u8; 32],
            mac_key: [9u8; 32],
        };

        let secret = "12345678-pixabay-secret-key-9999";
        let env = encrypt_secret_value(&keys, secret).unwrap();
        assert_eq!(env.alg, "SHA256-CTR-HMAC");
        assert!(!env.ciphertext.contains("pixabay"));

        let decoded = decrypt_secret_value(&keys, &env).unwrap();
        assert_eq!(decoded, secret);

        // Tampering ciphertext invalidates HMAC auth tag
        let mut bad = env.clone();
        bad.ciphertext.pop();
        bad.ciphertext.push(if env.ciphertext.ends_with('A') { 'B' } else { 'A' });
        assert!(decrypt_secret_value(&keys, &bad).is_err());
    }

    #[test]
    fn allowlists_only_expected_https_stock_domains() {
        assert!(validate_allowed_stock_url("https://cdn.pixabay.com/video/2024/abc.mp4").is_ok());
        assert!(validate_allowed_stock_url("https://pixabay.com/get/xyz.jpg").is_ok());
        assert!(validate_allowed_stock_url("https://cdn.freesound.org/previews/415/a.mp3").is_ok());
        assert!(validate_allowed_stock_url("http://cdn.pixabay.com/video/abc.mp4").is_err());
        assert!(validate_allowed_stock_url("https://127.0.0.1:8080/secret").is_err());
        assert!(validate_allowed_stock_url("https://evil.example.com/file.mp4").is_err());
    }
}

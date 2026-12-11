use reqwest::header::{HeaderMap, HeaderName, HeaderValue, COOKIE, USER_AGENT};
use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::str::FromStr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, WebviewUrl, WebviewWindowBuilder, WindowEvent};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpProxyRequest {
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
    pub timeout_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpProxyResponse {
    pub status: u16,
    pub status_text: String,
    pub headers: HashMap<String, String>,
    pub body: String,
}

#[derive(Debug, Clone)]
pub struct HostClearance {
    pub cookie_header: String,
    pub user_agent: String,
}

#[derive(Default, Clone)]
pub struct HostClearanceStore {
    entries: Arc<Mutex<HashMap<String, HostClearance>>>,
}

impl HostClearanceStore {
    pub fn origin_key(url: &Url) -> String {
        let host = url.host_str().unwrap_or("").to_ascii_lowercase();
        match url.port() {
            Some(port) => format!("{}://{host}:{port}", url.scheme()),
            None => format!("{}://{host}", url.scheme()),
        }
    }

    pub fn set(&self, origin: String, clearance: HostClearance) {
        if let Ok(mut map) = self.entries.lock() {
            map.insert(origin, clearance);
        }
    }

    pub fn get(&self, origin: &str) -> Option<HostClearance> {
        self.entries
            .lock()
            .ok()
            .and_then(|map| map.get(origin).cloned())
    }

    pub fn remove(&self, origin: &str) {
        if let Ok(mut map) = self.entries.lock() {
            map.remove(origin);
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostVerificationResult {
    pub verified: bool,
    pub origin: String,
    pub cookie_count: usize,
}

pub fn validate_http_proxy_url(raw_url: &str) -> Result<Url, String> {
    let parsed =
        Url::parse(raw_url.trim()).map_err(|e| format!("Invalid URL \"{raw_url}\": {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(format!(
            "Unsupported URL scheme \"{other}\". Only http and https are allowed."
        )),
    }
}

pub fn format_cookie_header<I, K, V>(pairs: I) -> String
where
    I: IntoIterator<Item = (K, V)>,
    K: AsRef<str>,
    V: AsRef<str>,
{
    pairs
        .into_iter()
        .filter_map(|(k, v)| {
            let name = k.as_ref().trim();
            let val = v.as_ref().trim();
            if name.is_empty() {
                None
            } else {
                Some(format!("{name}={val}"))
            }
        })
        .collect::<Vec<_>>()
        .join("; ")
}

fn looks_like_html_challenge(status: u16, body: &str) -> bool {
    if status != 403 {
        return false;
    }
    let lower = body.to_ascii_lowercase();
    lower.contains("verify you")
        || lower.contains("proof-of-work")
        || lower.contains("proof\u{2011}of\u{2011}work")
        || lower.contains("just a moment")
        || lower.contains("captcha")
        || lower.trim_start().starts_with('<')
}

pub async fn proxy_http_request_impl(
    req: HttpProxyRequest,
    clearance_store: Option<&HostClearanceStore>,
) -> Result<HttpProxyResponse, String> {
    let url = validate_http_proxy_url(&req.url)?;
    let origin = HostClearanceStore::origin_key(&url);
    let method = Method::from_str(&req.method.trim().to_ascii_uppercase())
        .map_err(|e| format!("Invalid HTTP method \"{}\": {e}", req.method))?;

    let timeout_ms = req.timeout_ms.unwrap_or(15_000).clamp(1_000, 120_000);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let clearance = clearance_store.and_then(|store| store.get(&origin));

    let mut header_map = HeaderMap::new();
    let mut has_user_agent = false;
    let mut has_cookie = false;
    for (k, v) in &req.headers {
        let Ok(name) = HeaderName::from_str(k.trim()) else {
            continue;
        };
        if name == USER_AGENT {
            has_user_agent = true;
        } else if name == COOKIE {
            has_cookie = true;
        }
        if let Ok(val) = HeaderValue::from_str(v) {
            header_map.insert(name, val);
        }
    }

    if let Some(ref c) = clearance {
        if !has_cookie && !c.cookie_header.trim().is_empty() {
            if let Ok(val) = HeaderValue::from_str(&c.cookie_header) {
                header_map.insert(COOKIE, val);
            }
        }
        if !has_user_agent && !c.user_agent.trim().is_empty() {
            if let Ok(val) = HeaderValue::from_str(&c.user_agent) {
                header_map.insert(USER_AGENT, val);
                has_user_agent = true;
            }
        }
    }

    if !has_user_agent {
        header_map.insert(
            USER_AGENT,
            HeaderValue::from_static(concat!("Bankai/", env!("CARGO_PKG_VERSION"))),
        );
    }

    let mut builder = client.request(method, url).headers(header_map);
    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let response = builder
        .send()
        .await
        .map_err(|e| format!("HTTP request failed: {e}"))?;

    let status = response.status().as_u16();
    let status_text = response
        .status()
        .canonical_reason()
        .unwrap_or("")
        .to_string();

    let mut resp_headers = HashMap::new();
    for (k, v) in response.headers() {
        if let Ok(val_str) = v.to_str() {
            resp_headers.insert(k.as_str().to_ascii_lowercase(), val_str.to_string());
        }
    }

    let body = response
        .text()
        .await
        .map_err(|e| format!("Failed to read HTTP response body: {e}"))?;

    // Evict stale host clearance if server challenges again
    if clearance.is_some() && looks_like_html_challenge(status, &body) {
        if let Some(store) = clearance_store {
            store.remove(&origin);
        }
    }

    Ok(HttpProxyResponse {
        status,
        status_text,
        headers: resp_headers,
        body,
    })
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpStreamProxyRequest {
    pub stream_id: String,
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: HashMap<String, String>,
    pub body: Option<String>,
    pub timeout_ms: Option<u64>,
}

impl HttpStreamProxyRequest {
    pub fn into_proxy(self) -> HttpProxyRequest {
        HttpProxyRequest {
            method: self.method,
            url: self.url,
            headers: self.headers,
            body: self.body,
            timeout_ms: self.timeout_ms,
        }
    }
}

fn decode_utf8_chunks(pending: &mut Vec<u8>, incoming: &[u8], on_text: &mut impl FnMut(&str)) {
    pending.extend_from_slice(incoming);
    while !pending.is_empty() {
        match std::str::from_utf8(pending) {
            Ok(text) => {
                if !text.is_empty() {
                    on_text(text);
                }
                pending.clear();
                break;
            }
            Err(err) => {
                let valid = err.valid_up_to();
                if valid > 0 {
                    let text = std::str::from_utf8(&pending[..valid]).unwrap_or_default();
                    if !text.is_empty() {
                        on_text(text);
                    }
                    pending.drain(..valid);
                }
                if let Some(bad_len) = err.error_len() {
                    on_text("\u{FFFD}");
                    let drain_len = bad_len.min(pending.len());
                    pending.drain(..drain_len);
                } else {
                    break;
                }
            }
        }
    }
}

/// Forwards an HTTP response body as it arrives so the AI partner can render tokens live.
/// The desktop webview cannot stream third-party LLM responses itself because of CORS.
pub async fn proxy_http_stream_impl(
    req: HttpProxyRequest,
    clearance_store: Option<&HostClearanceStore>,
    mut on_chunk: impl FnMut(&str),
) -> Result<String, String> {
    let url = validate_http_proxy_url(&req.url)?;
    let origin = HostClearanceStore::origin_key(&url);
    let method = Method::from_str(&req.method.trim().to_ascii_uppercase())
        .map_err(|e| format!("Invalid HTTP method \"{}\": {e}", req.method))?;

    let timeout_ms = req.timeout_ms.unwrap_or(180_000).clamp(1_000, 300_000);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(timeout_ms))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let clearance = clearance_store.and_then(|store| store.get(&origin));
    let mut header_map = HeaderMap::new();
    let mut has_user_agent = false;
    for (k, v) in &req.headers {
        let Ok(name) = HeaderName::from_str(k.trim()) else {
            continue;
        };
        if name == USER_AGENT {
            has_user_agent = true;
        }
        if let Ok(val) = HeaderValue::from_str(v) {
            header_map.insert(name, val);
        }
    }
    if let Some(ref c) = clearance {
        if !header_map.contains_key(COOKIE) && !c.cookie_header.trim().is_empty() {
            if let Ok(val) = HeaderValue::from_str(&c.cookie_header) {
                header_map.insert(COOKIE, val);
            }
        }
        if !has_user_agent && !c.user_agent.trim().is_empty() {
            if let Ok(val) = HeaderValue::from_str(&c.user_agent) {
                header_map.insert(USER_AGENT, val);
                has_user_agent = true;
            }
        }
    }
    if !has_user_agent {
        header_map.insert(
            USER_AGENT,
            HeaderValue::from_static(concat!("Bankai/", env!("CARGO_PKG_VERSION"))),
        );
    }

    let mut builder = client.request(method, url).headers(header_map);
    if let Some(body) = req.body.clone() {
        builder = builder.body(body);
    }

    let mut response = builder
        .send()
        .await
        .map_err(|e| format!("HTTP request failed: {e}"))?;

    let status = response.status();
    if !status.is_success() {
        let body = response
            .text()
            .await
            .unwrap_or_else(|_| String::new());
        return Err(format!("HTTP {}: {body}", status.as_u16()));
    }

    let mut pending = Vec::new();
    let mut full = String::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Failed to read HTTP stream: {e}"))?
    {
        decode_utf8_chunks(&mut pending, &chunk, &mut |text| {
            full.push_str(text);
            on_chunk(text);
        });
    }
    if !pending.is_empty() {
        let tail = String::from_utf8_lossy(&pending).into_owned();
        if !tail.is_empty() {
            full.push_str(&tail);
            on_chunk(&tail);
        }
    }
    Ok(full)
}

pub async fn verify_host_in_browser_impl(
    app: AppHandle,
    store: HostClearanceStore,
    instance_url: String,
    user_agent: Option<String>,
) -> Result<HostVerificationResult, String> {
    let parsed = validate_http_proxy_url(&instance_url)?;
    let origin = HostClearanceStore::origin_key(&parsed);
    let target_url = Url::parse(&format!("{origin}/"))
        .map_err(|e| format!("Failed to normalize verification URL: {e}"))?;
    let tauri_target_url = tauri::Url::parse(target_url.as_str())
        .map_err(|e| format!("Invalid target URL for WebView: {e}"))?;

    let ua = user_agent
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Mozilla/5.0".to_string());

    let (tx, rx) = mpsc::sync_channel::<Result<HostVerificationResult, String>>(1);
    let tx_shared = Arc::new(Mutex::new(Some(tx)));
    let load_count = Arc::new(AtomicUsize::new(0));

    let label = format!("host-verify-{}", uuid::Uuid::new_v4().simple());
    let host_title = parsed.host_str().unwrap_or("Git Host");

    let tx_load = tx_shared.clone();
    let store_load = store.clone();
    let origin_load = origin.clone();
    let ua_load = ua.clone();
    let tauri_url_load = tauri_target_url.clone();
    let load_count_cb = load_count.clone();

    let builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(tauri_target_url.clone()))
        .title(format!("Verify Connection — {host_title}"))
        .inner_size(780.0, 620.0)
        .center()
        .user_agent(&ua)
        .on_page_load(move |window, payload| {
            if payload.event() != PageLoadEvent::Finished {
                return;
            }
            let count = load_count_cb.fetch_add(1, Ordering::SeqCst) + 1;
            let cookies = window
                .cookies_for_url(tauri_url_load.clone())
                .unwrap_or_default();

            let cookie_count = cookies.len();
            let has_clearance_cookie = cookies.iter().any(|c| {
                let lower = c.name().to_ascii_lowercase();
                lower.contains("pow")
                    || lower.contains("anubis")
                    || lower.contains("clearance")
                    || lower.contains("cf_")
            });

            // Auto-complete only after a challenge redirect/reload (count >= 2) or explicit clearance cookie
            if (count >= 2 && !cookies.is_empty()) || (has_clearance_cookie && count >= 1) {
                let cookie_header = format_cookie_header(
                    cookies.iter().map(|c| (c.name(), c.value())),
                );
                if !cookie_header.is_empty() {
                    store_load.set(
                        origin_load.clone(),
                        HostClearance {
                            cookie_header,
                            user_agent: ua_load.clone(),
                        },
                    );
                    if let Some(sender) = tx_load.lock().ok().and_then(|mut s| s.take()) {
                        let _ = sender.send(Ok(HostVerificationResult {
                            verified: true,
                            origin: origin_load.clone(),
                            cookie_count,
                        }));
                    }
                    let _ = window.close();
                }
            }
        });

    let webview_window = builder
        .build()
        .map_err(|e| format!("Failed to open verification window: {e}"))?;

    let win_close = webview_window.clone();
    let tx_close = tx_shared.clone();
    let store_close = store.clone();
    let origin_close = origin.clone();
    let ua_close = ua;
    let tauri_url_close = tauri_target_url;

    webview_window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { .. } = event {
            let cookies = win_close
                .cookies_for_url(tauri_url_close.clone())
                .unwrap_or_default();
            let cookie_count = cookies.len();
            let cookie_header =
                format_cookie_header(cookies.iter().map(|c| (c.name(), c.value())));
            let verified = !cookie_header.is_empty();
            if verified {
                store_close.set(
                    origin_close.clone(),
                    HostClearance {
                        cookie_header,
                        user_agent: ua_close.clone(),
                    },
                );
            }
            if let Some(sender) = tx_close.lock().ok().and_then(|mut s| s.take()) {
                let _ = sender.send(Ok(HostVerificationResult {
                    verified,
                    origin: origin_close.clone(),
                    cookie_count,
                }));
            }
        }
    });

    let win_timeout = webview_window;
    let wait_res = tauri::async_runtime::spawn_blocking(move || {
        rx.recv_timeout(Duration::from_secs(180))
    })
    .await
    .map_err(|e| format!("Verification wait task failed: {e}"))?;

    match wait_res {
        Ok(res) => res,
        Err(_) => {
            let _ = win_timeout.close();
            Err("Verification window timed out after 3 minutes.".to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    #[test]
    fn rejects_non_http_urls() {
        assert!(validate_http_proxy_url("file:///etc/passwd").is_err());
        assert!(validate_http_proxy_url("ftp://example.com").is_err());
        assert!(validate_http_proxy_url("https://git.rust-bitcoin.org/api/v1/user").is_ok());
    }

    #[test]
    fn formats_cookie_headers_cleanly() {
        let formatted = format_cookie_header([
            ("poW_token_v6", "abc123"),
            ("", "skip"),
            ("i_like_gitea", "session-xyz"),
        ]);
        assert_eq!(formatted, "poW_token_v6=abc123; i_like_gitea=session-xyz");
    }

    #[test]
    fn executes_real_loopback_http_round_trip() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let addr = listener.local_addr().expect("local addr");

        let server_thread = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let mut buf = [0u8; 2048];
            let n = stream.read(&mut buf).expect("read request");
            let req_text = String::from_utf8_lossy(&buf[..n]).to_string();
            assert!(req_text.contains("GET /api/v1/user HTTP/1.1"));
            assert!(req_text.to_ascii_lowercase().contains("authorization: token pat-123"));

            let json = r#"{"username":"test-user","email":"test@example.invalid"}"#;
            let reply = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                json.len(),
                json
            );
            stream.write_all(reply.as_bytes()).expect("write reply");
        });

        let mut headers = HashMap::new();
        headers.insert("Authorization".to_string(), "token pat-123".to_string());

        let resp = tauri::async_runtime::block_on(proxy_http_request_impl(
            HttpProxyRequest {
                method: "GET".to_string(),
                url: format!("http://127.0.0.1:{}/api/v1/user", addr.port()),
                headers,
                body: None,
                timeout_ms: Some(5_000),
            },
            None,
        ))
        .expect("round trip response");

        assert_eq!(resp.status, 200);
        assert_eq!(
            resp.headers.get("content-type").map(String::as_str),
            Some("application/json")
        );
        assert!(resp.body.contains("\"username\":\"test-user\""));

        server_thread.join().expect("server thread join");
    }

    #[test]
    fn injects_and_evicts_host_clearance_on_challenge() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let addr = listener.local_addr().expect("local addr");
        let origin = format!("http://127.0.0.1:{}", addr.port());

        let server_thread = thread::spawn(move || {
            // Request 1: expects injected clearance cookie & UA, returns 200 OK
            {
                let (mut stream, _) = listener.accept().expect("accept 1");
                let mut buf = [0u8; 2048];
                let n = stream.read(&mut buf).expect("read 1");
                let req_text = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
                assert!(req_text.contains("cookie: pow_token_v6=abc123"));
                assert!(req_text.contains("user-agent: testwebview/2.0"));
                let json = r#"{"username":"verified-user"}"#;
                let reply = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    json.len(),
                    json
                );
                stream.write_all(reply.as_bytes()).expect("write 1");
            }
            // Request 2: simulates expired clearance returning 403 HTML challenge
            {
                let (mut stream, _) = listener.accept().expect("accept 2");
                let mut buf = [0u8; 2048];
                let _ = stream.read(&mut buf);
                let html = "<html><title>Just a moment... please verify you are human</title></html>";
                let reply = format!(
                    "HTTP/1.1 403 Forbidden\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    html.len(),
                    html
                );
                stream.write_all(reply.as_bytes()).expect("write 2");
            }
        });

        let store = HostClearanceStore::default();
        store.set(
            origin.clone(),
            HostClearance {
                cookie_header: "poW_token_v6=abc123".to_string(),
                user_agent: "TestWebView/2.0".to_string(),
            },
        );

        let mut headers = HashMap::new();
        headers.insert("Authorization".to_string(), "token pat-123".to_string());

        let ok_resp = tauri::async_runtime::block_on(proxy_http_request_impl(
            HttpProxyRequest {
                method: "GET".to_string(),
                url: format!("{origin}/api/v1/user"),
                headers: headers.clone(),
                body: None,
                timeout_ms: Some(5_000),
            },
            Some(&store),
        ))
        .expect("req 1 ok");
        assert_eq!(ok_resp.status, 200);
        assert!(store.get(&origin).is_some());

        let challenge_resp = tauri::async_runtime::block_on(proxy_http_request_impl(
            HttpProxyRequest {
                method: "GET".to_string(),
                url: format!("{origin}/api/v1/user"),
                headers,
                body: None,
                timeout_ms: Some(5_000),
            },
            Some(&store),
        ))
        .expect("req 2 challenge");
        assert_eq!(challenge_resp.status, 403);
        assert!(store.get(&origin).is_none());

        server_thread.join().expect("server thread join");
    }

    #[test]
    fn streams_sse_body_chunks_in_order() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let addr = listener.local_addr().expect("local addr");

        let server_thread = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let mut buf = [0u8; 4096];
            let n = stream.read(&mut buf).expect("read request");
            let req_text = String::from_utf8_lossy(&buf[..n]);
            assert!(req_text.contains("POST /chat/completions HTTP/1.1"));
            assert!(req_text.to_ascii_lowercase().contains("authorization: bearer sk-test"));

            let body = "data: {\"choices\":[{\"delta\":{\"content\":\"Hello\"}}]}\n\ndata: {\"choices\":[{\"delta\":{\"content\":\" there\"}}]}\n\ndata: [DONE]\n\n";
            let reply = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            stream.write_all(reply.as_bytes()).expect("write reply");
        });

        let mut headers = HashMap::new();
        headers.insert("Authorization".to_string(), "Bearer sk-test".to_string());
        let mut seen = String::new();
        let full = tauri::async_runtime::block_on(proxy_http_stream_impl(
            HttpProxyRequest {
                method: "POST".to_string(),
                url: format!("http://127.0.0.1:{}/chat/completions", addr.port()),
                headers,
                body: Some("{\"stream\":true}".to_string()),
                timeout_ms: Some(5_000),
            },
            None,
            |chunk| seen.push_str(chunk),
        ))
        .expect("stream round trip");

        assert!(full.contains("Hello"));
        assert!(full.contains("there"));
        assert_eq!(seen, full);
        server_thread.join().expect("server thread join");
    }
}

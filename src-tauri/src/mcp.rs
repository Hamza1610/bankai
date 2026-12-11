use crate::db::McpServerRecord;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpToolInfo {
    pub server_id: String,
    pub server_name: String,
    pub name: String,
    pub description: String,
    pub input_schema_json: String,
}

fn parse_args_json(args_json: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(args_json).unwrap_or_default()
}

fn rpc_stdio_call(
    command: &str,
    args: &[String],
    requests: &[Value],
) -> Result<Vec<Value>, String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err("MCP stdio command cannot be empty.".to_string());
    }

    let mut cmd = Command::new(trimmed);
    cmd.args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed spawning MCP stdio server \"{trimmed}\": {e}"))?;

    {
        let mut stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Failed opening MCP stdio stdin.".to_string())?;
        for req in requests {
            let line = serde_json::to_string(req).map_err(|e| e.to_string())?;
            writeln!(stdin, "{line}")
                .map_err(|e| format!("Failed writing JSON-RPC line to MCP server: {e}"))?;
        }
        let _ = stdin.flush();
    }

    let expected_ids: Vec<i64> = requests
        .iter()
        .filter_map(|r| r.get("id").and_then(|v| v.as_i64()))
        .collect();

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed reading MCP stdio stdout.".to_string())?;
    let reader = BufReader::new(stdout);
    let mut responses: Vec<Value> = Vec::new();

    for line_res in reader.lines() {
        let Ok(line) = line_res else {
            break;
        };
        let t = line.trim();
        if t.is_empty() {
            continue;
        }
        if let Ok(val) = serde_json::from_str::<Value>(t) {
            if val.get("id").is_some() {
                responses.push(val);
                if responses.len() >= expected_ids.len() {
                    break;
                }
            }
        }
    }

    let _ = child.kill();
    let _ = child.wait();

    if responses.len() < expected_ids.len() {
        return Err("MCP stdio server closed before answering all JSON-RPC requests.".to_string());
    }
    Ok(responses)
}

async fn rpc_http_call(url: &str, payload: &Value) -> Result<Value, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("http://") || trimmed.starts_with("https://")) {
        return Err("MCP HTTP endpoint must start with http:// or https://".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("Failed building MCP HTTP client: {e}"))?;

    let json_body = serde_json::to_string(payload)
        .map_err(|e| format!("Failed serializing MCP request: {e}"))?;

    let resp = client
        .post(trimmed)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .body(json_body)
        .send()
        .await
        .map_err(|e| format!("MCP HTTP request failed: {e}"))?;

    let status = resp.status();
    let body = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading MCP HTTP response: {e}"))?;

    if !status.is_success() {
        return Err(format!("MCP HTTP {status}: {}", body.trim()));
    }

    serde_json::from_str::<Value>(&body)
        .map_err(|e| format!("Invalid JSON-RPC response from MCP HTTP server: {e}"))
}

fn extract_rpc_result(resp: &Value) -> Result<&Value, String> {
    if let Some(err) = resp.get("error") {
        let msg = err
            .get("message")
            .and_then(|v| v.as_str())
            .unwrap_or("Unknown MCP JSON-RPC error");
        return Err(msg.to_string());
    }
    resp.get("result")
        .ok_or_else(|| "MCP JSON-RPC response missing result payload.".to_string())
}

pub async fn mcp_list_tools_impl(server: &McpServerRecord) -> Result<Vec<McpToolInfo>, String> {
    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "bankai", "version": env!("CARGO_PKG_VERSION") }
        }
    });
    let init_notif = json!({
        "jsonrpc": "2.0",
        "method": "notifications/initialized"
    });
    let list_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/list",
        "params": {}
    });

    let list_resp = if server.transport == "stdio" {
        let cmd = server.command_or_url.clone();
        let args = parse_args_json(&server.args_json);
        let resps = tauri::async_runtime::spawn_blocking(move || {
            rpc_stdio_call(&cmd, &args, &[init_req, init_notif, list_req])
        })
        .await
        .map_err(|e| format!("Task join error probing MCP stdio server: {e}"))??;
        resps
            .into_iter()
            .find(|v| v.get("id").and_then(|id| id.as_i64()) == Some(2))
            .ok_or_else(|| "MCP server did not return tools/list response.".to_string())?
    } else {
        rpc_http_call(&server.command_or_url, &list_req).await?
    };

    let result = extract_rpc_result(&list_resp)?;
    let tools = result
        .get("tools")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "MCP tools/list missing tools array.".to_string())?;

    let mut out = Vec::new();
    for item in tools {
        let Some(name) = item.get("name").and_then(|v| v.as_str()) else {
            continue;
        };
        let description = item
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let schema = item
            .get("inputSchema")
            .map(|v| v.to_string())
            .unwrap_or_else(|| "{}".to_string());
        out.push(McpToolInfo {
            server_id: server.id.clone(),
            server_name: server.name.clone(),
            name: name.to_string(),
            description,
            input_schema_json: schema,
        });
    }
    Ok(out)
}

pub async fn mcp_call_tool_impl(
    server: &McpServerRecord,
    tool_name: &str,
    arguments_json: &str,
) -> Result<String, String> {
    if !server.enabled {
        return Err(format!("MCP server \"{}\" is disabled.", server.name));
    }

    let args_val: Value = serde_json::from_str(arguments_json)
        .unwrap_or_else(|_| Value::Object(serde_json::Map::new()));

    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "bankai", "version": env!("CARGO_PKG_VERSION") }
        }
    });
    let init_notif = json!({
        "jsonrpc": "2.0",
        "method": "notifications/initialized"
    });
    let call_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": tool_name,
            "arguments": args_val
        }
    });

    let call_resp = if server.transport == "stdio" {
        let cmd = server.command_or_url.clone();
        let args = parse_args_json(&server.args_json);
        let resps = tauri::async_runtime::spawn_blocking(move || {
            rpc_stdio_call(&cmd, &args, &[init_req, init_notif, call_req])
        })
        .await
        .map_err(|e| format!("Task join error calling MCP stdio tool: {e}"))??;
        resps
            .into_iter()
            .find(|v| v.get("id").and_then(|id| id.as_i64()) == Some(2))
            .ok_or_else(|| "MCP server did not return tools/call response.".to_string())?
    } else {
        rpc_http_call(&server.command_or_url, &call_req).await?
    };

    let result = extract_rpc_result(&call_resp)?;
    if let Some(content_arr) = result.get("content").and_then(|v| v.as_array()) {
        let texts: Vec<String> = content_arr
            .iter()
            .filter_map(|c| {
                c.get("text")
                    .and_then(|t| t.as_str())
                    .map(str::to_string)
                    .or_else(|| Some(c.to_string()))
            })
            .collect();
        if !texts.is_empty() {
            return Ok(texts.join("\n"));
        }
    }

    Ok(result.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write as IoWrite};
    use std::net::TcpListener;

    #[test]
    fn invokes_http_mcp_tools_list_and_call_over_loopback() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let port = listener.local_addr().unwrap().port();

        let handle = std::thread::spawn(move || {
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().expect("accept");
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req_str = String::from_utf8_lossy(&buf[..n]);
                let body = if req_str.contains("tools/list") {
                    json!({
                        "jsonrpc": "2.0",
                        "id": 2,
                        "result": {
                            "tools": [{
                                "name": "lookup_issue",
                                "description": "Fetches open issue metadata",
                                "inputSchema": { "type": "object" }
                            }]
                        }
                    })
                    .to_string()
                } else {
                    json!({
                        "jsonrpc": "2.0",
                        "id": 2,
                        "result": {
                            "content": [{ "type": "text", "text": "Issue #42: Validate mempool limits" }]
                        }
                    })
                    .to_string()
                };
                let http_resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(http_resp.as_bytes());
            }
        });

        let server = McpServerRecord {
            id: "mcp-1".into(),
            name: "github-bridge".into(),
            transport: "http".into(),
            command_or_url: format!("http://127.0.0.1:{port}/mcp"),
            args_json: "[]".into(),
            enabled: true,
            created_at: 0,
        };

        tauri::async_runtime::block_on(async {
            let tools = mcp_list_tools_impl(&server).await.expect("list mcp tools");
            assert_eq!(tools.len(), 1);
            assert_eq!(tools[0].name, "lookup_issue");

            let output = mcp_call_tool_impl(&server, "lookup_issue", r#"{"number":42}"#)
                .await
                .expect("call mcp tool");
            assert!(output.contains("Issue #42: Validate mempool limits"));
        });

        let _ = handle.join();
    }
}

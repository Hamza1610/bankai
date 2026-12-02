use portable_pty::{native_pty_system, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

struct PtySession {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

#[derive(Clone, Default)]
pub struct PtyManager {
    sessions: Arc<Mutex<HashMap<String, PtySession>>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PtySpawnInfo {
    pub session_id: String,
    pub shell: String,
}

fn default_shell() -> String {
    #[cfg(windows)]
    {
        std::env::var("COMSPEC").unwrap_or_else(|_| "powershell.exe".to_string())
    }
    #[cfg(not(windows))]
    {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string())
    }
}

impl PtyManager {
    pub fn spawn_session(
        &self,
        app: AppHandle,
        cwd: &str,
        cols: u16,
        rows: u16,
    ) -> Result<PtySpawnInfo, String> {
        let cwd_path = Path::new(cwd);
        if !cwd_path.is_dir() {
            return Err(format!("Terminal working directory does not exist: {cwd}"));
        }

        let pty_system = native_pty_system();
        let pair = pty_system
            .openpty(PtySize {
                rows: rows.max(5),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to open PTY pair: {e}"))?;

        let shell = default_shell();
        let mut cmd = CommandBuilder::new(&shell);
        cmd.cwd(cwd_path);

        let child = pair
            .slave
            .spawn_command(cmd)
            .map_err(|e| format!("Failed to spawn shell ({shell}): {e}"))?;

        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|e| format!("Failed to clone PTY reader: {e}"))?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|e| format!("Failed to take PTY writer: {e}"))?;

        let session_id = Uuid::new_v4().to_string();

        {
            let mut guard = self
                .sessions
                .lock()
                .map_err(|_| "PTY session map poisoned".to_string())?;
            guard.insert(
                session_id.clone(),
                PtySession {
                    master: pair.master,
                    writer,
                    child,
                },
            );
        }

        let event_session_id = session_id.clone();
        let sessions_ref = self.sessions.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            let data_event = format!("pty://data/{event_session_id}");
            let exit_event = format!("pty://exit/{event_session_id}");

            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let chunk = String::from_utf8_lossy(&buf[..n]).to_string();
                        let _ = app.emit(&data_event, chunk);
                    }
                    Err(_) => break,
                }
            }

            let _ = app.emit(&exit_event, true);
            if let Ok(mut guard) = sessions_ref.lock() {
                guard.remove(&event_session_id);
            }
        });

        Ok(PtySpawnInfo { session_id, shell })
    }

    pub fn write_input(&self, session_id: &str, data: &str) -> Result<(), String> {
        let mut guard = self
            .sessions
            .lock()
            .map_err(|_| "PTY session map poisoned".to_string())?;
        let session = guard
            .get_mut(session_id)
            .ok_or_else(|| format!("PTY session not found: {session_id}"))?;
        session
            .writer
            .write_all(data.as_bytes())
            .and_then(|_| session.writer.flush())
            .map_err(|e| format!("Failed to write to PTY: {e}"))
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let guard = self
            .sessions
            .lock()
            .map_err(|_| "PTY session map poisoned".to_string())?;
        let session = guard
            .get(session_id)
            .ok_or_else(|| format!("PTY session not found: {session_id}"))?;
        session
            .master
            .resize(PtySize {
                rows: rows.max(5),
                cols: cols.max(20),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| format!("Failed to resize PTY: {e}"))
    }

    pub fn kill(&self, session_id: &str) -> Result<(), String> {
        let mut guard = self
            .sessions
            .lock()
            .map_err(|_| "PTY session map poisoned".to_string())?;
        if let Some(mut session) = guard.remove(session_id) {
            let _ = session.child.kill();
        }
        Ok(())
    }
}

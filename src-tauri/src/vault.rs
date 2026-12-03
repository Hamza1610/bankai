use aes_gcm::{
    aead::{Aead, KeyInit, OsRng},
    Aes256Gcm, Nonce,
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
struct EncryptedVaultEntry {
    nonce_hex: String,
    ciphertext_hex: String,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct VaultFilePayload {
    version: u32,
    entries: HashMap<String, EncryptedVaultEntry>,
}

fn to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

fn from_hex(hex: &str) -> Result<Vec<u8>, String> {
    if hex.len() % 2 != 0 {
        return Err("Invalid hex length".to_string());
    }
    let mut out = Vec::with_capacity(hex.len() / 2);
    let bytes = hex.as_bytes();
    for i in (0..bytes.len()).step_by(2) {
        let pair = std::str::from_utf8(&bytes[i..i + 2]).map_err(|e| e.to_string())?;
        let val = u8::from_str_radix(pair, 16).map_err(|e| format!("Invalid hex byte: {e}"))?;
        out.push(val);
    }
    Ok(out)
}

#[derive(Clone)]
pub struct SecretVault {
    vault_path: PathBuf,
    master_key: [u8; 32],
    lock: Arc<Mutex<()>>,
}

impl SecretVault {
    pub fn open(data_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(data_dir)
            .map_err(|e| format!("Failed to create vault directory: {e}"))?;

        let key_path = data_dir.join("bankai.key");
        let vault_path = data_dir.join("bankai.vault");

        let master_key = if key_path.is_file() {
            let raw = fs::read(&key_path).map_err(|e| format!("Failed to read vault key: {e}"))?;
            if raw.len() != 32 {
                return Err("Corrupted vault key length".to_string());
            }
            let mut key = [0u8; 32];
            key.copy_from_slice(&raw);
            key
        } else {
            let mut key = [0u8; 32];
            OsRng.fill_bytes(&mut key);
            fs::write(&key_path, &key).map_err(|e| format!("Failed to write vault key: {e}"))?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&key_path, fs::Permissions::from_mode(0o600));
            }
            key
        };

        Ok(Self {
            vault_path,
            master_key,
            lock: Arc::new(Mutex::new(())),
        })
    }

    fn load_payload(&self) -> Result<VaultFilePayload, String> {
        if !self.vault_path.is_file() {
            return Ok(VaultFilePayload {
                version: 1,
                entries: HashMap::new(),
            });
        }
        let raw = fs::read_to_string(&self.vault_path)
            .map_err(|e| format!("Failed to read vault file: {e}"))?;
        if raw.trim().is_empty() {
            return Ok(VaultFilePayload {
                version: 1,
                entries: HashMap::new(),
            });
        }
        serde_json::from_str(&raw).map_err(|e| format!("Failed to parse vault file: {e}"))
    }

    fn write_payload(&self, payload: &VaultFilePayload) -> Result<(), String> {
        let serialized = serde_json::to_string_pretty(payload)
            .map_err(|e| format!("Failed to serialize vault payload: {e}"))?;
        fs::write(&self.vault_path, serialized)
            .map_err(|e| format!("Failed to write vault file: {e}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&self.vault_path, fs::Permissions::from_mode(0o600));
        }
        Ok(())
    }

    pub fn save_secret(&self, secret_ref: &str, value: &str) -> Result<(), String> {
        if secret_ref.trim().is_empty() {
            return Err("secret_ref cannot be empty".to_string());
        }

        let _guard = self.lock.lock().map_err(|_| "Vault mutex poisoned".to_string())?;
        let cipher = Aes256Gcm::new_from_slice(&self.master_key)
            .map_err(|e| format!("Failed to init AES-GCM cipher: {e}"))?;

        let mut nonce_bytes = [0u8; 12];
        OsRng.fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);

        let ciphertext = cipher
            .encrypt(nonce, value.as_bytes())
            .map_err(|e| format!("Secret encryption failed: {e}"))?;

        let mut payload = self.load_payload()?;
        payload.version = 1;
        payload.entries.insert(
            secret_ref.to_string(),
            EncryptedVaultEntry {
                nonce_hex: to_hex(&nonce_bytes),
                ciphertext_hex: to_hex(&ciphertext),
            },
        );
        self.write_payload(&payload)
    }

    pub fn get_secret(&self, secret_ref: &str) -> Result<Option<String>, String> {
        let _guard = self.lock.lock().map_err(|_| "Vault mutex poisoned".to_string())?;
        let payload = self.load_payload()?;
        let Some(entry) = payload.entries.get(secret_ref) else {
            return Ok(None);
        };

        let nonce_bytes = from_hex(&entry.nonce_hex)?;
        if nonce_bytes.len() != 12 {
            return Err("Invalid stored nonce length".to_string());
        }
        let ciphertext = from_hex(&entry.ciphertext_hex)?;

        let cipher = Aes256Gcm::new_from_slice(&self.master_key)
            .map_err(|e| format!("Failed to init AES-GCM cipher: {e}"))?;
        let plaintext = cipher
            .decrypt(Nonce::from_slice(&nonce_bytes), ciphertext.as_ref())
            .map_err(|_| "Vault decryption failed (key mismatch or tampered data)".to_string())?;

        String::from_utf8(plaintext)
            .map(Some)
            .map_err(|e| format!("Decrypted secret is not valid UTF-8: {e}"))
    }

    pub fn delete_secret(&self, secret_ref: &str) -> Result<(), String> {
        let _guard = self.lock.lock().map_err(|_| "Vault mutex poisoned".to_string())?;
        let mut payload = self.load_payload()?;
        payload.entries.remove(secret_ref);
        self.write_payload(&payload)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn temp_vault_dir() -> PathBuf {
        std::env::temp_dir().join(format!("bankai_vault_{}", Uuid::new_v4()))
    }

    #[test]
    fn encrypts_decrypts_and_deletes_secrets_with_random_nonces() {
        let dir = temp_vault_dir();
        let vault = SecretVault::open(&dir).expect("open vault");

        vault
            .save_secret("vault:llm:anthropic", "sk-ant-secret-123")
            .expect("save first");
        let first_payload = fs::read_to_string(dir.join("bankai.vault")).expect("read vault");
        assert!(!first_payload.contains("sk-ant-secret-123"));

        // Saving same plaintext again uses a fresh random 96-bit nonce
        vault
            .save_secret("vault:llm:anthropic", "sk-ant-secret-123")
            .expect("save second");
        let second_payload = fs::read_to_string(dir.join("bankai.vault")).expect("read vault 2");
        assert_ne!(first_payload, second_payload);

        let retrieved = vault
            .get_secret("vault:llm:anthropic")
            .expect("decrypt")
            .expect("exists");
        assert_eq!(retrieved, "sk-ant-secret-123");

        assert!(vault.get_secret("vault:missing").unwrap().is_none());

        vault
            .delete_secret("vault:llm:anthropic")
            .expect("delete");
        assert!(vault.get_secret("vault:llm:anthropic").unwrap().is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_decryption_with_wrong_master_key() {
        let dir = temp_vault_dir();
        let vault = SecretVault::open(&dir).expect("open vault");
        vault
            .save_secret("vault:git:github:satoshi", "ghp_secret")
            .expect("save");

        // Replace key file with different 32 bytes
        let wrong_key = [0x42u8; 32];
        fs::write(dir.join("bankai.key"), &wrong_key).expect("overwrite key");
        let tampered_vault = SecretVault::open(&dir).expect("reopen vault");
        assert!(tampered_vault.get_secret("vault:git:github:satoshi").is_err());

        let _ = fs::remove_dir_all(&dir);
    }
}

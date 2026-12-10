# 7. Git Providers, OAuth & Host Verification

Bankai supports **GitHub**, **GitLab**, and self-hosted **Forgejo / Gitea** instances through a unified TypeScript client abstraction (`src/features/git-providers/`) backed by Tauri's native Rust HTTP proxy ([`src-tauri/src/http_proxy.rs`](../src-tauri/src/http_proxy.rs)).

---

## Supported Providers & Auth Modes

| Provider | Client | Auth Methods | Key Metadata Extracted |
| :--- | :--- | :--- | :--- |
| **GitHub** | `github.ts` | PAT (`ghp_...` / fine-grained) & PKCE OAuth | Username, display name, email, avatar, `X-OAuth-Scopes` headers |
| **GitLab** | `gitlab.ts` | PAT (`glpat-...`) & PKCE OAuth (SaaS or self-hosted) | User identity + token scopes via `/api/v4/personal_access_tokens/self` |
| **Forgejo / Gitea** | `forgejo.ts` | PAT / Access Token on custom `https://...` instance URLs | User identity (`/api/v1/user`) + sanitized error handling behind proxies |

---

## PKCE OAuth (`oauth.ts`)

[`src/features/git-providers/oauth.ts`](../src/features/git-providers/oauth.ts) implements **RFC 7636 PKCE** cleanly across both Web Crypto browsers and Node test environments:

- Generates cryptographically random `code_verifier` strings (`generateCodeVerifier`, 43–128 chars).
- Derives `S256` Base64URL-encoded `code_challenge` digests (`generateCodeChallenge`).
- Exchanges authorization codes without exposing client secrets in desktop bundles.

---

## Native HTTP Proxy & Interactive Host Verification (`http_proxy.rs`)

Desktop WebViews block cross-origin API calls and cannot resolve HTTP responses protected by self-hosted reverse-proxy challenges (such as Cloudflare / edge bot verification on custom Forgejo domains). Bankai solves this cleanly without disabling browser security:

```mermaid
sequenceDiagram
  participant UI as AccessTokenModal / SettingsPage
  participant Adapter as httpAdapter.ts
  participant Proxy as http_proxy.rs (reqwest + HostClearanceStore)
  participant Win as Visible WebviewWindow
  participant Forge as Git Forge API

  UI->>Adapter: Verify token against instanceUrl
  Adapter->>Proxy: proxy_http_request(url, headers)
  Proxy->>Forge: HTTPS GET/POST via rustls
  alt Direct API success
    Forge-->>Proxy: 200 JSON
    Proxy-->>UI: Verified identity + scopes
  else Blocked by interactive challenge / cookie gate
    Forge-->>Proxy: Challenge response
    Proxy-->>UI: Sanitized error + "Verify Host in Browser" trigger
    UI->>Proxy: verify_host_in_browser(instanceUrl)
    Proxy->>Win: Opens interactive WebviewWindow for manual user verification
    Win-->>Proxy: Extracts cookies_for_url into HostClearanceStore
    UI->>Proxy: Retry request with cleared host cookies
    Proxy-->>UI: Verified identity saved to git_accounts + SecretVault
  end
```

### Security & Diagnostics

- **Sanitized Error Reporting**: HTML challenge bodies and credential headers are stripped before displaying error messages inside `ConnectionFailedCard.tsx` and `AccessTokenModal.tsx`.
- **Vault Integration**: Verified tokens are persisted encrypted inside `bankai.vault` via `save_secret`, leaving only an opaque `secret_ref` inside SQLite `git_accounts`.
- **Scope Transparency**: `ReviewAccessModal.tsx` displays granted token scopes and permissions clearly in both onboarding (`Step2GitAccount.tsx`) and `SettingsPage.tsx`.

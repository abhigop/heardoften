# Heard Often WhatsApp bridge

Use a dedicated WhatsApp account to collect opt-in feedback in the private Heard Often inbox. Choose the [Cloudflare listener](cloud/README.md) to receive feedback while your laptop is off or run the local Node.js 24 listener described below. Use one listener per number. Both link as a WhatsApp Web companion using [Baileys](https://github.com/WhiskeySockets/Baileys), the same general approach documented by [OpenClaw](https://docs.openclaw.ai/channels/whatsapp) and [Hermes](https://hermesagent.com/docs/user-guide/messaging/whatsapp).

**This is an unofficial integration.** WhatsApp can restrict the account or change the protocol. A linked device has account-level access and may receive unrelated chats locally. Use an account dedicated to feedback and keep the host, QR screen and session folder private. For an official integration, the website Worker also supports WhatsApp Cloud API. Use one method per number to avoid duplicates.

## What gets collected

Share the website's WhatsApp link with customers. It opens a new chat with `Heard Often: ` prefilled. The customer must finish the message and press Send.

> Heard Often: Please let me filter by product team.

Only live, incoming, direct text messages with this prefix (case-insensitive) are eligible. The body must contain at least five non-whitespace characters including a letter or digit, and fit in 4,000 characters. Groups, broadcasts, status updates, outgoing messages, history, offline backfills, media, protocol edits and unprefixed messages are excluded. The local listener never sends chat replies. The [Cloudflare listener](cloud/README.md#automatic-thank-you) can acknowledge a saved report when that option is enabled. Neither listener downloads attachments. The library exchanges device protocol traffic with WhatsApp.

The bridge sends a SHA-256 deduplication ID, the body after the prefix, the sender's display name and a phone number if WhatsApp supplies one. WhatsApp can provide a private identifier instead of the phone number. No quoted messages or conversation history are forwarded. Tell customers what is collected before they send feedback.

## Prepare the private host

1. Deploy the website Worker and apply its database migrations. The bridge is specific to `https://heardoften.com/api/hooks/whatsapp-linked`. A fork must point `endpoint` in [feedback.js](feedback.js) to its own trusted HTTPS origin before use.
2. Generate 32 random bytes with a trusted password manager, represented as base64url without padding. Set `WA_BRIDGE_HASH` in the Worker to the lowercase hexadecimal SHA-256 digest of that token's exact UTF-8 text. Put the raw token only in the bridge host's secret manager. The supported token length is 32–160 URL-safe characters. Set `WHATSAPP_NUMBER` in both environments to the same international digits without spaces or the plus sign.
3. Prepare an empty local directory outside the checkout. On Unix, use `mkdir -m 700 "$HOME/.heardoften-wa"`. On Windows, use a fresh directory with inheritance disabled and access restricted to your account. The bridge permits the local SYSTEM and Administrators principals. Avoid synced folders, public network shares and the website assets directory.
4. Supply `HEARDOFTEN_WA_DIR` (absolute path), `HEARDOFTEN_WA_TOKEN` (the raw token) and `WHATSAPP_NUMBER` as environment variables. Never put the token, raw pairing link, QR code or session files in a repository or screenshot.

For example, in PowerShell, after injecting the token and number into the current process from a secret manager, create a **new** session folder once.

```powershell
$ErrorActionPreference = 'Stop'
$env:HEARDOFTEN_WA_DIR = Join-Path $env:LOCALAPPDATA 'HeardOften-WhatsApp'
$directory = New-Item -ItemType Directory -Path $env:HEARDOFTEN_WA_DIR
$acl = Get-Acl -LiteralPath $directory.FullName
$acl.SetAccessRuleProtection($true, $false)
$owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
$rule = [Security.AccessControl.FileSystemAccessRule]::new($owner, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
$acl.SetAccessRule($rule)
Set-Acl -LiteralPath $directory.FullName -AclObject $acl
```

## Run and link

From `website/whatsapp-bridge` run these commands. Use `npm.cmd` in Windows PowerShell if script execution is restricted.

```sh
npm ci --ignore-scripts
npm test
npm audit --omit=dev
node bridge.js
```

Open the **local file** `pair.html` in the private directory on the same computer, for example with `Invoke-Item -LiteralPath (Join-Path $env:HEARDOFTEN_WA_DIR 'pair.html')` in PowerShell. Each start creates a fresh local access key. The page clears it from the address bar. Reopen the file if you refresh the page or restart the process. Keep the page private and never forward it. Do not expose port 47842 through a proxy or tunnel.

On the configured phone, select **WhatsApp → Linked devices → Link a device**. Scan the code and wait for the linked status. The page refreshes automatically. The bridge checks the phone number before collecting anything. If the account is wrong, unlink the device from the phone and start with a fresh private directory and the intended account.

## Operate

The bridge pauses QR generation after a limited number of unused codes. Choose **Get a new code** on the private pairing page when ready. It only allows a fresh attempt after an unpaired QR timeout. Rejected credentials, rate limits and account mismatches cannot be restarted with this button.

- Leave the bridge running on an always-on host. The CLI prints fixed operational messages only. `http://127.0.0.1:47842/health` returns a coarse connection state. Open the private file to see delivery state and pending count. Check the website's owner inbox for the independent heartbeat.
- An authenticated heartbeat goes to `/api/hooks/whatsapp-linked/status` on successful connection, every two minutes while connected, and on graceful disconnection. Abrupt process termination can leave a stale status until the website's heartbeat timeout. Use Ctrl+C for a graceful stop. Unlink the companion from the phone to revoke access.
- If the link drops, transient failures use backoff. A rate limit pauses attempts. A logout, rejected credential, conflicting session or account mismatch requires attention. Fix the cause and restart. The host must stay online for live intake. Messages sent during downtime can be missed.
- Accepted messages awaiting delivery are held in `queue.sqlite` in the same private directory as the device database `session.sqlite`. These files contain sensitive material in plaintext. Use disk encryption. The queue persists across restarts, uses stable IDs for retries, honors Retry-After, and stops intake at 1,000 queued messages. Recover delivery and restart with the same directory to drain it. Authentication failures pause delivery. Permanent validation failures (400, 413, 422) discard that rejected submission. Acknowledged or rejected bodies are cleared and the digest is retained for about 30 days.
- Offline tests use synthetic inputs and a loopback HTTP server. They require no real credentials and initiate no WhatsApp connection.

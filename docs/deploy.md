# Run Heard Often for a team

Heard Often runs as one Node.js 24 process with one SQLite database on persistent local storage. It is designed for a small or medium team sharing one workspace. **Every member can read the full feedback dataset**, including customer details. Roles control editing and administration. Use separate deployments, hostnames, volumes and keys for independent teams.

Run a single instance. SQLite writes and source polling are coordinated within that process. The browser loads the workspace and then requests changes. Test response times, memory, disk use and backup duration with representative data before expanding access. There is no published capacity benchmark, horizontal failover or tenant isolation.

## Upgrading from Sonora 2.x

Heard Often is the new name for Sonora. Take and verify a backup first. Stop the previous process, use the same data directory and key, then start a single instance of the new release. Existing installations keep the database filename `sonora.sqlite`, the Compose project name `sonora`, the mount path `/var/lib/sonora` and the previous health identifier. Preserve any custom Compose project name you previously set. If you see an unexpected setup screen, check the data mount before proceeding.

Use `HEARDOFTEN_` for new configuration. Legacy `SONORA_` settings still work. A new setting takes priority if both are present. Keep the original encryption key. A conflicting key stops startup. Existing `/sonora-widget.js` embeds still work.

## Deploy behind a private HTTPS proxy

The examples use a Linux host, Docker Engine 28 or newer, Compose v2 and a proxy on the same host. Run commands from the directory containing `compose.yaml`. Use a firewall to restrict the proxy to your VPN or trusted network. The app port is [published on host loopback](https://docs.docker.com/engine/network/port-publishing/) only. Keep other containers off its network.

1. Choose a dedicated internal DNS name and trusted certificate. Replace the example name and address throughout. Serve the interface and API together at the root of that origin. Preserve the incoming `Host`, `Origin` and `Authorization` headers. Avoid caching responses or logging cookies, tokens and request bodies.
2. Configure the proxy to forward to `127.0.0.1:47839`. For instance, the following [Caddy configuration](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#defaults) uses an internal certificate authority. Deploy its root certificate only to managed clients that should trust this authority, or use your existing enterprise TLS configuration.

   ```caddyfile
   feedback.corp.example {
       bind 10.20.30.40
       tls internal
       reverse_proxy 127.0.0.1:47839
   }
   ```

3. Set `PUBLIC_ORIGIN` to the exact HTTPS origin without a trailing slash or path. Include a nonstandard HTTPS port when applicable. The server checks this value and enables secure cookies. Put this nonsecret setting in a protected local `.env` file for subsequent Compose commands, or export it in each shell. Set `HEARDOFTEN_PORT` to change the host loopback port and update the proxy upstream to match.

   ```sh
   export PUBLIC_ORIGIN=https://feedback.corp.example
   docker compose config --quiet
   docker compose build --pull app
   docker compose up -d --no-build
   docker compose ps
   docker compose logs --tail 30 app
   curl --fail --silent --show-error "$PUBLIC_ORIGIN/api/health"
   ```

   Check for `{"ok":true,"app":"sonora","product":"Heard Often","demo":false}`. To check the app independently of the proxy, run `curl -fsS -H 'Host: feedback.corp.example' http://127.0.0.1:47839/api/health`. A 403 usually indicates a host mismatch. The image health check uses the same header.

4. Only in a private operator terminal, run `docker compose exec app cat /var/lib/sonora/team/setup-token.txt`. Use that value once in the setup form over HTTPS, create the first admin and follow the [access guide](auth.md). Test a second account and a read-only role. Keep at least two trusted administrators with independent credentials. Configure [feedback sources](connectors.md) with the minimum required permissions and verify the first sync in the app.

The container runs as the image's `node` user with a read-only root filesystem. The [named volume](https://docs.docker.com/engine/storage/volumes/) mounted at `/var/lib/sonora` persists across restarts and image updates. Keep the Compose project name stable. Changing it selects a different volume. An unexpected setup screen after an update is a reason to stop and check the volume before creating any users.

The image includes local rule-based classification. The optional semantic model, its dependencies and its model files are outside the build context. Keep `HEARDOFTEN_SEMANTIC` unset in this image.

### Allowing customer submissions

A private proxy limits who can reach even a published portal. To accept external visitors on the same origin, separate customer routes from staff routes in your proxy policy. The public app needs GET access to the built HTML, JavaScript, CSS, icons and fonts, including `/heardoften-widget.js` if you use the launcher. Fragments such as `#/portal/...` are interpreted by the browser. Allow only the intended JSON POST endpoints under `/api/portal/public/` and/or the survey endpoints `/api/survey/read` and `/api/survey/respond` to customers. Keep staff paths, invitation handling and management APIs behind your staff access policy. The authenticated ingestion endpoint `/api/v1/feedback` should be reachable by trusted senders only.

Test anonymous submission and workspace denial from outside the staff network. Apply per-client rate limits at the edge, retain the original Host, restrict body sizes and keep request bodies, credentials and private links out of logs. Configure your own consent and retention process before collecting personal information. Review [portal permissions](portal.md) and [survey settings](surveys.md) before publishing. The launcher loads a script from your deployment and opens a new tab.

The default container excludes the separate T3 Mini harness. Use the native setup if using a locally provisioned [semantic model](semantic.md) or [Mini integration](analyst.md). The stock Compose file passes only `PUBLIC_ORIGIN` into the service. Configure extra environment or secret mounts explicitly for an approved model.

## Native Node.js alternative

Run as a dedicated unprivileged service account with write access to a private data directory. Use the same private proxy and enforce the same network policy. For a loopback-only evaluation, omit `PUBLIC_ORIGIN` and browse to [the team app](http://127.0.0.1:47839) on the server itself.

```sh
npm ci
npm run check
export DATA_DIR=/srv/heardoften/private
export PUBLIC_ORIGIN=https://feedback.corp.example
HOST=127.0.0.1 PORT=47839 node server/main.js
```

Use a service manager to retain those environment variables, restart the process on failure and send SIGTERM on stop. For interactive use, Ctrl+C stops the server. `npm run demo` is a separate local sandbox with sample admin access. Keep customer data and real credentials out of it.

## Secrets and access

| Item | Operator action |
| --- | --- |
| `DATA_DIR/team/sonora.sqlite` | Protect the database and WAL sidecars with host permissions and encrypted storage. Feedback and account data are readable by someone with access to the files. |
| `DATA_DIR/team/encryption.key` | Keep an independent copy in a restricted, recoverable secret store. The app uses this 64-hex-character key for encrypted pull credentials. Losing it prevents recovery of those connections. |
| `HEARDOFTEN_KEY` | A secret manager may supply this instead of the key file. It takes precedence. Retain the exact key version used for each backup. Replacing the value alone cannot re-encrypt existing credentials. There is no automatic master-key rotation. |
| `DATA_DIR/team/setup-token.txt` | Bootstrap only. A secret manager may supply `SETUP_TOKEN` instead. After setup, this token cannot log in or reset passwords. |

The default container generates its own files inside the private volume. Export the key once to a protected secret-store location, for example with `docker compose cp app:/var/lib/sonora/team/encryption.key /secure-key-store/heardoften-v1.key` using a **new** path on a restricted mount. Restrict that copy to the recovery operator. Keep it separate from the database backups. Avoid embedding secrets in Dockerfiles, Compose configuration, command-line arguments or source control.

Disable departing members, review admin roles and revoke outstanding invitations. Rotate intake keys in Sources and update every sender. Each rotation invalidates the old key immediately. For pull connectors, replace credentials for the same connection, test a sync and revoke the retired token upstream. Restrict outbound connectivity to the services you actually use. Apply per-client throttling at the proxy since the app sees the proxy IP.

## Check, restart, update and stop

Run `docker compose ps`, review `docker compose logs --tail 100 app`, verify HTTPS health and check provider sync receipts. The health check measures HTTP availability. Monitor failed imports, database growth, backup freshness and available disk space separately.

| Operation | Command |
| --- | --- |
| Restart with the current configuration | `docker compose restart app` |
| Apply an origin or port change | `docker compose up -d --no-build --force-recreate app` |
| Stop while retaining data | `docker compose stop app` |
| Start the stopped container | `docker compose start app` |

Before upgrading, make and verify an off-host snapshot, preserve its key and retain the currently working release. From the updated source tree, run `docker compose build --pull app` followed by `docker compose up -d --no-build app`. Recheck health, sign-in, feedback totals and sync history. Keep the data volume intact. If the database format changed, recover the matching pre-update snapshot into a fresh volume with the previous release.

## Make and verify a backup

The backup command uses the [SQLite online backup API](https://www.sqlite.org/backup.html) while the service is running. A successful command checks database integrity and foreign keys, writes one standalone file and emits a JSON receipt containing counts, byte size and SHA-256. Never copy just the live main database file while WAL is active. Use local storage with hard-link support, such as ext4 or NTFS, for publishing snapshots.

For a native install using the same `DATA_DIR` as the running service, run `npm run backup` for a dated file under `DATA_DIR/backups`, or `npm run backup -- --out /private/staging/release-1.sqlite` to choose an unused filename. The team server defaults to the app's `data` directory. If a busy writer keeps restarting the online backup, retry in a quieter window.

On Windows, this PowerShell example verifies a native team backup against its receipt. Protect the directory with a restricted NTFS access control list.

```powershell
$receipt = node scripts/backup.js | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Backup failed' }
node scripts/backup.js --verify $receipt.path --sha256 $receipt.sha256
if ($LASTEXITCODE -ne 0) { throw 'Snapshot verification failed' }
```

For Compose, run the following in a private shell with sufficient free space. These examples assume a protected destination under the operator's home directory.

```sh
set -eu
umask 077
SAVE="$(mktemp -d "$HOME/heardoften-snapshot.XXXXXXXX")"
FILE="/var/lib/sonora/backups/$(basename "$SAVE").sqlite"
docker compose exec -T app node scripts/backup.js --out "$FILE" > "$SAVE/receipt.json"
docker compose cp "app:$FILE" "$SAVE/snapshot.sqlite"
cat "$SAVE/receipt.json"
sha256sum "$SAVE/snapshot.sqlite"
```

Compare the checksum with the receipt. Transfer the snapshot to encrypted off-host storage and keep a trusted copy of the receipt separately. The snapshot includes account hashes, feedback and encrypted provider settings. It excludes the encryption key, environment, model files and setup token. A copy on the same volume offers no protection against host loss. Schedule backups according to your acceptable loss window, monitor exit codes, manage staging copies and retention, and regularly test recovery. The CLI supplies no automatic schedule or pruning.

## Restore into a fresh destination

Restore only trusted snapshots. Recover the matching release and original key. With encrypted connections, the restore checks that the key authenticates every stored credential before publishing a new database. It refuses to replace any existing database or WAL sidecar. The source snapshot stays unchanged.

For native Node.js, set `SNAPSHOT`, `KEYFILE` and `EXPECTED` to the recovered file paths and the trusted 64-character checksum. Use a new private directory.

```sh
set -eu
umask 077
RESTORED="$(mktemp -d "$HOME/heardoften-recovery.XXXXXXXX")"
install -d -m 700 "$RESTORED/team"
install -m 600 "$KEYFILE" "$RESTORED/team/encryption.key"
node scripts/backup.js --verify "$SNAPSHOT" --sha256 "$EXPECTED"
node scripts/backup.js --restore "$SNAPSHOT" --sha256 "$EXPECTED" --to "$RESTORED"
```

For Compose, use a **new** project name, an unused host port and an operator-only HTTPS origin. The one-off containers below stream input through standard input and use the new project's named volume. No old volume is mounted.

```sh
set -eu
export PUBLIC_ORIGIN=https://recovery.corp.example
export HEARDOFTEN_PORT=47840
export RECOVERY="heardoften-recovery-$(date -u +%Y%m%d%H%M%S)"
docker compose -p "$RECOVERY" build app
docker compose -p "$RECOVERY" run --rm --no-deps -T app \
  sh -ec 'umask 077; set -C; cat > /var/lib/sonora/team/encryption.key' < "$KEYFILE"
docker compose -p "$RECOVERY" run --rm --no-deps -T app \
  sh -ec 'umask 077; set -C; cat > /var/lib/sonora/backups/recovery.sqlite
    exec node scripts/backup.js --restore /var/lib/sonora/backups/recovery.sqlite \
      --sha256 "$1" --to /var/lib/sonora' sh "$EXPECTED" < "$SNAPSHOT"
docker compose -p "$RECOVERY" up -d --no-build
docker compose -p "$RECOVERY" ps
```

For native recovery, point `DATA_DIR` at `$RESTORED` and start the matching release on an isolated operator-only origin. Ensure any environment override for `HEARDOFTEN_KEY` matches the retained file.

**Before reconnecting users**, compare counts, open representative evidence and check its theme history. The recovery copy expires sessions, closes outstanding invites and reset links, and pauses sources, ticket destinations, surveys and the customer portal. Review public content, any outstanding deliveries, receipt access and old campaign links before resuming each channel. Follow the [account recovery procedure](auth.md) for operator-assisted password changes. Passwords, roles, API-key hashes and source cursors reflect the backup date. Review suspended accounts and intervening password changes. Rotate old intake keys before resuming sources. Reconcile activity since the snapshot and have senders replay missing records with their original external IDs. Confirm a successful test import and stop the original instance before switching the proxy. A rollback cannot reconstruct changes made after the snapshot.

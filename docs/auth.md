# Team access

Each Heard Often database contains one shared workspace. Every member can read its feedback, including customer identities and any sensitive details in the text. Use separate deployments and separate databases for teams that must keep their evidence private.

## Start a team

1. Follow the [server setup guide](../README.md) for team mode. Run `npm run build` and `npm start` from the app directory. Local team setup defaults to [127.0.0.1 on port 47839](http://127.0.0.1:47839). To share with a team, serve the app and API together behind HTTPS, preserve the external `Host` header and set `PUBLIC_ORIGIN` to the exact HTTPS origin with no trailing slash. Keep the database, backups and secrets outside the web root.
2. Read the one-time setup token from the private file shown in the server console. Its default location is `data/team/setup-token.txt`, or `<DATA_DIR>/team/setup-token.txt` on configured storage. Alternatively, supply `SETUP_TOKEN` through your secret manager. Use a random value with at least 16 characters. For example, generate one on a trusted machine with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
3. Open the app and enter the token, workspace name, your name, email and a unique password. The first account becomes an administrator. The setup endpoint closes once the workspace exists. Keep the team database on persistent storage. A fresh database requires new setup.
4. Invite each teammate at their own email address. Copy the generated link and send it to the intended person over a private channel. Heard Often sends no email. Anyone with an unused link can claim that identity and its role. Verify the recipient before sharing an administrator link.
5. Keep a second trusted administrator and store credentials in a password manager. This version supports password changes while signed in with the current password. It has no self-service password recovery, MFA or SSO. The setup token cannot reset accounts.

### Operator-assisted recovery

Verify the account owner using an independent trusted channel. From the Heard Often directory under the service account, use the same `DATA_DIR` and `PUBLIC_ORIGIN` as the running service, plus `PORT` for loopback. Then run the command below with that member's verified email.

```sh
npm run recover -- member@example.org
```

For Compose run `docker compose exec app node scripts/recover.js member@example.org`. The operator sees the name of a private `team/reset-<uuid>.txt` file. Only that file contains the raw URL. Read it in a private terminal and share it directly with the verified member. Protect reset files with account-level filesystem permissions. Treat the URL as a password. It expires in 30 minutes and replaces an earlier reset for this account. Issuing a link does not change the current password or sign the person out.

To cancel an unused link, run `npm run recover -- member@example.org --revoke`. A successful reset expires existing sessions and outstanding recovery links for the account. The member must sign in with the new password. Disabled users cannot reset access. No email provider is needed. See the [OWASP recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) for operational considerations.

### Permissions

| Role | Workspace access |
| --- | --- |
| Viewer | Reads shared feedback, themes and team membership. |
| Editor | Also edits feedback, themes and companies, publishes customer-facing ideas, manages surveys and replies privately. Can send tickets only to explicitly delegated destinations. |
| Admin | Also connects sources and destinations, configures routing and portal availability, can approve optional external model requests, manages invites, changes other members’ roles and controls team access. |

Invites expire after 72 hours. Creating a new link for the same email invalidates its previous link. The link includes a URL fragment, which the client submits in a POST body. Keep tokens out of logs and analytics. Only the initial invite response includes the raw token.

Changing a role or disabling access signs the person out of every session and invalidates outstanding invites they issued. Re-enabling access lets them sign in again with their existing password. Their original contributions and assignments remain available. An administrator cannot change their own access or role.

## How sign-in works

- Passwords accept 12–256 characters. Each password uses a random 16-byte salt and [scrypt with N=32768, r=8, p=3](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt). Use long, unique passphrases.
- Server-side sessions have a seven-day maximum lifetime and an idle timeout of approximately one day. Changing a password replaces the active session and signs out all other sessions. Only SHA-256 digests of the random session and invite tokens are stored.
- The server sets a host-only `HttpOnly`, `SameSite=Strict` cookie with `Path=/`. With secure cookies enabled, it also sets `Secure` and uses the `__Host-` prefix. Use HTTPS and secure cookies for team access. Keep origin and host validation enabled on the host server. [OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#cookies) covers those cookie attributes.
- A failed sign-in returns the same message for an unknown account, suspended account or incorrect password. Eight attempts per normalized email in ten minutes trigger throttling until the window ends. Successful login clears the account counter. A maximum of four concurrent password jobs bounds resource use. Counters are in memory and reset at restart. The server allows 40 password-related requests per minute from one direct peer IP, so clients behind a shared reverse proxy share this limit. Apply per-client rate limits at the proxy too.
- Treat the SQLite file and backups as sensitive customer data. Protect storage and restrict filesystem permissions. Enforce any required organizational identity and network controls before allowing access.

## Local demonstration

Demo mode is intentionally open to anyone who can access it. It signs the first visit into a fictional administrator account and lets visitors switch between sample accounts. Use loopback only and fictional data. A database mode marker prevents starting team mode with a demo database or starting demo mode with a team database.

## Verify access controls

From the app directory, run `node --test test/auth.test.js`. The suite uses temporary in-memory databases and loopback HTTP servers. It covers setup races, replayed invite links, expiry, role checks, suspension, password changes, signed-out state, cookie attributes, rate limits and demo separation.

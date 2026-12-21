# FloodLink authentication — review / local testing

**Do not merge or deploy this branch until the checklist below is complete.** Existing production services are not changed by this work. Use fictitious reports and a separate local database. FloodLink is a prototype, not an official emergency-dispatch service.

## What changed

| Operation | Guest | Citizen | Authorized responder |
|---|---|---|---|
| Register citizen / sign in | Yes | Yes | Apply, then sign in after approval |
| POST /api/emergencies | Yes | Yes (linked to account) | Use guest SOS after signing out |
| GET /api/emergencies/mine | 401 | Own reports only (latest 100) | 403 |
| GET /api/emergencies, PATCH /:id/status | 401 | 403 | Yes |
| Shelter/hazard read and write; evacuation routing | 401 | 403 | Yes |
| Live Socket.IO incident updates | Rejected | Rejected | Yes |
| GET /api/auth/me; POST /api/auth/logout | 401 | Yes | Yes |

The landing page separates citizen registration/login from responder registration/login and provides a distinct guest SOS shortcut. Citizen registration uses POST /api/auth/citizen/register and login uses POST /api/auth/citizen/login. Responders use POST /api/auth/responder/register and POST /api/auth/responder/login. New responder applications are inactive and pending, and cannot receive a session or access protected APIs until a trusted operator approves them. Citizen registration never accepts a privileged role. Passwords are salted and hashed with Node's asynchronous scrypt (N=32768, r=8, p=3); hashing concurrency is bounded. Bearer tokens are 256-bit random opaque values, stored only as SHA-256 digests in MongoDB. Sessions expire after four hours, are revoked on logout, and are checked against the current active user and role. Tokens live only in React memory: refresh requires login again. No new runtime packages were added. Socket handshakes require a responder token and recipients are rechecked before each incident event; status changes happen through REST, not client socket messages. The responder name comes from the authenticated account, not caller input.

Emergency reporting stays public. Input is whitelisted and validated, priority is calculated on the server, and the client generates an optional random submission reference to make identical retries idempotent (server returns the original receipt; changed payload with a reused reference yields 409). Only the signed-in owner can see their reports. Previously created and guest reports remain unowned; no historical data migration or automatic ownership assignment. Successful receipt means a record was saved, not that a rescue team has been dispatched. Responders have periodic REST resync even if real-time delivery fails.

Abuse limits use atomic MongoDB counters with TTL and HMAC-hashed keys: 30 login attempts per IP/15 minutes, 10 per normalized email/15 minutes, 10 registrations/IP/hour, 30 SOS per IP/10 minutes plus 20 per guest IP or citizen account/10 minutes, and 60 route requests per responder/minute. JSON bodies are limited to 16 KB; 429 responses include Retry-After. Limits are initial review defaults, not validated for real disaster traffic. Fixed windows permit bursts at boundaries; shared networks and IPv6 address rotation require further tuning and upstream controls.

## Run locally (macOS)

From your existing clone (first save any local work):

```sh
git fetch origin
git switch --track origin/auth/citizen-responder-review
cd server
npm ci
cp .env.example .env
openssl rand -hex 32
```

If you already have a local .env, do not overwrite it: copy the required fields manually instead. Paste the random output into RATE_LIMIT_SECRET, keep MONGO_URI pointed at the **separate local review database** floodlink_auth_review, and start your existing local MongoDB service. Do not use Atlas production credentials for tests. Start server with `npm start`.

In another terminal:

```sh
cd ~/floodlink/client
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:5173. The API defaults to localhost:5050 so local review does not send test incidents to your deployed backend.

### Admin dashboard (trusted administrator)

Create the first administrator from server/ using a separate email address; it must not already belong to a citizen or responder. Use a fresh passphrase, never put it in a command or commit it:

```sh
read -s "ADMIN_PASSWORD?Choose an administrator passphrase (15+ characters): "
printf '%s' "$ADMIN_PASSWORD" | node scripts/admin.js create admin@example.test "FloodLink Administrator"
unset ADMIN_PASSWORD
```

Open the landing page and use Administrator sign in. The admin may list pending/approved/inactive responders, approve or reject pending applications, and disable approved accounts. Rejection and disabling require a reason; approval requires a confirmation of independent identity and authority checks. The server stores review information, including the administrator ID and timestamp, and revokes sessions on disabling. This is not a full append-only audit log. Admins cannot access citizen emergency data or responder sockets, and there is no public admin registration. Disable an administrator from the trusted shell with `node scripts/admin.js disable admin@example.test`. No existing citizen/responder account is silently elevated.

### Review responder applications (trusted operator shell)

Register via the responder portal with fictitious details. Do not use real identity documents in this prototype. On the server, list pending applications and confirm the person's identity and authority outside the app before approving:

```sh
npm run responder -- pending
npm run responder -- approve applicant@example.test
```

The CLI only approves inactive pending responder accounts; it cannot promote citizens or revive disabled accounts. The applicant may now sign in. Pending registration never returns a bearer token. Existing active responder accounts remain valid.

### Create authorized responder manually (trusted operator shell)

From server/, while .env points at your local review DB, use the macOS zsh terminal:

```sh
read -s "RESPONDER_PASSWORD?Choose a responder passphrase (15+ characters): "
printf '\n'
printf '%s' "$RESPONDER_PASSWORD" | npm run responder -- create responder@example.test "Test Responder"
unset RESPONDER_PASSWORD
```

Use that email and passphrase on the responder login screen. There is no default credential; public responder registrations must be approved before access. The operator is responsible for confirming identity/authority before provisioning. Existing citizen emails cannot be upgraded by the script. To disable an account and revoke its sessions:

```sh
npm run responder -- disable responder@example.test
```

### Automated checks

Install both client and server dependencies first (socket.io-client is sourced from the client for the integration test). The full test uses an explicit TEST_MONGO_URI rather than the server's MONGO_URI, creates a unique disposable database and drops only that test database on completion.

```sh
cd ~/floodlink/server
TEST_MONGO_URI=mongodb://127.0.0.1:27017 npm test
cd ../client
npm run lint
npm run build
```

Without TEST_MONGO_URI, npm test runs the password/input unit test but skips the integration suite. The suite checks admin-only APIs, trusted admin provisioning, responder review transitions and revocation, separate registration, pending responder denial, operator approval and disable, role escalation, scoped history, unauthenticated/citizen REST denial, socket rejection, guest reporting, retry deduplication, responder reception and status update, identity spoof prevention, authorized shelter/hazard operations, logout/expiry/deactivation, oversized requests and rate limiting. It uses live MongoDB and Socket.IO; external OSRM routing is not invoked.

### Browser acceptance checklist

- [ ] Landing page displays distinct citizen and responder registration/sign-in choices and a guest SOS shortcut.
- [ ] Administrator can approve, reject and disable responders; citizens/responders cannot access admin APIs.
- [ ] New responder applications cannot sign in until the trusted operator approves them.
- [ ] Guest can file a fictitious SOS without signing in; receipt never promises dispatch.
- [ ] Citizen can register, log in, submit a report, view My reports, and sign out. A second citizen cannot see the first account's reports.
- [ ] Responder view requires login; citizen credentials are rejected on that form.
- [ ] Authorized responder sees the incoming SOS on the existing dashboard, can assign/rescue/resolve and file hazards; identity matches the signed-in account.
- [ ] Existing map, shelters, hazard overlays, route button, mobile layouts and manual coordinates still work (seed local demo shelters with an authenticated responder token, not guest access).
- [ ] Logout removes responder dashboard and live connection. Reload requires login.
- [ ] Verify invalid inputs and retry/rate-limit messages on a phone-sized viewport.

## Production gate — not yet approved for launch

- Use a separate staging Atlas database and paired staging frontend/backend, then review and test before deploying both services together. Set Render MONGO_URI, RATE_LIMIT_SECRET (unique random secret), CLIENT_ORIGINS (exact frontend HTTPS origin), and Vercel VITE_API_URL (exact backend HTTPS origin). Configure TRUST_PROXY_HOPS only after verifying the hosting proxy chain; never blindly trust forwarded headers or arbitrary upstream client IPs. The default is zero for local use.
- Existing production remains unauthenticated until the reviewed changes are deployed. Restrict the current demo from real emergency traffic, and avoid storing real personal details in it.
- Before a real-world launch add verified citizen email/account recovery, verified responder contact details, responder MFA, formal responder identity verification and access review, credential reset flow, audit trails and incident-change accountability, privacy/data retention policy, monitoring, distributed abuse controls and capacity/load testing. Review rate limits for crowded shelters/shared Wi-Fi and consider an accessible fallback, never assume a web app replaces official emergency services.
- Existing OSRM/Leaflet and hazard scoring logic are preserved; route output is not a verified safe evacuation route. Verify routing dependencies and usability separately.
- Review dependency advisories, deployment TLS, database indexes/backup, and test browser/device behavior on staging. Multi-instance Socket.IO requires a production adapter; this implementation assumes one backend instance.
- References: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html ; https://socket.io/docs/v4/middlewares/ ; https://socket.io/docs/v4/handling-cors/

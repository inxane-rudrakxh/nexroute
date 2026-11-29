# NexRoute

NexRoute combines AI-generated project roadmaps with tool-aware planning. The desktop app uses a NexRoute account service, stores account-scoped roadmaps and preferences in PostgreSQL, and lets users describe how they prefer to use Kiro, Codex, Antigravity, and Cursor.

## Current integration limits

- NexRoute AI calls are made by the backend using a service-operator key. The desktop app has no provider API-key settings.
- The four My Tools entries are currently **user-declared preference profiles**, not account connections. They do not read vendor logins, subscriptions, quotas, usage, or activity. Recommendations identify the user's stated role preferences only.
- Direct account integrations will be added only where a vendor provides an authorized, documented API. NexRoute does not scrape signed-in pages or reuse desktop/browser session credentials.
- The master and per-task prompts are generated from the saved roadmap and tool preferences. They are copied for use elsewhere; NexRoute does not execute work in those tools.
- Local development permits unverified sign-up. The production backend refuses registration until an email-verification flow is configured.

## Local development

Requirements: Node.js 22, npm, and Docker Compose.

```sh
npm ci
cp .env.example .env
npm run db:up
npm run dev
```

The dev launcher starts PostgreSQL-backed NexRoute API, Vite, and Electron. The database is bound to `127.0.0.1:54329` and its data persists in the `nexroute-postgres` Docker volume. Stop the database container with `npm run db:down`; this retains the volume.

To enable roadmap generation locally, set `NEXROUTE_AI_PROVIDER` and the matching `GEMINI_API_KEY` or `MISTRAL_API_KEY` in the backend operator's `.env`. These are service credentials, never end-user settings. If no backend provider is configured, account and tool-profile features still work, while generation returns an explicit service-not-configured error. Never commit `.env`.

The API listens on `127.0.0.1:4174` by default. A remote deployment must use PostgreSQL, HTTPS terminated by a trusted reverse proxy, a shared production rate limiter, managed database credentials, backups, email verification, and a configured `NEXROUTE_API_URL` in the desktop build/runtime environment. No hosted NexRoute service is configured by this repository yet.

## Accounts and data

- Passwords are stored as salted scrypt hashes. Session bearer tokens are stored as SHA-256 hashes in PostgreSQL and encrypted in Electron's operating-system credential store on the client.
- Sign-up requires a 12-character password. The development API uses process-local IP rate limiting; production needs a shared rate limiter before public deployment.
- Roadmaps, tool profiles, and planning preferences are separated by authenticated user ID. Account deletion re-authenticates with the user's password and cascades through their stored records.
- Project briefs are sent to the NexRoute backend only when the user requests generation, then forwarded to the configured AI provider. Do not submit secrets or confidential briefs.
- Appearance preferences stay on the device. AI planning depth and priority are stored with the NexRoute account.
- The API accepts bearer tokens only; it does not enable browser CORS or cookie-based authentication. The Electron main process owns the session token and the renderer can call only the narrow preload methods.

## Build and verification

```sh
npm test
npm run build
npm run site:build
npm audit
```

PostgreSQL integration tests run when `NEXROUTE_TEST_DATABASE_URL` is set. CI starts a dedicated PostgreSQL service for those tests.

The public landing page remains a separate static site:

```sh
npm run site:dev
npm run site:build
```

Cross-platform desktop packaging remains configured for Linux AppImage, Windows NSIS, and macOS DMG builds. Do not publish a new installer until the production NexRoute API URL and verified account-registration flow are configured.

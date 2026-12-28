# Signalboard

Signalboard is an MIT-licensed opportunity feed for developers and students, with a Next.js web app, an Expo app for Android and iOS, and a shared FastAPI and PostgreSQL backend.

## Run locally

Use Node.js 22.13 or later, Python 3.11 or later, and PostgreSQL. The Compose file starts a local PostgreSQL 18 instance. These commands assume a terminal at the repository root.

```sh
cp .env.example .env
python -m venv .venv
source .venv/bin/activate
python -m pip install -r apps/api/requirements.txt
npm ci
docker compose up -d --wait postgres
npm run dev
```

On Windows, the equivalent first-time setup in PowerShell is:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r apps/api/requirements.txt
npm.cmd ci
docker compose up -d --wait postgres
npm.cmd run dev
```

For an existing PostgreSQL server, set `DATABASE_URL` in `.env` and skip the Compose command.

Open [the web app](http://localhost:3000) or the [API explorer](http://127.0.0.1:18080/docs). The development command starts both servers. FastAPI applies pending migrations and loads the curated catalog on startup. Run `python -m apps.api.db` to apply migrations separately. An explicit `DATABASE_URL=sqlite:///signalboard.db` supports a lightweight local preview.

## Account configuration

Register a web OAuth client with each provider. Set the corresponding `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, and `GITHUB_CLIENT_SECRET` in the root `.env` and restart the API.

| Provider | Registered local callback |
| --- | --- |
| Google | `http://localhost:3000/api/auth/google/callback` |
| GitHub | `http://localhost:3000/api/auth/github/callback` |

Use `localhost` consistently in the browser. The web server forwards `/api` to FastAPI. `PUBLIC_API_ORIGIN` is the externally reachable origin hosting those callbacks. `WEB_ORIGIN` is the permitted browser origin and post-login destination. Provider setup guides cover client registration and callback settings. [Google OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server) · [GitHub OAuth guide](https://docs.github.com/en/apps/oauth-apps/using-oauth-apps/authorizing-oauth-apps).

Web and mobile share accounts keyed by provider and immutable provider subject. Use the same provider identity on each device. Signing in through Google and GitHub creates separate accounts. Both flows use state, browser binding, PKCE, and server-side token exchange. Web sessions use HttpOnly cookies. The mobile callback carries a single-use, 90-second handoff code bound to the originating app’s verifier. Expo SecureStore holds the resulting revocable session. Sessions expire after 30 days. Signing out revokes the current device’s session.

## Android and iOS

```sh
npm run mobile
```

The Android emulator defaults to `http://10.0.2.2:18080/api`. The iOS simulator defaults to `http://localhost:18080/api`. For a physical device, set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env.local` to a device-reachable HTTPS origin ending in `/api`. Start Metro again after changing it. Use the same reachable origin for the initial sign-in request and registered callback so the system browser can return its flow cookie. A local Android emulator can use `adb reverse tcp:3000 tcp:3000` and `EXPO_PUBLIC_API_URL=http://localhost:3000/api` for local OAuth.

Expo Go can preview the public screens. For the registered `signalboard://auth` callback, use a native build with the app’s custom scheme. From `apps/mobile`, run `npx expo run:android` or, on macOS with Xcode, `npx expo run:ios`. The native projects are generated from `app.json`. Pull to refresh or foreground the app to pick up account changes from another device.

## Feed and community

- Browse internships, certifications, hackathons, research, technology events, and open-source programs. Search titles, organizations, descriptions, and tags. Filter by category or remote availability.
- **For you** prioritizes followed organizations, then categories represented in bookmarks, then recency. **Following** limits the stream to followed organizations. **Latest** orders by publication timestamp.
- Saved items and follows persist per account. Approved submissions notify the submitter and followers of the organization. Rejections notify the submitter. The notification inbox supports marking updates as read.
- University and tech club directories link to community invitations. The contribution hub links to repositories, previews open beginner-friendly issues through the GitHub API, and links to the full issue tracker. Successful issue previews are cached for ten minutes.
- The initial feed points to program and careers pages. Organizers maintain application dates and eligibility. Community entries stay pending until a moderator reviews the official link.

## Moderation

A moderator signs in through the regular provider flow. Identify the intended account’s stable subject in the database, then set `ADMIN_IDENTITIES` to a comma-separated allowlist such as `github:12345678` and restart FastAPI.

```sql
SELECT id, provider, subject, name FROM accounts ORDER BY name;
```

Open [the moderation dashboard](http://localhost:3000/admin). Confirm the application link belongs to the organizer and review the title, organization, description, and category. Approval publishes the item and generates notifications in one transaction. Each decision records the moderator and review time.

## Repository

| Path | Responsibility |
| --- | --- |
| `apps/web` | Responsive feed, directories, sign-in, submissions, moderation |
| `apps/mobile` | Expo native client, account handoff, secure session storage |
| `apps/api` | FastAPI, OAuth, SQL migrations, account and feed persistence |
| `packages/catalog` | Shared TypeScript models, categories, and seed catalog |
| `packages/shared` | Typed API client shared by web and mobile |
| `tests` | API integration tests and Chromium browser workflows |

## Verification

```sh
python -m pytest tests -q
npm run typecheck
npm run build
npm run export:mobile
npm run test:web
```

Run the browser suite with the web app and API already running and Chrome installed. `TEST_WEB_URL` changes the site under test. `CHROME_PATH` selects a Chromium executable. Member and moderation browser tests use a temporary isolated API and database.

By default, backend tests run against in-memory SQLite. Set `TEST_DATABASE_URL` to a PostgreSQL connection URL to test PostgreSQL migrations and transaction behavior. The suite creates a unique schema per test. The database user needs schema creation privileges. Both OAuth providers use simulated upstream responses in automated tests. Live provider consent and native callback return are separate device acceptance checks.

### Phase 01 acceptance on Windows and Android

Use `npm.cmd run export:android` to build the Android JavaScript bundle. To exercise the Android callback, start an Android Studio emulator, run `adb reverse tcp:3000 tcp:3000`, set `EXPO_PUBLIC_API_URL=http://localhost:3000/api` in `apps/mobile/.env.local`, and run `npm.cmd run android -w @signalboard/mobile`. Keep the web app and API running.

With the signed-out Android feed open on the emulator, run `.\.venv\Scripts\python.exe -m tests.android_smoke` from the repository root to check filters, the bookmark sign-in prompt, companies, invitations, and repositories. Set `ANDROID_SERIAL` when several devices are attached.

For an isolated callback test without provider credentials, run `python -m tests.native_fixture`, forward port 18100 with `adb reverse tcp:18100 tcp:18100`, and start Metro with `EXPO_PUBLIC_API_URL=http://localhost:18100/api`. In the native app, choose a provider and tap **Continue as test member** in the browser. The fixture uses a temporary database. The app should return signed in as **Device Test** and retain the session after a restart.

While signed in to the fixture, run `python -m tests.android_sync google` or `python -m tests.android_sync github` for the provider you selected. This verifies that the Android app remembers the session after a cold start, receives a bookmark from a web-cookie session, synchronizes its removal, and can sign out independently.

1. Sign in to the web app with a test account. Follow an organization and bookmark an opportunity.
2. Sign in with the same provider on Android. Check that the browser returns to Signalboard, the account name appears, and both preferences are present. Restart the app and check the session again.
3. Remove the bookmark on Android. Refocus the Windows browser and verify the change. Sign out on Android and verify the web session still works. Repeat sign-in with the other provider.
4. Submit an opportunity, approve it from a moderator account at `/admin`, and refresh the submitter’s feed and notification inbox. Reject a second submission and confirm that only the submitter receives the decision.

iOS device acceptance is deferred for this milestone.

## Deployment

Build the web app with `API_INTERNAL_URL` set to the API service address, then use `npm run start -w @signalboard/web`. Run the backend with `python -m uvicorn apps.api.main:app --host 0.0.0.0 --port 18080 --no-access-log` behind an HTTPS reverse proxy. Set `APP_ENV=production`, a PostgreSQL connection URL with deployment-specific credentials, and HTTPS origins for web and callbacks. Register those exact callback URLs with both providers. Configure the proxy to omit callback query strings from logs and rate-limit public authentication requests.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the development workflow and [LICENSE](LICENSE) for licensing.

<div align="center">

<img src="client/public/icons/oruinwan-192.png" alt="Oruinwan logo" width="80" height="80" />

# Oruinwan

**One workspace for every conversation. Channels, DMs, huddles, tasks, notes and AI in one open-source app, so your team follows one place instead of five.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![CI](https://github.com/thrishankkuntimaddi/Oruinwan/actions/workflows/ci.yml/badge.svg)](https://github.com/thrishankkuntimaddi/Oruinwan/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/thrishankkuntimaddi/Oruinwan)](https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest)
[![Node.js](https://img.shields.io/badge/Node.js-22+-green.svg)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-blue.svg)](https://react.dev/)

[Open Oruinwan](https://oruinwan.poelys.com) · [Website](https://thrishankkuntimaddi.github.io/Oruinwan/) · [Pricing](https://thrishankkuntimaddi.github.io/Oruinwan/pricing) · [Download the apps](https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest) · [Report a bug](https://github.com/thrishankkuntimaddi/Oruinwan/issues) · [Local development guide](docs/LOCAL_DEVELOPMENT.md)

<img src="mobile/play-store/feature-graphic.png" alt="Oruinwan: one workspace, every conversation" width="720" />

</div>

---

## Contents

- [What Oruinwan is](#what-oruinwan-is)
- [Features](#features)
- [Plans](#plans)
- [Download](#download)
- [Self-hosting](#self-hosting)
- [Configurable limits](#configurable-limits)
- [Development](#development)
- [Project structure](#project-structure)
- [Tests](#tests)
- [Builds and releases](#builds-and-releases)
- [Updates](#updates)
- [Environment variables](#environment-variables)
- [Security and privacy](#security-and-privacy)
- [Contributing](#contributing)
- [Documentation](#documentation)
- [Legal and contact](#legal-and-contact)
- [License](#license)

---

## What Oruinwan is

Oruinwan is a workspace for teams. Each **workspace** has public and private channels, direct messages, threads, huddles and meetings, tasks and planning, notes and a knowledge base, files, AI agents, automations and integrations. Companies can also register for a **company console** with departments, roles, permissions and audit logs.

It runs in the browser, as a desktop app for macOS, Windows and Linux, and as an app for Android phones and tablets (with split and wide layouts on larger screens). Phones that open the website get the same interface as the phone app, with notifications and call ringing, so iPhone users get the full phone experience in Safari. Every app talks to one Oruinwan server: use the hosted one at **[oruinwan.poelys.com](https://oruinwan.poelys.com)**, or run your own.

**Why one workspace.** Most teams talk in one app, meet in another, track work in a third and ask AI in a fourth, and the context is lost between them. In Oruinwan every conversation (channel, DM, group, thread, huddle, agent chat) lives in one workspace, and what comes out of it stays linked to it: a message becomes a task that points back to it, a call's recap is posted to the channel that held it, and `@ai` works inside any chat.

Oruinwan is MIT-licensed. The **Free** plan has every feature; **Pro** ($5 per member a month, billed yearly) gives growing teams more room; with **Enterprise** we set Oruinwan up for your company on your servers or ours. See [Plans](#plans) and the [business model](docs/BUSINESS_MODEL.md).

---

## Features

### Chat
- Public and private channels, direct messages and groups (up to 10 people), in one chat list with up to 3 pins and an archive
- Messages encrypted on your device with a key for each conversation (see [Security and privacy](#security-and-privacy))
- Threads you can follow, add people to and lock; reactions (several per person), mentions, polls, search and file sharing
- @mention anyone: if they aren't in the channel or group yet, Oruinwan offers to add them, and new channel members read its whole history
- Read receipts (with a privacy switch), Send later with a Drafts & sent list, and share links to messages, threads, notes, tasks and channels
- Slash commands in channels, DMs, groups and threads: `/task`, `/remind`, `/poll`, `/checklist`, `/huddle`, `/call`, `/video`, `/ai`, `/summarize`, `/later`, `/invite`, `/leave`, `/mute`, `/status`, `/away`, `/topic`, `/search`, `/help` and more
- Split view on desktop and tablet: two conversations, or a conversation and a thread, side by side

### Huddles and meetings
- Audio and video calls with screen sharing and raise hand, started from any channel or DM (a quick *Start a huddle?* check first, so nobody is rung by accident) or scheduled ahead; calls ring, and you can add people during a call
- A call layout for 1 to 25 people: paged grid, speaker view, pinning, and shared screens on the main stage
- One meeting page before, during and after every call: agenda, notes, recording, live transcript and captions
- An AI recap after the call, from its transcript

### Tasks and planning
- Tasks from a message, a note or a file (or `/task`), with owners, due dates, boards, linked tickets and a discussion for each task
- A calendar with meetings, huddles, tasks due, reminders and scheduled messages
- Timeline, workload and time reports; sprints, milestones, the roadmap and design reviews are switched off by default to keep the product focused (turn them on with `FEATURES_ENABLED=planning,designReviews`)

### Notes and knowledge
- Notes with live co-editing, pages, templates, *Remind me* and a roadmap
- Whiteboards with pages
- Every file shared with you in one list, and a knowledge base the AI can search

### AI
- The AI assistant with your choice of model: Claude, ChatGPT, Gemini, Grok, or any model you host (Ollama or any OpenAI-compatible server)
- Agents installed for a whole workspace by an admin, or connected personally with your own API key
- Mention `@ai` to summarise, draft, start or reply in threads, create tasks and notes, set reminders and message people for you
- Ask AI about any chat, a quick AI window on the phone, and meeting recaps

### Integrations and automations
- GitHub, GitLab, Bitbucket, Jira, Linear, Slack, Microsoft Teams, Zoom, Google Drive, OneDrive, Dropbox, CI/CD and incoming webhooks, connected with a personal token or a webhook URL
- Automations with triggers, conditions, schedules and actions

### Accounts and administration
- Email and password or Google sign-in, email verification, passkeys and two-factor authentication
- A home screen that lists your workspaces; each workspace has a profile (logo, cover, tagline, website, location)
- Workspace admin (members, invitations, channels, feature switches) and the company console (departments, people, roles, permissions, audit logs)
- Optional encrypted backup to your own Google Drive
- People who leave keep their name in old messages, tagged *Former member* or *Deactivated*
- Two designs, chosen in Settings → Appearance → Design: **Liquid Glass** (the default) and **Unslop**, each in light and dark
- Android home-screen widgets: Chats, Tasks, Huddles and Quick actions
- Admins never see message content or message counts, and Oruinwan keeps no per-person activity metrics

---

## Plans

Every plan has every feature. Plans differ in room, support and who runs it ([business model](docs/BUSINESS_MODEL.md)).

| | **Free** | **Pro** | **Enterprise** |
|---|---|---|---|
| Price | $0, no card | **$5 per member / month** billed yearly, $6 monthly | Custom: setup + yearly licence |
| Who it's for | Small teams getting started | Teams that run their work in one workspace | Companies that want it set up for them |
| Signed-in devices | Up to 4 per person | Up to 10 per person | Unlimited |
| Workspaces | Create 2, join 2 | Create 10, join 20 | Unlimited |
| Members per workspace | Owner + 10 | Owner + 100 | Unlimited |
| Channels | 10 besides the ones made with the workspace (#general, #random, your project) | Unlimited | Unlimited |
| Huddles | Up to 10 people, 30 minutes | Up to 25 people, 5 hours | Up to 25 people, no time cap |
| Notes | 2 per template, blank notes unlimited | Unlimited | Unlimited |
| Tasks | 300 active per workspace; 30 for yourself + 30 assigned per person | 10,000 active per workspace | Unlimited |
| AI on Oruinwan's key | 50 per person, 300 per workspace a day | 100 per person, 2,000 per workspace a day | Unlimited, or your own keys and model |
| AI with your own key | Unlimited | Unlimited | Unlimited |
| Backup | Encrypted backup to your Google Drive | ✓ | ✓ |
| Support | Docs and issue tracker | Email, within one business day | Priority, named contact |
| Setup | Self-serve | Self-serve, switched on as soon as payment goes through | Done by us: install on your servers or cloud (or hosted by us), single sign-on, your domain and email, onboarding |

**Upgrade to Pro:** the workspace owner presses *Upgrade to Pro* on the [pricing page](https://oruinwan.poelys.com/pricing) (or in Settings → Plan & usage) and pays online through Razorpay (cards, UPI, net banking); Pro switches on as soon as the payment goes through. Cancel any time; see the [Cancellation & Refund Policy](https://oruinwan.poelys.com/refunds). On a server where online checkout isn't switched on, the button opens an email instead and we switch the workspace on by hand after payment. The Google Play build shows no prices or buy button. **Enterprise:** press *Talk to us*, or write to [admin@poelys.com](mailto:admin@poelys.com?subject=Oruinwan%20Enterprise%20enquiry) with your company, team size and where it should run.

Everyone inside a Pro workspace gets Pro limits in it. Downgrading never deletes anything; only new additions over a limit are refused. Company accounts are on Enterprise terms; self-serve *Register company* is off by default (`FEATURES_ENABLED=companySignup`), and we set companies up with them. On your own server you can change or remove every limit ([Configurable limits](#configurable-limits)).

---

## Download

Every release has the same file names, so these links always fetch the newest version:

| Platform | Download |
|---|---|
| Mac (Apple Silicon) | [Oruinwan-Mac-AppleSilicon.dmg](https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest/download/Oruinwan-Mac-AppleSilicon.dmg) |
| Mac (Intel) | [Oruinwan-Mac-Intel.dmg](https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest/download/Oruinwan-Mac-Intel.dmg) |
| Windows 10 / 11 | [Oruinwan-Windows-Setup.exe](https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest/download/Oruinwan-Windows-Setup.exe) |
| Linux (any distribution) | [Oruinwan-Linux.AppImage](https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest/download/Oruinwan-Linux.AppImage) |
| Linux (Debian, Ubuntu) | [Oruinwan-Linux.deb](https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest/download/Oruinwan-Linux.deb) |
| Android phones and tablets | [Oruinwan-Android.apk](https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest/download/Oruinwan-Android.apk) |
| iPhone and iPad | Open [oruinwan.poelys.com](https://oruinwan.poelys.com) in Safari |

The release page lists SHA-256 checksums and install notes (the Mac and Windows builds aren't notarized or code-signed yet). Once installed, the apps tell you when an update is ready ([Updates](#updates)).

---

## Self-hosting

The root `Dockerfile` builds one image with the API, the AI module, the migrations, the web app and the phone interface for phone browsers (served at `/m/`). `docker-compose.yml` runs it next to PostgreSQL (with pgvector), Redis, S3-compatible storage and MongoDB.

```bash
git clone https://github.com/thrishankkuntimaddi/Oruinwan.git
cd Oruinwan
cp server/.env.example server/.env      # then fill in the secrets below
docker compose --profile mongo --profile app up -d --build
```

Oruinwan is then on **http://localhost:8080**.

1. In `server/.env`, generate fresh `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `SERVER_KEK` and `CRYPTO_KEK_V1` (each exactly 64 hex characters):
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
2. In a `.env` next to `docker-compose.yml`, set `APP_URL` (the public `https://` address; sign-in cookies need HTTPS anywhere but localhost), `POSTGRES_PASSWORD` and `S3_SECRET_KEY`. Use `APP_MONGO_URI` for a hosted MongoDB instead of the `mongo` service.
3. Configure email (`BREVO_API_KEY` or `SMTP_*`; `DEV_MAIL=console` prints codes to the log while testing).
4. Optional: `VITE_GOOGLE_CLIENT_ID` as a build argument for Google sign-in on the web, a TURN server for huddles behind strict firewalls, Web Push keys for notifications in phone browsers, and an AI provider (`AI_PROVIDER`; the default is a local model through Ollama).
5. Create the first platform admin: `docker compose exec app node scripts/createOruinwanAdmin.js`.

Without Docker: `yarn install && yarn build`, then `NODE_ENV=production node server.js` in `server/`. The server serves the API and the web app from one origin.

Production checklist:

- `NODE_ENV=production`, all secrets freshly generated and the development passwords from `docker-compose.yml` changed
- `FRONTEND_URL` matches the public web address exactly
- PostgreSQL (with pgvector), MongoDB and, for more than one process, Redis reachable from every server process
- `S3_*` set so every process shares the same uploads
- Email sender domain authenticated (SPF and DKIM)
- TLS in front (load balancer or reverse proxy) with WebSocket upgrades enabled

Production templates: `server/.env.production.template` and `client/.env.production.template`. To scale out, set `REDIS_URL` and run more instances, or split them by `PROCESS_ROLE`; see [docs/SCALING.md](docs/SCALING.md).

The desktop and phone apps connect to the server they were built for (`VITE_SERVER_URL`), so a self-hosted server needs its own app builds ([Builds and releases](#builds-and-releases)), or its users use the web app.

---

## Configurable limits

Every plan's limits live in one server-side configuration (`server/src/shared/plans/plans.js`), so a self-hosted server can change them:

| Variable | Effect |
|---|---|
| `PLAN_LIMITS_JSON` | JSON that overrides individual plan limits (workspaces, members, channels, huddle size and length, notes, tasks, AI requests); the keys are documented in `server/.env.example` |
| `DEVICE_LIMIT` | How many devices one account can be signed in on at once (default 4) |
| `PRO_DEVICE_LIMIT` | The same for Pro accounts (default 10); Enterprise accounts have no device limit |
| `ORUINWAN_UNLIMITED` | `true` turns every plan limit off |

Workspaces that were already over a limit when it was introduced keep working; they just can't grow further.

---

## Development

### Prerequisites

- Node.js 22 or newer and [Yarn 1](https://classic.yarnpkg.com)
- Docker with Compose
- Optional: [Ollama](https://ollama.com) for the built-in AI

### Run everything

```bash
git clone https://github.com/thrishankkuntimaddi/Oruinwan.git
cd Oruinwan
yarn install                         # client, server and e2e workspaces
cp server/.env.example server/.env   # generate the secrets as in Self-hosting
cp client/.env.example client/.env
docker compose up -d                 # PostgreSQL, Redis and S3 storage (add --profile mongo for a local MongoDB)
yarn build                           # build the web app once (yarn dev serves this build)
yarn dev:all                         # starts local MongoDB and Ollama if needed, then the API and web app
```

The API is on http://localhost:8080 and the web app on http://localhost:3000 (it proxies `/api` to the API). Point `server/.env` at your local services:

```bash
MONGO_URI=mongodb://127.0.0.1:27017/oruinwan
DATABASE_URL=postgres://oruinwan:oruinwan-dev@localhost:5432/oruinwan
FRONTEND_URL=http://localhost:3000
BACKEND_URL=http://localhost:8080
GOOGLE_CLIENT_ID=placeholder        # or a real client id to use Google sign-in
DEV_MAIL=console                    # verification codes and invitations in the server console
```

| Command | What it does |
|---|---|
| `yarn dev:all` | Starts local MongoDB and Ollama if needed, then `yarn dev` |
| `yarn dev` | The API and the web app |
| `yarn dev:status` | Shows which services are running |
| `yarn server` | The API alone, with nodemon |
| `yarn workspace client start` | The web app with hot reload (Vite dev server) |
| `cd mobile && npm install && npm run dev` | The phone and tablet UI in a browser |
| `cd client && npx vite --mode app`, then `cd desktop && npm start` | The desktop app against the dev server |

For the built-in AI: `ollama pull qwen2.5:3b && ollama pull nomic-embed-text`. The full guide, including troubleshooting, is [docs/LOCAL_DEVELOPMENT.md](docs/LOCAL_DEVELOPMENT.md).

---

## Project structure

```
  Web (React + Vite)    Desktop (Electron)    Android phones & tablets (Capacitor)
            \                  |                     /
             \_____ HTTPS + WebSocket to your Oruinwan server _____/
                                  |
         ┌────────────────────────▼────────────────────────┐
         │  server/   Express 5 + Socket.IO                 │
         │            also serves the built web app (dist/) │
         └──┬────────────┬────────────┬────────────┬────────┘
            │            │            │            │
      PostgreSQL     MongoDB        Redis        ai/  ──► model providers
      + pgvector                  (optional)
                  S3-compatible object storage for uploads
```

| Folder | What it is |
|---|---|
| `server/` | Express 5 + Socket.IO API: features in `server/src/features`, core modules in `server/src/modules`. Runs PostgreSQL migrations on boot and serves the web app's build. |
| `client/` | React 19 + Vite web app. The same code builds the desktop app (`vite build --mode app`) and the product website (`vite build --mode site`). |
| `desktop/` | Electron shell for macOS, Windows and Linux around the client's app build. See [desktop/README.md](desktop/README.md). |
| `mobile/` | Capacitor app for Android (and iOS): its own phone UI, with split and wide layouts on tablets. The same UI is served to phone browsers at `/m/`. See [mobile/README.md](mobile/README.md). |
| `ai/` | AI layer: agents, tools, memory and providers (Anthropic, OpenAI, Gemini, xAI and any OpenAI-compatible server). See [ai/README.md](ai/README.md). |
| `platform/` | Code shared by the web client, phone app and server: API client, socket client, event names, slash commands and animations. |
| `sdk/` | The public API SDK. |
| `e2e/` | Playwright end-to-end tests. |
| `docs/` | Architecture, scaling, integrations and API documentation. |

| Store | Used for | Required |
|---|---|---|
| **PostgreSQL 16 + pgvector** | Identity, tasks, audit logs, AI embeddings and the event outbox | Yes |
| **MongoDB 7** | Messages, channels, notes, notifications and other documents | Yes |
| **Redis 7** | Socket.IO fan-out, presence, live huddles, job locks | Only with more than one server process |
| **S3-compatible storage** | File uploads (falls back to local disk in development) | Yes in production |

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SCALING.md](docs/SCALING.md).

---

## Tests

| Package | Command | Runner |
|---|---|---|
| Server, `ai/` and SDK | `yarn workspace server test` | Jest |
| Web client | `yarn workspace client test` | Vitest |
| Server and web client together | `yarn test` | |
| Phone app | `cd mobile && npm test` | Vitest |
| Desktop app | `cd desktop && npm test` | Node test runner |
| End-to-end | `yarn test:e2e` | Playwright |
| Lint | `yarn lint`; `cd mobile && npm run lint` | ESLint |

The end-to-end suite needs PostgreSQL and MongoDB running; it starts its own API and web app against throwaway `_e2e` databases. GitHub Actions runs lint, tests, builds and the end-to-end suite on every push to `main` and every pull request (`.github/workflows/ci.yml` and `apps.yml`).

---

## Builds and releases

App builds have the server address fixed at build time through `VITE_SERVER_URL` (in `client/.env` for desktop, `mobile/.env` for the phone app); the apps never ask for a server address.

```bash
yarn build                                   # web app into dist/, served by the API server
cd client && npx vite build --mode site      # product website (GitHub Pages, .github/workflows/web.yml)

cd desktop && npm install
npm run build:mac | build:win | build:linux  # .dmg, NSIS installer, AppImage + .deb

cd mobile && npm install
npm run android:debug                        # debug APK
npm run android:release                      # release APK (needs the release signing key)
npm run android:play                         # Google Play bundle
```

Pushing a `vX.Y.Z` tag runs `.github/workflows/apps.yml`: it builds the signed Android APK and the desktop installers and publishes them in one GitHub Release with `latest.json`. Release steps and the required repository secrets are in [mobile/README.md](mobile/README.md).

---

## Updates

- The desktop and Android apps read `latest.json` from the newest GitHub release when they start and every 6 hours. When a newer version exists they show a toast and a card in Notifications (phone: on Home); **Settings → About & updates** (phone: **Settings → Updates**) shows your versions, *Check for updates* and the release notes.
- Most releases only change the app's interface. Those ship as a signed **UI bundle** that the app downloads, verifies and restarts into: one click on *Update and restart*, no reinstall. If the new interface fails to start, the app goes back to the last one that worked.
- Bundles are signed with Ed25519. CI signs them with the `ORUINWAN_UPDATE_SIGNING_KEY` secret (a PKCS#8 PEM private key, or a base64 32-byte seed); the matching public key is in `platform/update-public-key.txt` and is built into the apps. Without the secret CI publishes the bundles unsigned, and the apps refuse them and offer the full download.
- Releases that change the native app (new plugins, a new Electron version) raise the minimum in `platform/native-shells.json`; older installs are then offered the full installer instead.
- iPhone and iPad builds update through the App Store / TestFlight.
- The web app shows *A new version is available — Reload* after a new deploy.

Details and key setup: [docs/UPDATES.md](docs/UPDATES.md).

---

## Environment variables

Each `.env.example` documents every variable it uses. The key ones:

### Server (`server/.env`)

| Group | Variables | Notes |
|---|---|---|
| Required at boot | `MONGO_URI`, `DATABASE_URL`, `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `FRONTEND_URL`, `GOOGLE_CLIENT_ID`, `SERVER_KEK` | The server exits if any is missing |
| URLs | `BACKEND_URL`, `CORS_EXTRA_ORIGINS` | Public API address; extra allowed web origins |
| Encryption | `SERVER_KEK`, `CRYPTO_KEK_ACTIVE_VERSION`, `CRYPTO_KEK_V1`, `CRYPTO_KEK_V2` | `SERVER_KEK` is the server master key that protects the sealed keys and other server secrets. Each key is exactly 64 hex characters |
| Storage | `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_FORCE_PATH_STYLE` | The bucket is created on boot if missing |
| Scaling | `REDIS_URL`, `PROCESS_ROLE` | Any role other than `all` needs Redis |
| Email | `BREVO_API_KEY`, `EMAIL_FROM`, `SMTP_*`, `SMTP_FALLBACK_*`, `DEV_MAIL` | Tried in that order; `DEV_MAIL=console` for development |
| Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | |
| Push notifications | `FIREBASE_SERVICE_ACCOUNT` (Android), `APNS_*` (iOS), `WEB_PUSH_PUBLIC_KEY` / `WEB_PUSH_PRIVATE_KEY` / `WEB_PUSH_SUBJECT` (phone browsers; `npx web-push generate-vapid-keys`) | Optional |
| AI | `AI_PROVIDER`, `LOCAL_LLM_BASE_URL`, `LOCAL_LLM_MODEL`, `LOCAL_EMBED_MODEL`, `AI_SERVICE_URL`, `AI_SERVICE_TOKEN` | Default provider is `local_llm` |
| Huddles | `CLOUDFLARE_TURN_*`, or `TURN_URLS` with `TURN_SECRET` or `TURN_USERNAME`/`TURN_CREDENTIAL`; `HUDDLE_MAX_PARTICIPANTS` | Configure one TURN source |
| Plan limits | `PLAN_LIMITS_JSON`, `DEVICE_LIMIT`, `ORUINWAN_UNLIMITED` | See [Configurable limits](#configurable-limits) |
| Integrations | `INTEGRATIONS_PUBLIC_URL`, `GITHUB_API_URL` | Optional server-wide settings; credentials are entered in the app |
| Feature flags | `FEATURES_ENABLED` | Comma list of `billing`, `sso`, `integrations`, `community`, or `all` |
| Retention | `AUDIT_LOG_RETENTION_DAYS`, `HISTORY_LOG_RETENTION_DAYS`, `ACTIVITY_RETENTION_DAYS`, `SECURITY_AUDIT_RETENTION_DAYS` | `0` keeps logs forever |

### Web client (`client/.env`)

Every `VITE_` value is bundled into the browser build, so never put secrets here.

| Variable | Used by | Meaning |
|---|---|---|
| `VITE_API_URL`, `VITE_BACKEND_URL` | Web build | API and server address for local development |
| `VITE_GOOGLE_CLIENT_ID` | Web build | Google sign-in |
| `VITE_SERVER_URL` | App build (desktop) | The Oruinwan server the app talks to, fixed at build time |
| `VITE_WEB_APP_URL` | Product website | Where "Log in" and "Get started" open, in a new tab |

### Phone app (`mobile/.env`)

| Variable | Meaning |
|---|---|
| `VITE_SERVER_URL` | The Oruinwan server the app talks to, fixed at build time. Empty: `http://localhost:8080` |
| `VITE_UPDATE_MANIFEST_URL` | Where the app looks for updates; defaults to `latest.json` on the newest GitHub release |
| `VITE_FIREBASE_*` | Optional Firebase web config for Remote Config |
| `ORUINWAN_WEB_HOST` | Native build setting (not bundled): the web app's host, so invitation links open the app |

---

## Security and privacy

- **Encrypted messages.** Messages in channels and DMs are encrypted on your device with a key for each conversation (AES-256-GCM, wrapped for each member with their RSA-OAEP key), and stay encrypted in transit and at rest. The server keeps a protected copy of each conversation key so AI agents can post and people can recover their account, so this is not zero-knowledge: whoever runs the server and holds its keys could decrypt messages. Attachments are not encrypted on the device.
- **Private chats (end-to-end encrypted).** For conversations nobody else may read, a private chat between two people is encrypted for their own devices only (P-256 device keys that never leave the device, signed messages, safety numbers to compare). The server holds no key for them, so neither we nor workspace admins can read them; the trade-off is no AI, no search and no history on new devices. Off by default on self-hosted servers (`FEATURES_ENABLED=privateChats`); see [docs/PRIVATE_CHATS.md](docs/PRIVATE_CHATS.md).
- **A sealed key on the server, stated plainly.** Oruinwan's server keeps a sealed copy of your key and of each conversation key, protected by the server master key (`SERVER_KEK`). That is what lets your devices unlock automatically after you sign in, lets AI agents answer in encrypted conversations, and lets you keep access after a password reset. Anyone who controls both the server's database and `SERVER_KEK` could therefore decrypt conversations. If you want to hold that key yourself, self-host.
- **Admins.** Message content is never shown to workspace or company admins, and admins never see message counts.
- **No individual tracking.** Oruinwan has no per-person activity metrics.
- **Accounts.** Passwords are hashed; accounts can add passkeys and two-factor authentication.
- **Updates.** App UI bundles are verified against an Ed25519 key built into the apps before they are loaded.

Found a vulnerability? Please report it privately through [GitHub security advisories](https://github.com/thrishankkuntimaddi/Oruinwan/security/advisories/new) rather than in a public issue.

---

## Contributing

Issues and pull requests are welcome. The full guide, including the rules every change follows, is in [CONTRIBUTING.md](CONTRIBUTING.md); report security issues privately as described in [SECURITY.md](SECURITY.md).

1. Fork the repository and create a branch, for example `feat/recurring-tasks`.
2. Make your change, with tests, and run `yarn lint && yarn test` (plus `npm test` in `mobile/` or `desktop/` if you touched them).
3. Write commits in the [Conventional Commits](https://www.conventionalcommits.org) style, for example `feat(tasks): add recurring tasks`.
4. Open a pull request describing what changed and how you tested it.

Backend code follows the feature-module layout in `server/src/features` and `server/src/modules`; new PostgreSQL changes go in a new numbered migration. UI changes must work in both designs, Liquid Glass (`platform/theme/liquid-glass.css`, web mapping in `client/src/styles/liquid-glass-app.css`) and Unslop (`client/src/styles/unslop-app.css`, `mobile/src/styles/unslop.css`), in light and dark.

---

## Documentation

- [docs/ONBOARDING.md](docs/ONBOARDING.md): the onboarding and knowledge-transfer kit for new engineers (start here)
- [docs/BUSINESS_MODEL.md](docs/BUSINESS_MODEL.md): the angle, Free / Pro / Enterprise, prices, how Pro is sold and switched on, Enterprise setup, unit economics
- [docs/PRD.md](docs/PRD.md), [docs/HLD.md](docs/HLD.md), [docs/LLD.md](docs/LLD.md): product requirements, high-level and low-level design
- [docs/PRODUCT_MAP.md](docs/PRODUCT_MAP.md): how every feature links, what runs underneath, and the ranked gaps
- [docs/CONVERSATIONS.md](docs/CONVERSATIONS.md): the rules for channels, DMs, groups, threads and task discussions (who sees what, adding people, history)
- [docs/TEAM_WALKTHROUGH.md](docs/TEAM_WALKTHROUGH.md): a 5-person team uses everything for a week, GitHub and Jira included
- [docs/LOCAL_DEVELOPMENT.md](docs/LOCAL_DEVELOPMENT.md): running the whole stack locally
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/SCALING.md](docs/SCALING.md): how it fits together and how to scale it
- [docs/UPDATES.md](docs/UPDATES.md): in-app updates and update signing
- [docs/integrations.md](docs/integrations.md): connecting other tools
- [docs/api/](docs/api/): API reference by area
- [desktop/README.md](desktop/README.md), [mobile/README.md](mobile/README.md), [ai/README.md](ai/README.md)

---

## Legal and contact

The hosted service at [oruinwan.poelys.com](https://oruinwan.poelys.com) is offered by **Poelys**, a sole proprietorship of Thrishank Kuntimaddi, a solo developer working remotely from India. Contact and Grievance Officer: Thrishank Kuntimaddi, [admin@poelys.com](mailto:admin@poelys.com) or [poelysproducts@gmail.com](mailto:poelysproducts@gmail.com).

- [Terms of Service](https://oruinwan.poelys.com/terms), [Privacy Policy](https://oruinwan.poelys.com/privacy), [Cancellation & Refund Policy](https://oruinwan.poelys.com/refunds), [Cookies](https://oruinwan.poelys.com/cookies), [Delete your account](https://oruinwan.poelys.com/delete-account)
- The pages are in `client/src/pages/legal/`; the business name, location, email and effective date live in one file, `client/src/shared/legal.js`.

If you self-host Oruinwan, you are the operator of your server: these pages describe our hosted service, so replace them with your own.

---

## License

Released under the [MIT License](LICENSE). Copyright © 2025-2026 Poelys (Thrishank Kuntimaddi).

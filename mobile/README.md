# Oruinwan for Android, iPhone and iPad

One native app per platform, one UI for every screen size (`src/`), in a
[Capacitor](https://capacitorjs.com) shell on the system WebView (`android/`, `ios/`):

| Window | Layout (`src/app/layout.js`) |
|---|---|
| **Phones**, and any window under 768 px wide or 500 px tall (phones in landscape, iPad Slide Over) | one screen at a time, bottom tab bar |
| **Tablets in portrait**, iPad split-screen halves (768–1023 px) | list column + open item, tab bar under the list |
| **Tablets in landscape**, desktops (1024 px and up) | sidebar, list column + open item |

The list column is fluid (about a third of the window, 300–420 px), detail content is centred at a
readable width, and the layout follows rotation and multitasking resizes without losing what is open.
Hardware keyboards: ⌘/Ctrl K search, ⌘1–5 tabs, ⌘[ back, ⌘, settings, ⌘⇧N notifications, ⌘/ list.

`scripts/assemble-native.mjs` copies the build (`dist/`) into `www/`, the bundle the apps load. Until 1.4
tablets ran the web client instead; it is no longer bundled (the desktop apps still use it). Both
talk to one server fixed at build time (`VITE_SERVER_URL`; a local server until production exists).

The desktop apps (`../desktop`) run the web client (`../client` in app mode).

| | |
|---|---|
| **Screens** | Home, Chats (channels, DMs, threads), Oruinwan AI, Tasks (list and board), Notes, Search, Notifications, Knowledge, Files, Integrations, Workspace, Settings |
| **Encryption** | Same encryption scheme as the web client: RSA-2048 identity keys, AES-256-GCM messages. Keys are created on first sign-in or unlocked with the password, then kept on the phone as non-extractable keys. |
| **Updates** | Android (phones and tablets): the app checks for new releases, downloads the APK, verifies its checksum and signing key, then hands it to Android's installer. iPhone and iPad: TestFlight / the App Store. Data is kept. |
| **Feature flags** | Firebase Remote Config can switch features on or off, or roll them out to a percentage of installs, without a new build. |
| **Themes** | Light, dark and system, in two designs: Liquid Glass (default) and Unslop (Settings → Appearance → Design). |

| **Workspaces** | Create one in three steps (name, project, teammates: share a team invite link or invite by email). After sign-in, a "Welcome back" list of your workspaces. |
| **Oruinwan AI in chats** | Mention `@ai` in a channel, DM or thread; typing `@a` suggests it. The answer streams in live for everyone in the conversation. |
| **Search** | Messages are searched on the phone (they're encrypted on the device): what's been decrypted, plus the latest messages of conversations not opened yet. Kept in memory only. |
| **Push notifications** | Android through Firebase, iPhone and iPad through Apple (APNs). The server needs `FIREBASE_SERVICE_ACCOUNT` / `APNS_*` (see `server/.env.example`). Message notifications have **Reply** (opens the conversation with your text in the composer: replies are encrypted in the app) and **Mark as read**; see `docs/api/mobile-work.md` for platform limits. |
| **Offline** | The last data is saved on the device (encrypted with a device-only key) and shown when there is no connection. Messages sent offline are encrypted, queued as "Queued", and sent in order when the connection is back. |

Tablets get push notifications like phones (they run the same UI).

### Turning on push notifications

- **Android:** in Firebase console, add an Android app with package `com.oruinwan.app`, download
  `google-services.json` into `android/app/`, and build. Push is only switched on in builds that include
  that file (`vite.config.js` → `__ANDROID_PUSH__`); without it the app never asks for a token. On the
  server, set `FIREBASE_SERVICE_ACCOUNT` from the same Firebase project.
- **iPhone:** in Xcode, App target → Signing & Capabilities, check that **Push Notifications** is listed
  (the entitlement is in `ios/App/App/App.entitlements`). Create an APNs auth key (.p8) at
  developer.apple.com and set `APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID` and `APNS_BUNDLE_ID` on the
  server; `APNS_PRODUCTION=true` for TestFlight and App Store builds.

Requires Android 7 or newer with an up-to-date **Android System WebView** (Chromium 111+, updated through
the Play Store). Older WebViews get a page explaining how to update (`public/webview-update.html`).

## Develop

```bash
cd mobile
npm install
npm run dev            # browser preview at http://localhost:5174 (talks to VITE_SERVER_URL)
npm run lint
npm test               # Vitest
npm run android:debug  # debug APK: android/app/build/outputs/apk/github/debug/app-github-debug.apk
npm run assemble       # just www/ (copies dist/)
```

Requirements: Node 20+, JDK 21 and the Android SDK (platform 36) for APK builds. iOS builds need a Mac with Xcode:
`npm run build && npm run assemble && npx cap sync ios`, then open `ios/App/App.xcodeproj`.

To see the tablet layouts, resize the browser preview, or use a tablet emulator (for example the Pixel Tablet AVD) or an iPad simulator.

Signing in to a real server from the **browser preview** needs that server to allow the preview's
origin in `CORS_EXTRA_ORIGINS`. The apps need no CORS entry: their requests go through native HTTP.

To try the app against a throwaway server, run `node ../e2e/scripts/start-stack.js` (it seeds
`alice@e2e.oruinwan.test` / `E2e-Passw0rd!` into `_e2e` databases) and sign in from the emulator with
the server address `http://10.0.2.2:8095`.

## Configuration

Copy `.env.example` to `.env`. Every value is public client configuration, never a secret.

| Variable | Purpose |
|---|---|
| `VITE_DEFAULT_SERVER_URL` | Pre-fills the server address on the sign-in screen. |
| `VITE_UPDATE_MANIFEST_URL` | Where to look for a newer build. Default: `latest.json` on this repository's latest GitHub release. |
| `VITE_FIREBASE_*` | Firebase web config for Remote Config and optional anonymous analytics. Leave empty to build without Firebase. |

## Layout

```
src/app/         shell: tab bar or sidebar (layout.js), per-tab navigation stacks, theme, routes
src/ui/          shared components (Button, Row, Sheet, Dialog, Markdown, …)
src/features/    screens: home, chats, ai, tasks, notes, settings, more, auth, update
src/data/        session, query cache, live adapter (server, crypto, realtime)
src/native/      platform bridge (Capacitor on Android, window.oruinwanDesktop on desktop): system bars, back button, storage, keyboard
src/update/      update manifest checks and the installer bridge
src/config/      build config, feature flags, Firebase Remote Config
android/         the Capacitor Android project (AppUpdaterPlugin, AppWindowPlugin, CallSessionPlugin + CallService:
                 calls keep running in the background with an ongoing "In call" notification; CallRinger +
                 CallMessagingService + CallActionReceiver: incoming calls ring with Answer/Decline even when
                 the app is closed (needs Firebase, docs/FIREBASE_SETUP.md); CrashLog: "closed unexpectedly")
ios/             the Capacitor iOS project (Swift Package Manager), iPhone and iPad
scripts/         icons, assembling www/, local release build, update manifest, iOS release signing
release-notes/   one Markdown file per version, shown in the app and on the release page
```

Screens never call the server directly: they use `api()` from `src/data/session.js`, which is
the live adapter while signed in (and a stub that rejects every call while signed out).

## Releasing a new version

One version number covers every platform. Every Android release must be signed with the same
permanent key, or phones will refuse to update.

1. Bump `version` in `package.json` (for example `1.1.0` → `1.2.0`). The Android `versionName` and
   `versionCode` (`major*10000 + minor*100 + patch`) and the desktop app's version come from it.
   (Keep `../desktop/package.json` in step; CI overrides it with this one anyway.)
2. Write `release-notes/<version>.md`: a few short bullet points.
3. Commit, then tag and push:
   ```bash
   git tag v1.2.0 && git push origin main v1.2.0
   ```
4. The **Build apps** workflow (`.github/workflows/apps.yml`) lints and tests, builds the web client
   once in app mode (for the desktop apps), builds the signed APK (and checks it is signed with the release key) and the
   desktop apps for Mac (Apple Silicon and Intel), Windows and Linux, and publishes them in **one**
   GitHub Release with `latest.json`. The iOS app goes to TestFlight (see below).

   | File | For |
   |---|---|
   | `Oruinwan-Android.apk` | Android 7+, phones and tablets |
   | `Oruinwan-Mac-AppleSilicon.dmg`, `Oruinwan-Mac-Intel.dmg` | macOS |
   | `Oruinwan-Windows-Setup.exe` | Windows 10 and 11 |
   | `Oruinwan-Linux.AppImage`, `Oruinwan-Linux.deb` | Linux |

   The names never change, so `https://github.com/thrishankkuntimaddi/Oruinwan/releases/latest/download/<file>`
   always points at the newest build.
5. Installed apps see the update the next time they open (or from Settings → Updates).

Pushes to `main` run the same builds without publishing (iOS as an unsigned simulator build); each
run keeps the APK and the desktop installers as downloadable artifacts for two weeks. Tags before
1.1.0 were named `mobile-v*`.

The **Deploy web app** workflow (`.github/workflows/web.yml`) publishes the product website (the web
client's landing, docs and download pages, `vite --mode site`) to GitHub Pages. The web app itself
is served by each team's own server.

To block old versions (for example after a breaking server change), set `minVersion` in the
manifest or in Remote Config; older apps then show an "Update required" screen.

### One-time setup for CI releases

Add these **repository secrets** (Settings → Secrets and variables → Actions):

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | base64 of the release keystore (`keystore.base64.txt`) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `oruinwan` |
| `ANDROID_KEY_PASSWORD` | the same password as the keystore |
| `MOBILE_ENV` (optional) | the contents of `mobile/.env` (Firebase web config) |

Copy each value from the file rather than retyping it, for example
`xclip -sel clip < ~/.local/oruinwan-signing/keystore.base64.txt`. If the signing secrets are missing,
the release job stops with an explanation instead of publishing a debug-signed APK.

### iOS: TestFlight setup (once)

Tag builds archive the iOS app, sign it for the App Store and upload it to App Store Connect, where
it shows up in TestFlight. Until these secrets exist the job skips the upload with a warning; pushes
to `main` only check that the app compiles.

1. In [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources):
   register the App ID `com.oruinwan.app`, create an **Apple Distribution** certificate (export it from
   Keychain Access as a `.p12` with a password), and an **App Store** provisioning profile for the
   App ID with that certificate.
2. In [App Store Connect](https://appstoreconnect.apple.com): create the app (bundle ID
   `com.oruinwan.app`), and under Users and Access → Integrations, an API key with the
   **App Manager** role (download the `.p8`; note the key ID and issuer ID).
3. Add the repository secrets:

| Secret | Value |
|---|---|
| `APPLE_TEAM_ID` | your 10-character team ID |
| `IOS_DIST_CERT_P12_BASE64` | `base64 -i distribution.p12` |
| `IOS_DIST_CERT_PASSWORD` | the `.p12` password |
| `IOS_PROVISIONING_PROFILE_BASE64` | `base64 -i Oruinwan_App_Store.mobileprovision` |
| `ASC_KEY_ID`, `ASC_ISSUER_ID` | from the API key |
| `ASC_KEY_P8_BASE64` | `base64 -i AuthKey_XXXXXXXXXX.p8` |

The build number is `major*10000 + minor*100 + patch`, like Android's versionCode, so each version
uploads once. TestFlight asks about export compliance for the first build of each version.

### Building a release on your own machine

```bash
./scripts/release-local.sh
```

It reads the key from `~/.local/oruinwan-signing/` (override with `ORUINWAN_SIGNING_DIR`), builds
`release/Oruinwan-Android.apk` (plus a versioned copy) and `release/latest.json`, and stops if the APK
is not signed with the release key.

**Back up `~/.local/oruinwan-signing/`.** If the key is lost, existing installs can't be updated and
everyone has to uninstall and reinstall.

## Remote Config

Firebase project: `oruinwan-127d5`. All keys are optional; the app has defaults. Import
`remote-config.template.json` (Remote Config → ⋮ → Publish from a file) to start.

| Key | Type | Effect |
|---|---|---|
| `features` | JSON | Feature flags, e.g. `{"huddles": false, "ai": true}`. Use conditions for percentage rollouts. |
| `android_release` | String (JSON text) | Same shape as `latest.json`. Lets you announce a release (or set `minVersion`) without GitHub. |
| `default_server_url` | String | Pre-fills the server address for new installs. |
| `announcement` | String | A one-line banner on Home. Empty hides it. |

Settings → Updates in the app lists which features are on and where the values came from.

## Icons

`npm run icons` renders the launcher icons and launch logo from
`../client/public/icons/Oruinwan.png` (needs ImageMagick 7).

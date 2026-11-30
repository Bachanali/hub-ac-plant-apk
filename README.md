# Hub AC-Plant (Android APK)

A kiosk-style native Android shell for the AC-Plant SCADA dashboard, built on the
**Hub Solar** pattern. The dashboard address is compiled into the app and never shown in the UI.
It is kept out of this repository entirely (see "Local secrets" below).

## What it does

- App name: **Hub AC-Plant**. Launcher icon, splash and loading artwork come from this project's own favicon.
- Full-screen immersive shell — no address bar or browser chrome. Navigation is locked to the configured host.
- Splash, loading, error and update screens follow the Hub Solar visual template
  (in-activity splash overlay, spinner + "Connecting to server…", native branded error screens).
- Native branded error screens (no internet, DNS/server failure, timeout, SSL error, HTTP error). Network recovery retries automatically.
- **Mobile view** with pinch zoom enabled (0.2x–6x).
- Auto-login: credentials are entered once, saved only in app-private storage on the device,
  and silently re-submitted natively on later launches so the dashboard opens directly —
  the login screen is never shown to a returning user. A manual Logout clears them.
  **No credential values are stored in this repository or in the source.**
- **Exports:** Blobs produced by the dashboard are handed to Android's built-in **Save As**
  sheet (`ACTION_CREATE_DOCUMENT`) with a branded progress donut — no browser save-as UI.
- **Mandatory self-update:** the app checks the update feed on every launch and every resume.
  A newer version shows a popup with release notes, a live 0–100% progress bar and an
  **Install now** button. There is no "Later" option.

## Local secrets (important)

The dashboard address, its host/path, and the update feed URL are **not** in the source.
They live in an untracked `secrets.properties` file and are injected into `Config.java`
during the build. `secrets.properties`, `version.json`, and all `*.apk` files are gitignored.

Setup once:

```sh
cp secrets.example.properties secrets.properties
# edit secrets.properties: set APP_URL, UPDATE_URL, REPO
```

`build.sh` derives the host, origin and path from `APP_URL`, then generates
`build/gen/.../Config.java` and `version.json`. Nothing private is committed.

## Files

| Path | Purpose |
| --- | --- |
| `secrets.example.properties` | Template for the untracked, local-only secrets file |
| `secrets.properties` | **Local only, gitignored** – dashboard address + update feed |
| `AndroidManifest.xml` | Manifest (minSdk 23, targetSdk 34) |
| `src/com/hubacplant/app/MainActivity.java` | Kiosk WebView, native bridge, auto-login, native export, self-update |
| `src/com/hubacplant/app/UpdateFileProvider.java` | Private provider that shares the downloaded APK with the system installer |
| `res/` | Layouts, colours, strings, launcher/adaptive icons |
| `tools/make_icons.py` | Regenerates launcher, adaptive and splash artwork from the project favicon |
| `tools/{r8.jar,uber-apk-signer.jar}` | DEX conversion and APK signing |
| `sdk/android-34/android.jar` | Android compile classpath |
| `build.sh` | Full build pipeline (no Gradle needed) |
| `sync_github.sh` | Bump version, rebuild, commit and push (only safe files) |
| `build/` | Generated intermediates — ignored by git |

## Rebuild

```sh
./build.sh
```

Output: `HubACPlant.apk` (signed with the Android debug key, v1/v2/v3), generated locally
and gitignored. Requires `bash`, `python3` with Pillow, `javac` 17, `aapt2`, `zip` and Java.

## Publish a change

```sh
RELEASE_NOTES="what changed" ./sync_github.sh
```

This bumps the version, rebuilds locally, then commits and pushes only the safe source
files. Because `version.json` and the APK are gitignored, publishing the in-app updater
requires deliberately adding those two generated files to a release channel of your choice.

## Notes

- The phone must be able to reach the configured internal host (Tailscale/VPN).
- Credentials are stored in app-private storage on the device, not encrypted; this is a single-user kiosk app.
- No dashboard address and no credential values are stored in this repository.

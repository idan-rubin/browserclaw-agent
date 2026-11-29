# browserclaw desktop

A desktop app that runs browserclaw agents in your own Chrome. Mac first.

It is an Electron shell around the agent service in `src/Services/Browser`. The app starts that service as a child process on its own Node runtime, talks to it over the same HTTP and SSE API the web UI uses, and shows each task's steps and answer. No Docker, no MinIO and no VNC.

## Status

Early. What works today:

- Start a task with a prompt and an optional start page. The agent drives a visible Chrome window.
- Watch the steps live, stop a task, and answer the agent when it asks for something (an MFA code, for example).
- Pick a provider and model. The API key is encrypted with the OS keychain and never reaches the renderer.

Not built yet:

- **Your signed-in Chrome.** Each task still launches Chrome with a fresh profile. Attaching to the Chrome you are signed in to, or a persistent app profile, comes next.
- **Skills.** The service's skill, lesson and trajectory stores speak S3 only, so the app runs without a skill catalog and skips post-processing. Local-disk stores come next.
- **External agents.** Claude Code, Codex and Cursor connecting to the app's browser through the browserclaw skill.
- **Signing, notarization, auto-update, an app icon, Intel Macs and Windows.**

## Run from source

Requires Node 22 or later and Chrome, Brave or Edge.

```bash
cd src/Desktop
npm ci
npm run build   # builds and stages the agent service, then builds the app
npm start
```

`npm run build:service` builds `src/Services/Browser` and stages a production copy in `.stage/service`. Rerun it after changing the service. `npm run build:app` rebuilds only the app.

## Test

```bash
npm run lint && npm run format:check && npm run typecheck
npm run test:e2e
```

The end-to-end test launches the real app, saves a key through the UI, runs one task against a local page in a real Chrome window, and checks the answer the app shows. A local stub stands in for the model, so it needs no API key. On Linux, run it under a display: `xvfb-run -a npm run test:e2e`.

To test a packaged build, point it at the binary:

```bash
BROWSERCLAW_DESKTOP_EXECUTABLE="$PWD/release/mac-arm64/browserclaw.app/Contents/MacOS/browserclaw" npm run test:e2e
```

## Package

```bash
npm run dist:mac   # release/browserclaw-<version>-arm64.dmg and .zip
```

Builds are ad-hoc signed for now, so macOS will not open a downloaded copy on a double-click. After moving the app to Applications, either allow it under System Settings → Privacy & Security → Open Anyway, or run:

```bash
xattr -dr com.apple.quarantine /Applications/browserclaw.app
```

## Layout

| Path                   | What it is                                                  |
| ---------------------- | ----------------------------------------------------------- |
| `src/main`             | Main process: window, service lifecycle, runs, settings     |
| `src/preload`          | The bridge exposed to the page as `window.browserclaw`      |
| `src/renderer`         | The page: plain HTML, CSS and TypeScript                    |
| `src/shared`           | Types shared by all three                                   |
| `scripts`              | Build helpers                                               |
| `test`                 | End-to-end test and the stub service entry it uses          |
| `.stage/service`       | Staged copy of the agent service (generated, not committed) |
| `electron-builder.yml` | Packaging config                                            |

## How the pieces talk

- The service listens on `127.0.0.1` only (`HOST`), on a port picked at launch, and accepts only requests carrying a token generated for that launch.
- The page has no Node access. It runs sandboxed with context isolation and can only call the handful of functions in `src/shared/api.ts`.
- App data lives in the OS app-data folder (`~/Library/Application Support/browserclaw` on macOS): settings, the service log and prompt logs.

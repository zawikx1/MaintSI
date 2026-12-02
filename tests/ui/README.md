# Isolated browser tests

The automated script tests real React UI components with explicitly synthetic data.
It never authenticates to Supabase, calls a real provider, or verifies database persistence.
It creates a temporary `/ui-check` route from `page.fixture.txt`, then removes it on exit.
Never run it against a shared/production server or build while it is running.

Install Playwright locally (test tooling only):

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
```

Start a local development server in terminal 1:

```sh
npm run dev -- --hostname 127.0.0.1 --port 3012
```

In terminal 2, from the project folder:

```sh
npm run test:ui
```

Optionally set `MAINTSI_CHROMIUM_PATH` to a supported installed Chromium executable.
The runner checks widths 320/390/768/1366/1920, required description, file selection,
back/next state, review, injected submission failure, receipt and idempotent retry header.
Photo and submission HTTP responses are mocked. Success writes labeled synthetic screenshots
and `docs/ui-browser-results.json`. These are not production or human usability evidence.
If interrupted forcibly, remove only the temporary `app/ui-check` directory before building.

Current environment result: BLOCKED. The bundled browser binary is missing; installed
Chromium aborts with socket() Operation not permitted. No screenshot, viewport pass,
form-browser success or visual acceptance is claimed. Run locally and in hosted staging.

<div align="center">
  <img src="./assets/darkmode_ui.png" alt="SudoFill icon" width="112" />
  <h1>SudoFill</h1>
  <p>
    <strong>Disposable Mail.tm inboxes, signup form autofill, and verification extraction in one browser extension.</strong>
  </p>
  <p>
    <a href="https://github.com/SloppyBobbert/SudoFill/actions/workflows/ci.yml">
      <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/SloppyBobbert/SudoFill/ci.yml?branch=main&style=flat-square&label=CI" />
    </a>
    <a href="https://github.com/SloppyBobbert/SudoFill/actions/workflows/actionlint.yml">
      <img alt="Actionlint" src="https://img.shields.io/github/actions/workflow/status/SloppyBobbert/SudoFill/actionlint.yml?branch=main&style=flat-square&label=Actionlint" />
    </a>
    <a href="https://github.com/SloppyBobbert/SudoFill/actions/workflows/release.yml">
      <img alt="Release" src="https://img.shields.io/github/actions/workflow/status/SloppyBobbert/SudoFill/release.yml?style=flat-square&label=Release" />
    </a>
    <a href="./LICENSE">
      <img alt="License: GPLv3" src="https://img.shields.io/badge/license-GPLv3-e5484d?style=flat-square" />
    </a>
    <a href="https://sloppybobbert.github.io/SudoFill/">
      <img alt="Live Demo" src="https://img.shields.io/badge/demo-GitHub%20Pages-18181b?style=flat-square" />
    </a>
  </p>
  <p>
    <a href="#features">Features</a> ·
    <a href="#surfaces">Surfaces</a> ·
    <a href="#autofill-capabilities">Autofill</a> ·
    <a href="#privacy--storage">Privacy</a> ·
    <a href="#development">Development</a>
  </p>
</div>

---

**SudoFill** keeps your personal inbox out of short-lived signups. Spin up a session-only Mail.tm mailbox, autofill common registration forms on demand, and extract verification links or one-time codes without leaving the page.

Try the web mailbox demo at [sloppybobbert.github.io/SudoFill](https://sloppybobbert.github.io/SudoFill/) (`docs/`).

---

## Features

- **Disposable Mail.tm Inboxes** — Create, sync, copy, and discard temporary mailboxes with automatic token refresh, exponential backoff polling, and live snapshot broadcasts across open extension views.
- **On-Demand Signup Autofill** — Generates realistic persona data (`@faker-js/faker`) for emails, names, birth dates, addresses, and optional passwords, targeted strictly to the active signup form.
- **Verification Extraction & In-Page Toast** — Scores and surfaces recommended verification links and OTP codes inside the mailbox, with one-click page code-filling and an optional top-right toast on matching sites.
- **Safe Email Rendering** — Strips tracking pixels (`<img>`, `<svg>`), remote media, dark-mode-breaking inline colors, and fixed layout widths before rendering HTML mail.
- **Full-Page 3-Pane Reader & Settings** — Includes a dedicated 3-pane mailbox tab, grouped identity/security settings, and a responsive local usage history log with revealable password controls.

## Surfaces

| Browser | Surface           | Purpose                                                               |
| ------- | ----------------- | --------------------------------------------------------------------- |
| Firefox | Toolbar popup     | Compact `400×560` flow for creating mail, autofilling, and reading    |
| Firefox | Sidebar           | Persistent side-by-side inbox alongside signup tabs                   |
| Chrome  | Side panel        | Docked mailbox and autofill workflow                                  |
| Both    | Full-page mailbox | 3-pane desktop mail reader for managing messages and extracting links |
| Both    | Options page      | Identity defaults, verification toast toggle, and local history log   |
| Web     | GitHub Pages demo | Static Mail.tm web client in `docs/` (extension autofill excluded)    |

## How It Works

1. Open the SudoFill popup (Firefox) or side panel (Chrome) and click **Create temp email**.
2. Navigate to the signup page you want to complete (`https://` pages only).
3. Click **Autofill page** to populate detected registration fields using your configured defaults.
4. Watch the inbox or the optional in-page verification toast for incoming links and codes, then click to open, copy, or fill the OTP directly into the page.

## Autofill Capabilities

SudoFill scores form scopes and field descriptors (`name`, `id`, `autocomplete`, `aria-label`, `<label>`, and nearby text) to target registration flows accurately.

| Supported fields                                          | Safety guardrails                                                |
| --------------------------------------------------------- | ---------------------------------------------------------------- |
| Email address (bound to your active Mail.tm inbox)        | Skips hidden, disabled, and read-only inputs                     |
| First, last, and full name; business/company name         | Preserves any field that already has a user-entered value        |
| Date of birth (ISO, `MM/DD/YYYY`, and split month/day/yr) | Avoids login, newsletter, search, checkout, and reset forms      |
| Sex / gender when requested                               | Keeps username/handle fields untouched unless manually entered   |
| Street, apt/suite, city, state, country, and postal code  | Password autofill is **off by default** and never runs on logins |

### Configurable Options

From the **Options** page you can tune generated address toggles, preferred US state, min/max age range (`18–99`), sex bias, the domain-aware verification toast, optional password generation, and optional local usage history (with per-field controls for name, age, address, and password retention).

## Privacy & Storage

| Data / Component    | Storage / Network Behavior                                                 |
| ------------------- | -------------------------------------------------------------------------- |
| Mail.tm API         | Communicates with `https://api.mail.tm/*` to create inboxes and fetch mail |
| Mailbox session     | Stored in browser `session` storage; cleared when the session ends         |
| Autofill settings   | Stored locally in browser `sync` storage                                   |
| Usage history       | Opt-in only; stored in `local` storage **unencrypted** on the device       |
| Generated passwords | Opt-in only; any saved history passwords are **unencrypted** and local     |
| Autofill execution  | Runs only when explicitly triggered by the user from the extension UI      |
| Email HTML body     | Sanitized via `DOMParser`; scripts, forms, styles, and images are stripped |

> [!NOTE]
> SudoFill is designed for short-lived signups. Accounts requiring SMS/phone verification or non-`https://` pages are not supported.

## Development

Built with **Bun**, **WXT**, **React 19**, **Tailwind CSS v4**, and **TypeScript**.

### Setup & Local Development

```bash
bun install

# Run in development mode
bun run dev:firefox
bun run dev:chrome
```

### Verification & Builds

```bash
# Full CI check (version sync, ESLint, Prettier, TypeScript, Vitest, Firefox bundle, Chrome build)
bun run ci:check

# Quick local validation
bun run dev:test

# Build or zip extension bundles
bun run build:firefox
bun run build:chrome
bun run zip:firefox
bun run zip:chrome
```

<details>
<summary>Firefox Add-on Snapshot &amp; Self-Distribution</summary>

The checked-in [`firefox-addon/`](./firefox-addon) directory mirrors `.output/firefox-mv2` for source-code review reproducibility. Refresh it after any build-affecting change:

```bash
bun run firefox-addon:sync
```

For self-distributed Firefox releases:

1. Set a stable `gecko.id` (and optional `gecko.update_url`) in [`firefox.config.ts`](./firefox.config.ts).
2. Run `bun run ci:check` and package with `bun run zip:firefox`.
3. Submit the `.xpi` to AMO as an **unlisted** add-on for signing, then distribute the signed package.
4. See [`SOURCE_CODE_REVIEW.md`](./SOURCE_CODE_REVIEW.md) for reviewer build steps.

Automated CI, Actionlint, GitHub Pages (`docs/`), and `release-please` workflows live in [`.github/workflows/`](./.github/workflows).

</details>

### Architecture

```mermaid
flowchart TD
  WXT[wxt.config.ts]
  BG[entrypoints/background.ts]
  Content[entrypoints/content.ts]
  Popup[entrypoints/popup/main.tsx]
  Sidepanel[entrypoints/sidepanel/main.tsx]
  Mailbox[entrypoints/mailbox/main.tsx]
  Options[entrypoints/options/main.tsx]
  Email[src/features/email]
  Autofill[src/features/autofill]
  Mailtm[Mail.tm API]

  WXT --> BG
  WXT --> Content
  WXT --> Popup
  WXT --> Sidepanel
  WXT --> Mailbox
  WXT --> Options

  BG --> Email
  Popup --> Email
  Sidepanel --> Email
  Mailbox --> Email
  Content --> Autofill
  Options --> Autofill
  Email --> Mailtm
```

| Path                                                       | Responsibility                                                  |
| ---------------------------------------------------------- | --------------------------------------------------------------- |
| [`entrypoints/background.ts`](./entrypoints/background.ts) | Mailbox lifecycle, adaptive polling, token refresh, badge state |
| [`entrypoints/content.ts`](./entrypoints/content.ts)       | Page autofill listener, OTP fill, Shadow DOM verification toast |
| [`entrypoints/popup/`](./entrypoints/popup)                | Firefox toolbar popup entrypoint                                |
| [`entrypoints/sidepanel/`](./entrypoints/sidepanel)        | Chrome side panel & Firefox sidebar entrypoint                  |
| [`entrypoints/mailbox/`](./entrypoints/mailbox)            | Full-page 3-pane mailbox view                                   |
| [`entrypoints/options/`](./entrypoints/options)            | Autofill settings and local usage history UI                    |
| [`src/features/email/`](./src/features/email)              | Mail.tm API client, extractor, sanitizer, shared UI components  |
| [`src/features/autofill/`](./src/features/autofill)        | Profile generator, heuristic matcher, settings, history store   |
| [`docs/`](./docs)                                          | Static GitHub Pages web mailbox demo                            |

## License

Licensed under [GPLv3](./LICENSE).

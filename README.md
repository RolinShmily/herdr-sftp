# herdr-sftp

**[English](README.md)** | [简体中文](README.zh-CN.md)

[![CI](https://github.com/RolinShmily/herdr-sftp/actions/workflows/test.yml/badge.svg)](https://github.com/RolinShmily/herdr-sftp/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An `hc`-aware right-panel SFTP/SCP mod for **[Herdr Desktop](https://herdr.dev)** that sits alongside `Files` and `Changes` without replacing or modifying them.

![Herdr SFTP](preview.png)

## What it does

- **Zero-config host discovery**: reads remote machines directly from `hc machine ls --json` and follows the active remote space's machine and live terminal working directory (with manual host switching and one-click cwd sync).
- **Safe, non-overwriting transfers**: upload via toolbar button, folder picker, right-click folder menu, or drag-and-drop (onto the list or any subfolder row); download to `Downloads` or any chosen folder. Colliding names auto-suffix (`name (1).ext`) and transfers run through a serialized queue.
- **Remote file & permission management**: create files/folders with optional octal permissions (`umask` default or presets like `600`/`644`/`755`), inline `chmod` (with optional `-R`), rename, delete with confirmation, path jump (`~`, `~/...`, relative or absolute), live filter, and dotfiles toggle.
- **Cross-platform OpenSSH handling**: escapes OpenSSH 9+ SFTP-mode glob metacharacters (`[` `*` `?`) without backslashes, brackets IPv6 hosts, sanitizes Windows-illegal filenames on download, and omits `scp -p` on Windows uploads by default so the remote `umask` applies.
- **Additive panel integration**: renders a compact `Files | Changes | SFTP` panel switcher bar, pauses background SSH polling while hidden, registers `Toggle SFTP panel` in the command palette, exposes `mod.schema.json` (compatible with Better Config), and optionally uses [Better Icons](https://github.com/munza/herdr-mods/tree/main/better-icons) when installed.

## Requirements

- **Herdr Desktop** (`herdr-app` ≥ 0.1.18) and **`herdr-core` (`hc`)** with at least one SSH remote machine configured (`--via` hosts can browse/rename/chmod/delete, while `scp` transfers are disabled).
- **OpenSSH** (`scp` on `PATH`, key-based auth working with `BatchMode=yes`; tested with OpenSSH 9+).
- **POSIX `sh`** on remote targets (`python3` preferred for fast directory listing; falls back to POSIX `sh` + `stat`).
- **Node.js 20+** only if running this repository's local unit tests.

## How to use

### Install with a Herdr agent (recommended)

Prompt your agent inside Herdr Desktop:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/RolinShmily/herdr-sftp/tree/main
```

Once indexed on the Herdr community gallery, you can also reference `herdr.dev/mods/RolinShmily/herdr-sftp`. For design and layout wiring details, see [RECIPE.md](RECIPE.md).

### Manual install & update

1. Copy `mods/sftp/` into `~/.config/herdr-app/mods/sftp/` (never symlink; Herdr does not load SVG icons across symlinks). When updating, preserve any existing `settings` block in `mod.json`.
2. In your user-owned layout (e.g. `~/.config/herdr-app/layouts/custom.json`), set `"gap": 6` on `panel`, add `panel-tabs` (`mod: "sftp", props: { view: "switcher" }`, `size: { px: 34 }`) above `panel-body`, and add `{ "id": "sftp", "type": "block", "content": { "mod": "sftp" } }` to `panel-body.children`.
3. Validate and check:

```sh
herdr-app check ~/.config/herdr-app/mods/sftp
herdr-app status
```

### Optional settings (`mod.json`)

Add an optional `settings` object inside `~/.config/herdr-app/mods/sftp/mod.json` (schema in [`mods/sftp/mod.schema.json`](mods/sftp/mod.schema.json)):

```json
{
  "settings": {
    "preserveMode": "auto",
    "defaultFileMode": "",
    "defaultDirMode": ""
  }
}
```

## What it runs

- `hc machine ls --json` — reads configured remote machines and targets (only while the SFTP panel is visible).
- Remote `sh -c` via `hc exec` (`exec(..., { on: machine })`) — lists directories (`python3` fast path or POSIX `sh` + `stat -L` fallback), picks collision-free remote upload names, and performs user-triggered `mkdir`, `: >`, `chmod`, `mv`, and `rm -rf`.
- Local `scp -r [-p] -o BatchMode=yes -o ConnectTimeout=15 -- <src> <dst>` — executes user-triggered uploads and downloads.
- Local `powershell -NoProfile -Command ...` (Windows) or `sh -c ...` (Linux/macOS) — creates the local download directory and chooses a non-colliding destination path.
- Read-only `readTextFile` on `~/.config/herdr-app/mods/sftp/mod.json` and optional `~/.config/herdr-app/mods/better-icons/icons.json`.

The mod sends no telemetry and never modifies Herdr's shipped layouts or mods.

## Documentation

| Document | Purpose |
| :--- | :--- |
| [RECIPE.md](RECIPE.md) / [中文](RECIPE.zh-CN.md) | Herdr mod brief: visual spec, behavior, wiring, and verification checklist |
| [docs/architecture.md](docs/architecture.md) | Components, multi-role view model, data flow, and repository layout |
| [docs/design.md](docs/design.md) | Design decisions, permission model, OpenSSH trade-offs, and non-goals |
| [docs/development.md](docs/development.md) | Local sync workflow, tests, CI, and contribution guidelines |
| [docs/reference.md](docs/reference.md) | `mod.json` settings schema, panel roles, shared keys, and remote script contract |

## Acknowledgements

- Minimal stroke SVG icons follow [Lucide Icons](https://github.com/lucide-icons/lucide) conventions (ISC; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
- Optional runtime file-icon lookup supports [Better Icons](https://github.com/munza/herdr-mods/tree/main/better-icons) and `mod.schema.json` follows the `munza/herdr-mods` / Better Config schema convention.

## License

[MIT](LICENSE) — Copyright (c) 2026 RoL1n_SrP

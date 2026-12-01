# Herdr SFTP

An `hc`-aware single-pane SFTP/SCP browser for Herdr Desktop. It sits alongside `Files` and `Changes` in the right panel, discovers remote hosts directly from `hc machine ls --json`, and handles uploads, downloads, permissions, and remote file operations without modifying shipped mods.

![Herdr SFTP](preview.png)

This file is the brief for `herdr.dev/mods` and coding agents: enough to understand, integrate, or rebuild `herdr-sftp` from scratch. The files in `mods/sftp/` are one complete build of it.

## What you see

- **Panel switcher bar (`view: "switcher"`, 34px tall)** placed above `panel-body`: compact `Files | Changes | SFTP` pills (showing an accent spinner on `SFTP` while transfers are active) and a right-aligned panel close button (`×`).
- **SFTP panel (`panel-body` child `sftp`)**:
  - **40px header**: `SFTP` title, host picker pill showing connection state dot and host name (opens an inline host dropdown listing every non-temporary `hc` machine with status or `via` badge), and four action buttons (`Upload files…`, `New file`, `New folder`, `Refresh`).
  - **30px path bar**: `Parent folder` (`↑`, disabled at `/` or unresolved `~`), `Home` (`~`), `Sync to active terminal cwd` (shown on remote spaces), clickable current path (opens an inline `Go to path` jump prompt supporting `~`, `~/...`, relative, and absolute paths), and dotfiles visibility toggle.
  - **Filter row**: live filename filter input with a quick-clear `×` button when non-empty.
  - **Inline prompt & error bars**: non-blocking inline prompts for `New file` / `New folder` (with octal `Mode` input + `umask` / `600` / `644` / `755` / `700` / `775` chips), `Rename`, `Permissions` (`chmod`, with optional `Recursive (-R)` toggle on directories), `Go to path`, and `Delete` confirmation; dismissible red error bar directly underneath.
  - **Scrollable directory list**: 28px rows sorted directories-first, showing optional Better Icons (or built-in Lucide-style SVGs), filename, `↗` badge on symlinks, formatted file size, short octal permission (`755`, `644`), and a one-click `Download` button. Empty and populated directories both show a drop hint and an `Upload folder…` link at the bottom.
  - **Right-click context menu popup**: `Download to Downloads`, `Download to…`, folder-only `Upload files here…` and `Upload folder here…`, `Rename`, `Permissions (mode)…`, `Copy remote path`, and danger-colored `Delete`. Transfer items are hidden automatically on `--via` hosts.
  - **Transfer tray**: docked at the bottom whenever transfers exist, prioritizing running and queued jobs (up to 4 visible rows + active count badge) with a `Clear` button for finished entries.

## How it behaves

- **Space & cwd auto-follow**: on remote spaces, SFTP tracks the active space's machine and live terminal `cwd` (verified to belong to the active space's tabs). Manual host selection or directory navigation pauses auto-follow until space change or clicking `Sync to active terminal cwd`.
- **Visibility-gated polling**: the 350ms context sync timer and 10s machine poll timer stop running SSH/`hc` commands whenever the window is hidden, `panel` is hidden, or `panel-body.active !== "sftp"`. Returning to SFTP immediately catches up.
- **Cross-machine safety**: every entry, prompt, file/folder picker, and drag-drop locks its originating `machine` and `dir` at initiation time; switching spaces or machines closes transient prompts and clears stale entries so destructive actions cannot fire on the wrong host.
- **Non-overwriting serialized transfers**: uploads (`uniqueRemotePath`) and downloads (`uniqueLocalPath`) auto-suffix collisions (`name (1).ext`) and run sequentially in a single queue. Windows downloads sanitize Windows-illegal characters (`< > : " \ | ? *`, control chars, trailing dots/spaces, and reserved device names).
- **OpenSSH 9+ compatibility**: download sources escape `[`, `*`, `?` using POSIX single-character bracket classes (`[[]`, `[*]`, `[?]`) without backslashes (because Windows `scp.exe` converts `\` to `/`), bracket IPv6 targets, and pass `--` before operands. Windows uploads omit `-p` under `preserveMode: "auto"` so the remote `umask` applies.
- **Safe permission creation**: creating a file with an explicit octal mode uses `(umask 077 && : > "$dest") && chmod "$mode"` so newly created files never pass through a world-readable window.

## Built from

- **One mod folder**: `mods/sftp/` containing `main.js`, `transfer.js`, `ui.js`, `mod.json`, `mod.schema.json`, and 22 minimal stroke SVGs in `icons/`.
- **Manifest (`mod.json`)**: `place: "none"`, an invisible 1×1 popup overlay for `mod.open:sftp` (toggling `panel` / `sftp`), command palette entry `"Toggle SFTP panel"`, and optional `settings` (`preserveMode`, `defaultFileMode`, `defaultDirMode`).
- **Layout integration**: add the mod into a user-owned layout (never edit shipped `main`):
  1. Set `"gap": 6` on the `panel` column and prepend `{ "id": "panel-tabs", "type": "block", "content": { "mod": "sftp", "props": { "view": "switcher" } }, "size": { "px": 34 } }` above `panel-body`.
  2. Append `{ "id": "sftp", "type": "block", "content": { "mod": "sftp" } }` to `panel-body.children`.
- **External commands disclosed**:
  - `hc machine ls --json` — read configured remote machines and targets.
  - `exec("sh", ["-c", ...], { on: machine })` — list directories (`python3` fast path with POSIX `sh` + `stat -L` fallback), pick collision-free remote names, and run `mkdir`, `: >`, `chmod`, `mv`, `rm -rf`.
  - `scp -r [-p] -o BatchMode=yes -o ConnectTimeout=15 -- <src> <dst>` — recursive uploads and downloads.
  - Local `powershell -NoProfile -Command ...` (Windows) or `sh -c ...` (Unix) — create the local download directory and choose a non-colliding destination path.
  - Optional read-only `readTextFile` of `~/.config/herdr-app/mods/better-icons/icons.json` when Better Icons is installed.

## Watch out

- Never symlink `~/.config/herdr-app/mods/sftp/`: Herdr loads JS across symlinks but not SVG icons. Always copy files and exclude generated `gpui-kit.d.ts`, `herdr.d.ts`, and `jsconfig.json`.
- When updating an existing installation, preserve any `settings` block in `~/.config/herdr-app/mods/sftp/mod.json`.
- `--via` machines do not support direct `scp` transfers; browsing and `hc exec`-based file operations still work while upload/download controls are disabled.
- Remote directory listing and file mutations assume a POSIX `sh` target (Linux/macOS); Windows remote SSH servers are out of scope.
- Key-based SSH authentication (`BatchMode=yes`) is required for `scp` transfers.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/sftp` passes with zero errors and spawns no background work during `checking()`.
- `herdr-app status` reports `"errors": []`.
- The right panel shows `Files | Changes | SFTP` tabs, opens `SFTP` cleanly, auto-follows active remote space and terminal `cwd`, and stays silent in the background when hidden or switched to `Files`/`Changes`.
- Uploading and downloading files/folders (including names containing `[` `]` `*` `?`, spaces, and Unicode) succeeds without overwriting existing items.
- Creating files/folders with `umask` or explicit octal permissions, inline `chmod` (including `-R`), rename, and confirmed delete all work and refuse root or non-absolute paths.

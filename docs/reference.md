# Reference

## `mod.json` settings schema

Optional `settings` block inside `~/.config/herdr-app/mods/sftp/mod.json`:

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `preserveMode` | `"auto" \| true \| false` | `"auto"` | Controls `scp -p` on uploads. `"auto"` omits `-p` on Windows (letting the remote `umask` apply) and passes `-p` on Linux/macOS. |
| `defaultFileMode` | `string` | `""` | Pre-filled octal permission in the New File prompt (e.g. `"644"` or `"600"`). Empty string follows remote `umask`. |
| `defaultDirMode` | `string` | `""` | Pre-filled octal permission in the New Folder prompt (e.g. `"755"` or `"700"`). Empty string follows remote `umask`. |

Valid octal modes match `/^[0-7]{3,4}$/` (for example `600`, `644`, `755`, `0750`).

## View roles (`props().view`)

| `props` | Role | Used by |
| :--- | :--- | :--- |
| `{}` (default) | Main SFTP panel | `panel-body` stack child `sftp` |
| `{ "view": "switcher" }` | Panel switcher (`Files \| Changes \| SFTP` + close) | `panel-tabs` block (`size: { "px": 34 }`) |
| `{ "view": "menu", "target": <entry>, "via": <bool> }` | Row context menu popup | `openRowMenu()` via `openOverlay()` |
| `{ "overlay": <id> }` (no `view`) | Invisible 1×1 toggle command | Command palette (`mod.open`, `{ "name": "sftp" }`) |

## Shared state & storage keys

| Key | Store | Purpose |
| :--- | :--- | :--- |
| `sftp.action` | `herdr` `shared()` | Passes `{ at, op, entry }` from the `menu` popup to the main `panel` instance |
| `sftp.busy` | `herdr` `shared()` | Active (`running` + `queued`) transfer count shown as a spinner on the `SFTP` switcher tab |
| `workspace.panels` | `herdr` `shared()` | Registers `"sftp"` so Herdr's `tabs` mod preserves per-space panel selection |
| `sftp.dotfiles` | `localStorage` | Persists dotfiles visibility (`"false"` hides dotfiles; shown otherwise) |

## Remote listing protocol (`LIST_SCRIPT`)

`listRemoteDir(machine, dir, baseDir)` executes a single `sh -c` invocation on `machine` and parses NUL-delimited (`\0`) records with tab-separated (`\t`) fields:

| Record | Fields | Meaning |
| :--- | :--- | :--- |
| `__PWD__` | `__PWD__\t<resolvedPath>` | Canonical `pwd -P` path after resolving `~`, `~/...`, or relative `dir` against `baseDir` |
| `__TRUNCATED__` | `__TRUNCATED__\t1` | Directory exceeded the listing cap (1,000 entries with `python3`, 500 entries in POSIX `sh` fallback) |
| Entry | `<d\|f>\t<1\|0>\t<size>\t<mtime>\t<mode>\t<name>` | Directory/file kind, symlink flag, byte size, epoch mtime, 4-digit octal mode, raw entry name |

## Path & transfer safeguards

- **Name validation**: rejects empty names, `/`, `.`, `..`, `\r`, `\n`, and `\0`.
- **Destructive path guard**: `remoteChmod`, `remoteRename`, and `remoteDelete` reject non-absolute paths and any root path (`/`, `///`).
- **SCP target formatting**: brackets raw IPv6 targets (`2001:db8::1` → `[2001:db8::1]:path`, `user@::1` → `user@[::1]:path`) and always inserts `--` before source/destination operands.
- **SCP download glob escaping**: replaces `[`, `*`, `?` with `[[]`, `[*]`, `[?]` on remote download sources.
- **Windows local filename sanitization**: replaces `< > : " \ | ? *` and control characters (`0x00`–`0x1F`) with `_`, trims trailing spaces/dots, and prefixes reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`) with `_`.

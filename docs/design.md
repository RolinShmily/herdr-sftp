# Design

## Core principles

1. **Additive, never invasive**: `herdr-sftp` sits alongside `Files` (`better-files`) and `Changes` (`better-changes`) inside `panel-body` rather than patching or replacing them.
2. **Reuse `hc` as the source of truth**: host discovery comes directly from `hc machine ls --json` and remote directory/file mutations reuse `hc`'s open connection via `exec(..., { on: machine })`. No duplicate SSH host database or credential store is introduced.
3. **Never overwrite silently**: both uploads (`uniqueRemotePath`) and downloads (`uniqueLocalPath`) pick a non-colliding `name (n).ext` target before running `scp`, and transfers execute sequentially in a single queue to avoid filename races and SSH `MaxStartups` bursts.

## Key trade-offs

### Hybrid transport: `hc exec` for control plane, `scp` for data plane

- **Why not `hc` file pass-through for everything?** `hc` excels at fast remote shell execution over an already-connected daemon, whereas bulk recursive file/folder transfers benefit from OpenSSH `scp -r` (which defaults to SFTP protocol on OpenSSH 9+ and avoids base64/stdio framing overhead).
- **Trade-off**: hosts connected through a custom `--via` command rather than SSH cannot be targeted directly by `scp`. For those hosts, browsing and `hc exec`-backed operations (`mkdir`, `touch`, `rename`, `chmod`, `delete`) stay enabled while transfer controls are disabled cleanly.

### OpenSSH 9+ `scp` glob escaping without backslashes

- On Windows (`OpenSSH_for_Windows_9.5p2`), `scp` defaults to SFTP mode and passes download sources through `remote_glob()` while also converting `\` to `/` in remote paths. Backslash-escaping breaks downloads on Windows.
- `escapeScpRemoteSource()` wraps glob metacharacters (`[`, `*`, `?`) in single-character POSIX bracket classes (`[[]`, `[*]`, `[?]`), which requires zero backslashes and matches literal filenames (such as Next.js/Astro `[slug].astro`) reliably on Windows, Linux, and macOS.

### Permission model

- **New files & folders**: empty mode follows the remote host's `umask` by default. When an explicit octal mode is supplied, `mkdir -m` creates directories directly and files are created under `(umask 077 && : > "$dest") && chmod "$mode"` so newly created secrets never experience a permissive race window.
- **Uploads (`preserveMode`)**: defaults to `"auto"`, which omits `scp -p` on Windows (preventing overly broad Windows-synthesized modes so remote `umask` applies) and keeps `-p` on Linux/macOS. Users can override with `true` or `false` in `mod.json`.

### Versioning model

- The repository follows a rolling `main` branch without version tags, `CHANGELOG.md`, or `release.yml`. Git commit history is the change record, matching Herdr Desktop's recipe-based installation workflow.

## Non-goals

- Dual-pane local/remote file manager or split diff/editor inside SFTP (Herdr's `Files` / `better-files` already handles local viewing).
- Supporting non-POSIX remote shells (e.g. Windows remote SSH hosts) for directory listing.
- Password-prompt or interactive 2FA SSH authentication inside transfers (`BatchMode=yes` key-based SSH is required).
- Automatic resumable transfers or partial-file cleanup after network timeouts.

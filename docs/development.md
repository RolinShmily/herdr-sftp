# Development

## Prerequisites

- **Node.js 20+** for syntax checks and unit tests (`node:test`, zero npm dependencies).
- **Herdr Desktop** (`herdr-app`) and **`herdr-core` (`hc`)** for live mod validation and UI verification.

## Local sync workflow

Herdr Desktop does **not** load SVG icons across symlinked mod folders. Copy `mods/sftp/` into `~/.config/herdr-app/mods/sftp/` when testing changes (preserving any personal `settings` in `mod.json`):

Linux / macOS:

```sh
mkdir -p ~/.config/herdr-app/mods/sftp/icons
cp mods/sftp/main.js mods/sftp/transfer.js mods/sftp/ui.js mods/sftp/mod.json mods/sftp/mod.schema.json ~/.config/herdr-app/mods/sftp/
cp mods/sftp/icons/*.svg ~/.config/herdr-app/mods/sftp/icons/
```

Windows PowerShell:

```powershell
$dst = "$HOME\.config\herdr-app\mods\sftp"
New-Item -ItemType Directory -Force -Path "$dst\icons" | Out-Null
Copy-Item mods\sftp\*.js, mods\sftp\mod.json, mods\sftp\mod.schema.json $dst -Force
Copy-Item mods\sftp\icons\*.svg "$dst\icons" -Force
```

## Tests and checks

Run the local test suite (identical to GitHub Actions CI):

```sh
node --check mods/sftp/main.js
node --check mods/sftp/transfer.js
node --check mods/sftp/ui.js
node --test tests/transfer.test.mjs
```

Validate inside Herdr Desktop:

```sh
herdr-app check ~/.config/herdr-app/mods/sftp
herdr-app status
herdr-app shot /tmp/herdr-sftp-check.png
```

`herdr-app check` renders only the initial frame (with `checking() === true`), so always inspect `herdr-app status` (`"errors": []`) and a live window screenshot after UI changes.

## Automated CI

`.github/workflows/test.yml` runs on every push to `main` and every pull request targeting `main`, executing `node --check` on `mods/sftp/*.js` and `node --test tests/transfer.test.mjs` across `ubuntu-latest` and `windows-latest`.

## Extending the mod

- Keep pure path/escaping/validation helpers in `mods/sftp/transfer.js` and cover every new helper or edge case in `tests/transfer.test.mjs`.
- Keep all `init()` side effects behind `if (checking()) return;`.
- Whenever adding or removing an SVG icon in `mods/sftp/icons/`, verify `tests/transfer.test.mjs` passes its icon audit and update `THIRD_PARTY_NOTICES.md` if third-party artwork is added.

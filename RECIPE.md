# Herdr SFTP Mod (`sftp`)

Apply this recipe inside Herdr Desktop by prompting an agent:

```text
Read ~/.config/herdr-app/AGENTS.md and https://raw.githubusercontent.com/RolinShmily/herdr-sftp/main/RECIPE.md, then install and wire the sftp mod.
```

## Scope & Guardrails

- Follow `~/.config/herdr-app/AGENTS.md` for all Herdr rules and CLI commands.
- Do **not** edit Herdr's shipped `main` layout or shipped mods; derive or update a user-owned layout (such as `custom`).
- Never symlink mod folders: Herdr loads JS through symlinks but not SVG icons. Always copy files.
- Exclude generated editor/type files (`gpui-kit.d.ts`, `herdr.d.ts`, `jsconfig.json`) when copying.
- When updating an already-installed `~/.config/herdr-app/mods/sftp/mod.json`, preserve any existing `settings` block.

## 1. Copy Mod Files

Copy `mods/sftp/` from [`RolinShmily/herdr-sftp`](https://github.com/RolinShmily/herdr-sftp) (`main` branch) into `~/.config/herdr-app/mods/sftp/`:

- `main.js`
- `transfer.js`
- `ui.js`
- `mod.json` (merge existing `settings` if upgrading)
- `icons/*.svg` (22 icons)

## 2. Wire into a User Layout (e.g. `custom`)

If `~/.config/herdr-app/layouts/custom.json` does not exist yet, clone the shipped `main` layout first:

```sh
herdr-app do layout.clone '{"name":"main","as":"custom"}'
```

Update the `panel` column in `~/.config/herdr-app/layouts/custom.json`:

1. Set `"gap": 6` on the `panel` column.
2. Add the 34px `panel-tabs` switcher block at the top of `panel.children` (above `panel-body`):

   ```json
   {
     "id": "panel-tabs",
     "type": "block",
     "content": {
       "mod": "sftp",
       "props": {
         "view": "switcher"
       }
     },
     "size": {
       "px": 34
     }
   }
   ```

3. Add the `sftp` child inside `panel-body.children`:

   ```json
   {
     "id": "sftp",
     "type": "block",
     "content": {
       "mod": "sftp"
     }
   }
   ```

Keep existing `files` and `changes` children (whether shipped or `better-files` / `better-changes`), sizes, borders, and other blocks untouched.

## 3. Verify & Activate

```sh
herdr-app check ~/.config/herdr-app/mods/sftp
herdr-app do layout.switch '{"name":"custom"}'
herdr-app status
```

Done when:
- `herdr-app check` passes with no errors.
- `herdr-app status` reports `"layout": "custom"` and `"errors": []`.
- The right panel shows `Files | Changes | SFTP` tabs and opens the SFTP browser cleanly (also toggleable via command palette: `Toggle SFTP panel`).

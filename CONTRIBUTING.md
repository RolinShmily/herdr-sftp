# Contributing

Thanks for taking the time to contribute.

## Before you start

- Read [README.md](README.md) and [RECIPE.md](RECIPE.md) for usage and layout wiring.
- Read [docs/development.md](docs/development.md) for local sync, tests, and Herdr verification steps.
- Read [docs/design.md](docs/design.md) for project scope and non-goals.

## Checks

Run the same checks as CI before opening a PR:

```sh
node --check mods/sftp/main.js
node --check mods/sftp/transfer.js
node --check mods/sftp/ui.js
node --test tests/transfer.test.mjs
```

When Herdr Desktop is installed locally, copy `mods/sftp/` to `~/.config/herdr-app/mods/sftp/` and also run:

```sh
herdr-app check ~/.config/herdr-app/mods/sftp
herdr-app status
```

## Pull request checklist

- [ ] Node syntax checks and unit tests pass.
- [ ] `herdr-app check` passes locally with no runtime errors in `herdr-app status`.
- [ ] Generated Herdr type files (`gpui-kit.d.ts`, `herdr.d.ts`, `jsconfig.json`) are not committed.
- [ ] Relevant docs (`README*.md`, `RECIPE.md`, `docs/`) updated when behavior or settings change.

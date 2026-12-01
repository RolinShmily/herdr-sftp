# Architecture

`herdr-sftp` is a single Herdr Desktop mod (`mods/sftp/`) split into three JavaScript modules with zero third-party npm dependencies.

## Repository layout

```text
herdr-sftp/
├── .github/
│   ├── ISSUE_TEMPLATE/    # Bug and feature issue forms
│   └── workflows/test.yml # Cross-platform Node syntax & unit tests
├── docs/                  # Architecture, design, development, reference
├── mods/sftp/
│   ├── icons/             # 22 minimal stroke SVG icons
│   ├── main.js            # Multi-role GPUI view & state controller
│   ├── mod.json           # Mod manifest, toggle overlay, command palette entry
│   ├── mod.schema.json    # JSON Schema for mod.json settings (editors & Better Config)
│   ├── transfer.js        # hc machine discovery, remote shell ops, OpenSSH scp transfers
│   └── ui.js              # Herdr-native UI primitives & optional Better Icons bridge
├── tests/
│   └── transfer.test.mjs  # Pure helper, safety guard, schema, community asset & icon tests
├── AGENTS.md              # Repository maintenance hooks
├── CONTRIBUTING.md        # Contribution workflow & checklist
├── LICENSE                # MIT License
├── preview.png            # Mod thumbnail for herdr.dev/mods and README
├── README.md              # English entry point
├── README.zh-CN.md        # Simplified Chinese entry point
├── RECIPE.md              # Herdr community mod brief (English)
├── RECIPE.zh-CN.md        # Herdr community mod brief (Simplified Chinese)
└── THIRD_PARTY_NOTICES.md # Third-party icon attribution & runtime integration notes
```

## Multi-role view model

A single `View` class (`SftpMod` in `mods/sftp/main.js`) serves four roles selected by `props().view` and `props().overlay`:

| Role | Mount point | Responsibility |
| :--- | :--- | :--- |
| `panel` (default) | `panel-body` stack child `sftp` | Main remote file browser, host picker, filter, inline prompts, transfer queue |
| `switcher` | `panel-tabs` block above `panel-body` | Compact `Files \| Changes \| SFTP` tab bar, transfer activity spinner, panel close button |
| `menu` | Dynamic popup overlay (`openOverlay`) | Right-click row actions; sends selected action back via `shared("sftp.action")` |
| `toggle` | Invisible 1×1 overlay (`mod.open:sftp`) | Command-palette entry `Toggle SFTP panel`; toggles `panel` visibility and closes itself |

## Data flow

```text
hc machine ls --json ──► loadHcMachines() ──► Host list & target metadata
                                                      │
Active Herdr space / cwd ──► syncContext() ───────────┤
  (gated by isPanelVisible())                         ▼
                                             listRemoteDir() via exec("sh", ..., { on: machine })
                                                      │
                                                      ▼
                                        Normalized entries (bound to entry.machine)
                                                      │
            ┌─────────────────────────────────────────┴─────────────────────────────────────────┐
            ▼                                                                                   ▼
   Remote metadata mutations                                                           File / folder transfers
   (mkdir, touch, rename, chmod, rm)                                                   (serialized transferQueue)
   via hc exec("sh", ..., { on: machine })                                             uniqueRemotePath / uniqueLocalPath
                                                                                       + OpenSSH scp -r (BatchMode=yes)
```

## Safety boundaries

- **Machine-scoped actions**: every directory entry, inline prompt, native file/folder picker, and drop event locks its originating `machine` and `dir` at initiation time so background space switches cannot redirect destructive actions (`rm`, `chmod`, `mv`) or transfers to another host.
- **Visibility-gated polling**: the 350 ms context sync timer and 10 s machine poll timer short-circuit whenever the window is hidden, `panel` is hidden, or `panel-body.active !== "sftp"`, eliminating background SSH round-trips when SFTP is not on screen.
- **No check-time side effects**: `init()` returns before spawning timers, async tasks, or shared-state writes when `checking()` is true so `herdr-app check` stays fast and side-effect-free.

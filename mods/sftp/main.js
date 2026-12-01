// Minimal hc-aware single-pane SFTP mod for Herdr Desktop.
// Roles via props().view:
//   "switcher"  compact panel tab bar (Files | Changes | SFTP) above panel-body
//   "menu"      right-click row context menu popup
//   (overlay)   mod.open:sftp toggles the SFTP panel inside panel-body and closes itself
//   (default)   the SFTP browser & transfer panel inside panel-body
import { View, div } from "gpui-kit";
import { h_flex, v_flex, InputState, ScrollHandle } from "gpui-base";
import {
  checking,
  closeOverlay,
  focused,
  layout,
  notify,
  openOverlay,
  panes,
  pickFiles,
  pickFolder,
  props,
  run,
  setShared,
  shared,
  spaces,
  theme,
  window,
} from "herdr";
import {
  DEFAULT_SETTINGS,
  defaultDownloadsDir,
  downloadRemotePath,
  listRemoteDir,
  loadHcMachines,
  loadSftpSettings,
  localBaseName,
  normalizeMode,
  remoteChmod,
  remoteCreateFile,
  remoteDelete,
  remoteMkdir,
  remoteParent,
  remoteRename,
  shortMode,
  uploadLocalPath,
  validateEntryName,
} from "./transfer.js";
import {
  EntryIcon,
  Icon,
  IconButton,
  Message,
  Panel,
  PanelHeader,
  SPIN_MS,
  TEXT,
  TextButton,
  TextField,
  formatSize,
  loadBetterIcons,
} from "./ui.js";

const ACTION_KEY = "sftp.action";
const BUSY_KEY = "sftp.busy";
const DOTFILES_KEY = "sftp.dotfiles";
const SYNC_MS = 350;
const MACHINE_POLL_MS = 10000;

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = findNode(child, id);
    if (hit) return hit;
  }
  return null;
}

function spaceLiveCwd(space) {
  if (!space) return null;
  const f = focused();
  const all = panes();
  const tabs = space.tabs ?? [];
  const order = [...tabs.filter((t) => t.active), ...tabs.filter((t) => !t.active)].map((t) => t.id);
  const tabIds = new Set(order);
  if (f?.pane && f?.terminal) {
    const p = all.find((x) => x.pane === f.pane);
    if (p && tabIds.has(p.tab) && !p.mod && p.cwd) return p.cwd;
  }
  for (const tab of order) {
    const p = all.find((x) => x.tab === tab && !x.mod && x.cwd);
    if (p) return p.cwd;
  }
  return space.folder || "~";
}

function readDotfilesPref() {
  try {
    return localStorage.getItem(DOTFILES_KEY) !== "false";
  } catch {
    return true;
  }
}

export default class SftpMod extends View {
  init(given, cx) {
    const p = props() ?? given ?? {};
    this.viewRole = p.view ?? (p.overlay ? "toggle" : "panel");
    this.menuTarget = p.target ?? null;

    if (this.viewRole === "toggle") {
      if (!checking()) {
        const root = layout();
        const panel = findNode(root, "panel");
        const body = findNode(root, "panel-body");
        const activeSftp = panel && !panel.hidden && body?.active === "sftp";
        if (activeSftp) {
          run("layout.hide", { id: "panel" });
        } else {
          run("layout.select", { stack: "panel-body", child: "sftp" });
          run("layout.show", { id: "panel" });
        }
        closeOverlay(p.overlay);
      }
      return;
    }

    if (this.viewRole === "menu") return;
    if (this.viewRole === "switcher") {
      if (!checking()) {
        const panels = shared("workspace.panels");
        if (Array.isArray(panels) && !panels.includes("sftp")) {
          setShared("workspace.panels", [...panels, "sftp"]);
        }
      }
      return;
    }

    this.machines = [];
    this.machinesLoading = false;
    this.machinesLoaded = false;
    this.machinesError = false;
    this.lastMachinesAt = 0;
    this.wasVisible = false;
    this.machine = null;
    this.manualMachine = false;
    this.dir = "~";
    this.dirLoaded = false;
    this.manualDir = false;
    this.entries = [];
    this.truncated = false;
    this.loading = false;
    this.error = null;
    this.dotfiles = readDotfilesPref();
    this.iconTable = null;
    this.machineMenuOpen = false;
    this.transfers = [];
    this.transferQueue = [];
    this.draining = false;
    this.transferSeq = 0;
    this.actionSeen = 0;
    this.lastDropAt = 0;
    this.lastSpaceId = null;
    this.lastSpaceCwd = null;
    this.settings = { ...DEFAULT_SETTINGS };

    // Inline modal state: null | { kind, machine, dir, entry?, recursive? }
    this.prompt = null;
    this.filterState = InputState.new({ placeholder: "Filter remote files" });
    this.filterState.on("change", (_e, cx) => cx.notify());
    this.promptState = InputState.new({ placeholder: "Name" });
    this.promptState.on("submit", (_e, cx) => this.submitPrompt(cx));
    this.modeState = InputState.new({ placeholder: "umask" });
    this.modeState.on("change", (_e, cx) => cx.notify());
    this.modeState.on("submit", (_e, cx) => this.submitPrompt(cx));
    this.listScroll = ScrollHandle.new();

    if (checking()) return;

    // Ensure tabs remembers per-space panel selection when SFTP is active.
    const panels = shared("workspace.panels");
    if (Array.isArray(panels) && !panels.includes("sftp")) {
      setShared("workspace.panels", [...panels, "sftp"]);
    }

    cx.spawn(async (cx) => {
      this.iconTable = await loadBetterIcons();
      this.settings = await loadSftpSettings();
      cx.notify();
    });

    if (this.isPanelVisible()) {
      this.wasVisible = true;
      this.refreshMachines(cx, true);
    }
    cx.timer.every(SYNC_MS, (cx) => {
      this.consumeMenuAction(cx);
      if (!this.isPanelVisible()) {
        this.wasVisible = false;
        return;
      }
      const becameVisible = !this.wasVisible;
      this.wasVisible = true;
      if (becameVisible && (!this.machines.length || Date.now() - this.lastMachinesAt >= MACHINE_POLL_MS)) {
        this.refreshMachines(cx, !this.machine);
      }
      if (this.machines.length) {
        this.syncContext(cx, becameVisible && !this.machine);
      }
    });
    cx.timer.every(MACHINE_POLL_MS, (cx) => {
      if (!this.isPanelVisible()) return;
      this.refreshMachines(cx, false);
    });
  }

  close() {
    this.filterState?.release?.();
    this.promptState?.release?.();
    this.modeState?.release?.();
  }

  isPanelVisible() {
    if (window()?.visible === false) return false;
    const root = layout();
    const panel = findNode(root, "panel");
    const body = findNode(root, "panel-body");
    return Boolean(panel && !panel.hidden && body?.active === "sftp");
  }

  machineInfo(name) {
    return this.machines.find((m) => m.name === name) ?? null;
  }

  activeMachineInfo() {
    return this.machineInfo(this.machine);
  }

  resetTransientUi(clearFilter = false) {
    this.machineMenuOpen = false;
    if (this.prompt) {
      this.prompt = null;
      this.promptState?.blur?.();
      this.modeState?.blur?.();
    }
    if (clearFilter) this.filterState?.set_value("");
  }

  publishBusy() {
    const busy = this.transfers.filter((x) => x.status === "running" || x.status === "queued").length;
    if (shared(BUSY_KEY) !== busy) setShared(BUSY_KEY, busy);
  }

  refreshMachines(cx, initial = false) {
    if (this.machinesLoading) return;
    this.machinesLoading = true;
    cx.spawn(async (cx) => {
      try {
        const list = await loadHcMachines();
        this.machines = list;
        this.machinesLoaded = true;
        this.lastMachinesAt = Date.now();
        if (this.machinesError) {
          this.machinesError = false;
          this.error = null;
        }
        if (initial || !this.machine) {
          this.syncContext(cx, true);
        } else {
          cx.notify();
        }
      } catch (e) {
        this.machinesLoaded = true;
        if (initial) {
          this.machinesError = true;
          this.error = e.message || String(e);
          cx.notify();
        }
      } finally {
        this.machinesLoading = false;
      }
    });
  }

  syncContext(cx, force = false) {
    const space = spaces().find((s) => s.active);
    const spaceMachine = space?.machine ?? null;
    const spaceCwd = spaceMachine ? spaceLiveCwd(space) : null;

    if (space?.id !== this.lastSpaceId) {
      this.lastSpaceId = space?.id ?? null;
      this.lastSpaceCwd = spaceCwd;
      if (spaceMachine) {
        const switchingMachine = this.machine !== spaceMachine;
        this.resetTransientUi(true);
        this.manualMachine = false;
        this.manualDir = false;
        this.machine = spaceMachine;
        const target = spaceCwd || "~";
        if (switchingMachine) {
          this.entries = [];
          this.truncated = false;
          this.dir = target;
          this.dirLoaded = false;
        }
        this.loadDir(cx, target, { resetScroll: true });
        return;
      }
      // On a local space: close any stale remote prompt and keep or pick a connected SSH host.
      this.resetTransientUi(false);
      if (!this.machine && this.machines.length) {
        const preferred = this.machines.find((m) => !m.via && m.state === "connected") ?? this.machines[0];
        this.machine = preferred.name;
        this.dir = "~";
        this.dirLoaded = false;
        this.entries = [];
        this.truncated = false;
        this.loadDir(cx, "~", { resetScroll: true });
        return;
      }
      cx.notify();
    } else if (spaceMachine && !this.manualMachine && !this.manualDir && spaceCwd && spaceCwd !== this.lastSpaceCwd) {
      this.lastSpaceCwd = spaceCwd;
      if (spaceCwd !== this.dir) {
        this.resetTransientUi(true);
        this.loadDir(cx, spaceCwd, { resetScroll: true });
        return;
      }
    }

    if (force) {
      if (spaceMachine) {
        const switchingMachine = this.machine !== spaceMachine;
        this.resetTransientUi(switchingMachine);
        this.machine = spaceMachine;
        const target = spaceCwd || "~";
        if (switchingMachine) {
          this.entries = [];
          this.truncated = false;
          this.dir = target;
          this.dirLoaded = false;
        }
        this.loadDir(cx, target, { resetScroll: true });
      } else if (!this.machine && this.machines.length) {
        const preferred = this.machines.find((m) => !m.via && m.state === "connected") ?? this.machines[0];
        this.machine = preferred.name;
        this.dir = "~";
        this.dirLoaded = false;
        this.entries = [];
        this.truncated = false;
        this.loadDir(cx, "~", { resetScroll: true });
      } else {
        cx.notify();
      }
    }
  }

  loadDir(cx, targetDir = this.dir, opts = {}) {
    const { resetScroll = false, clearFilter = false, baseDir = "" } =
      typeof opts === "boolean" ? { resetScroll: opts } : opts;
    const machine = this.machine;
    if (!machine) {
      this.entries = [];
      this.truncated = false;
      this.dirLoaded = false;
      cx.notify();
      return;
    }
    const reqId = (this.loadSeq = (this.loadSeq ?? 0) + 1);
    this.loading = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const { dir, entries, truncated } = await listRemoteDir(machine, targetDir, baseDir);
        if (this.loadSeq !== reqId || this.machine !== machine) return;
        const dirChanged = dir !== this.dir;
        this.dir = dir;
        this.dirLoaded = true;
        this.entries = entries;
        this.truncated = truncated;
        this.error = null;
        if (clearFilter && dirChanged) this.filterState?.set_value("");
        if (resetScroll) this.listScroll?.scroll_to_item?.(0);
      } catch (e) {
        if (this.loadSeq !== reqId || this.machine !== machine) return;
        this.error = e.message || String(e);
      } finally {
        if (this.loadSeq === reqId) this.loading = false;
        cx.notify();
      }
    });
  }

  selectMachine(name, cx) {
    if (name === this.machine) {
      this.machineMenuOpen = false;
      cx.notify();
      return;
    }
    const space = spaces().find((s) => s.active);
    this.resetTransientUi(true);
    this.manualMachine = space?.machine !== name;
    this.manualDir = false;
    this.machine = name;
    this.dir = space?.machine === name ? spaceLiveCwd(space) || "~" : "~";
    this.dirLoaded = false;
    this.entries = [];
    this.truncated = false;
    this.loadDir(cx, this.dir, { resetScroll: true });
  }

  openDir(path, cx) {
    this.manualDir = true;
    this.resetTransientUi(false);
    this.loadDir(cx, path, { resetScroll: true, clearFilter: true, baseDir: this.dir });
  }

  syncToCwd(cx) {
    const space = spaces().find((s) => s.active);
    if (!space?.machine) return;
    const switchingMachine = this.machine !== space.machine;
    this.resetTransientUi(true);
    this.manualMachine = false;
    this.manualDir = false;
    this.machine = space.machine;
    const target = spaceLiveCwd(space) || "~";
    this.lastSpaceCwd = target;
    if (switchingMachine) {
      this.entries = [];
      this.truncated = false;
      this.dir = target;
      this.dirLoaded = false;
    }
    this.loadDir(cx, target, { resetScroll: true });
  }

  toggleDotfiles(cx) {
    this.dotfiles = !this.dotfiles;
    try {
      localStorage.setItem(DOTFILES_KEY, String(this.dotfiles));
    } catch {}
    cx.notify();
  }

  // Serialized transfer queue prevents filename collision races and SSH MaxStartups bursts.
  enqueueTransfer(kind, label, taskFn, cx) {
    const job = { id: ++this.transferSeq, kind, label, status: "queued", detail: "Waiting…" };
    const active = this.transfers.filter((x) => x.status === "running" || x.status === "queued");
    const finished = this.transfers.filter((x) => x.status !== "running" && x.status !== "queued").slice(0, 11);
    this.transfers = [job, ...active, ...finished];
    this.transferQueue.push({ job, taskFn });
    this.publishBusy();
    cx.notify();
    this.drainTransfers(cx);
  }

  drainTransfers(cx) {
    if (this.draining || !this.transferQueue.length) return;
    this.draining = true;
    cx.spawn(async (cx) => {
      try {
        while (this.transferQueue.length) {
          const item = this.transferQueue.shift();
          item.job.status = "running";
          item.job.detail = "";
          this.publishBusy();
          cx.notify();
          try {
            await item.taskFn(item.job, cx);
          } catch (e) {
            item.job.status = "error";
            item.job.detail = e.message || String(e);
            this.publishBusy();
            cx.notify();
          }
        }
      } finally {
        this.draining = false;
        this.publishBusy();
        cx.notify();
      }
    });
  }

  handleDrop(localPaths, remoteDir, cx, machineName = this.machine) {
    const now = Date.now();
    if (!localPaths?.length || now - this.lastDropAt < 80) return;
    this.lastDropAt = now;
    this.startUpload(localPaths, cx, remoteDir, machineName);
  }

  startUpload(localPaths, cx, remoteDir = this.dir, machineName = this.machine) {
    const info = this.machineInfo(machineName);
    if (!info || !localPaths?.length) return;
    const preserveMode = this.settings.preserveMode;
    for (const localPath of localPaths) {
      const name = localBaseName(localPath) || localPath;
      this.enqueueTransfer(
        "up",
        name,
        async (job, cx) => {
          try {
            const done = await uploadLocalPath(info, localPath, remoteDir, preserveMode);
            job.status = "done";
            job.detail = `→ ${done.name}`;
            notify({ title: "Uploaded", body: `${done.name} → ${info.name}:${done.remoteDir}`, level: "success" });
            if (this.machine === info.name && (this.dir === done.remoteDir || this.dir === remoteDir)) {
              this.loadDir(cx);
            }
          } catch (e) {
            const msg = e.message || String(e);
            job.status = "error";
            job.detail = msg;
            notify({ title: `Upload failed: ${name}`, body: msg, level: "error" });
          }
        },
        cx,
      );
    }
  }

  pickAndUpload(cx, remoteDir = this.dir, machineName = this.machine) {
    const targetMachine = machineName;
    const targetDir = remoteDir;
    if (!this.machineInfo(targetMachine)) return;
    if (this.machineMenuOpen) {
      this.machineMenuOpen = false;
      cx.notify();
    }
    cx.spawn(async (cx) => {
      try {
        const paths = await pickFiles({ prompt: "Upload", multiple: true });
        if (paths?.length) this.startUpload(paths, cx, targetDir, targetMachine);
      } catch (e) {
        if (this.machine === targetMachine) {
          this.error = e.message || String(e);
          cx.notify();
        } else {
          notify({ title: "Upload failed", body: e.message || String(e), level: "error" });
        }
      }
    });
  }

  pickAndUploadFolder(cx, remoteDir = this.dir, machineName = this.machine) {
    const targetMachine = machineName;
    const targetDir = remoteDir;
    if (!this.machineInfo(targetMachine)) return;
    if (this.machineMenuOpen) {
      this.machineMenuOpen = false;
      cx.notify();
    }
    cx.spawn(async (cx) => {
      try {
        const folder = await pickFolder({ prompt: "Upload folder" });
        if (folder) this.startUpload([folder], cx, targetDir, targetMachine);
      } catch (e) {
        if (this.machine === targetMachine) {
          this.error = e.message || String(e);
          cx.notify();
        } else {
          notify({ title: "Upload failed", body: e.message || String(e), level: "error" });
        }
      }
    });
  }

  startDownload(entry, localDir, cx) {
    const info = this.machineInfo(entry?.machine ?? this.machine);
    if (!info || !entry) return;
    this.enqueueTransfer(
      "down",
      entry.name,
      async (job) => {
        try {
          const done = await downloadRemotePath(info, entry.path, entry.name, localDir);
          job.status = "done";
          job.detail = `→ ${done.localDest}`;
          notify({ title: "Downloaded", body: done.localDest, level: "success" });
        } catch (e) {
          const msg = e.message || String(e);
          job.status = "error";
          job.detail = msg;
          notify({ title: `Download failed: ${entry.name}`, body: msg, level: "error" });
        }
      },
      cx,
    );
  }

  pickAndDownload(entry, cx) {
    if (!entry) return;
    const target = { ...entry, machine: entry.machine ?? this.machine };
    if (this.machineMenuOpen) {
      this.machineMenuOpen = false;
      cx.notify();
    }
    cx.spawn(async (cx) => {
      try {
        const chosen = await pickFolder({ prompt: "Download here" });
        if (chosen) this.startDownload(target, chosen, cx);
      } catch (e) {
        if (this.machine === target.machine) {
          this.error = e.message || String(e);
          cx.notify();
        } else {
          notify({ title: "Download failed", body: e.message || String(e), level: "error" });
        }
      }
    });
  }

  finishMutation(cx, machine, expectedDir, errorTitle, err = null) {
    if (err) {
      const msg = err.message || String(err);
      if (this.machine === machine) {
        this.error = msg;
        cx.notify();
      } else {
        notify({ title: errorTitle, body: msg, level: "error" });
      }
      return;
    }
    if (
      this.machine === machine &&
      (!expectedDir || this.dir === expectedDir || this.dir === "~" || expectedDir === "~")
    ) {
      this.loadDir(cx);
    }
  }

  openPrompt(kind, entry, cx) {
    const machine = entry?.machine ?? this.machine;
    if (!machine) return;
    this.machineMenuOpen = false;
    this.error = null;
    this.prompt = {
      kind,
      machine,
      dir: this.dir,
      entry: entry ? { ...entry, machine } : null,
      recursive: false,
    };
    if (kind === "mkdir") {
      this.promptState.set_value("");
      this.modeState.set_value(this.settings.defaultDirMode || "");
      this.promptState.focus();
    } else if (kind === "touch") {
      this.promptState.set_value("");
      this.modeState.set_value(this.settings.defaultFileMode || "");
      this.promptState.focus();
    } else if (kind === "rename" && entry) {
      this.promptState.set_value(entry.name);
      this.promptState.focus();
    } else if (kind === "cd") {
      this.promptState.set_value(this.dir || "~");
      this.promptState.focus();
    } else if (kind === "chmod" && entry) {
      this.modeState.set_value(shortMode(entry.mode) || (entry.dir ? "755" : "644"));
      this.modeState.focus();
    }
    cx.notify();
  }

  closePrompt(cx) {
    this.prompt = null;
    this.promptState?.blur?.();
    this.modeState?.blur?.();
    cx.notify();
  }

  submitPrompt(cx) {
    const p = this.prompt;
    if (!p || !p.machine || p.machine !== this.machine) {
      this.closePrompt(cx);
      return;
    }
    const machine = p.machine;
    const value = this.promptState.value().trim();
    const mode = this.modeState.value().trim();

    try {
      if (p.kind === "cd") {
        if (!value) return;
        this.closePrompt(cx);
        this.openDir(value, cx);
        return;
      }
      if (p.kind === "mkdir") {
        const clean = validateEntryName(value, "Folder");
        const validMode = normalizeMode(mode);
        const dir = p.dir;
        this.error = null;
        this.closePrompt(cx);
        cx.spawn(async (cx) => {
          try {
            const created = await remoteMkdir(machine, dir, clean, validMode);
            this.finishMutation(cx, machine, remoteParent(created), "Create folder failed");
          } catch (e) {
            this.finishMutation(cx, machine, dir, "Create folder failed", e);
          }
        });
        return;
      }
      if (p.kind === "touch") {
        const clean = validateEntryName(value, "File");
        const validMode = normalizeMode(mode);
        const dir = p.dir;
        this.error = null;
        this.closePrompt(cx);
        cx.spawn(async (cx) => {
          try {
            const created = await remoteCreateFile(machine, dir, clean, validMode);
            this.finishMutation(cx, machine, remoteParent(created), "Create file failed");
          } catch (e) {
            this.finishMutation(cx, machine, dir, "Create file failed", e);
          }
        });
        return;
      }
      if (p.kind === "rename" && p.entry) {
        const clean = validateEntryName(value, "Entry");
        if (clean === p.entry.name) {
          this.closePrompt(cx);
          return;
        }
        const oldPath = p.entry.path;
        const parentDir = remoteParent(oldPath);
        this.error = null;
        this.closePrompt(cx);
        cx.spawn(async (cx) => {
          try {
            await remoteRename(machine, oldPath, clean);
            this.finishMutation(cx, machine, parentDir, "Rename failed");
          } catch (e) {
            this.finishMutation(cx, machine, parentDir, "Rename failed", e);
          }
        });
        return;
      }
      if (p.kind === "chmod" && p.entry) {
        const validMode = normalizeMode(mode);
        if (!validMode) throw new Error("Permission mode is required (e.g. 644 or 755).");
        const targetPath = p.entry.path;
        const parentDir = remoteParent(targetPath);
        const recursive = Boolean(p.entry.dir && p.recursive);
        this.error = null;
        this.closePrompt(cx);
        cx.spawn(async (cx) => {
          try {
            await remoteChmod(machine, targetPath, validMode, recursive);
            this.finishMutation(cx, machine, parentDir, "Permission update failed");
          } catch (e) {
            this.finishMutation(cx, machine, parentDir, "Permission update failed", e);
          }
        });
      }
    } catch (e) {
      // Keep prompt open so the user can fix invalid input without retyping.
      this.error = e.message || String(e);
      cx.notify();
    }
  }

  confirmDelete(cx) {
    const p = this.prompt;
    const entry = p?.entry;
    const machine = p?.machine;
    if (!entry || !machine || machine !== this.machine) {
      this.closePrompt(cx);
      return;
    }
    const parentDir = remoteParent(entry.path);
    this.closePrompt(cx);
    cx.spawn(async (cx) => {
      try {
        await remoteDelete(machine, entry.path);
        this.finishMutation(cx, machine, parentDir, "Delete failed");
      } catch (e) {
        this.finishMutation(cx, machine, parentDir, "Delete failed", e);
      }
    });
  }

  consumeMenuAction(cx) {
    const req = shared(ACTION_KEY);
    if (!req || req.at === this.actionSeen) return;
    this.actionSeen = req.at;
    setShared(ACTION_KEY, null);
    const { op, entry } = req;
    if (!entry) return;
    const targetMachine = entry.machine || this.machine;
    if (op === "download") this.startDownload(entry, defaultDownloadsDir(), cx);
    else if (op === "download-to") this.pickAndDownload(entry, cx);
    else if (op === "upload-here") this.pickAndUpload(cx, entry.path, targetMachine);
    else if (op === "upload-folder-here") this.pickAndUploadFolder(cx, entry.path, targetMachine);
    else if (this.isPanelVisible() && targetMachine === this.machine) {
      if (op === "rename") this.openPrompt("rename", entry, cx);
      else if (op === "chmod") this.openPrompt("chmod", entry, cx);
      else if (op === "delete") this.openPrompt("delete", entry, cx);
    }
  }

  openRowMenu(entry, cx) {
    if (this.machineMenuOpen) {
      this.machineMenuOpen = false;
      cx?.notify?.();
    }
    const target = { ...entry, machine: entry.machine ?? this.machine };
    const via = Boolean(this.machineInfo(target.machine)?.via);
    const count = via ? 4 : target.dir ? 8 : 6;
    openOverlay({
      mod: "sftp",
      kind: "popup",
      width: 224,
      height: count * 30 + 18,
      props: { view: "menu", target, via },
    });
  }

  renderMenu() {
    const t = theme();
    const p = props();
    const entry = p?.target ?? this.menuTarget;
    if (!entry) return div();
    const via = Boolean(p?.via);
    const fire = (op) => {
      setShared(ACTION_KEY, { at: Date.now(), op, entry });
      closeOverlay(p?.overlay);
    };
    const modeLabel = shortMode(entry.mode);
    const items = [
      ...(!via
        ? [
            { id: "dl", icon: "download", label: "Download to Downloads", run: () => fire("download") },
            { id: "dl-to", icon: "folder", label: "Download to…", run: () => fire("download-to") },
            ...(entry.dir
              ? [
                  { id: "up-files", icon: "upload", label: "Upload files here…", run: () => fire("upload-here") },
                  {
                    id: "up-folder",
                    icon: "folder-plus",
                    label: "Upload folder here…",
                    run: () => fire("upload-folder-here"),
                  },
                ]
              : []),
          ]
        : []),
      { id: "rename", icon: "edit", label: "Rename", run: () => fire("rename") },
      {
        id: "chmod",
        icon: "shield",
        label: modeLabel ? `Permissions (${modeLabel})…` : "Permissions…",
        run: () => fire("chmod"),
      },
      {
        id: "copy",
        icon: "copy",
        label: "Copy remote path",
        run: (cx) => {
          cx.write_to_clipboard(entry.path);
          closeOverlay(p?.overlay);
        },
      },
      { id: "del", icon: "trash", label: "Delete", danger: true, run: () => fire("delete") },
    ];
    return v_flex()
      .id("sftp-menu")
      .w_full()
      .p(4)
      .gap(2)
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.popover)
      .text_color(t.foreground)
      .text_size(TEXT.small)
      .children(
        items.map((it) =>
          h_flex()
            .id(`sftp-menu-${it.id}`)
            .h(28)
            .px(8)
            .gap(8)
            .items_center()
            .rounded(5)
            .cursor_pointer()
            .text_color(it.danger ? t.ansi1 : t.foreground)
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => it.run(cx))
            .child(Icon(it.icon, 13).text_color(it.danger ? t.ansi1 : t.dim))
            .child(div().truncate().child(it.label)),
        ),
      );
  }

  renderSwitcher() {
    const t = theme();
    const root = layout();
    const body = findNode(root, "panel-body");
    const active = body?.active ?? "files";
    const busy = Number(shared(BUSY_KEY)) || 0;
    const pill = (id, label, icon, extra = null) => {
      const on = active === id;
      return h_flex()
        .id(`panel-switch-${id}`)
        .h(24)
        .px(8)
        .gap(5)
        .items_center()
        .rounded(6)
        .text_size(TEXT.caption)
        .cursor_pointer()
        .bg(on ? t.selected : t.background)
        .text_color(on ? t.foreground : t.dim)
        .hover((s) => s.bg(on ? t.selected : t.hover).text_color(t.foreground))
        .on_click(() => {
          run("layout.select", { stack: "panel-body", child: id });
          run("layout.show", { id: "panel" });
        })
        .child(Icon(icon, 12))
        .child(label)
        .when(Boolean(extra), (el) => el.child(extra));
    };
    return h_flex()
      .id("panel-switcher")
      .size_full()
      .px(6)
      .gap(4)
      .items_center()
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.background)
      .child(pill("files", "Files", "file"))
      .child(pill("changes", "Changes", "changes"))
      .child(
        pill(
          "sftp",
          "SFTP",
          "server",
          busy > 0 ? Icon("spinner", 11).text_color(t.accent).spin(SPIN_MS) : null,
        ),
      )
      .child(div().flex_1())
      .child(
        IconButton({
          id: "panel-switch-close",
          icon: "x",
          label: "Close panel",
          small: true,
          onClick: () => run("layout.hide", { id: "panel" }),
        }),
      );
  }

  renderMachineDropdown(t) {
    if (!this.machineMenuOpen || !this.machines.length) return null;
    return v_flex()
      .id("sftp-machine-list")
      .flex_none()
      .px(8)
      .py(6)
      .gap(2)
      .border_b(1)
      .border_color(t.border)
      .bg(t.raised)
      .children(
        this.machines.map((m) =>
          h_flex()
            .id(`sftp-m-${m.name}`)
            .h(26)
            .px(8)
            .gap(6)
            .items_center()
            .rounded(5)
            .cursor_pointer()
            .bg(m.name === this.machine ? t.selected : t.raised)
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.selectMachine(m.name, cx))
            .child(Icon("server", 12).text_color(m.state === "connected" ? t.ansi2 : t.dim))
            .child(div().flex_1().truncate().text_size(TEXT.small).child(m.name))
            .child(div().text_size(TEXT.badge).text_color(t.dim).child(m.via ? "via" : m.state)),
        ),
      );
  }

  renderModePresets(presets, allowClear, t) {
    const current = (this.modeState?.value() ?? "").trim();
    const chip = (val, label) => {
      const on = current === val;
      return div()
        .id(`sftp-mode-chip-${label}`)
        .px(6)
        .py(2)
        .rounded(4)
        .border_1()
        .border_color(on ? t.accent : t.border)
        .bg(on ? t.selected : t.background)
        .text_size(TEXT.badge)
        .text_color(on ? t.foreground : t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          this.modeState.set_value(on && allowClear ? "" : val);
          cx.notify();
        })
        .child(label);
    };
    return h_flex()
      .gap(4)
      .items_center()
      .when(allowClear, (el) => el.child(chip("", "umask")))
      .children(presets.map((m) => chip(m, m)));
  }

  renderPromptBar(t) {
    const p = this.prompt;
    if (!p) return null;
    const onEsc = (e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        this.closePrompt(cx);
      }
    };
    if (p.kind === "delete" && p.entry) {
      return h_flex()
        .id("sftp-delete-confirm")
        .flex_none()
        .px(10)
        .py(8)
        .gap(6)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .bg(t.raised)
        .on_key_down(onEsc)
        .child(div().flex_1().min_w(0).truncate().text_size(TEXT.small).child(`Delete "${p.entry.name}"?`))
        .child(TextButton({ id: "sftp-del-cancel", label: "Cancel", onClick: (cx) => this.closePrompt(cx) }))
        .child(TextButton({ id: "sftp-del-ok", label: "Delete", danger: true, onClick: (cx) => this.confirmDelete(cx) }));
    }
    if (p.kind === "chmod" && p.entry) {
      const presets = p.entry.dir ? ["700", "755", "775"] : ["600", "644", "755"];
      return v_flex()
        .id("sftp-chmod-bar")
        .flex_none()
        .px(10)
        .py(8)
        .gap(6)
        .border_b(1)
        .border_color(t.border)
        .bg(t.raised)
        .on_key_down(onEsc)
        .child(
          div()
            .truncate()
            .text_size(TEXT.caption)
            .text_color(t.dim)
            .child(`Permissions · ${p.entry.name}${p.entry.mode ? ` (${p.entry.mode})` : ""}`),
        )
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .child(div().w(72).flex_none().flex().child(TextField({ id: "sftp-chmod-input", state: this.modeState })))
            .child(this.renderModePresets(presets, false, t))
            .child(div().flex_1())
            .child(TextButton({ id: "sftp-chmod-ok", label: "Apply", primary: true, onClick: (cx) => this.submitPrompt(cx) }))
            .child(IconButton({ id: "sftp-chmod-cancel", icon: "x", label: "Cancel", small: true, onClick: (cx) => this.closePrompt(cx) })),
        )
        .when(Boolean(p.entry.dir), (el) =>
          el.child(
            h_flex()
              .gap(6)
              .items_center()
              .child(
                TextButton({
                  id: "sftp-chmod-recursive",
                  label: p.recursive ? "✓ Recursive (-R)" : "Recursive (-R)",
                  active: Boolean(p.recursive),
                  onClick: (cx) => {
                    this.prompt.recursive = !this.prompt.recursive;
                    cx.notify();
                  },
                }),
              ),
          ),
        );
    }
    const isCreate = p.kind === "mkdir" || p.kind === "touch";
    const label =
      p.kind === "cd" ? "Go to path" : p.kind === "mkdir" ? "New folder" : p.kind === "touch" ? "New file" : "Rename";
    const okLabel = p.kind === "cd" ? "Go" : "OK";
    const presets = p.kind === "mkdir" ? ["700", "755", "775"] : ["600", "644", "755"];
    return v_flex()
      .id("sftp-prompt-bar")
      .flex_none()
      .px(10)
      .py(8)
      .gap(6)
      .border_b(1)
      .border_color(t.border)
      .bg(t.raised)
      .on_key_down(onEsc)
      .child(div().text_size(TEXT.caption).text_color(t.dim).child(label))
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(TextField({ id: "sftp-prompt-input", state: this.promptState }))
          .child(TextButton({ id: "sftp-prompt-ok", label: okLabel, primary: true, onClick: (cx) => this.submitPrompt(cx) }))
          .child(IconButton({ id: "sftp-prompt-cancel", icon: "x", label: "Cancel", small: true, onClick: (cx) => this.closePrompt(cx) })),
      )
      .when(isCreate, (el) =>
        el.child(
          h_flex()
            .gap(6)
            .items_center()
            .child(div().text_size(TEXT.badge).text_color(t.dim).child("Mode"))
            .child(div().w(62).flex_none().flex().child(TextField({ id: "sftp-create-mode", state: this.modeState, height: 22 })))
            .child(this.renderModePresets(presets, true, t)),
        ),
      );
  }

  renderErrorBar(t) {
    if (!this.error) return null;
    return h_flex()
      .id("sftp-error-bar")
      .flex_none()
      .px(10)
      .py(6)
      .gap(6)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(div().flex_1().min_w(0).text_size(TEXT.small).whitespace_normal().text_color(t.ansi1).child(this.error))
      .child(
        IconButton({
          id: "sftp-error-dismiss",
          icon: "x",
          label: "Dismiss error",
          small: true,
          onClick: (cx) => {
            this.error = null;
            cx.notify();
          },
        }),
      );
  }

  renderRow(entry, t, via = false) {
    const mode = shortMode(entry.mode);
    const tipParts = [entry.path];
    if (entry.link) tipParts.push("symlink");
    if (entry.mode) tipParts.push(entry.mode);
    return h_flex()
      .id(`sftp-row-${entry.name}`)
      .h(28)
      .flex_none()
      .px(8)
      .gap(6)
      .min_w(0)
      .items_center()
      .rounded(6)
      .when(entry.dir, (el) => el.cursor_pointer())
      .tooltip(tipParts.join(" · "))
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (entry.dir) this.openDir(entry.path, cx);
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.openRowMenu(entry, cx);
      })
      .when(entry.dir, (el) =>
        el.on_drop((event, cx) => {
          cx.stop_propagation?.();
          this.handleDrop(event?.paths, entry.path, cx, entry.machine ?? this.machine);
        }),
      )
      .child(EntryIcon({ table: this.iconTable, name: entry.name, dir: entry.dir, t }))
      .child(
        h_flex()
          .flex_1()
          .min_w(0)
          .gap(4)
          .items_center()
          .child(div().min_w(0).truncate().text_size(TEXT.small).child(entry.name))
          .when(Boolean(entry.link), (el) =>
            el.child(div().flex_none().text_size(TEXT.badge).text_color(t.accent).child("↗")),
          ),
      )
      .when(!entry.dir, (el) =>
        el.child(div().flex_none().text_size(TEXT.badge).text_color(t.dim).child(formatSize(entry.size))),
      )
      .when(Boolean(mode), (el) =>
        el.child(div().flex_none().text_size(TEXT.badge).text_color(t.dim).child(mode)),
      )
      .child(
        IconButton({
          id: `sftp-dl-${entry.name}`,
          icon: "download",
          label: via ? "Downloads unavailable on --via hosts" : `Download ${entry.name} to Downloads`,
          small: true,
          disabled: via,
          onClick: (cx) => this.startDownload(entry, defaultDownloadsDir(), cx),
        }),
      );
  }

  renderTransfers(t) {
    if (!this.transfers.length) return null;
    const running = this.transfers.filter((x) => x.status === "running");
    const queued = this.transfers.filter((x) => x.status === "queued");
    const finished = this.transfers.filter((x) => x.status !== "running" && x.status !== "queued");
    const busyCount = running.length + queued.length;
    const hasFinished = finished.length > 0;
    const shown = [...running, ...queued, ...finished].slice(0, 4);
    return v_flex()
      .id("sftp-transfers")
      .flex_none()
      .max_h(120)
      .border_t(1)
      .border_color(t.border)
      .bg(t.raised)
      .px(8)
      .py(6)
      .gap(3)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            div()
              .text_size(TEXT.badge)
              .text_color(t.dim)
              .child(busyCount > 1 ? `Transfers · ${busyCount} active` : "Transfers"),
          )
          .when(hasFinished, (el) =>
            el.child(
              div()
                .id("sftp-clear-transfers")
                .cursor_pointer()
                .text_size(TEXT.badge)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click((_e, cx) => {
                  this.transfers = this.transfers.filter((x) => x.status === "running" || x.status === "queued");
                  cx.notify();
                })
                .child("Clear"),
            ),
          ),
      )
      .children(
        shown.map((job) =>
          h_flex()
            .id(`sftp-job-${job.id}`)
            .gap(6)
            .items_center()
            .text_size(TEXT.caption)
            .child(
              job.status === "running"
                ? Icon("spinner", 12).text_color(t.accent).spin(SPIN_MS)
                : job.status === "queued"
                  ? div().w(12).text_center().text_color(t.dim).child("·")
                  : job.status === "done"
                    ? Icon("check", 12).text_color(t.ansi2)
                    : Icon("x", 12).text_color(t.ansi1),
            )
            .child(div().text_color(t.dim).child(job.kind === "up" ? "↑" : "↓"))
            .child(div().truncate().max_w(140).child(job.label))
            .when(Boolean(job.detail), (el) =>
              el.child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_color(job.status === "error" ? t.ansi1 : t.dim)
                  .tooltip(job.detail)
                  .child(job.detail),
              ),
            ),
        ),
      );
  }

  renderPanel() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const info = this.activeMachineInfo();
    const query = (this.filterState?.value() ?? "").trim().toLowerCase();
    const visible = this.entries.filter((entry) => {
      if (!this.dotfiles && entry.name.startsWith(".")) return false;
      if (query && !entry.name.toLowerCase().includes(query)) return false;
      return true;
    });

    const root = Panel({ id: "sftp-panel" });

    // Header: SFTP + machine selector + Upload + New File + New Folder + Refresh
    root.child(
      PanelHeader()
        .child(div().flex_none().font_medium().child("SFTP"))
        .child(
          h_flex()
            .id("sftp-machine-picker")
            .h(22)
            .px(6)
            .gap(4)
            .items_center()
            .rounded(5)
            .border_1()
            .border_color(t.border)
            .text_size(TEXT.caption)
            .text_color(info ? t.foreground : t.dim)
            .when(this.machines.length > 0, (el) =>
              el
                .cursor_pointer()
                .hover((s) => s.bg(t.hover))
                .on_click((_e, cx) => {
                  this.machineMenuOpen = !this.machineMenuOpen;
                  cx.notify();
                }),
            )
            .child(Icon("server", 11).text_color(info?.state === "connected" ? t.ansi2 : t.dim))
            .child(div().max_w(90).truncate().child(this.machine ?? "No host"))
            .child(Icon("chevron-down", 10).text_color(t.dim)),
        )
        .child(div().flex_1())
        .child(
          IconButton({
            id: "sftp-upload",
            icon: "upload",
            label: "Upload files…",
            disabled: !info || info.via,
            onClick: (cx) => this.pickAndUpload(cx),
          }),
        )
        .child(
          IconButton({
            id: "sftp-touch",
            icon: "file-plus",
            label: "New file",
            disabled: !info,
            onClick: (cx) => this.openPrompt("touch", null, cx),
          }),
        )
        .child(
          IconButton({
            id: "sftp-mkdir",
            icon: "folder-plus",
            label: "New folder",
            disabled: !info,
            onClick: (cx) => this.openPrompt("mkdir", null, cx),
          }),
        )
        .child(
          IconButton({
            id: "sftp-refresh",
            icon: "refresh",
            label: "Refresh",
            disabled: !info,
            spinning: this.loading,
            onClick: (cx) => this.loadDir(cx),
          }),
        ),
    );

    const dropdown = this.renderMachineDropdown(t);
    if (dropdown) root.child(dropdown);

    // Path & navigation bar (click path to jump directly)
    if (info) {
      root.child(
        h_flex()
          .id("sftp-pathbar")
          .h(30)
          .flex_none()
          .px(6)
          .gap(3)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(
            IconButton({
              id: "sftp-up",
              icon: "arrow-up",
              label: "Parent folder",
              small: true,
              disabled: !this.dir || this.dir === "/" || !this.dir.startsWith("/"),
              onClick: (cx) => this.openDir(remoteParent(this.dir), cx),
            }),
          )
          .child(
            IconButton({
              id: "sftp-home",
              icon: "home",
              label: "Home folder",
              small: true,
              onClick: (cx) => this.openDir("~", cx),
            }),
          )
          .when(Boolean(space?.machine), (el) =>
            el.child(
              IconButton({
                id: "sftp-sync-cwd",
                icon: "terminal",
                label: "Sync to active terminal cwd",
                small: true,
                onClick: (cx) => this.syncToCwd(cx),
              }),
            ),
          )
          .child(
            div()
              .id("sftp-dir-label")
              .flex_1()
              .min_w(0)
              .truncate()
              .px(5)
              .py(2)
              .rounded(4)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .text_size(TEXT.caption)
              .text_color(t.muted)
              .tooltip(`${this.dir} · Click to jump to path`)
              .on_click((_e, cx) => this.openPrompt("cd", null, cx))
              .child(this.dir),
          )
          .child(
            IconButton({
              id: "sftp-dotfiles",
              icon: this.dotfiles ? "eye" : "eye-off",
              label: this.dotfiles ? "Hide dotfiles" : "Show dotfiles",
              small: true,
              onClick: (cx) => this.toggleDotfiles(cx),
            }),
          ),
      );

      // Filter row
      root.child(
        h_flex()
          .id("sftp-filter-row")
          .flex_none()
          .px(8)
          .py(6)
          .gap(4)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(TextField({ id: "sftp-filter", state: this.filterState }))
          .when(Boolean(query), (el) =>
            el.child(
              IconButton({
                id: "sftp-filter-clear",
                icon: "x",
                label: "Clear filter",
                small: true,
                onClick: (cx) => {
                  this.filterState?.set_value("");
                  cx.notify();
                },
              }),
            ),
          ),
      );
    }

    const promptBar = this.renderPromptBar(t);
    if (promptBar) root.child(promptBar);

    const errorBar = this.renderErrorBar(t);
    if (errorBar) root.child(errorBar);

    // Directory list + drag-and-drop upload zone
    const body = v_flex()
      .id("sftp-list")
      .flex_1()
      .min_h(0)
      .min_w(0)
      .overflow_y_scrollbar()
      .track_scroll(this.listScroll)
      .p(6)
      .gap(1)
      .on_drop((event, cx) => {
        this.handleDrop(event?.paths, this.dir, cx, this.machine);
      });

    if ((!this.machinesLoaded || this.machinesLoading) && !this.machines.length) {
      body.child(Message("Loading…"));
    } else if (!this.machines.length) {
      body.child(
        Message(
          this.error
            ? "Could not load remote machines."
            : "No remote machines configured in hc. Add one with Add machine.",
        ),
      );
    } else if (!info) {
      body.child(Message("Select a remote machine above."));
    } else if (this.loading && !this.entries.length) {
      body.child(Message("Loading…"));
    } else if (this.error && !this.dirLoaded) {
      body.child(Message("Could not load folder."));
    } else {
      if (!visible.length) {
        body.child(Message(query ? "No matching files." : "Empty folder."));
      } else {
        body.children(visible.map((entry) => this.renderRow(entry, t, Boolean(info.via))));
        if (this.truncated) {
          body.child(
            div()
              .flex_none()
              .px(8)
              .pt(6)
              .text_size(TEXT.badge)
              .text_color(t.ansi3)
              .child(`Showing first ${this.entries.length} items.`),
          );
        }
      }
      body.child(
        h_flex()
          .flex_none()
          .px(8)
          .pt(8)
          .pb(4)
          .gap(6)
          .items_center()
          .justify_between()
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(TEXT.badge)
              .text_color(t.dim)
              .child(
                info.via
                  ? "Right-click to rename, chmod, or delete"
                  : "Drop files/folders here · Right-click for more",
              ),
          )
          .when(!info.via, (el) =>
            el.child(
              div()
                .id("sftp-upload-folder-link")
                .flex_none()
                .cursor_pointer()
                .text_size(TEXT.badge)
                .text_color(t.accent)
                .hover((s) => s.opacity(0.8))
                .on_click((_e, cx) => this.pickAndUploadFolder(cx))
                .child("Upload folder…"),
            ),
          ),
      );
    }

    root.child(body);

    const transfers = this.renderTransfers(t);
    if (transfers) root.child(transfers);

    return root;
  }

  render() {
    if (this.viewRole === "toggle") return div();
    if (this.viewRole === "menu") return this.renderMenu();
    if (this.viewRole === "switcher") return this.renderSwitcher();
    return this.renderPanel();
  }
}

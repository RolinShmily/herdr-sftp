// SFTP / SCP transfer and remote directory engine backed by hc machine metadata and OpenSSH.
import { appHome, exec, hc, home, readTextFile, window } from "herdr";

const TRANSFER_TIMEOUT_MS = 600000;
const MODE_RE = /^[0-7]{3,4}$/;

export const DEFAULT_SETTINGS = {
  // "auto": omit -p on Windows (use remote umask), keep -p on Linux/macOS.
  preserveMode: "auto",
  // Empty string means follow the remote machine's umask.
  defaultFileMode: "",
  defaultDirMode: "",
};

export async function loadSftpSettings() {
  try {
    const raw = await readTextFile(`${appHome()}/mods/sftp/mod.json`);
    const parsed = raw ? JSON.parse(raw) : {};
    const s = parsed?.settings && typeof parsed.settings === "object" ? parsed.settings : {};
    return {
      preserveMode: s.preserveMode === true || s.preserveMode === false ? s.preserveMode : "auto",
      defaultFileMode: typeof s.defaultFileMode === "string" ? s.defaultFileMode.trim() : "",
      defaultDirMode: typeof s.defaultDirMode === "string" ? s.defaultDirMode.trim() : "",
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function normalizeMode(raw) {
  const clean = String(raw ?? "").trim();
  if (!clean) return "";
  if (!MODE_RE.test(clean)) {
    throw new Error(`Invalid octal permission "${clean}" (expected 3 or 4 octal digits, e.g. 644 or 0755).`);
  }
  return clean;
}

export function validateEntryName(raw, kind = "Entry") {
  const clean = String(raw ?? "").trim();
  if (!clean || clean.includes("/") || /[\0\r\n]/.test(clean) || clean === "." || clean === "..") {
    throw new Error(`${kind} name cannot be empty or contain '/' or line breaks.`);
  }
  return clean;
}

export function shortMode(mode) {
  if (!mode) return "";
  const clean = String(mode).trim();
  if (clean.length === 4 && clean.startsWith("0")) return clean.slice(1);
  return clean;
}

export function remoteJoin(dir, name) {
  const cleanDir = (dir || "/").replace(/\/+$/, "");
  return cleanDir ? `${cleanDir}/${name}` : `/${name}`;
}

export function remoteParent(dir) {
  const clean = (dir || "/").replace(/\/+$/, "");
  if (!clean || clean === "/") return "/";
  if (!clean.startsWith("/")) return clean;
  const cut = clean.lastIndexOf("/");
  return cut <= 0 ? "/" : clean.slice(0, cut);
}

const WIN_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeLocalName(name, isWin = window()?.platform === "windows") {
  let clean = String(name ?? "").replace(/\//g, "_");
  if (!isWin) return clean || "download";
  clean = clean.replace(/[<>:"\\|?*\x00-\x1f]/g, "_").replace(/[. ]+$/, "");
  if (!clean || clean === "." || clean === "..") return "download";
  const head = clean.split(".")[0];
  if (WIN_RESERVED_RE.test(head)) return `_${clean}`;
  return clean;
}

export function formatScpTarget(target, remotePath) {
  const raw = String(target ?? "").trim();
  if (!raw) throw new Error("Missing SSH target host.");
  if (raw.includes("[") && raw.includes("]")) return `${raw}:${remotePath}`;
  const at = raw.lastIndexOf("@");
  if (at !== -1) {
    const user = raw.slice(0, at);
    const host = raw.slice(at + 1);
    return host.includes(":") ? `${user}@[${host}]:${remotePath}` : `${raw}:${remotePath}`;
  }
  return raw.includes(":") ? `[${raw}]:${remotePath}` : `${raw}:${remotePath}`;
}

// Escapes OpenSSH SFTP-mode remote_glob metacharacters without backslashes (Windows scp turns \ into /).
export function escapeScpRemoteSource(remotePath) {
  return String(remotePath ?? "").replace(/[[*?]/g, "[$&]");
}

export function localBaseName(path) {
  return String(path ?? "")
    .replace(/[\\/]+$/, "")
    .split(/[\\/]/)
    .pop();
}

export function splitName(name) {
  if (!name || (name.startsWith(".") && name.indexOf(".", 1) === -1)) return { stem: name, ext: "" };
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return { stem: name, ext: "" };
  return { stem: name.slice(0, dot), ext: name.slice(dot) };
}

export function defaultDownloadsDir() {
  const h = home();
  const win = window()?.platform === "windows";
  const sep = win ? "\\" : "/";
  const clean = h.replace(/[\\/]+$/, "");
  return `${clean}${sep}Downloads`;
}

// Single-quoted PowerShell literal; doubles ASCII and curly single quotes that PS treats as quotes.
function psQuote(value) {
  return `'${String(value ?? "").replace(/['‘’‚‛]/g, "$&$&")}'`;
}

// Reads configured machines from herdr-core (ignoring temporary sandboxes).
export async function loadHcMachines() {
  const res = await hc(["machine", "ls", "--json"]);
  if (res.code !== 0) {
    throw new Error(res.stderr?.trim() || "Failed to list hc machines.");
  }
  const parsed = JSON.parse(res.stdout || "{}");
  const list = Array.isArray(parsed.machines) ? parsed.machines : [];
  return list
    .filter((m) => !m.temporary)
    .map((m) => ({
      name: m.name,
      target: m.target || m.name,
      host: m.host || m.name,
      state: m.state || "unknown",
      via: Boolean(m.via),
    }));
}

// Lists one remote directory in a single fast round-trip over hc's open connection.
const LIST_SCRIPT = `
target="$1"
base="$2"
if [ -z "$target" ] || [ "$target" = "~" ]; then
  target="$HOME"
else
  case "$target" in
    "~/"*) target="$HOME/\${target#~/}" ;;
    /*) ;;
    *)
      if [ -n "$base" ] && [ "$base" != "~" ]; then
        case "$base" in
          "~/"*) base="$HOME/\${base#~/}" ;;
        esac
        target="\${base%/}/$target"
      fi
      ;;
  esac
fi
cd -- "$target" 2>/dev/null || { echo "Cannot open directory: $target" >&2; exit 1; }
pwd_now=$(pwd -P 2>/dev/null || pwd)
printf "__PWD__\\t%s\\0" "$pwd_now"
if command -v python3 >/dev/null 2>&1; then
  python3 -c '
import os, sys, stat
names = sorted(os.listdir("."), key=lambda s: s.lower())
limit = 1000
for i, name in enumerate(names):
    if i >= limit:
        sys.stdout.write("__TRUNCATED__\\t1\\0")
        break
    is_link = "1" if os.path.islink(name) else "0"
    try:
        st = os.stat(name)
    except OSError:
        try:
            st = os.lstat(name)
        except OSError:
            continue
    k = "d" if stat.S_ISDIR(st.st_mode) else "f"
    md = f"{stat.S_IMODE(st.st_mode):04o}"
    sys.stdout.write(f"{k}\\t{is_link}\\t{st.st_size}\\t{int(st.st_mtime)}\\t{md}\\t{name}\\0")
'
else
  n=0
  for p in ./* ./.[!.]* ./..?*; do
    [ -e "$p" ] || [ -L "$p" ] || continue
    if [ "$n" -ge 500 ]; then
      printf "__TRUNCATED__\\t1\\0"
      break
    fi
    name=\${p#./}
    [ -d "$p" ] && k=d || k=f
    [ -L "$p" ] && lk=1 || lk=0
    sz=$(stat -L -c %s "$p" 2>/dev/null || stat -L -f %z "$p" 2>/dev/null || stat -c %s "$p" 2>/dev/null || stat -f %z "$p" 2>/dev/null || echo 0)
    mt=$(stat -L -c %Y "$p" 2>/dev/null || stat -L -f %m "$p" 2>/dev/null || stat -c %Y "$p" 2>/dev/null || stat -f %m "$p" 2>/dev/null || echo 0)
    md=$(stat -L -c %04a "$p" 2>/dev/null || stat -L -f %Lp "$p" 2>/dev/null || stat -c %04a "$p" 2>/dev/null || stat -f %Lp "$p" 2>/dev/null || echo "")
    printf "%s\\t%s\\t%s\\t%s\\t%s\\t%s\\0" "$k" "$lk" "$sz" "$mt" "$md" "$name"
    n=$((n+1))
  done
fi
`;

export async function listRemoteDir(machine, dir, baseDir = "") {
  const res = await exec("sh", ["-c", LIST_SCRIPT, "sftp-ls", dir || "~", baseDir || ""], {
    on: machine,
    timeout: 15000,
  });
  if (res.code !== 0) {
    throw new Error(res.stderr?.trim() || `Cannot list ${dir || "~"} on ${machine}`);
  }
  const records = res.stdout.split("\0").filter(Boolean);
  let resolvedDir = dir || "/";
  let truncated = false;
  const entries = [];
  for (const rec of records) {
    const parts = rec.split("\t");
    if (parts[0] === "__PWD__") {
      resolvedDir = parts[1] || resolvedDir;
      continue;
    }
    if (parts[0] === "__TRUNCATED__") {
      truncated = true;
      continue;
    }
    if (parts.length < 6) continue;
    const [kind, linkFlag, sizeStr, mtimeStr, modeStr, ...rest] = parts;
    const name = rest.join("\t");
    if (!name || name === "." || name === "..") continue;
    entries.push({
      machine,
      name,
      dir: kind === "d",
      link: linkFlag === "1",
      size: Number(sizeStr) || 0,
      mtime: Number(mtimeStr) || 0,
      mode: modeStr || "",
      path: remoteJoin(resolvedDir, name),
    });
  }
  entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  return { dir: resolvedDir, entries, truncated };
}

const EXPAND_REMOTE_DIR = `
dir="$1"
if [ -z "$dir" ] || [ "$dir" = "~" ]; then
  dir="$HOME"
else
  case "$dir" in
    "~/"*) dir="$HOME/\${dir#~/}" ;;
  esac
fi
`;

// Picks a non-colliding remote destination path inside remoteDir (never overwrites).
const UNIQUE_REMOTE_SCRIPT = `${EXPAND_REMOTE_DIR}
prefix="\${dir%/}"; stem="$2"; ext="$3"
cand="$stem$ext"
if [ ! -e "$prefix/$cand" ] && [ ! -L "$prefix/$cand" ]; then
  printf "%s" "$prefix/$cand"
  exit 0
fi
i=1
while [ "$i" -lt 1000 ]; do
  cand="$stem ($i)$ext"
  if [ ! -e "$prefix/$cand" ] && [ ! -L "$prefix/$cand" ]; then
    printf "%s" "$prefix/$cand"
    exit 0
  fi
  i=$((i+1))
done
echo "Too many existing copies of $stem$ext" >&2
exit 1
`;

export async function uniqueRemotePath(machine, remoteDir, name) {
  const { stem, ext } = splitName(name);
  const res = await exec(
    "sh",
    ["-c", UNIQUE_REMOTE_SCRIPT, "sftp-uniq", remoteDir || "~", stem, ext],
    {
      on: machine,
      timeout: 10000,
    },
  );
  if (res.code !== 0 || !res.stdout) {
    throw new Error(res.stderr?.trim() || `Failed to choose destination for ${name}`);
  }
  return res.stdout;
}

// Picks a non-colliding local destination path inside localDir and ensures localDir exists.
export async function uniqueLocalPath(localDir, name) {
  const isWin = window()?.platform === "windows";
  const safeName = sanitizeLocalName(name, isWin);
  const { stem, ext } = splitName(safeName);
  if (isWin) {
    const body = [
      "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)",
      "& { param($dir,$stem,$ext)",
      "  New-Item -ItemType Directory -Force -Path $dir | Out-Null",
      "  $cand = Join-Path $dir ($stem + $ext)",
      "  if (-not (Test-Path -LiteralPath $cand)) { [Console]::Write($cand); exit 0 }",
      "  for ($i = 1; $i -lt 1000; $i++) {",
      "    $cand = Join-Path $dir ($stem + ' (' + $i + ')' + $ext)",
      "    if (-not (Test-Path -LiteralPath $cand)) { [Console]::Write($cand); exit 0 }",
      "  }",
      "  exit 1",
      `} ${psQuote(localDir)} ${psQuote(stem)} ${psQuote(ext)}`,
    ].join("\n");
    const res = await exec("powershell", ["-NoProfile", "-Command", body], {
      timeout: 10000,
    });
    if (res.code !== 0 || !res.stdout) {
      throw new Error(res.stderr?.trim() || `Cannot prepare local path in ${localDir}`);
    }
    return res.stdout.replace(/\r?\n$/, "");
  }
  const sh = `
mkdir -p -- "$1" || exit 1
dir="\${1%/}"; stem="$2"; ext="$3"
cand="$dir/$stem$ext"
if [ ! -e "$cand" ] && [ ! -L "$cand" ]; then printf "%s" "$cand"; exit 0; fi
i=1
while [ "$i" -lt 1000 ]; do
  cand="$dir/$stem ($i)$ext"
  if [ ! -e "$cand" ] && [ ! -L "$cand" ]; then printf "%s" "$cand"; exit 0; fi
  i=$((i+1))
done
exit 1
`;
  const res = await exec("sh", ["-c", sh, "local-uniq", localDir, stem, ext], { timeout: 10000 });
  if (res.code !== 0 || !res.stdout) {
    throw new Error(res.stderr?.trim() || `Cannot prepare local path in ${localDir}`);
  }
  return res.stdout.replace(/\r?\n$/, "");
}

function assertSshMachine(machineInfo) {
  if (!machineInfo) throw new Error("No remote machine selected.");
  if (machineInfo.via) {
    throw new Error(
      `Machine "${machineInfo.name}" uses a custom --via command rather than SSH, so scp/sftp cannot connect directly.`,
    );
  }
}

function uploadScpOpts(preserveMode) {
  const preserve =
    preserveMode === true || (preserveMode !== false && window()?.platform !== "windows");
  return ["-r", ...(preserve ? ["-p"] : []), "-o", "BatchMode=yes", "-o", "ConnectTimeout=15"];
}

export async function uploadLocalPath(machineInfo, localPath, remoteDir, preserveMode = "auto") {
  assertSshMachine(machineInfo);
  const name = localBaseName(localPath);
  if (!name) throw new Error(`Invalid local path: ${localPath}`);
  const remoteDest = await uniqueRemotePath(machineInfo.name, remoteDir, name);
  const res = await exec(
    "scp",
    [...uploadScpOpts(preserveMode), "--", localPath, formatScpTarget(machineInfo.target, remoteDest)],
    { timeout: TRANSFER_TIMEOUT_MS },
  );
  if (res.code !== 0) {
    throw new Error(res.stderr?.trim() || `scp upload failed (exit ${res.code})`);
  }
  return {
    name: remoteDest.split("/").pop(),
    remoteDest,
    remoteDir: remoteParent(remoteDest),
  };
}

export async function downloadRemotePath(machineInfo, remotePath, name, localDir) {
  assertSshMachine(machineInfo);
  const localDest = await uniqueLocalPath(localDir, name);
  const remoteSrc = formatScpTarget(machineInfo.target, escapeScpRemoteSource(remotePath));
  const res = await exec(
    "scp",
    ["-r", "-p", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", "--", remoteSrc, localDest],
    { timeout: TRANSFER_TIMEOUT_MS },
  );
  if (res.code !== 0) {
    throw new Error(res.stderr?.trim() || `scp download failed (exit ${res.code})`);
  }
  return { name: localBaseName(localDest), localDest };
}

export async function remoteMkdir(machine, remoteDir, folderName, mode = "") {
  const clean = validateEntryName(folderName, "Folder");
  const validMode = normalizeMode(mode);
  const script = validMode
    ? `${EXPAND_REMOTE_DIR}dest="\${dir%/}/$2"\nif [ -e "$dest" ] || [ -L "$dest" ]; then echo "Already exists" >&2; exit 1; fi\nmkdir -m "$3" -- "$dest" && printf "%s" "$dest"`
    : `${EXPAND_REMOTE_DIR}dest="\${dir%/}/$2"\nif [ -e "$dest" ] || [ -L "$dest" ]; then echo "Already exists" >&2; exit 1; fi\nmkdir -- "$dest" && printf "%s" "$dest"`;
  const args = validMode
    ? ["-c", script, "sftp-mkdir", remoteDir || "~", clean, validMode]
    : ["-c", script, "sftp-mkdir", remoteDir || "~", clean];
  const res = await exec("sh", args, { on: machine, timeout: 10000 });
  if (res.code !== 0) throw new Error(res.stderr?.trim() || "Failed to create folder.");
  return res.stdout || remoteJoin(remoteDir, clean);
}

// Creates a new empty file without overwriting existing targets.
// When an explicit mode is given, creates under umask 077 first to avoid a permissive race window.
export async function remoteCreateFile(machine, remoteDir, fileName, mode = "") {
  const clean = validateEntryName(fileName, "File");
  const validMode = normalizeMode(mode);
  const script = validMode
    ? `${EXPAND_REMOTE_DIR}dest="\${dir%/}/$2"\nif [ -e "$dest" ] || [ -L "$dest" ]; then echo "Already exists" >&2; exit 1; fi\n(umask 077 && : > "$dest") && chmod "$3" -- "$dest" && printf "%s" "$dest"`
    : `${EXPAND_REMOTE_DIR}dest="\${dir%/}/$2"\nif [ -e "$dest" ] || [ -L "$dest" ]; then echo "Already exists" >&2; exit 1; fi\n: > "$dest" && printf "%s" "$dest"`;
  const args = validMode
    ? ["-c", script, "sftp-touch", remoteDir || "~", clean, validMode]
    : ["-c", script, "sftp-touch", remoteDir || "~", clean];
  const res = await exec("sh", args, { on: machine, timeout: 10000 });
  if (res.code !== 0) throw new Error(res.stderr?.trim() || "Failed to create file.");
  return res.stdout || remoteJoin(remoteDir, clean);
}

function assertRemoteTargetPath(targetPath, action) {
  const raw = String(targetPath ?? "");
  if (!raw || !raw.startsWith("/") || !raw.replace(/\/+$/, "")) {
    throw new Error(`Refusing to ${action} root or non-absolute path.`);
  }
}

export async function remoteChmod(machine, targetPath, mode, recursive = false) {
  assertRemoteTargetPath(targetPath, "chmod");
  const validMode = normalizeMode(mode);
  if (!validMode) throw new Error("Permission mode is required (e.g. 644 or 755).");
  const script = recursive ? 'chmod -R "$1" -- "$2"' : 'chmod "$1" -- "$2"';
  const res = await exec("sh", ["-c", script, "sftp-chmod", validMode, targetPath], {
    on: machine,
    timeout: 30000,
  });
  if (res.code !== 0) throw new Error(res.stderr?.trim() || "Failed to change permissions.");
}

export async function remoteRename(machine, oldPath, newName) {
  assertRemoteTargetPath(oldPath, "rename");
  const clean = validateEntryName(newName, "Entry");
  const newPath = remoteJoin(remoteParent(oldPath), clean);
  if (newPath === oldPath) return newPath;
  const res = await exec(
    "sh",
    [
      "-c",
      'if [ -e "$2" ] || [ -L "$2" ]; then echo "Target already exists" >&2; exit 1; fi; mv -- "$1" "$2"',
      "sftp-mv",
      oldPath,
      newPath,
    ],
    { on: machine, timeout: 10000 },
  );
  if (res.code !== 0) throw new Error(res.stderr?.trim() || "Failed to rename.");
  return newPath;
}

export async function remoteDelete(machine, targetPath) {
  assertRemoteTargetPath(targetPath, "delete");
  const res = await exec("sh", ["-c", 'rm -rf -- "$1"', "sftp-rm", targetPath], {
    on: machine,
    timeout: 30000,
  });
  if (res.code !== 0) throw new Error(res.stderr?.trim() || "Failed to delete.");
}

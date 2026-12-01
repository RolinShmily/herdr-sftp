import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MOD_DIR = resolve(ROOT, "mods", "sftp");

const transferRaw = readFileSync(resolve(MOD_DIR, "transfer.js"), "utf8");
const stubbedTransfer = transferRaw.replace(
  /^import\s+\{[^}]+\}\s+from\s+"herdr";/m,
  [
    'const window = () => ({ platform: "windows" });',
    'const appHome = () => "";',
    'const exec = async () => { throw new Error("exec should not run in unit tests"); };',
    "const hc = null;",
    'const home = () => "C:\\\\Users\\\\Test";',
    "const readTextFile = null;",
  ].join("\n"),
);
const transfer = await import(`data:text/javascript;base64,${Buffer.from(stubbedTransfer).toString("base64")}`);

test("normalizeMode validates 3- and 4-digit octal modes", () => {
  assert.equal(transfer.normalizeMode(""), "");
  assert.equal(transfer.normalizeMode("  "), "");
  assert.equal(transfer.normalizeMode("644"), "644");
  assert.equal(transfer.normalizeMode("0755"), "0755");
  assert.equal(transfer.normalizeMode(" 600 "), "600");
  assert.throws(() => transfer.normalizeMode("888"));
  assert.throws(() => transfer.normalizeMode("64"));
  assert.throws(() => transfer.normalizeMode("00755"));
  assert.throws(() => transfer.normalizeMode("u+x"));
});

test("validateEntryName rejects unsafe entry names", () => {
  assert.equal(transfer.validateEntryName(" notes.md "), "notes.md");
  assert.equal(transfer.validateEntryName("[slug].astro"), "[slug].astro");
  assert.throws(() => transfer.validateEntryName(""));
  assert.throws(() => transfer.validateEntryName("   "));
  assert.throws(() => transfer.validateEntryName("."));
  assert.throws(() => transfer.validateEntryName(".."));
  assert.throws(() => transfer.validateEntryName("a/b"));
  assert.throws(() => transfer.validateEntryName("a\nb"));
  assert.throws(() => transfer.validateEntryName("a\rb"));
  assert.throws(() => transfer.validateEntryName("a\0b"));
});

test("shortMode, remoteJoin, and remoteParent handle root and tilde paths", () => {
  assert.equal(transfer.shortMode("0755"), "755");
  assert.equal(transfer.shortMode("4755"), "4755");
  assert.equal(transfer.shortMode(""), "");

  assert.equal(transfer.remoteJoin("/", "etc"), "/etc");
  assert.equal(transfer.remoteJoin("/home/u/", "docs"), "/home/u/docs");

  assert.equal(transfer.remoteParent("/"), "/");
  assert.equal(transfer.remoteParent("/home"), "/");
  assert.equal(transfer.remoteParent("/home/u/proj/"), "/home/u");
  assert.equal(transfer.remoteParent("~"), "~");
});

test("sanitizeLocalName handles Windows illegal characters and reserved names", () => {
  assert.equal(transfer.sanitizeLocalName("12:00:00.log", true), "12_00_00.log");
  assert.equal(transfer.sanitizeLocalName("a*b?c<d>e|f.txt", true), "a_b_c_d_e_f.txt");
  assert.equal(transfer.sanitizeLocalName("CON.tar.gz", true), "_CON.tar.gz");
  assert.equal(transfer.sanitizeLocalName("nul", true), "_nul");
  assert.equal(transfer.sanitizeLocalName("report.md . ", true), "report.md");
  assert.equal(transfer.sanitizeLocalName("...", true), "download");
  assert.equal(transfer.sanitizeLocalName("[slug].astro", true), "[slug].astro");

  // POSIX preserves colons and trailing spaces.
  assert.equal(transfer.sanitizeLocalName("12:00:00.log ", false), "12:00:00.log ");
});

test("formatScpTarget brackets IPv6 addresses without breaking aliases", () => {
  assert.equal(transfer.formatScpTarget("dep", "/tmp/a"), "dep:/tmp/a");
  assert.equal(transfer.formatScpTarget("user@host", "/tmp/a"), "user@host:/tmp/a");
  assert.equal(transfer.formatScpTarget("2001:db8::1", "/tmp/a"), "[2001:db8::1]:/tmp/a");
  assert.equal(transfer.formatScpTarget("user@2001:db8::1", "/tmp/a"), "user@[2001:db8::1]:/tmp/a");
  assert.equal(transfer.formatScpTarget("[2001:db8::1]", "/tmp/a"), "[2001:db8::1]:/tmp/a");
  assert.throws(() => transfer.formatScpTarget("  ", "/tmp/a"));
});

test("escapeScpRemoteSource escapes glob metacharacters without backslashes", () => {
  assert.equal(transfer.escapeScpRemoteSource("/a/[slug].astro"), "/a/[[]slug].astro");
  assert.equal(transfer.escapeScpRemoteSource("/a/b*c?d[1]/x"), "/a/b[*]c[?]d[[]1]/x");
  assert.equal(transfer.escapeScpRemoteSource("/a/plain file.txt"), "/a/plain file.txt");
});

test("localBaseName and splitName preserve dotfiles and extensions", () => {
  assert.equal(transfer.localBaseName("C:\\Users\\demo\\report.pdf"), "report.pdf");
  assert.equal(transfer.localBaseName("/home/demo/folder/"), "folder");

  assert.deepEqual(transfer.splitName("report.pdf"), { stem: "report", ext: ".pdf" });
  assert.deepEqual(transfer.splitName(".env"), { stem: ".env", ext: "" });
  assert.deepEqual(transfer.splitName(".env.local"), { stem: ".env", ext: ".local" });
  assert.deepEqual(transfer.splitName("Makefile"), { stem: "Makefile", ext: "" });
});

test("destructive remote helpers refuse root and non-absolute paths", async () => {
  for (const bad of ["", "/", "///", "~", "relative/path"]) {
    await assert.rejects(() => transfer.remoteDelete("m", bad), /Refusing to delete/);
    await assert.rejects(() => transfer.remoteChmod("m", bad, "755"), /Refusing to chmod/);
    await assert.rejects(() => transfer.remoteRename("m", bad, "renamed"), /Refusing to rename/);
  }
});

test("mod.json, mod.schema.json, community assets, and SVG icons are valid and complete", () => {
  const modJson = JSON.parse(readFileSync(resolve(MOD_DIR, "mod.json"), "utf8"));
  assert.equal(modJson.$schema, "./mod.schema.json");
  assert.equal(modJson.title, "SFTP");
  assert.equal(modJson.place, "none");
  assert.ok(modJson.overlay && typeof modJson.overlay === "object");
  assert.ok(Array.isArray(modJson.palette) && modJson.palette.length >= 1);

  const schema = JSON.parse(readFileSync(resolve(MOD_DIR, "mod.schema.json"), "utf8"));
  const props = schema?.properties?.settings?.properties ?? {};
  for (const [key, value] of Object.entries(transfer.DEFAULT_SETTINGS)) {
    assert.ok(key in props, `mod.schema.json missing setting: ${key}`);
    assert.deepEqual(props[key].default, value, `schema default mismatch for ${key}`);
  }

  // Verify herdr.dev/mods discovery assets exist at repo root.
  const recipe = readFileSync(resolve(ROOT, "RECIPE.md"), "utf8");
  assert.ok(recipe.includes("preview.png"), "RECIPE.md should reference preview.png");
  const preview = readFileSync(resolve(ROOT, "preview.png"));
  assert.deepEqual([...preview.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  const svgFiles = readdirSync(resolve(MOD_DIR, "icons")).filter((f) => f.endsWith(".svg"));
  const available = new Set(svgFiles.map((f) => f.slice(0, -4)));
  for (const file of svgFiles) {
    const content = readFileSync(resolve(MOD_DIR, "icons", file), "utf8");
    assert.ok(content.includes("<svg") && content.includes("</svg>"), `invalid SVG: ${file}`);
  }

  const source =
    readFileSync(resolve(MOD_DIR, "main.js"), "utf8") + "\n" + readFileSync(resolve(MOD_DIR, "ui.js"), "utf8");
  const referenced = new Set();
  for (const m of source.matchAll(/Icon\("([^"]+)"/g)) referenced.add(m[1]);
  for (const m of source.matchAll(/icon:\s*"([^"]+)"/g)) referenced.add(m[1]);
  for (const m of source.matchAll(/pill\("[^"]+",\s*"[^"]+",\s*"([^"]+)"/g)) referenced.add(m[1]);
  for (const m of source.matchAll(/icon:\s*[^,\n]+?\?\s*"([^"]+)"\s*:\s*"([^"]+)"/g)) {
    referenced.add(m[1]);
    referenced.add(m[2]);
  }
  for (const m of source.matchAll(/Icon\([^,]+?\?\s*"([^"]+)"\s*:\s*"([^"]+)"/g)) {
    referenced.add(m[1]);
    referenced.add(m[2]);
  }

  const missing = [...referenced].filter((name) => !available.has(name));
  const unused = [...available].filter((name) => !referenced.has(name));
  assert.deepEqual(missing, [], `missing icon files: ${missing.join(", ")}`);
  assert.deepEqual(unused, [], `unused icon files: ${unused.join(", ")}`);
});

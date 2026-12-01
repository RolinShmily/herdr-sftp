// Minimal Herdr-native UI helpers for the SFTP panel.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { appHome, readTextFile, theme } from "herdr";

export const TEXT = { badge: 10, caption: 11, small: 12, tab: 12.8, body: 13 };
export const SPIN_MS = 900;

export const Icon = (name, size = 14) =>
  svg(`mods/sftp/icons/${name}.svg`).size(size).flex_none();

// Optional integration with Better Icons when installed; falls back cleanly to built-in SVGs.
const ICON_PACK = "mods/better-icons";
let iconTableCache = undefined;

export async function loadBetterIcons() {
  if (iconTableCache !== undefined) return iconTableCache;
  try {
    const raw = await readTextFile(`${appHome()}/${ICON_PACK}/icons.json`);
    const parsed = raw ? JSON.parse(raw) : null;
    iconTableCache =
      parsed?.file && parsed?.folder && parsed?.fileNames && parsed?.folderNames && parsed?.fileExtensions
        ? parsed
        : null;
  } catch {
    iconTableCache = null;
  }
  return iconTableCache;
}

function isLightBg(hex) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})/i.exec(hex ?? "")?.[1];
  if (!m) return false;
  const [r, g, b] =
    m.length === 3
      ? [...m].map((c) => parseInt(c + c, 16))
      : [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 128;
}

function resolveBetterIcon(table, name, dir, light) {
  if (!table) return null;
  const lower = name.toLowerCase();
  const find = (kind, key) => (light && table.light?.[kind]?.[key]) || table[kind]?.[key];
  let icon = find(dir ? "folderNames" : "fileNames", lower);
  if (!dir && !icon) {
    for (let dot = lower.indexOf("."); dot !== -1 && !icon; dot = lower.indexOf(".", dot + 1)) {
      icon = find("fileExtensions", lower.slice(dot + 1));
    }
  }
  icon ??= dir ? table.folder : table.file;
  return icon ? `${ICON_PACK}/icons/${icon}.svg` : null;
}

export function EntryIcon({ table, name, dir, t, size = 14 }) {
  const picture = resolveBetterIcon(table, name, dir, isLightBg(t.background));
  if (picture) return image(picture).size(size).flex_none();
  return Icon(dir ? "folder" : "file", size).text_color(dir ? t.accent : t.muted);
}

export function Panel({ id }) {
  const t = theme();
  return v_flex()
    .id(id)
    .size_full()
    .min_w(0)
    .min_h(0)
    .overflow_hidden()
    .bg(t.background)
    .text_color(t.foreground)
    .text_size(TEXT.body)
    .rounded(10)
    .border_1()
    .border_color(t.border);
}

export function PanelHeader() {
  const t = theme();
  return h_flex()
    .h(40)
    .flex_none()
    .px(10)
    .gap(6)
    .items_center()
    .border_b(1)
    .border_color(t.border);
}

export function IconButton({
  id,
  icon,
  label,
  onClick,
  disabled = false,
  spinning = false,
  small = false,
  danger = false,
  active = false,
}) {
  const t = theme();
  const baseColor = danger ? t.ansi1 : active ? t.foreground : t.dim;
  return div()
    .id(id)
    .size(small ? 22 : 26)
    .flex_none()
    .flex()
    .items_center()
    .justify_center()
    .rounded(6)
    .when(active, (el) => el.bg(t.selected))
    .when(disabled, (el) => el.opacity(0.35))
    .text_color(baseColor)
    .accessibility_label(label)
    .tooltip(label)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      if (!disabled) onClick(cx);
    })
    .when(!disabled, (el) =>
      el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(danger ? t.ansi1 : t.foreground)),
    )
    .child(spinning ? Icon(icon, small ? 13 : 14).spin(SPIN_MS) : Icon(icon, small ? 13 : 14));
}

export function TextButton({ id, icon, label, onClick, disabled = false, active = false, danger = false, primary = false }) {
  const t = theme();
  const bg = primary ? t.solid : danger ? t.ansi1 : active ? t.selected : null;
  const fg = primary || danger ? t.solid_foreground : active ? t.foreground : t.dim;
  return h_flex()
    .id(id)
    .h(24)
    .flex_none()
    .px(8)
    .gap(5)
    .items_center()
    .rounded(5)
    .text_size(TEXT.caption)
    .when(Boolean(bg), (el) => el.bg(bg))
    .when(disabled, (el) => el.opacity(0.35))
    .text_color(fg)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      if (!disabled) onClick(cx);
    })
    .when(!disabled, (el) =>
      el
        .cursor_pointer()
        .hover((s) => (primary || danger ? s.opacity(0.88) : s.bg(t.hover).text_color(t.foreground))),
    )
    .when(Boolean(icon), (el) => el.child(Icon(icon, 12)))
    .child(label);
}

export function TextField({ id, state, height = 26 }) {
  const t = theme();
  return Input.new(state)
    .id(id)
    .flex_1()
    .min_w(0)
    .h(height)
    .px(8)
    .rounded(6)
    .border_1()
    .border_color(t.border)
    .bg(t.input)
    .text_size(TEXT.small)
    .text_color(t.foreground);
}

export function Message(text, error = false) {
  const t = theme();
  return div()
    .flex_none()
    .px(10)
    .py(6)
    .text_size(TEXT.small)
    .whitespace_normal()
    .text_color(error ? t.ansi1 : t.dim)
    .child(text);
}

export function formatSize(bytes) {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[idx]}`;
}

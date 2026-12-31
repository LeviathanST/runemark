// Palette mirrors body[data-variant="khung"] in src/server/panel.css so CLI
// TUI screens match the default web panel.
export const TUI_THEME = {
  bg: "#0d0d0f",
  surface: "#161618",
  surface2: "#1e1e21",
  surface3: "#27272b",
  field: "#101012",
  line: "#2e2e32",
  lineSoft: "#222225",
  lineStrong: "#47474d",
  text: "#f1efe9",
  textSoft: "#ccc8c0",
  muted: "#a39f97",
  accent: "#f1efe9",
  accentInk: "#111113",
  success: "#8fce9e",
  warn: "#e8c46f",
  danger: "#ff8d80",
  info: "#a9c4e8",
  focus: "#ffffff",
} as const;

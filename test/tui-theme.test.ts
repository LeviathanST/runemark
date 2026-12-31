import { describe, expect, it } from "bun:test";
import fixture from "./fixtures/panel-style-khung.json" with { type: "json" };
import { TUI_THEME } from "../src/tui-theme.ts";

describe("TUI theme", () => {
  it("matches the default panel khung design tokens", () => {
    const tokens = fixture.tokens as Record<string, string>;
    expect({
      bg: TUI_THEME.bg,
      surface: TUI_THEME.surface,
      surface2: TUI_THEME.surface2,
      surface3: TUI_THEME.surface3,
      field: TUI_THEME.field,
      line: TUI_THEME.line,
      lineSoft: TUI_THEME.lineSoft,
      lineStrong: TUI_THEME.lineStrong,
      text: TUI_THEME.text,
      textSoft: TUI_THEME.textSoft,
      muted: TUI_THEME.muted,
      accent: TUI_THEME.accent,
      accentInk: TUI_THEME.accentInk,
      success: TUI_THEME.success,
      warn: TUI_THEME.warn,
      danger: TUI_THEME.danger,
      info: TUI_THEME.info,
      focus: TUI_THEME.focus,
    }).toEqual({
      bg: tokens["--bg"],
      surface: tokens["--surface"],
      surface2: tokens["--surface-2"],
      surface3: tokens["--surface-3"],
      field: tokens["--field"],
      line: tokens["--line"],
      lineSoft: tokens["--line-soft"],
      lineStrong: tokens["--line-strong"],
      text: tokens["--text"],
      textSoft: tokens["--text-soft"],
      muted: tokens["--muted"],
      accent: tokens["--accent"],
      accentInk: tokens["--accent-ink"],
      success: tokens["--success"],
      warn: tokens["--warn"],
      danger: tokens["--danger"],
      info: tokens["--info"],
      focus: tokens["--focus"],
    });
  });
});

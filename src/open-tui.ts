import { BoxRenderable, TextAttributes, TextRenderable, createCliRenderer } from "@opentui/core";
import {
  firstEnabledChoice,
  moveOpenPickerSelection,
  type OpenPickerChoice,
  type OpenPickerTone,
} from "./open-picker-model.ts";
import { TUI_THEME } from "./tui-theme.ts";

const COLORS = {
  bg: TUI_THEME.bg,
  panel: TUI_THEME.surface,
  highlight: TUI_THEME.surface2,
  field: TUI_THEME.field,
  border: TUI_THEME.line,
  borderStrong: TUI_THEME.lineStrong,
  accent: TUI_THEME.accent,
  text: TUI_THEME.text,
  textSoft: TUI_THEME.textSoft,
  dim: TUI_THEME.muted,
  ok: TUI_THEME.success,
  warn: TUI_THEME.warn,
  bad: TUI_THEME.danger,
  info: TUI_THEME.info,
  focus: TUI_THEME.focus,
};

const MAX_VISIBLE = 10;

export type OpenTuiPickResult =
  | { kind: "brief"; briefId: string }
  | { kind: "new"; seed: string }
  | null;

function toneColor(tone: OpenPickerTone): string {
  if (tone === "ok") return COLORS.ok;
  if (tone === "accent") return COLORS.info;
  if (tone === "warn") return COLORS.warn;
  if (tone === "bad") return COLORS.bad;
  if (tone === "text") return COLORS.text;
  return COLORS.dim;
}

type ListRow = {
  box: BoxRenderable;
  marker: TextRenderable;
  label: TextRenderable;
  badge: TextRenderable;
  meta: TextRenderable;
};

export async function pickOpenTui(options: {
  projectName?: string;
  choices: OpenPickerChoice[];
}): Promise<OpenTuiPickResult> {
  const { choices, projectName = "" } = options;
  if (!choices.length) return null;

  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    backgroundColor: COLORS.bg,
  });
  try {
    const root = new BoxRenderable(renderer, {
      width: "100%",
      height: "100%",
      backgroundColor: COLORS.bg,
      padding: 1,
      flexDirection: "column",
      gap: 1,
    });
    renderer.root.add(root);

    const header = new BoxRenderable(renderer, {
      width: "100%",
      height: 3,
      border: true,
      borderStyle: "rounded",
      borderColor: COLORS.borderStrong,
      backgroundColor: COLORS.panel,
      paddingX: 1,
      flexDirection: "row",
      justifyContent: "space-between",
    });
    header.add(new TextRenderable(renderer, { content: "RUNEMARK", fg: COLORS.text, attributes: TextAttributes.BOLD }));
    header.add(new TextRenderable(renderer, { content: "open", fg: COLORS.text, attributes: TextAttributes.BOLD }));
    header.add(new TextRenderable(renderer, { content: projectName, fg: COLORS.dim }));
    root.add(header);

    const listPanel = new BoxRenderable(renderer, {
      width: "100%",
      flexGrow: 1,
      border: true,
      borderStyle: "rounded",
      borderColor: COLORS.border,
      backgroundColor: COLORS.panel,
      padding: 1,
      flexDirection: "column",
      gap: 0,
    });
    root.add(listPanel);

    listPanel.add(
      new TextRenderable(renderer, {
        content: "Choose a brief to open or start a new one.",
        fg: COLORS.dim,
      }),
    );
    listPanel.add(new TextRenderable(renderer, { content: "", fg: COLORS.dim }));

    const rows: ListRow[] = [];
    for (let index = 0; index < Math.min(MAX_VISIBLE, choices.length); index += 1) {
      const box = new BoxRenderable(renderer, {
        width: "100%",
        height: 1,
        flexDirection: "row",
        gap: 1,
        backgroundColor: COLORS.panel,
      });
      const marker = new TextRenderable(renderer, { content: " ", fg: COLORS.focus, width: 2 });
      const label = new TextRenderable(renderer, { content: "", fg: COLORS.text, flexShrink: 0 });
      const badge = new TextRenderable(renderer, { content: "", fg: COLORS.dim, flexShrink: 0 });
      const meta = new TextRenderable(renderer, {
        content: "",
        fg: COLORS.dim,
        flexGrow: 1,
        flexShrink: 1,
        truncate: true,
      });
      box.add(marker);
      box.add(label);
      box.add(badge);
      box.add(meta);
      listPanel.add(box);
      rows.push({ box, marker, label, badge, meta });
    }

    listPanel.add(new TextRenderable(renderer, { content: "", fg: COLORS.dim }));
    const notice = new TextRenderable(renderer, { content: "", fg: COLORS.warn });
    listPanel.add(notice);

    const seedPanel = new BoxRenderable(renderer, {
      width: "100%",
      flexGrow: 1,
      border: true,
      borderStyle: "rounded",
      borderColor: COLORS.border,
      backgroundColor: COLORS.panel,
      padding: 1,
      flexDirection: "column",
      gap: 1,
      visible: false,
    });
    root.add(seedPanel);
    seedPanel.add(
      new TextRenderable(renderer, {
        content: "New brief seed",
        fg: COLORS.accent,
        attributes: TextAttributes.BOLD,
      }),
    );
    seedPanel.add(
      new TextRenderable(renderer, {
        content: "Describe the task in one line, then press Enter.",
        fg: COLORS.dim,
      }),
    );
    const seedInputBox = new BoxRenderable(renderer, {
      width: "100%",
      height: 3,
      border: true,
      borderStyle: "rounded",
      borderColor: COLORS.focus,
      backgroundColor: COLORS.field,
      paddingX: 1,
      flexDirection: "row",
      gap: 0,
    });
    const seedValue = new TextRenderable(renderer, { content: "▍", fg: COLORS.text });
    const seedPlaceholder = new TextRenderable(renderer, { content: " e.g. review-pr-12", fg: COLORS.dim });
    seedInputBox.add(seedValue);
    seedInputBox.add(seedPlaceholder);
    seedPanel.add(seedInputBox);
    const seedError = new TextRenderable(renderer, { content: "", fg: COLORS.bad });
    seedPanel.add(seedError);

    const footer = new BoxRenderable(renderer, {
      width: "100%",
      height: 1,
      flexDirection: "row",
      justifyContent: "space-between",
      backgroundColor: COLORS.bg,
    });
    const footerLeft = new TextRenderable(renderer, { content: "", fg: COLORS.dim });
    const footerRight = new TextRenderable(renderer, { content: "", fg: COLORS.dim });
    footer.add(footerLeft);
    footer.add(footerRight);
    root.add(footer);

    let mode: "list" | "seed" = "list";
    let selected = firstEnabledChoice(choices);
    if (selected < 0) selected = 0;
    let scrollStart = 0;
    let seedText = "";
    let seedErrorMessage = "";

    const renderList = () => {
      const visibleCount = Math.min(rows.length, choices.length);
      if (selected < scrollStart) scrollStart = selected;
      if (selected >= scrollStart + visibleCount) scrollStart = selected - visibleCount + 1;
      scrollStart = Math.max(0, Math.min(scrollStart, Math.max(0, choices.length - visibleCount)));
      for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
        const choice = choices[scrollStart + rowIndex];
        const row = rows[rowIndex];
        if (!choice) {
          row.box.visible = false;
          continue;
        }
        row.box.visible = true;
        const isSelected = scrollStart + rowIndex === selected;
        row.box.backgroundColor = isSelected ? COLORS.highlight : COLORS.panel;
        row.marker.content = isSelected ? "›" : " ";
        row.marker.fg = isSelected ? COLORS.focus : COLORS.dim;
        row.label.content = choice.label;
        row.label.fg = choice.disabled ? COLORS.dim : isSelected ? COLORS.focus : COLORS.text;
        row.label.attributes = isSelected && !choice.disabled ? TextAttributes.BOLD : 0;
        row.badge.content = choice.badge ? `[${choice.badge}]` : "";
        row.badge.fg = choice.disabled ? COLORS.dim : toneColor(choice.tone);
        row.meta.content = choice.meta;
        row.meta.fg = choice.disabled ? COLORS.dim : COLORS.dim;
      }
      const disabledCount = choices.filter((choice) => choice.disabled).length;
      notice.content = disabledCount ? `${disabledCount} busy brief(s) disabled; rerun with --takeover to open` : "";
      footerLeft.content = `${selected + 1}/${choices.length}${scrollStart > 0 ? " (scrolled)" : ""}`;
      footerRight.content = "↑/↓ move   enter select   q / esc cancel";
    };

    const renderSeed = () => {
      seedValue.content = seedText ? `${seedText}▍` : "▍";
      seedPlaceholder.visible = seedText.length === 0;
      seedError.content = seedErrorMessage;
      footerLeft.content = "";
      footerRight.content = "enter create   esc back";
    };

    const renderAll = () => {
      if (mode === "list") {
        listPanel.visible = true;
        seedPanel.visible = false;
        renderList();
      } else {
        listPanel.visible = false;
        seedPanel.visible = true;
        renderSeed();
      }
      renderer.requestRender();
    };

    return await new Promise<OpenTuiPickResult>((resolve) => {
      let settled = false;
      const finish = (result: OpenTuiPickResult) => {
        if (settled) return;
        settled = true;
        renderer.keyInput.off("keypress", onKey);
        resolve(result);
      };

      const onKey = (key: any) => {
        const name = typeof key?.name === "string" ? key.name : "";
        const ctrl = Boolean(key?.ctrl);
        const meta = Boolean(key?.meta);
        if (ctrl && name.toLowerCase() === "c") {
          finish(null);
          return;
        }

        if (mode === "list") {
          if (name === "up" || name === "k") {
            selected = moveOpenPickerSelection(choices, selected, -1);
            renderAll();
            return;
          }
          if (name === "down" || name === "j") {
            selected = moveOpenPickerSelection(choices, selected, 1);
            renderAll();
            return;
          }
          if (name === "return" || name === "enter" || name === "linefeed") {
            const choice = choices[selected];
            if (!choice || choice.disabled) return;
            if (choice.kind === "new") {
              mode = "seed";
              seedText = "";
              seedErrorMessage = "";
              renderAll();
              return;
            }
            finish({ kind: "brief", briefId: choice.briefId ?? "" });
            return;
          }
          if (name === "escape" || name === "q") {
            finish(null);
            return;
          }
          return;
        }

        if (name === "escape") {
          mode = "list";
          seedErrorMessage = "";
          renderAll();
          return;
        }
        if (name === "return" || name === "enter" || name === "linefeed") {
          const value = seedText.trim();
          if (!value) {
            seedErrorMessage = "Seed cannot be empty.";
            renderAll();
            return;
          }
          finish({ kind: "new", seed: value });
          return;
        }
        if (name === "backspace") {
          seedText = Array.from(seedText).slice(0, -1).join("");
          seedErrorMessage = "";
          renderAll();
          return;
        }
        if (name === "delete" || (ctrl && name.toLowerCase() === "u")) {
          seedText = "";
          seedErrorMessage = "";
          renderAll();
          return;
        }
        if (ctrl || meta) return;
        const sequence = typeof key?.sequence === "string" ? key.sequence : "";
        if (sequence && !/[\x00-\x1f\x7f]/.test(sequence)) {
          seedText += sequence;
          if (seedText.length > 400) seedText = seedText.slice(0, 400);
          seedErrorMessage = "";
          renderAll();
        }
      };

      renderer.keyInput.on("keypress", onKey);
      renderAll();
    });
  } finally {
    renderer.destroy();
    await renderer.closed;
  }
}

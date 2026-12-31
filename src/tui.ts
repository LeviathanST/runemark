import {
  BoxRenderable,
  TextAttributes,
  TextRenderable,
  createCliRenderer,
} from "@opentui/core";
import type { DoctorResult, SetupAction, SetupResult } from "./install.ts";
import { TUI_THEME } from "./tui-theme.ts";

const COLORS = {
  bg: TUI_THEME.bg,
  panel: TUI_THEME.surface,
  border: TUI_THEME.line,
  borderStrong: TUI_THEME.lineStrong,
  accent: TUI_THEME.accent,
  info: TUI_THEME.info,
  text: TUI_THEME.text,
  dim: TUI_THEME.muted,
  ok: TUI_THEME.success,
  warn: TUI_THEME.warn,
  bad: TUI_THEME.danger,
};

function statusIcon(status: SetupAction["status"]): string {
  if (status === "failed") return "✗";
  if (status === "skipped") return "○";
  return "✓";
}

function statusColor(status: SetupAction["status"]): string {
  if (status === "failed") return COLORS.bad;
  if (status === "skipped") return COLORS.warn;
  return COLORS.ok;
}

type Renderer = Awaited<ReturnType<typeof createCliRenderer>>;

function addRow(
  renderer: Renderer,
  panel: BoxRenderable,
  icon: string,
  color: string,
  label: string,
  detail: string,
): void {
  const box = new BoxRenderable(renderer, {
    width: "100%",
    height: 1,
    flexDirection: "row",
    gap: 1,
  });
  box.add(new TextRenderable(renderer, { content: icon, fg: color, width: 2 }));
  box.add(new TextRenderable(renderer, { content: label, fg: COLORS.text }));
  if (detail) {
    box.add(
      new TextRenderable(renderer, {
        content: detail,
        fg: COLORS.dim,
        flexGrow: 1,
        flexShrink: 1,
        truncate: true,
      }),
    );
  }
  panel.add(box);
}

async function show(
  title: string,
  build: (renderer: Renderer, panel: BoxRenderable) => { summary: string; summaryColor: string },
): Promise<void> {
  const renderer = await createCliRenderer({
    exitOnCtrlC: true,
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
      border: true,
      borderStyle: "rounded",
      borderColor: COLORS.borderStrong,
      backgroundColor: COLORS.panel,
      paddingX: 1,
      flexDirection: "row",
      justifyContent: "space-between",
      height: 3,
    });
    header.add(
      new TextRenderable(renderer, {
        content: "RUNEMARK",
        fg: COLORS.accent,
        attributes: TextAttributes.BOLD,
      }),
    );
    header.add(new TextRenderable(renderer, { content: title, fg: COLORS.text, attributes: TextAttributes.BOLD }));
    root.add(header);

    const panel = new BoxRenderable(renderer, {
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
    root.add(panel);

    const result = build(renderer, panel);

    const footer = new BoxRenderable(renderer, {
      width: "100%",
      height: 1,
      flexDirection: "row",
      justifyContent: "space-between",
      backgroundColor: COLORS.bg,
    });
    footer.add(new TextRenderable(renderer, { content: result.summary, fg: result.summaryColor }));
    footer.add(new TextRenderable(renderer, { content: "q / esc  close", fg: COLORS.dim }));
    root.add(footer);

    await renderer.idle();
    await new Promise<void>((resolve) => {
      const onKey = (key: { name?: string }) => {
        if (key.name !== "q" && key.name !== "escape" && key.name !== "return" && key.name !== "enter") return;
        renderer.keyInput.off("keypress", onKey);
        resolve();
      };
      renderer.keyInput.on("keypress", onKey);
    });
  } finally {
    renderer.destroy();
  }
}

export async function showSetupTui(result: SetupResult): Promise<void> {
  await show(result.dryRun ? "setup / dry-run" : "setup", (renderer, panel) => {
    for (const action of result.actions) {
      addRow(
        renderer,
        panel,
        statusIcon(action.status),
        statusColor(action.status),
        `${action.status.padEnd(9)} ${action.name}`,
        action.detail ? `- ${action.detail}` : "",
      );
    }
    if (result.ok && !result.dryRun) {
      panel.add(new TextRenderable(renderer, { content: "", fg: COLORS.dim }));
      panel.add(
        new TextRenderable(renderer, {
          content: `panel  ${process.env.RUNEMARK_URL ?? "http://127.0.0.1:7878"}`,
          fg: COLORS.info,
        }),
      );
      panel.add(
        new TextRenderable(renderer, {
          content: `token  ${process.env.RUNEMARK_HUMAN_TOKEN_FILE ?? "~/.local/share/runemark/human.token"}`,
          fg: COLORS.dim,
        }),
      );
    }
    if (result.ok && result.dryRun) return { summary: "✓ dry-run complete", summaryColor: COLORS.ok };
    if (result.ok) return { summary: "✓ setup complete", summaryColor: COLORS.ok };
    return { summary: "✗ setup finished with errors", summaryColor: COLORS.bad };
  });
}

export async function showDoctorTui(result: DoctorResult): Promise<void> {
  await show("doctor", (renderer, panel) => {
    for (const check of result.checks) {
      addRow(
        renderer,
        panel,
        check.ok ? "✓" : "✗",
        check.ok ? COLORS.ok : COLORS.bad,
        check.name,
        check.detail,
      );
    }
    const passed = result.checks.filter((check) => check.ok).length;
    return {
      summary: `${result.ok ? "✓" : "✗"} ${passed}/${result.checks.length} checks passed`,
      summaryColor: result.ok ? COLORS.ok : COLORS.bad,
    };
  });
}

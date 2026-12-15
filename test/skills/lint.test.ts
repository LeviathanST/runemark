import { describe, expect, it } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { TOOL_NAMES } from "../../src/mcp/tool-names.ts";

const root = resolve(import.meta.dir, "../../skills/work");

function markdownFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...markdownFiles(full));
    else if (entry.endsWith(".md")) out.push(full);
  }
  return out;
}

describe("skill lint", () => {
  it("every tool named in the skill exists in the MCP manifest", () => {
    const files = markdownFiles(root).filter(
      (file) => !file.includes("/examples/") && !file.endsWith("/reference/errors.md"),
    );
    const names = new Set<string>(TOOL_NAMES);

    for (const file of files) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/`((?:brief|run|journal|verify|wrap)_[a-z_]+)`/g)) {
        expect(names.has(match[1])).toBe(true);
      }
    }
  });

  it("every tool in the manifest is documented in reference/tools.md", () => {
    const text = readFileSync(join(root, "reference/tools.md"), "utf8");
    for (const name of TOOL_NAMES) {
      expect(text).toContain(`\`${name}\``);
    }
  });

  it("every relative link in the skill resolves", () => {
    for (const file of markdownFiles(root)) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(/\]\(([^)#]+)(#[^)]*)?\)/g)) {
        const target = match[1];
        if (target.startsWith("http")) continue;
        const resolved = resolve(dirname(file), target);
        expect(existsSync(resolved)).toBe(true);
      }
    }
  });
});

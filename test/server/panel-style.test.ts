import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import PANEL_CSS from "../../src/server/panel.css" with { type: "text" };
import fixture from "../fixtures/panel-style-khung.json" with { type: "json" };

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

function parse(css: string): { prelude: string; body: string }[] {
  const out: { prelude: string; body: string }[] = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf("{", i);
    if (open < 0) break;
    const prelude = norm(css.slice(i, open));
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === "{") depth++;
      else if (css[j] === "}") depth--;
      j++;
    }
    out.push({ prelude, body: css.slice(open + 1, j - 1) });
    i = j;
  }
  return out;
}

function declarations(body: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of body) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === ";" && depth === 0) {
      parts.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  const out: string[] = [];
  for (const part of parts) {
    const k = part.indexOf(":");
    if (k < 0) continue;
    const prop = part.slice(0, k).trim().toLowerCase();
    const val = norm(part.slice(k + 1));
    if (prop && val) out.push(prop + ": " + val);
  }
  return out;
}

function readCss(css: string): {
  decls: string[];
  tokens: Record<string, string>;
  fontFace: string[];
} {
  const decls: string[] = [];
  const tokens: Record<string, string> = {};
  const fontFace: string[] = [];

  const walk = (nodes: { prelude: string; body: string }[]): void => {
    for (const n of nodes) {
      if (n.prelude.startsWith("@font-face")) {
        fontFace.push(norm(n.prelude + "{" + n.body + "}"));
        continue;
      }
      const inner = parse(n.body);
      if (inner.length) {
        walk(inner);
        continue;
      }
      for (const d of declarations(n.body)) {
        decls.push(d);
        if (n.prelude === ":root" || n.prelude === 'body[data-variant="khung"]') {
          if (d.startsWith("--")) {
            const k = d.indexOf(":");
            tokens[d.slice(0, k)] = d.slice(k + 1).trim();
          }
        }
      }
    }
  };

  walk(parse(css.replace(/\/\*[\s\S]*?\*\//g, "")));
  return { decls, tokens, fontFace };
}

describe("panel style", () => {
  const css = readCss(PANEL_CSS);

  it("keeps the mock font faces byte for byte", () => {
    const hash = createHash("sha256").update(css.fontFace.join("")).digest("hex");
    expect(hash).toBe(fixture.fontFaceSha256);
  });

  it("declares every design token with the mock value", () => {
    for (const [name, value] of Object.entries(fixture.tokens)) {
      expect(`${name}: ${css.tokens[name]}`).toBe(`${name}: ${value}`);
    }
  });

  it("introduces no css value that is absent from the mock", () => {
    const allowed = new Set(fixture.declarations);
    const unknown = [...new Set(css.decls)].filter((d) => !allowed.has(d));
    expect(unknown).toEqual([]);
  });

  it("injects the stylesheet into the served panel html", async () => {
    const { PANEL_HTML } = await import("../../src/server/panel.ts");
    expect(PANEL_HTML.includes(PANEL_CSS)).toBe(true);
  });
});

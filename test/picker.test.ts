import { describe, expect, it } from "bun:test";
import { PassThrough } from "node:stream";
import { pickOption, promptLine } from "../src/picker.ts";

function captureOutput(): { output: PassThrough; text: () => string } {
  const output = new PassThrough();
  let buffer = "";
  output.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
  });
  return { output, text: () => buffer };
}

describe("picker", () => {
  it("selects an option by number and skips disabled options", async () => {
    const input = new PassThrough();
    const { output, text } = captureOutput();
    const selectedPromise = pickOption(
      [
        { label: "busy", value: "a", disabled: true, reason: "brief is busy" },
        { label: "free", value: "b" },
      ],
      { input, output },
    );
    setTimeout(() => input.write("1\n"), 5);
    setTimeout(() => input.write("2\n"), 20);
    setTimeout(() => input.end(), 40);
    const selected = await selectedPromise;
    expect(selected).toBe("b");
    expect(text()).toContain("1. busy [disabled: brief is busy]");
    expect(text()).toContain("brief is busy");
    expect(text()).toContain("2. free");
  });

  it("cancels on q and prompts a line", async () => {
    const input = new PassThrough();
    const { output } = captureOutput();
    input.write("q\n");
    input.end();
    expect(await pickOption([{ label: "a", value: "a" }], { input, output })).toBeNull();

    const lineInput = new PassThrough();
    const lineOutput = new PassThrough();
    lineInput.write("  review-pr-12  \n");
    lineInput.end();
    expect(await promptLine("Seed: ", { input: lineInput, output: lineOutput })).toBe("review-pr-12");
  });
});

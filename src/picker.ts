import { createInterface } from "node:readline/promises";

export type PickerItem<T> = {
  label: string;
  value: T;
  disabled?: boolean;
  reason?: string;
};

export type PickerIO = {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
};

function streams(io: PickerIO = {}): {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
} {
  return {
    input: io.input ?? process.stdin,
    output: io.output ?? process.stdout,
  };
}

function isTerminal(input: NodeJS.ReadableStream, output: NodeJS.WritableStream): boolean {
  return Boolean((input as NodeJS.ReadStream).isTTY && (output as NodeJS.WriteStream).isTTY);
}

export async function pickOption<T>(items: PickerItem<T>[], io: PickerIO = {}): Promise<T | null> {
  const { input, output } = streams(io);
  const readline = createInterface({ input, output, terminal: isTerminal(input, output) });
  try {
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const suffix = item.disabled ? ` [disabled: ${item.reason ?? "busy"}]` : "";
      output.write(`${index + 1}. ${item.label}${suffix}\n`);
    }
    while (true) {
      let answer = "";
      try {
        answer = (await readline.question("Choose 1-N or q to cancel: ")).trim();
      } catch {
        return null;
      }
      if (answer === "" || answer.toLowerCase() === "q") return null;
      const choice = Number(answer);
      if (!Number.isInteger(choice) || choice < 1 || choice > items.length) {
        output.write("Invalid choice.\n");
        continue;
      }
      const item = items[choice - 1];
      if (item.disabled) {
        output.write(`${item.reason ?? "Unavailable"}\n`);
        continue;
      }
      return item.value;
    }
  } finally {
    readline.close();
  }
}

export async function promptLine(question: string, io: PickerIO = {}): Promise<string | null> {
  const { input, output } = streams(io);
  const readline = createInterface({ input, output, terminal: isTerminal(input, output) });
  try {
    let answer = "";
    try {
      answer = (await readline.question(question)).trim();
    } catch {
      return null;
    }
    return answer.length ? answer : null;
  } finally {
    readline.close();
  }
}

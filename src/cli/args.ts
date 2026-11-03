import type { Language } from "../core/compile.js";

export type Input =
  | { kind: "stdin"; explicit: boolean }
  | { kind: "file"; path: string }
  | { kind: "string"; value: string };

export type Output = { kind: "stdout" } | { kind: "file"; path: string };

export type CompileArgs = {
  kind: "compile";
  input: Input;
  output: Output;
  language: Language;
};

export type Args = { kind: "help" } | { kind: "version" } | CompileArgs;

export type ArgsError = {
  message: string;
  usageHint: boolean;
};

export type ParseArgsResult = { ok: true; args: Args } | { ok: false; error: ArgsError };

type ValueOption = "input" | "string" | "output" | "lang";

const LONG_OPTIONS: Record<string, ValueOption> = {
  "--input": "input",
  "--string": "string",
  "--output": "output",
  "--lang": "lang",
  "--language": "lang",
};

const SHORT_OPTIONS: Record<string, ValueOption> = {
  "-i": "input",
  "-s": "string",
  "-o": "output",
  "-l": "lang",
};

/**
 * Parse the CLI argument vector. Help and version are returned as soon as they
 * are reached; anything after them is ignored. Unknown options before them
 * still fail.
 */
export function parseArgs(argv: readonly string[]): ParseArgsResult {
  let input: Input | undefined;
  let output: Output | undefined;
  let language: Language = "rules";
  let sawInput = false;
  let sawString = false;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!;

    if (argument === "--") {
      const positional = argv[index + 1];
      if (positional !== undefined) {
        return error(`unexpected argument \`${positional}\``);
      }
      break;
    }

    if (argument === "-h" || argument === "--help") {
      return { ok: true, args: { kind: "help" } };
    }

    if (argument === "-V" || argument === "--version") {
      return { ok: true, args: { kind: "version" } };
    }

    let option: ValueOption | undefined;
    let optionName: string;
    let value: string | undefined;

    if (argument.startsWith("--")) {
      const equals = argument.indexOf("=");
      optionName = equals === -1 ? argument : argument.slice(0, equals);
      option = LONG_OPTIONS[optionName];

      if (option === undefined) {
        return error(`unknown option \`${argument}\``, true);
      }

      value = equals === -1 ? undefined : argument.slice(equals + 1);

      if (value === undefined) {
        value = argv[index + 1];
        if (value === undefined) {
          return error(`option \`${optionName}\` requires a value`);
        }
        index += 1;
      }
    } else if (argument.startsWith("-") && argument !== "-") {
      optionName = argument.slice(0, 2);
      option = SHORT_OPTIONS[optionName];

      if (option === undefined) {
        return error(`unknown option \`${argument}\``, true);
      }

      value = argument.length > 2 ? argument.slice(2) : argv[index + 1];

      if (value === undefined) {
        return error(`option \`${optionName}\` requires a value`);
      }

      if (argument.length === 2) {
        index += 1;
      }
    } else {
      return error(`unexpected argument \`${argument}\``);
    }

    switch (option) {
      case "input": {
        if (sawString) {
          return conflictError();
        }
        sawInput = true;
        input = value === "-" ? { kind: "stdin", explicit: true } : { kind: "file", path: value };
        break;
      }
      case "string": {
        if (sawInput) {
          return conflictError();
        }
        sawString = true;
        input = { kind: "string", value };
        break;
      }
      case "output": {
        output = value === "-" ? { kind: "stdout" } : { kind: "file", path: value };
        break;
      }
      case "lang": {
        const parsed = parseLanguage(value);
        if (parsed === undefined) {
          return error(
            `unknown language \`${value}\`; expected \`rules\`, \`typescript\`, or \`ts\``,
          );
        }
        language = parsed;
        break;
      }
    }
  }

  return {
    ok: true,
    args: {
      kind: "compile",
      input: input ?? { kind: "stdin", explicit: false },
      output: output ?? { kind: "stdout" },
      language,
    },
  };
}

function parseLanguage(value: string): Language | undefined {
  if (value === "rules") {
    return "rules";
  }
  if (value === "typescript" || value === "ts") {
    return "typescript";
  }
  return undefined;
}

function conflictError(): ParseArgsResult {
  return error("`--input` and `--string` cannot be used together");
}

function error(message: string, usageHint = false): ParseArgsResult {
  return { ok: false, error: { message, usageHint } };
}

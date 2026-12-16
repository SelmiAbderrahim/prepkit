import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { generateStructured } from "@/lib/prepkit/interview-browser";
import { PROMPT_REGISTRY } from "@/lib/prepkit/prompts/registry";

// Prompt 67 (F0.6): replay every prompt fixture against a live model with the
// operator's own OpenRouter key. Never run in CI. The provider bills the key.
//
//   OPENROUTER_REPLAY_KEY=... pnpm prompts:replay --model=<vendor/model> [--prompt=<id>]
//
// It prints the prompt, case and outcome only: no key, reply or input text.
const arg = (name: string) =>
  process.argv
    .find((value) => value.startsWith(`--${name}=`))
    ?.slice(name.length + 3);
const secret = process.env.OPENROUTER_REPLAY_KEY;
const model = arg("model");
if (!secret || !model) {
  console.error("Set OPENROUTER_REPLAY_KEY and pass --model=<vendor/model>.");
  process.exit(2);
}
// The transport refuses to run outside a browser; this drill is the one
// operator-run exception and sends the key only to the pinned endpoint.
Object.defineProperty(globalThis, "window", { value: {}, configurable: true });

const dir = path.resolve("src/lib/prepkit/prompts/fixtures");
let failed = 0;
for (const file of readdirSync(dir).sort()) {
  const fixture = JSON.parse(readFileSync(path.join(dir, file), "utf8")) as {
    prompt: string;
    cases: Array<{ name: string; input: unknown }>;
  };
  if (arg("prompt") && arg("prompt") !== fixture.prompt) continue;
  const entry = PROMPT_REGISTRY.find((item) => item.id === fixture.prompt);
  if (!entry) throw new Error(`no prompt ${fixture.prompt}`);
  for (const item of fixture.cases) {
    const result = await generateStructured({
      ...entry.build(item.input),
      schema: entry.schema,
      model,
      providerKey: secret,
    });
    const problems = result.ok
      ? entry.problems(item.input, result.value)
      : [result.error];
    if (problems.length) failed++;
    console.log(
      JSON.stringify({
        prompt: entry.id,
        version: entry.version,
        case: item.name,
        ok: problems.length === 0,
        attempts: result.ok ? result.attempts : null,
        problems,
      }),
    );
  }
}
process.exit(failed ? 1 : 0);

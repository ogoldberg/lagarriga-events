import { existsSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadHistory } from "../history/lib/load.mjs";
import { renderHistory } from "../history/lib/render.mjs";
import { validateHistory } from "../history/lib/validate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const defaultContent = join(root, "history/content");

try {
  const { values } = parseArgs({
    options: {
      content: { type: "string", default: defaultContent },
      facts: { type: "string", default: join(root, "docs/history/facts.json") },
      out: { type: "string", default: join(root, "public/history.html") },
    },
  });
  const imageDir = resolve(values.content) === defaultContent
    ? join(root, "public/history/img")
    : join(values.content, "img");
  const content = loadHistory(values.content, values.facts);
  const errors = validateHistory(content, {
    imageExists: (file) => existsSync(join(imageDir, file)),
  });

  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    writeFileSync(values.out, renderHistory(content));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

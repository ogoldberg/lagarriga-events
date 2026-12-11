import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const CHAPTER_FILE = /^\d\d-[a-z0-9-]+\.json$/;

function readJson(file) {
  const text = readFileSync(file, "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new SyntaxError(`${file}: ${error.message}`, { cause: error });
  }
}

function indexJson(file) {
  const entries = readJson(file);
  if (!Array.isArray(entries)) throw new TypeError(`${file}: expected an array`);
  return new Map(entries.map((entry) => [entry?.id, entry]));
}

export function loadHistory(dir, factsPath) {
  const chaptersDir = join(dir, "chapters");
  const chapters = readdirSync(chaptersDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && CHAPTER_FILE.test(entry.name))
    .map((entry) => readJson(join(chaptersDir, entry.name)))
    .sort((a, b) => a?.order - b?.order);

  return {
    overview: readJson(join(dir, "overview.json")),
    chapters,
    sources: indexJson(join(dir, "sources.json")),
    images: indexJson(join(dir, "images.json")),
    facts: indexJson(factsPath),
  };
}

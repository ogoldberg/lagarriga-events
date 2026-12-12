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

function indexJson(file, errors) {
  const entries = readJson(file);
  if (!Array.isArray(entries)) throw new TypeError(`${file}: expected an array`);
  const index = new Map();
  for (const [position, entry] of entries.entries()) {
    const id = entry?.id;
    if (typeof id !== "string" || !id.trim()) {
      errors.push(`${file} entry ${position}: id must be a non-empty string`);
      continue;
    }
    if (index.has(id)) errors.push(`${file}: duplicate id ${id}`);
    index.set(id, entry);
  }
  return index;
}

export function loadHistory(dir, factsPath) {
  const chaptersDir = join(dir, "chapters");
  const chapterEntries = readdirSync(chaptersDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && CHAPTER_FILE.test(entry.name))
    .map(({ name }) => ({ name, chapter: readJson(join(chaptersDir, name)) }))
    .sort((a, b) => a.chapter?.order - b.chapter?.order);

  const loadErrors = [];
  const content = {
    overview: readJson(join(dir, "overview.json")),
    chapters: chapterEntries.map(({ chapter }) => chapter),
    chapterFiles: chapterEntries.map(({ name }) => name),
    sources: indexJson(join(dir, "sources.json"), loadErrors),
    images: indexJson(join(dir, "images.json"), loadErrors),
    facts: indexJson(factsPath, loadErrors),
  };
  if (loadErrors.length) content.loadErrors = loadErrors;
  return content;
}

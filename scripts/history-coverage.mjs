import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadHistory } from "../history/lib/load.mjs";
import { LANGS, markers } from "../history/lib/validate.mjs";

function blockTexts(block) {
  switch (block.type) {
    case "p": return [block.text];
    case "ul": return block.items;
    case "h3": return block.label === true ? [] : [block.text];
    case "figure": return block.caption && block.label !== true ? [block.caption] : [];
    default: return [];
  }
}

function citedFacts({ overview, chapters, parts = [] }) {
  const cited = new Set();
  for (const section of [overview, ...chapters, ...parts]) {
    const { intro, timeline = [], blocks = [], opening = [], bridge = [], notes = {} } = section;
    const texts = [intro, ...timeline.map(({ text }) => text), ...[...blocks, ...opening, ...bridge].flatMap(blockTexts)];
    const keys = new Set();
    for (const text of texts) {
      for (const lang of LANGS) {
        if (typeof text?.[lang] !== "string") continue;
        for (const key of markers(text[lang])) keys.add(key);
      }
    }
    for (const key of keys) {
      for (const id of notes[key]?.facts ?? []) cited.add(id);
    }
  }
  return cited;
}

export function coverage({ v1Cited, content }) {
  const { excludedFacts = new Map() } = content;
  const cited = citedFacts(content);
  return {
    dropped: [...v1Cited].filter((id) => !cited.has(id)).sort(),
    added: [...cited].filter((id) => !v1Cited.has(id)).sort(),
    excludedCited: [...cited].filter((id) => excludedFacts.has(id)).sort(),
  };
}

function chaptersForParts(parts, selection) {
  const chapters = new Set();
  for (const id of selection.split(",")) {
    const part = parts.find((entry) => entry.id === id);
    if (!part) throw new Error(`Unknown part ${JSON.stringify(id)} in history/narrative/parts.json`);
    for (const chapter of part.chapters) chapters.add(chapter);
  }
  return chapters;
}

function reportRows(ids, facts, chapters) {
  const rows = [];
  for (const id of ids) {
    const fact = facts.get(id);
    if (!fact) throw new Error(`No entry for fact ${id} in docs/history/facts.json`);
    if (!chapters || chapters.has(fact.chapter)) rows.push(`${id} — ${fact.claim}`);
  }
  return rows;
}

function main() {
  const { values } = parseArgs({ options: { parts: { type: "string" } } });
  const root = fileURLToPath(new URL("../", import.meta.url));
  const narrative = join(root, "history/narrative");
  const chaptersDir = join(narrative, "chapters");
  const noChapters = "No chapters found in history/narrative/chapters";
  if (!existsSync(chaptersDir) || readdirSync(chaptersDir).length === 0) throw new Error(noChapters);
  const content = loadHistory(narrative, join(root, "docs/history/facts.json"), {
    sharedDir: join(root, "history/content"),
  });
  if (content.chapters.length === 0) throw new Error(noChapters);
  if (content.loadErrors?.length) throw new Error(content.loadErrors.join("\n"));

  const chapters = values.parts === undefined ? undefined : chaptersForParts(content.parts, values.parts);
  const v1Cited = new Set(JSON.parse(readFileSync(join(narrative, "v1-cited-facts.json"), "utf8")));
  const { dropped, added, excludedCited } = coverage({ v1Cited, content });
  const droppedRows = reportRows(dropped, content.facts, chapters);
  const addedRows = reportRows(added, content.facts, chapters);
  console.log([`Dropped facts (${droppedRows.length})`, ...droppedRows,
    "", `Added facts (${addedRows.length})`, ...addedRows].join("\n"));
  if (excludedCited.length) {
    const rows = excludedCited.map((id) => `${id} — ${content.excludedFacts.get(id)}`);
    console.error([`Excluded facts cited (${rows.length})`, ...rows].join("\n"));
    process.exitCode = 1;
  }
}

const entry = process.argv[1];
if (entry && existsSync(entry) && realpathSync(entry) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

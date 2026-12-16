import { execFileSync } from "node:child_process";
import { isDeepStrictEqual } from "node:util";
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

// English is the reference for added and dropped facts while a draft still
// carries v1 translations; the exclusion check reads every language.
function citedFacts(sections, langs = ["en"]) {
  const cited = new Set();
  for (const section of sections) {
    const { intro, timeline = [], blocks = [], opening = [], bridge = [], notes = {} } = section;
    const texts = [intro, ...timeline.map(({ text }) => text), ...[...blocks, ...opening, ...bridge].flatMap(blockTexts)];
    const keys = new Set();
    for (const text of texts) {
      for (const lang of langs) {
        if (text?.[lang]) for (const key of markers(text[lang])) keys.add(key);
      }
    }
    for (const key of keys) {
      for (const id of notes[key]?.facts ?? []) cited.add(id);
    }
  }
  return cited;
}

export function coverage({ v1Cited, content, parts }) {
  const { overview, chapters, excludedFacts = new Map() } = content;
  const sections = [overview, ...chapters, ...content.parts];
  let cited = citedFacts(sections);
  const everyLanguage = citedFacts(sections, LANGS);
  let previous = v1Cited instanceof Set ? v1Cited : new Set(Object.values(v1Cited).flat());
  if (parts) {
    const selected = parts.map((id) => {
      const part = content.parts.find((entry) => entry.id === id);
      if (!part) throw new Error(`Unknown part ${JSON.stringify(id)} in history/narrative/parts.json`);
      return part;
    });
    const ids = selected.flatMap((part) => part.chapters);
    previous = new Set(ids.flatMap((id) => v1Cited[id] ?? []));
    cited = citedFacts([...selected, ...chapters.filter(({ id }) => ids.includes(id))]);
  }
  return {
    dropped: [...previous].filter((id) => !cited.has(id)).sort(),
    added: [...cited].filter((id) => !previous.has(id)).sort(),
    excludedCited: [...everyLanguage].filter((id) => excludedFacts.has(id)).sort(),
  };
}

// The merged v1 snapshot is a flat list. Recover its section boundaries from
// the still-frozen v1 chapters, refusing to compare a different baseline.
function baseline(narrative, sharedDir, factsPath, parts) {
  const snapshot = JSON.parse(readFileSync(join(narrative, "v1-cited-facts.json"), "utf8"));
  if (!Array.isArray(snapshot)) return snapshot;
  if (!parts) return new Set(snapshot);
  const { overview, chapters } = loadHistory(sharedDir, factsPath);
  const sections = Object.fromEntries([overview, ...chapters].map((section) =>
    [section === overview ? "overview" : section.id, [...citedFacts([section])]]));
  if (!isDeepStrictEqual(new Set(Object.values(sections).flat()), new Set(snapshot))) {
    throw new Error("v1 chapters differ from v1-cited-facts.json");
  }
  return sections;
}

function reportRows(ids, facts) {
  return ids.map((id) => {
    const fact = facts.get(id);
    if (!fact) throw new Error(`No entry for fact ${id} in docs/history/facts.json`);
    return `${id} — ${fact.claim}`;
  });
}

// Keep shared values in every language's comparison, including the block
// type, timeline year and figure id. Compare note dependencies separately.
function project(value, lang) {
  if (Array.isArray(value)) return value.map((item) => project(item, lang));
  if (!value || typeof value !== "object") return value;
  const keys = Object.keys(value);
  if (keys.length && keys.every((key) => LANGS.includes(key))) return value[lang];
  return Object.fromEntries(keys.map((key) => [key, project(value[key], lang)]));
}

function claimInputs({ content, facts = content.facts }) {
  const fields = new Map();
  const notes = new Map();
  const owners = new Map(content.parts.flatMap((part) => part.chapters.map((id) => [id, part.id])));
  const positions = new Map(content.parts.flatMap((part) => part.chapters.map((id, index) => [id, index])));
  function field(name, value) {
    for (const lang of LANGS) fields.set(`${name} ${lang}`, project(value, lang));
  }
  function section(page, label, entry) {
    const prefix = `${page} ${label}`;
    const citations = new Map();
    function prose(name, item) {
      const key = `${prefix} ${name}`;
      const image = item.image && content.images.get(item.image);
      if (image) field(`history/sources images.json image ${item.image}`, image);
      field(key, [item, image, owners.get(item.chapter)]);
      const texts = item.items ?? [item.text ?? item.caption ?? item];
      for (const text of texts) {
        for (const lang of LANGS) {
          for (const marker of markers(text[lang] ?? "")) {
            if (!citations.has(marker)) citations.set(marker, new Set());
            citations.get(marker).add(`${key} ${lang}`);
          }
        }
      }
    }
    for (const key of ["title", "description", "teaser"]) {
      if (!entry[key]) continue;
      field(`${prefix} ${key}`, entry[key]);
      if (page !== "history") field(`history ${label} ${key}`, [page, entry[key]]);
    }
    if (entry.intro) prose("intro", entry.intro);
    for (const [key, location] of Object.entries({
      blocks: "block", opening: "opening block", bridge: "bridge block", timeline: "timeline",
    })) {
      entry[key]?.forEach((item, index) => prose(`${location} ${index}`, item));
    }
    for (const [key, note] of Object.entries(entry.notes ?? {})) {
      const source = content.sources.get(note.source);
      if (source && citations.has(key)) field(`history/sources sources.json source ${note.source}`, source);
      notes.set(`${prefix} note ${key}`, {
        note, source, facts: note.facts.map((id) => facts.get(id)), references: citations.get(key) ?? new Set(),
      });
    }
  }
  section("history", "overview.json", content.overview);
  for (const part of content.parts) section(`history/${part.id}`, `parts.json part ${part.id}`, part);
  for (const chapter of content.chapters) {
    const page = `history/${owners.get(chapter.id)}`;
    // A reorder within a part changes the rendered page without changing any text.
    field(`${page} chapter ${chapter.id} position`, { index: positions.get(chapter.id), order: chapter.order });
    section(page, `chapter ${chapter.id}`, chapter);
  }
  return { fields, notes };
}

export function claimScope(before, after) {
  const a = claimInputs(before);
  const b = claimInputs(after);
  const changed = new Set();
  for (const key of new Set([...a.fields.keys(), ...b.fields.keys()])) {
    if (!isDeepStrictEqual(a.fields.get(key), b.fields.get(key))) changed.add(key);
  }
  for (const key of new Set([...a.notes.keys(), ...b.notes.keys()])) {
    const old = a.notes.get(key);
    const current = b.notes.get(key);
    if (isDeepStrictEqual(old, current)) continue;
    for (const lang of LANGS) changed.add(`${key} ${lang}`);
    for (const note of [old, current]) {
      for (const line of note?.references ?? []) changed.add(line);
    }
  }
  return [...changed].sort();
}

function atCommit(root, commit) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 ** 2 });
  const sha = git("rev-parse", "--verify", "--end-of-options", `${commit}^{commit}`).trim();
  const paths = git("ls-tree", "-r", "--name-only", sha, "--", "history").trim().split("\n");
  const shared = "history/content";
  const dir = paths.includes(`${shared}/parts.json`) ? shared : "history/narrative";
  const read = (file) => JSON.parse(git("show", `${sha}:${file}`));
  const index = (file) => new Map(read(file).map((row) => [row.id, row]));
  return { content: {
    parts: read(`${dir}/parts.json`), overview: read(`${dir}/overview.json`),
    chapters: paths.filter((path) => path.startsWith(`${dir}/chapters/`) && /\/\d\d-[a-z0-9-]+\.json$/.test(path)).map(read),
    sources: index(`${shared}/sources.json`), images: index(`${shared}/images.json`),
    facts: index("docs/history/facts.json"),
  } };
}

function main() {
  const { values } = parseArgs({ options: { "claim-scope": { type: "string" }, parts: { type: "string" } } });
  const root = fileURLToPath(new URL("../", import.meta.url));
  const sharedDir = join(root, "history/content");
  const factsPath = join(root, "docs/history/facts.json");
  const narrative = existsSync(join(sharedDir, "parts.json")) ? sharedDir : join(root, "history/narrative");
  const chaptersDir = join(narrative, "chapters");
  const noChapters = "No chapters found in history/narrative/chapters";
  if (!existsSync(chaptersDir) || readdirSync(chaptersDir).length === 0) throw new Error(noChapters);
  const content = loadHistory(narrative, factsPath, { sharedDir });
  if (content.chapters.length === 0) throw new Error(noChapters);
  if (content.loadErrors?.length) throw new Error(content.loadErrors.join("\n"));
  if (values["claim-scope"] !== undefined) {
    for (const line of claimScope(atCommit(root, values["claim-scope"]), { content })) console.log(line);
    return;
  }
  const parts = values.parts?.split(",");
  const v1Cited = baseline(narrative, sharedDir, factsPath, parts);
  const { dropped, added, excludedCited } = coverage({ v1Cited, content, parts });
  const droppedRows = reportRows(dropped, content.facts);
  const addedRows = reportRows(added, content.facts);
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

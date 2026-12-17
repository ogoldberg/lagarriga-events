import { spawnSync } from "node:child_process";
import {
  existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync,
  rmdirSync, unlinkSync, writeFileSync,
} from "node:fs";
import { parseArgs } from "node:util";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadHistory } from "../history/lib/load.mjs";
import { renderHistory, renderSite } from "../history/lib/render.mjs";
import { validateHistory } from "../history/lib/validate.mjs";
import { progressSelection as draftSelection, publishedPages, publishedReportPages, loadPublished } from "../history/lib/publish.mjs";

const root = realpathSync.native(fileURLToPath(new URL("../", import.meta.url)));
const shared = join(root, "history/content");
const narrative = join(root, "history/narrative");
const manifest = ".history-draft-output";
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const inspect = (path) => lstatSync(path, { throwIfNoEntry: false });

function inside(parent, path) {
  const name = relative(parent, path);
  return !isAbsolute(name) && name !== ".." && !name.startsWith(".." + sep);
}

function refuser(out) {
  return (reason) => {
    throw new Error(`refusing --out ${out}: ${reason}`);
  };
}

// Resolve an output path through the filesystem and refuse it inside the repository.
function resolveOut(dir, refuse) {
  // Preserve link/.. until the filesystem has resolved it. Native realpath
  // also returns the on-disk spelling on case-insensitive volumes.
  if (!dir) refuse("empty name");
  let parent = isAbsolute(dir) ? dir : process.cwd() + sep + dir;
  const missing = [];
  while (!inspect(parent)) {
    if (basename(parent) === "..") refuse("cannot resolve parent of a missing directory");
    missing.unshift(basename(parent));
    parent = dirname(parent);
  }
  let existing;
  try {
    existing = realpathSync.native(parent);
  } catch {
    refuse("cannot resolve directory");
  }
  const path = join(existing, ...missing);
  if (inside(root, path)) refuse("inside repository");
  return { path, existing, missing };
}

// A v1 --out names a file: refuse a directory spelling before dirname/join drop its "/", "." or "..".
function resolveOutFile(out) {
  const refuse = refuser(out);
  if (/(^|[\\/])\.{1,2}$|[\\/]$/.test(out)) refuse("names a directory");
  const { path } = resolveOut(out, refuse);
  if (inspect(path)?.isDirectory()) refuse("names a directory");
  return path;
}

function checkOutDir(dir) {
  const refuse = refuser(dir);
  const { path, existing, missing } = resolveOut(dir, refuse);
  if (!inspect(existing).isDirectory()) refuse("not a directory");
  const previous = new Set();
  if (!missing.length && readdirSync(path).length) {
    const file = join(path, manifest);
    if (!inspect(file)?.isFile()) refuse(manifest + " missing or not a regular file");
    let entries;
    try {
      entries = readJson(file);
    } catch {
      refuse(manifest + " is invalid");
    }
    if (!Array.isArray(entries)) refuse(manifest + " is invalid");
    for (const entry of entries) {
      if (typeof entry !== "string" || isAbsolute(entry) || entry === manifest) continue;
      if (entry.split(sep).some((part) => !part || part === "." || part === "..")) continue;
      previous.add(entry);
    }
  }
  return { path, previous, refuse };
}

// Preflight the entire rebuild, including retired paths, before touching any file.
function checkOutPaths({ path, previous, refuse }, writes) {
  const remove = [];
  for (const name of new Set([...previous, ...writes.keys(), manifest])) {
    const parts = name.split(sep);
    if (isAbsolute(name) || parts.some((part) => !part || part === "." || part === "..")) refuse(name);
    let current = path;
    for (const [i, component] of parts.entries()) {
      current = join(current, component);
      const stat = inspect(current);
      if (!stat) break;
      if (stat.isSymbolicLink() || !inside(path, realpathSync.native(current))) refuse(name);
      if (i < parts.length - 1) {
        if (!stat.isDirectory()) refuse(name);
      } else {
        if (stat.isDirectory() && previous.has(name) && !writes.has(name)) continue;
        if (!stat.isFile()) refuse(name);
        if (name !== manifest && !previous.has(name)) refuse(name + " exists and the last build did not write it");
        remove.push(current);
      }
    }
  }
  return remove;
}

function writeDraft(output, pages, imageDir) {
  const writes = new Map(pages);
  if (existsSync(imageDir)) {
    for (const file of readdirSync(imageDir, { withFileTypes: true })) {
      if (file.isFile()) writes.set("history/img/" + file.name, readFileSync(join(imageDir, file.name)));
    }
  }
  const remove = checkOutPaths(output, writes);
  const dirs = new Set();
  for (const file of remove) {
    unlinkSync(file);
    for (let dir = dirname(file); dir !== output.path; dir = dirname(dir)) dirs.add(dir);
  }
  for (const dir of [...dirs].sort((a, b) => b.length - a.length)) {
    if (!readdirSync(dir).length) rmdirSync(dir);
  }
  writes.set(manifest, JSON.stringify([...writes.keys()], null, 2) + "\n");
  for (const [file, data] of writes) {
    const target = join(output.path, file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data, { flag: "wx" });
  }
}

// Production: refuse unless every published page has a current verification report.
function publish() {
  const { selection } = loadPublished(root);
  const check = spawnSync(process.execPath, [join(root, "scripts/history-coverage.mjs"), "--check-reports",
    "--pages", publishedReportPages(selection).join(","), "--langs", selection.langs.join(",")],
  { cwd: root, encoding: "utf8" });
  if (check.status !== 0) {
    throw new Error(`verification reports are not current; refresh them before publishing:\n${check.stdout}${check.stderr}`);
  }
  for (const [file, html] of publishedPages(root)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), html);
    console.log(file);
  }
}

function build({ draft, content, facts, out, progress }) {
  if (progress !== undefined && !draft) throw new Error("--progress works only with --draft");
  if (!draft && out === undefined) {
    // The default build publishes from the repository; it takes no other inputs.
    if (content !== undefined) throw new Error("--content needs --out or --draft: the default build publishes");
    if (facts !== undefined) throw new Error("--facts works only with --draft or --out");
    return publish();
  }
  facts ??= join(root, "docs/history/facts.json");
  const output = draft && checkOutDir(out ?? "/tmp/history-draft");
  // The v1 page is published only by the default build; --out is for copies outside the repository.
  const outFile = !draft && out !== undefined && resolveOutFile(out);
  const dir = resolve(content ?? (draft ? narrative : shared));
  const isNarrative = draft && dir === narrative;
  if (isNarrative && !existsSync(join(dir, "v1-note-anchors.json"))) {
    throw new Error("Missing history/narrative/v1-note-anchors.json");
  }
  const imageDir = isNarrative || dir === shared ? join(root, "public/history/img") : join(dir, "img");
  const data = loadHistory(dir, facts, { sharedDir: isNarrative ? shared : dir });
  const selection = draft ? draftSelection(progress ? readJson(progress) : data.progress) : {};
  const errors = validateHistory(data, {
    ...selection,
    imageExists: (file) => inspect(join(imageDir, file))?.isFile() ?? false,
  });
  if (errors.length) throw new Error(errors.join("\n"));
  if (draft) {
    if (!data.hasPartsFile) throw new Error("Missing parts.json");
    writeDraft(output, renderSite(data, selection), imageDir);
    console.log(out ?? "/tmp/history-draft");
  } else {
    writeFileSync(outFile, renderHistory(data));
  }
}

try {
  const { values } = parseArgs({
    options: {
      draft: { type: "boolean" },
      progress: { type: "string" },
      content: { type: "string" },
      facts: { type: "string" },
      out: { type: "string" },
    },
  });
  build(values);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

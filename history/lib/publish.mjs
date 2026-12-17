// Production history files. v1 stays the page at /history; the narrative parts listed in
// history/narrative/progress.json are published alongside it, in the languages listed there
// (owner 2026-12-17). The narrative welcome page is not published until the full release.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadHistory } from "./load.mjs";
import { renderHistory, renderSite } from "./render.mjs";
import { LANGS, validateHistory } from "./validate.mjs";

export function progressSelection(progress) {
  const { parts, langs } = progress ?? {};
  if (!Array.isArray(parts)) throw new Error("progress.parts must be an array");
  if (!Array.isArray(langs) || !langs.includes("en") || new Set(langs).size !== langs.length ||
      langs.some((lang) => !LANGS.includes(lang))) {
    throw new Error("progress.langs must include en and contain only distinct supported languages");
  }
  return { parts, langs };
}

// Pages are checked by report as "history/<part>" and "history/sources".
export function publishedReportPages(selection) {
  return [...selection.parts.map((id) => `history/${id}`), "history/sources"];
}

export function loadPublished(root) {
  const facts = join(root, "docs/history/facts.json");
  const shared = join(root, "history/content");
  const v1 = loadHistory(shared, facts);
  const site = loadHistory(join(root, "history/narrative"), facts, { sharedDir: shared });
  const selection = progressSelection(site.progress);
  const imageExists = (file) => existsSync(join(root, "public/history/img", file));
  const errors = [
    ...validateHistory(v1, { imageExists }),
    ...validateHistory(site, { ...selection, imageExists }),
  ];
  if (errors.length) throw new Error(errors.join("\n"));
  if (!site.hasPartsFile) throw new Error("Missing history/narrative/parts.json");
  return { v1, site, selection };
}

// Map of repository path -> HTML for every production history page.
export function publishedPages(root) {
  const { v1, site, selection } = loadPublished(root);
  const newPages = site.parts.filter((part) => selection.parts.includes(part.id));
  const pages = new Map([["public/history.html", renderHistory(v1, { newPages })]]);
  for (const [file, html] of renderSite(site, selection)) {
    if (file !== "history.html") pages.set(`public/${file}`, html);
  }
  return pages;
}

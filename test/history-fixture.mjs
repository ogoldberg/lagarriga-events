import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { loadHistory } from "../history/lib/load.mjs";

export const translated = (en) => ({ en, ca: en, es: en });

// Compose the plan's two-part example from fresh copies of the shared fixtures.
export function siteFixture() {
  const load = (name) => {
    const dir = fileURLToPath(new URL("./fixtures/" + name, import.meta.url));
    return loadHistory(dir, join(dir, "facts.json"));
  };
  const site = load("history-narrative");
  const legacy = load("history");
  const war = legacy.chapters[1];
  war.blocks = [war.blocks[0]];
  delete war.notes.b;
  site.chapters.push(war);
  site.parts[0].chapters.push("before");
  Object.assign(site.parts[1], {
    id: "taken-back", title: translated("Taken back"), chapters: ["war"],
    bridge: structuredClone(site.parts[0].bridge),
  });
  for (const [id, source] of legacy.sources) site.sources.set(id, source);
  for (const [id, fact] of legacy.facts) site.facts.set(id, fact);
  site.facts.set("F-timeline", {
    id: "F-timeline", source: "fixture", verified: true, claim: "Civil War, 1936.", passage: "Civil War, 1936.",
  });
  site.overview.notes.b = { source: "fixture", facts: ["F-timeline"], locator: translated("Timeline") };
  site.overview.timeline.push({ year: "1936", chapter: "war", text: translated("Civil War {b}") });
  return site;
}

export function springOnly(content) {
  const copy = structuredClone(content);
  const part = copy.parts.find(({ id }) => id === "taken-back");
  for (const key of ["teaser", "opening", "bridge", "notes"]) delete part[key];
  return copy;
}

export function citedOpening() {
  const site = siteFixture();
  const part = site.parts[0];
  part.opening = [{ type: "p", text: translated("The first excavation examined the baths in 1961. {a}") }];
  part.notes = { a: { source: "crat2022", facts: ["F-can-terrers-baths-1961"], locator: translated("p. 6") } };
  return site;
}

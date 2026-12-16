function historyRedirect(hash, { chapterToPart, legacyNotes, citedSources }) {
  if (!hash.startsWith("#")) return null;
  let fragment;
  try {
    fragment = decodeURIComponent(hash.slice(1));
  } catch {
    return null;
  }
  if (Object.hasOwn(legacyNotes, fragment)) return legacyNotes[fragment];
  const chapter = fragment.replace(/-n\d+$/, "");
  if (Object.hasOwn(chapterToPart, chapter)) {
    return "/history/" + chapterToPart[chapter] + "#" + chapter;
  }
  if (fragment.startsWith("src-")) {
    return "/history/sources#" + (citedSources.includes(fragment.slice(4)) ? fragment : "sources");
  }
  if (fragment === "sources" || fragment === "credits") return "/history/sources#" + fragment;
  return null;
}

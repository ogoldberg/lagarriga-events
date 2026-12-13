import { existsSync } from "node:fs";
import { join } from "node:path";

export const LANGS = ["en", "ca", "es"];

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_CHAPTER_ID = /^(?:overview|sources|credits)$|^src-|-n\d+$/;
const RESERVED_PART_IDS = new Set(["img", "sources", "credits", "legends"]);
const hasText = (value) => typeof value === "string" && value.trim().length > 0;
const isHttps = (value) => hasText(value) && /^https:\/\//i.test(value) && URL.canParse(value);

export function markers(text) {
  return Array.from(text.matchAll(/\{([a-z0-9]+)\}/g), (match) => match[1]);
}

export function validateHistory({
  overview, chapters, chapterFiles = [], sources, images, imageDir, facts, loadErrors = [],
  parts: historyParts, hasPartsFile = historyParts !== undefined, excludedFacts = new Map(),
}, {
  imageExists = (file) => imageDir !== undefined && existsSync(join(imageDir, file)),
  langs = LANGS, parts,
} = {}) {
  const errors = [...loadErrors];
  const chapterIds = new Set();
  const selectedParts = parts === undefined ? undefined : new Set(parts);
  const hasParts = hasPartsFile || historyParts?.length > 0;
  const timelineLang = langs.includes("en") ? "en" : langs[0];

  function checkTranslations(text, location, checkText) {
    for (const lang of langs) {
      if (!hasText(text?.[lang])) errors.push(`${location} ${lang}: missing text`);
      else checkText?.(text[lang], lang);
    }
  }

  function array(value, location) {
    if (Array.isArray(value)) return value;
    errors.push(`${location}: expected an array`);
    return [];
  }

  function checkTitle(title, location) {
    checkTranslations(title, location, (translation, lang) => {
      if (markers(translation).length) errors.push(`${location} ${lang}: a title may not cite a note`);
      if (/\p{N}/u.test(translation)) errors.push(`${location} ${lang}: contains a digit`);
    });
  }

  function checkNarration(text, location) {
    checkTranslations(text, location, (translation, lang) => {
      if (markers(translation).length) errors.push(`${location} ${lang}: narration may not cite a note`);
      if (/\p{N}/u.test(translation)) errors.push(`${location} ${lang}: narration contains a digit`);
    });
  }

  for (const [id, source] of sources) {
    if (!hasText(source?.title)) errors.push(`sources.json source ${id}: missing title`);
    if (!isHttps(source?.url)) errors.push(`sources.json source ${id}: url must be https`);
  }

  for (const [id, fact] of facts) {
    const location = `facts.json fact ${id}`;
    if (!sources.has(fact?.source)) errors.push(`${location}: unknown source ${fact?.source}`);
    if (!hasText(fact?.passage)) errors.push(`${location}: missing source passage`);
  }

  for (const [id, image] of images) {
    const location = `images.json image ${id}`;
    const { file, width, height, author, licence, licenceUrl, sourceUrl, alt } = image ?? {};
    if (Object.hasOwn(image ?? {}, "caption")) {
      errors.push(`${location}: caption belongs to the figure block in the chapter`);
    }
    if (!hasText(file) || /[/\\]/.test(file) || file === "." || file === "..") {
      errors.push(`${location}: expected a local file name`);
    } else if (!imageExists(file)) {
      errors.push(`${location}: missing file ${file}`);
    }
    if (![width, height].every((size) => Number.isInteger(size) && size > 0)) {
      errors.push(`${location}: width and height must be positive integers`);
    }
    if (!hasText(author)) errors.push(`${location}: missing author`);
    if (!hasText(licence)) errors.push(`${location}: missing licence`);
    if (!isHttps(licenceUrl)) errors.push(`${location}: licenceUrl must be https`);
    if (!isHttps(sourceUrl)) errors.push(`${location}: sourceUrl must be https`);
    checkTranslations(alt, `${location} alt`);
  }

  function checkSection(section, location, { isOverview = false, isPart = false, companion = false, lastPart = false, titleFile = location } = {}) {
    let notes = section?.notes;
    const narrationOnly = !isOverview && section?.blocks?.length > 0
      && Array.isArray(section.blocks) && section.blocks.every((block) => block?.type === "narration");
    if (notes === undefined && (isPart || narrationOnly)) notes = {};
    if (!notes || typeof notes !== "object" || Array.isArray(notes)) {
      errors.push(`${location}: expected a notes object`);
      notes = {};
    }
    const used = new Set();

    function checkCitations(text, at, required = true) {
      let reference;
      let timelineKeys;
      let hasUnknownNote = false;
      checkTranslations(text, at, (translation, lang) => {
        const keys = new Set(markers(translation));
        if (lang === timelineLang) timelineKeys = keys;
        if (required && keys.size === 0) {
          errors.push(`${at} ${lang}: no note`);
          return;
        }
        for (const key of keys) {
          used.add(key);
          if (!Object.hasOwn(notes, key)) {
            errors.push(`${at} ${lang}: unknown note ${key}`);
            hasUnknownNote = true;
          }
        }
        if (!reference) reference = keys;
        else if (keys.size !== reference.size || [...keys].some((key) => !reference.has(key))) {
          errors.push(`${at} ${lang}: different notes across languages`);
        }
      });
      return hasUnknownNote ? undefined : timelineKeys;
    }

    function checkClaim(text, at, labelAt, label) {
      if (!label) {
        checkCitations(text, at);
        return;
      }
      checkTranslations(text, `${labelAt} label`, (translation, lang) => {
        if (/\p{N}/u.test(translation)) errors.push(`${labelAt} label ${lang}: contains a digit`);
        for (const key of new Set(markers(translation))) {
          errors.push(`${labelAt} label ${lang}: marker ${key} is not allowed`);
        }
      });
    }

    function checkBlock(block, at) {
      if (isPart && block?.type !== "p" && block?.type !== "narration") {
        errors.push(`${at}: only p and narration are allowed in a part`);
        return;
      }
      if (companion && block?.type === "h2") {
        checkTitle(block.text, at);
        return;
      }
      switch (block?.type) {
        case "p":
          checkCitations(block.text, at);
          break;
        case "narration":
          checkNarration(block.text, at);
          break;
        case "ul":
          array(block.items, `${at} items`).forEach((item, index) => checkCitations(item, `${at} item ${index}`));
          break;
        case "h3":
          if (isOverview) errors.push(`${at}: h3 is not allowed in the overview`);
          else checkClaim(block.text, `${at} h3`, at, block.label === true);
          break;
        case "figure":
          if (isOverview) errors.push(`${at}: figure is not allowed in the overview`);
          else {
            if (!images.has(block.image)) errors.push(`${at}: unknown image ${block.image}`);
            if (Object.hasOwn(block, "caption")) {
              checkClaim(block.caption, `${at} figure caption`, at, block.label === true);
            }
          }
          break;
        default:
          errors.push(`${at}: unknown block type ${block?.type}`);
      }
    }

    if (!isPart && !companion) checkTitle(section?.title, `${titleFile} title`);
    if (isPart || companion) checkNarration(section.teaser, `${location} teaser`);
    if (isPart) {
      for (const field of ["opening", "bridge"]) {
        const at = `${location} ${field}`;
        const blocks = section[field];
        if (Array.isArray(blocks) && blocks.length === 0 && !(field === "bridge" && lastPart)) {
          errors.push(`${at}: expected at least one block`);
        }
        array(blocks, at).forEach((block, index) => checkBlock(block, `${at} block ${index}`));
      }
    } else if (isOverview) {
      if (hasParts || Object.hasOwn(section ?? {}, "description")) {
        checkNarration(section?.description, `${location} description`);
      }
      checkCitations(section?.intro, `${location} intro`);
    } else {
      for (const field of ["intro", "timeline"]) {
        if (Object.hasOwn(section ?? {}, field)) errors.push(`${location}: ${field} is only allowed in the overview`);
      }
    }
    if (!isPart) {
      array(section?.blocks, `${location} blocks`).forEach((block, index) => {
        checkBlock(block, `${location} block ${index}`);
      });
    }

    if (isOverview) {
      array(section?.timeline, `${location} timeline`).forEach((entry, index) => {
        const at = `${location} timeline ${index}`;
        if (!chapterIds.has(entry?.chapter)) errors.push(`${at}: unknown chapter ${entry?.chapter}`);
        const year = entry?.year;
        const hasYear = hasText(year);
        if (!hasYear) errors.push(`${at}: missing year`);
        const keys = checkCitations(entry?.text, at);
        if (!hasYear || !keys) return;

        const literalYear = year.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const yearToken = new RegExp(`(?<!\\p{Nd})${literalYear}(?!\\p{Nd})`, "u");
        const factIds = [...keys].flatMap((key) => {
          const ids = notes[key]?.facts;
          return Array.isArray(ids) ? ids : [];
        });
        const yearIsCited = factIds.some((id) => {
          const claim = facts.get(id)?.claim;
          return typeof claim === "string" && yearToken.test(claim);
        });
        if (!yearIsCited) errors.push(`${at}: year ${year} appears in no cited fact`);
      });
    }

    for (const [key, note] of Object.entries(notes)) {
      const at = `${location} note ${key}`;
      if (!used.has(key)) errors.push(`${at}: never cited`);
      if (!sources.has(note?.source)) errors.push(`${at}: unknown source ${note?.source}`);
      checkTranslations(note?.locator, `${at} locator`);
      if (!Array.isArray(note?.facts) || note.facts.length === 0) {
        errors.push(`${at}: no facts`);
        continue;
      }
      for (const id of note.facts) {
        if (excludedFacts.has(id)) {
          errors.push(`${at}: fact ${id} is excluded (${excludedFacts.get(id)})`);
          continue;
        }
        const fact = facts.get(id);
        if (!fact) {
          errors.push(`${at}: unknown fact ${id}`);
          continue;
        }
        if (fact.verified !== true) errors.push(`${at}: fact ${id} is not verified`);
        if (fact.source !== note.source) errors.push(`${at}: fact ${id} source ${fact.source} does not match note source ${note.source}`);
      }
    }
  }

  function checkParts(parts) {
    const partIds = new Set();
    const chapterPositions = new Map(chapters.map((chapter, index) => [chapter?.id, index]));
    const assigned = new Set();
    const selectedChapters = new Set();
    let previousPosition = -1;
    let outOfOrder = false;

    const entries = array(parts, "parts.json");
    const sequence = entries.filter((entry) => entry?.companionTo === undefined);
    entries.forEach((part, index) => {
      const id = part?.id;
      const location = `parts.json part ${id ?? index}`;
      if (typeof id !== "string" || !SLUG.test(id)) errors.push(`${location}: id must be a slug`);
      else if (RESERVED_PART_IDS.has(id)) errors.push(`${location}: id is reserved`);
      if (chapterPositions.has(id)) errors.push(`${location}: id is a chapter id`);
      if (partIds.has(id)) errors.push(`${location}: duplicate id`);
      partIds.add(id);
      checkTitle(part?.title, `${location} title`);

      const selected = !selectedParts || selectedParts.has(id);
      if (part?.companionTo !== undefined) {
        if (!sequence.some((entry) => entry?.id === part.companionTo)) {
          errors.push(`${location} companionTo: expected a numbered part`);
        }
        if (array(part.chapters, `${location} chapters`).length) errors.push(`${location} chapters: expected none`);
        if (selected) {
          if (part.blocks?.length === 0) errors.push(`${location} blocks: expected at least one block`);
          checkSection(part, location, { companion: true });
        }
        return;
      }
      for (const chapter of array(part?.chapters, `${location} chapters`)) {
        if (!chapterPositions.has(chapter)) errors.push(`${location}: unknown chapter ${chapter}`);
        else if (assigned.has(chapter)) errors.push(`parts.json: chapter ${chapter} is in more than one part`);
        else {
          const position = chapterPositions.get(chapter);
          if (position < previousPosition) outOfOrder = true;
          previousPosition = position;
          assigned.add(chapter);
        }
        if (selected) selectedChapters.add(chapter);
      }
      if (part && selected) checkSection(part, location, { isPart: true, lastPart: part === sequence.at(-1) });
    });

    for (const id of chapterPositions.keys()) {
      if (!assigned.has(id)) errors.push(`parts.json: chapter ${id} is in no part`);
    }
    if (outOfOrder) errors.push("parts.json: chapters out of order");
    return selectedChapters;
  }

  const selectedChapters = hasParts ? checkParts(historyParts) : undefined;
  chapters.forEach((chapter, index) => {
    const id = chapter?.id;
    const location = `chapter ${id ?? index}`;
    if (typeof id !== "string" || !SLUG.test(id)) errors.push(`${location}: id must be a slug`);
    else if (RESERVED_CHAPTER_ID.test(id)) errors.push(`${location}: id is reserved for generated anchors`);
    if (chapterIds.has(id)) errors.push(`${location}: duplicate chapter id`);
    chapterIds.add(id);
    if (!Number.isInteger(chapter?.order)) errors.push(`${location}: order must be an integer`);
    if (!selectedParts || !selectedChapters || selectedChapters.has(id)) {
      checkSection(chapter, location, { titleFile: chapterFiles[index] });
    }
  });
  checkSection(overview, "overview.json", { isOverview: true });

  return errors;
}

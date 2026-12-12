export const LANGS = ["en", "ca", "es"];

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_CHAPTER_ID = /^(?:overview|sources|credits)$|^src-|-n\d+$/;
const hasText = (value) => typeof value === "string" && value.trim().length > 0;
const isHttps = (value) => hasText(value) && /^https:\/\//i.test(value) && URL.canParse(value);

export function markers(text) {
  return Array.from(text.matchAll(/\{([a-z0-9]+)\}/g), (match) => match[1]);
}

export function validateHistory({ overview, chapters, chapterFiles = [], sources, images, facts, loadErrors = [] }, { imageExists }) {
  const errors = [...loadErrors];
  const chapterIds = new Set();

  function checkTranslations(text, location, checkText) {
    for (const lang of LANGS) {
      if (!hasText(text?.[lang])) errors.push(`${location} ${lang}: missing text`);
      else checkText?.(text[lang], lang);
    }
  }

  function array(value, location) {
    if (Array.isArray(value)) return value;
    errors.push(`${location}: expected an array`);
    return [];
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

  function checkSection(section, location, { isOverview = false, titleFile = location } = {}) {
    let notes = section?.notes;
    if (!notes || typeof notes !== "object" || Array.isArray(notes)) {
      errors.push(`${location}: expected a notes object`);
      notes = {};
    }
    const used = new Set();

    function checkCitations(text, at, required = true) {
      let reference;
      let englishKeys;
      let hasUnknownNote = false;
      checkTranslations(text, at, (translation, lang) => {
        const keys = new Set(markers(translation));
        if (lang === "en") englishKeys = keys;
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
      return hasUnknownNote ? undefined : englishKeys;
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

    const titleAt = `${titleFile} title`;
    checkTranslations(section?.title, titleAt, (translation, lang) => {
      if (markers(translation).length) errors.push(`${titleAt} ${lang}: a title may not cite a note`);
      if (/\p{N}/u.test(translation)) errors.push(`${titleAt} ${lang}: contains a digit`);
    });
    if (isOverview) {
      checkCitations(section?.intro, `${location} intro`);
    } else {
      for (const field of ["intro", "timeline"]) {
        if (Object.hasOwn(section ?? {}, field)) errors.push(`${location}: ${field} is only allowed in the overview`);
      }
    }
    array(section?.blocks, `${location} blocks`).forEach((block, index) => {
      const at = `${location} block ${index}`;
      switch (block?.type) {
        case "p":
          checkCitations(block.text, at);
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
    });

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

  chapters.forEach((chapter, index) => {
    const id = chapter?.id;
    const location = `chapter ${id ?? index}`;
    if (typeof id !== "string" || !SLUG.test(id)) errors.push(`${location}: id must be a slug`);
    else if (RESERVED_CHAPTER_ID.test(id)) errors.push(`${location}: id is reserved for generated anchors`);
    if (chapterIds.has(id)) errors.push(`${location}: duplicate chapter id`);
    chapterIds.add(id);
    if (!Number.isInteger(chapter?.order)) errors.push(`${location}: order must be an integer`);
    checkSection(chapter, location, { titleFile: chapterFiles[index] });
  });
  checkSection(overview, "overview.json", { isOverview: true });

  return errors;
}

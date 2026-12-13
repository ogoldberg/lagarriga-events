(() => {
  const key = "lge.lang";
  const root = document.documentElement;
  const buttons = document.querySelectorAll(".langs button");
  const page = root.dataset.page;
  const description = document.querySelector('meta[name="description"]');
  const images = document.querySelectorAll("img[data-alt-en]");
  const heading = () => document.querySelector(`h1[data-lang="${root.dataset.show}"]`);

  function show(lang) {
    root.dataset.show = lang;
    root.lang = lang;
    document.title = heading().textContent;
    description.content = description.getAttribute(`data-desc-${lang}`);
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.l === lang));
    }
    for (const image of images) {
      image.alt = image.getAttribute(`data-alt-${lang}`);
    }
  }

  show(root.dataset.show);
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const to = button.dataset.l;
      show(to);
      try {
        localStorage.setItem(key, to);
      } catch {}
      window.posthog?.capture?.("language_changed", { to, page });
    });
  }

  // A deep link (/history#war) lands where the browser jumped before the web fonts settled the
  // layout, and the smooth scrolling the page uses for its own links animates that jump towards a
  // stale position. Jump there instantly, and again once the fonts are ready, unless the visitor has
  // already scrolled or acted, or the fragment has changed since (an in-page link followed by a click
  // with no pointer or key event before it); then give the page its smooth scrolling back.
  let target = null;
  const hash = location.hash;
  try {
    const id = decodeURIComponent(hash.slice(1));
    target = id && document.getElementById(id);
    const missing = !target && id.match(/^([a-z0-9-]+)-n\d+$/);
    if (missing && page.startsWith("history/") && page !== "history/sources") {
      target = page === `history/${missing[1]}` ? heading() : document.getElementById(missing[1]);
      target?.scrollIntoView({ block: "start", behavior: "instant" });
    }
  } catch {}
  if (target && document.fonts) {
    let acted = false;
    for (const type of ["wheel", "touchstart", "keydown", "pointerdown", "hashchange"]) {
      addEventListener(type, () => { acted = true; }, { once: true, passive: true });
    }
    root.style.scrollBehavior = "auto";
    document.fonts.ready.then(() => {
      if (!acted && location.hash === hash) target.scrollIntoView({ block: "start", behavior: "instant" });
      root.style.scrollBehavior = "";
    });
  }
})();

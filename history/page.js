(() => {
  const key = "lge.lang";
  const root = document.documentElement;
  const buttons = document.querySelectorAll(".langs button");
  const langs = Array.from(buttons, (button) => button.dataset.l);
  const images = document.querySelectorAll("img[data-alt-en]");
  let stored;
  try {
    stored = localStorage.getItem(key);
  } catch {}
  const browser = navigator.language?.split("-")[0].toLowerCase();

  function show(lang) {
    root.dataset.show = lang;
    root.lang = lang;
    document.title = document.querySelector(`h1[data-lang="${lang}"]`).textContent;
    for (const button of buttons) {
      button.setAttribute("aria-pressed", String(button.dataset.l === lang));
    }
    for (const image of images) {
      image.alt = image.getAttribute(`data-alt-${lang}`);
    }
  }

  show([stored, browser, "en"].find((lang) => langs.includes(lang)));
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const to = button.dataset.l;
      show(to);
      try {
        localStorage.setItem(key, to);
      } catch {}
      window.posthog?.capture?.("language_changed", { to, page: "history" });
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
    target = hash && document.getElementById(decodeURIComponent(hash.slice(1)));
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

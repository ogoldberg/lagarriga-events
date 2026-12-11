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
})();

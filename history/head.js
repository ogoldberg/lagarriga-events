// Runs in <head>, before the body is drawn, so a slow load never shows all three languages at once.
// It picks the language the same way page.js does; page.js then wires up the buttons and alts.
(() => {
  const langs = ["en", "ca", "es"];
  let stored;
  try {
    stored = localStorage.getItem("lge.lang");
  } catch {}
  const browser = navigator.language?.split("-")[0].toLowerCase();
  const lang = [stored, browser, "en"].find((l) => langs.includes(l));
  document.documentElement.dataset.show = lang;
  document.documentElement.lang = lang;
})();

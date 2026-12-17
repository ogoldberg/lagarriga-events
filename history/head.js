(() => {
  const root = document.documentElement;
  const langs = root.dataset.langs.split(" ");
  let stored;
  try {
    stored = localStorage.getItem("lge.lang");
  } catch {}
  const browser = navigator.language?.split("-")[0].toLowerCase();
  const choice = [stored, browser, langs[0]].find((lang) => langs.includes(lang));
  root.dataset.show = choice;
  root.lang = choice;
})();

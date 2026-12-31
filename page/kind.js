(function (root) {
  const HASH_OF = { model: "models", picture: "pictures", sound: "sounds", music: "music" };
  const KIND_OF = { models: "model", pictures: "picture", sounds: "sound", music: "music" };

  function kindFromHash(hash, kindOfId) {
    const raw = String(hash || "").replace(/^#/, "");
    if (Object.prototype.hasOwnProperty.call(KIND_OF, raw)) return KIND_OF[raw];
    if (raw && typeof kindOfId === "function") {
      const kind = kindOfId(raw);
      if (kind && Object.prototype.hasOwnProperty.call(HASH_OF, kind)) return kind;
    }
    return "model";
  }

  function defaultKind(doc) {
    const buttons = doc.querySelectorAll(".kind-pick");
    for (let i = 0; i < buttons.length; i++) {
      if (buttons[i].getAttribute("data-kind") === "model") return "model";
    }
    if (buttons[0]) return buttons[0].getAttribute("data-kind") || "model";
    return "model";
  }

  function apply(doc, kind) {
    const list = doc.getElementById("things");
    if (list) {
      const cards = list.querySelectorAll(".thing");
      for (let i = 0; i < cards.length; i++) {
        cards[i].hidden = cards[i].getAttribute("data-kind") !== kind;
      }
    }
    const buttons = doc.querySelectorAll(".kind-pick");
    for (let i = 0; i < buttons.length; i++) {
      const on = buttons[i].getAttribute("data-kind") === kind;
      buttons[i].setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  function kindOfId(doc, id) {
    const card = doc.getElementById(id);
    if (!card || !card.classList || !card.classList.contains("thing")) return "";
    return card.getAttribute("data-kind") || "";
  }

  function bind(doc, loc, hist) {
    if (!doc || !doc.querySelector(".kind-pick")) return;

    const read = () => kindFromHash(loc.hash, (id) => kindOfId(doc, id));

    const writeHash = (kind) => {
      const want = HASH_OF[kind];
      if (!want) return;
      const next = "#" + want;
      if (loc.hash === next) return;
      loc.hash = want;
    };

    const start = loc.hash ? read() : defaultKind(doc);
    apply(doc, start);
    if (!loc.hash) {
      const want = HASH_OF[start];
      if (want && hist && typeof hist.replaceState === "function") hist.replaceState(null, "", "#" + want);
      else if (want) loc.hash = want;
    }

    doc.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest && e.target.closest(".kind-pick");
      if (!btn) return;
      const kind = btn.getAttribute("data-kind");
      if (!HASH_OF[kind]) return;
      apply(doc, kind);
      writeHash(kind);
    });

    if (typeof root.addEventListener === "function") {
      root.addEventListener("hashchange", () => {
        apply(doc, read());
      });
    }
  }

  root.bloodKind = { kindFromHash, defaultKind, apply, HASH_OF, KIND_OF, bind };

  if (typeof document !== "undefined") {
    const go = () => bind(document, location, typeof history !== "undefined" ? history : null);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
    else go();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);

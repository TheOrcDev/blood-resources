(function (root) {
  let live = null;

  function formatTime(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return "0:00";
    const s = Math.floor(n + 1e-6);
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ":" + (r < 10 ? "0" : "") + r;
  }

  function clipsOf(card) {
    return card.querySelectorAll("audio");
  }

  function totalOf(audio) {
    const d = audio && audio.duration;
    if (typeof d === "number" && Number.isFinite(d) && d > 0) return d;
    const listed = audio && audio.getAttribute && audio.getAttribute("data-seconds");
    const n = listed ? Number(listed) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function setPlaying(card, on) {
    const btn = card.querySelector(".hear-play");
    const name = (card.querySelector("h2") && card.querySelector("h2").textContent) || "sound";
    if (!btn) return;
    btn.textContent = on ? "Pause" : "Play";
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.setAttribute("aria-label", (on ? "Pause " : "Play ") + name);
  }

  function paint(card, audio) {
    const time = card.querySelector(".hear-time");
    const seek = card.querySelector(".hear-seek");
    const shown = card.querySelector(".shown");
    const cur = audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
    const tot = totalOf(audio);
    if (time) time.textContent = formatTime(cur) + " / " + formatTime(tot);
    const ratio = tot > 0 ? Math.min(1, Math.max(0, cur / tot)) : 0;
    if (seek && seek.getAttribute("data-drag") !== "1") {
      seek.value = String(Math.round(ratio * 1000));
    }
    if (shown && shown.style && typeof shown.style.setProperty === "function") {
      shown.style.setProperty("--hear", String(ratio));
    }
  }

  function stop(audio) {
    if (!audio) return;
    try {
      audio.pause();
    } catch {
      /* some engines throw if the element is already gone */
    }
  }

  function take(audio, card) {
    if (live && live.audio && live.audio !== audio) {
      stop(live.audio);
      if (live.card) setPlaying(live.card, false);
      if (live.card && live.card !== card) paint(live.card, live.audio);
    }
    live = { audio: audio, card: card };
  }

  function fail(card) {
    const told = card.querySelector(".told");
    if (told) told.textContent = "Couldn't play. Use Download.";
  }

  function bindCard(card) {
    const clips = clipsOf(card);
    if (!clips.length) return;
    const ui = card.querySelector(".hear-ui");
    const play = card.querySelector(".hear-play");
    const seek = card.querySelector(".hear-seek");
    const pick = card.querySelector(".hear-pick");
    const shown = card.querySelector(".shown");
    if (!ui || !play) return;

    card.classList.add("is-on");
    for (let n = 0; n < clips.length; n++) clips[n].removeAttribute("controls");
    let i = 0;
    if (pick) {
      const n = Number(pick.value);
      if (Number.isInteger(n) && n >= 0 && n < clips.length) i = n;
    }

    function audio() {
      return clips[i] || clips[0];
    }

    function showTime() {
      paint(card, audio());
    }

    play.setAttribute("aria-pressed", "false");
    showTime();

    play.addEventListener("click", () => {
      const a = audio();
      if (!a) return;
      if (!a.paused) {
        stop(a);
        setPlaying(card, false);
        return;
      }
      take(a, card);
      const go = a.play();
      if (go && typeof go.then === "function") {
        go.then(
          () => setPlaying(card, true),
          () => fail(card)
        );
      } else {
        setPlaying(card, true);
      }
    });

    function jump(a, ratio) {
      const apply = () => {
        const tot = totalOf(a);
        if (tot <= 0) return;
        const next = ratio * tot;
        if (!Number.isFinite(next)) return;
        try {
          a.currentTime = next;
        } catch {
          /* not seekable until the file has a length */
        }
        paint(card, a);
      };
      if (a.readyState >= 1) {
        apply();
        return;
      }
      a.addEventListener("loadedmetadata", apply, { once: true });
    }

    if (seek) {
      seek.addEventListener("pointerdown", () => seek.setAttribute("data-drag", "1"));
      seek.addEventListener("pointerup", () => seek.removeAttribute("data-drag"));
      seek.addEventListener("change", () => seek.removeAttribute("data-drag"));
      seek.addEventListener("input", () => {
        seek.setAttribute("data-drag", "1");
        const a = audio();
        if (!a) return;
        jump(a, Number(seek.value) / 1000);
        paint(card, a);
      });
    }

    if (shown) {
      shown.addEventListener("click", (e) => {
        if (e.target && e.target.closest && e.target.closest("button, input, select, a")) return;
        const a = audio();
        if (!a) return;
        const box = shown.getBoundingClientRect();
        if (!box.width) return;
        const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
        jump(a, x);
      });
    }

    if (pick) {
      pick.addEventListener("change", () => {
        const n = Number(pick.value);
        if (!Number.isInteger(n) || n < 0 || n >= clips.length) return;
        const was = live && live.audio === audio() && !audio().paused;
        stop(audio());
        i = n;
        audio().currentTime = 0;
        showTime();
        if (was) {
          take(audio(), card);
          const go = audio().play();
          if (go && typeof go.then === "function") {
            go.then(
              () => setPlaying(card, true),
              () => fail(card)
            );
          }
        } else {
          setPlaying(card, false);
        }
      });
    }

    for (let n = 0; n < clips.length; n++) {
      const a = clips[n];
      a.addEventListener("play", () => {
        take(a, card);
        i = n;
        if (pick && String(pick.value) !== String(n)) pick.value = String(n);
        setPlaying(card, true);
      });
      a.addEventListener("pause", () => {
        if (live && live.audio === a) setPlaying(card, false);
      });
      a.addEventListener("timeupdate", () => {
        if (audio() === a) paint(card, a);
      });
      a.addEventListener("loadedmetadata", () => {
        if (audio() === a) paint(card, a);
      });
      a.addEventListener("ended", () => {
        a.currentTime = 0;
        setPlaying(card, false);
        paint(card, a);
      });
      a.addEventListener("error", () => fail(card));
    }
  }

  function pauseHidden(doc) {
    if (!live || !live.card || !live.audio) return;
    if (live.card.hidden) {
      stop(live.audio);
      setPlaying(live.card, false);
    }
  }

  function bind(doc, win) {
    if (!doc || typeof doc.querySelectorAll !== "function") return;
    const cards = doc.querySelectorAll('.thing[data-kind="sound"], .thing[data-kind="music"]');
    for (let i = 0; i < cards.length; i++) bindCard(cards[i]);
    const w = win || root;
    if (w && typeof w.addEventListener === "function") {
      w.addEventListener("hashchange", () => pauseHidden(doc));
    }
  }

  root.bloodHear = { formatTime, bind };

  if (typeof document !== "undefined") {
    const go = () => bind(document, typeof window !== "undefined" ? window : root);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
    else go();
  }
})(typeof globalThis !== "undefined" ? globalThis : this);

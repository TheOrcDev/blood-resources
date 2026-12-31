document.addEventListener("click", (e) => {
  const btn = e.target.closest("button.copy");
  if (!btn) return;
  const text = btn.getAttribute("data-copy") || "";
  const card = btn.closest(".thing");
  const told = card && card.querySelector(".told");
  const ok = () => {
    if (told) told.textContent = "Copied. Paste it to your agent.";
  };
  const fail = () => {
    if (told) told.textContent = "Couldn't copy. The line is: " + text;
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(ok, fail);
    return;
  }
  const ta = document.createElement("textarea");
  ta.className = "clip";
  ta.value = text;
  ta.setAttribute("readonly", "");
  document.body.appendChild(ta);
  ta.select();
  let worked = false;
  try {
    worked = document.execCommand("copy");
  } catch {
    worked = false;
  }
  ta.remove();
  if (worked) ok();
  else fail();
});

/* ══ PANEL DE PAPEL CEBOLLA ══
   Sacado de app.js tal cual (CAMINO_ESTABILIDAD §3.2): mismas funciones
   globales, sin cambiar lo que hacen. Se carga justo DESPUÉS de app.js, así
   que puede usar todo lo de app.js; app.js no lo usa al cargar, sólo
   después (clics, menús, eventos). */
"use strict";

/* ══ PANEL DE PAPEL CEBOLLA ══════════════════════════════════════════════
   Mesa de luz: diez dibujos distintos antes y diez después, cada uno con su
   propio fader. Escribe en la config del documento, que es la que usa
   `animation/onion.js` para resolver QUÉ dibujos mostrar. */
function dzOnionCfgActual() {
  const base = LOW.animation.onion.DEFAULTS;
  if (DZ.doc) return { ...base, ...(DZ.doc.onionCfg || {}) };
  return { ...base, ...(DZ.onionCfg2 || {}) };
}
function dzOnionCfgSet(patch, options=null) {
  const cfg = { ...dzOnionCfgActual(), ...patch };
  if (DZ.doc) { DZ.doc.onionCfg = cfg; DZ.doc.touch(); DZ.doc.emit("onion"); }
  else DZ.onionCfg2 = cfg;
  try { dzPrefsStorage().setItem("low.onion.v2", JSON.stringify(cfg)); } catch (_) { /* noop */ }
  if (!options || !options.live) dzOnion2Render();
  if (!DZ.doc) dzOnionRender();
}
function dzOnionProfile(cfg, side) {
  const key = side === "before" ? "beforeOpacity" : "afterOpacity";
  const slots = LOW.animation.onion.MAX_SLOTS || 10;
  if (Array.isArray(cfg[key])) return Array.from({ length: slots }, (_, i) =>
    Math.max(0, Math.min(1, Number(cfg[key][i]) || 0)));
  const count = Math.max(0, Number(cfg[side]) || 0);
  return Array.from({ length: slots }, (_, i) => i < count
    ? Math.max(0, Math.min(1, cfg.alpha * Math.pow(cfg.falloff, i))) : 0);
}
function dzOnionMixerSet(side, distance, value, live=false) {
  const cfg = dzOnionCfgActual();
  const key = side === "before" ? "beforeOpacity" : "afterOpacity";
  const profile = dzOnionProfile(cfg, side);
  profile[distance - 1] = Math.max(0, Math.min(1, Number(value) || 0));
  let count = 0;
  profile.forEach((v, i) => { if (v > .005) count = i + 1; });
  dzOnionCfgSet({ [key]: profile, [side]: count }, { live });
}
function dzOnionMixerPreset(kind) {
  const slots = LOW.animation.onion.MAX_SLOTS || 10;
  const curve = Array.from({ length: slots }, (_, i) => Math.max(.02, .48 * Math.pow(.72, i)));
  let beforeOpacity, afterOpacity;
  if (kind === "clear") beforeOpacity = afterOpacity = Array(slots).fill(0);
  else if (kind === "flat") beforeOpacity = afterOpacity = Array(slots).fill(.24);
  else { beforeOpacity = curve.slice(); afterOpacity = curve.slice(); }
  dzOnionCfgSet({ beforeOpacity, afterOpacity,
    before: kind === "clear" ? 0 : slots, after: kind === "clear" ? 0 : slots });
}
function dzOnion2Render() {
  const cfg = dzOnionCfgActual();
  const mixer = $("#onMixer");
  if (mixer) {
    mixer.innerHTML = "";
    const channel = (side, distance, value, color, label) => {
      const wrap = document.createElement("div"); wrap.className = "onion2-channel";
      const top = document.createElement("label"); top.textContent = label;
      const input = document.createElement("input"); input.type = "range"; input.min = 0; input.max = 100;
      input.value = Math.round(value * 100); input.style.setProperty("--channel", color);
      input.title = `${label}: ${input.value}%`;
      const out = document.createElement("output"); out.textContent = input.value + "%";
      input.oninput = () => { out.textContent = input.value + "%"; input.title = `${label}: ${input.value}%`;
        dzOnionMixerSet(side, distance, +input.value / 100, true); };
      input.onchange = () => dzOnionMixerSet(side, distance, +input.value / 100, false);
      input.ondblclick = () => dzOnionMixerSet(side, distance,
        Math.max(.02, cfg.alpha * Math.pow(cfg.falloff, distance - 1)), false);
      wrap.append(top, input, out); mixer.appendChild(wrap);
    };
    const before = dzOnionProfile(cfg, "before"), after = dzOnionProfile(cfg, "after");
    for (let d = before.length; d >= 1; d--) channel("before", d, before[d - 1], cfg.colorBefore, "−" + d);
    const current = document.createElement("div"); current.className = "onion2-channel current";
    current.innerHTML = "<label>0</label><i></i><output>actual</output>"; mixer.appendChild(current);
    for (let d = 1; d <= after.length; d++) channel("after", d, after[d - 1], cfg.colorAfter, "+" + d);
  }
  const set = (id, v) => { const e = $(id); if (e) e.value = v; };
  set("#onColorB", cfg.colorBefore); set("#onColorA", cfg.colorAfter);
  const pw = $("#onOn");
  if (pw) pw.classList.toggle("on", !!DZ.onionOn);
  const lines = $("#onLines");
  if (lines) lines.classList.toggle("on", !!cfg.linesOnly);
  // marcadores fijos: cada uno se saca con un clic
  const box = $("#onFixed");
  if (box) {
    box.innerHTML = "";
    for (const f of cfg.fixed || []) {
      const b = document.createElement("b");
      b.textContent = f;
      b.title = "Quitar el fijo del frame " + f;
      b.onclick = () => dzOnionCfgSet(LOW.animation.onion.toggleFixed(dzOnionCfgActual(), f));
      box.appendChild(b);
    }
    if (!(cfg.fixed || []).length) {
      const s = document.createElement("span");
      s.className = "onion2-val"; s.textContent = "—";
      box.appendChild(s);
    }
  }
}
function dzOnionPanelSet(show) {
  const panel = $("#dzOnionPanel"); if (!panel) return;
  panel.hidden = !show;
  const dock = panel.closest(".dz-animation-dock");
  if (show && dock) dock.hidden = false;
  else DZ.panelDock?.update();
  if ($("#tlOnion")) $("#tlOnion").classList.toggle("active", !!show);
}
async function dzOnionPanelToggle() {
  if (!DZ.anim) await dzAnimToggle();
  if (!DZ.anim) return;
  const show = $("#dzOnionPanel").hidden;
  DZ.anim.onion = show;
  dzOnionPanelSet(show);
  if (show) { DZ.onionOn = true; dzOnion2Render(); dzOnionUpdate(); }
}
function dzOnion2Wire() {
  try {
    const guardado = JSON.parse(dzPrefsStorage().getItem("low.onion.v2") || "{}");
    DZ.onionCfg2 = { ...LOW.animation.onion.DEFAULTS, ...guardado };
  } catch (_) { DZ.onionCfg2 = { ...LOW.animation.onion.DEFAULTS }; }
  const on = (id, ev, fn) => { const e = $(id); if (e) e[ev] = fn; };
  const power = $("#onOn");
  if (power) { power.innerHTML = '<svg class="ico"><use href="#i-onion"/></svg>'; power.setAttribute("aria-label", "Activar papel cebolla"); }
  on("#onColorB", "oninput", (e) => dzOnionCfgSet({ colorBefore: e.target.value }));
  on("#onColorA", "oninput", (e) => dzOnionCfgSet({ colorAfter: e.target.value }));
  on("#onCurve", "onclick", () => dzOnionMixerPreset("curve"));
  on("#onFlat", "onclick", () => dzOnionMixerPreset("flat"));
  on("#onClear", "onclick", () => dzOnionMixerPreset("clear"));
  on("#onLines", "onclick", () => dzOnionCfgSet({ linesOnly: !dzOnionCfgActual().linesOnly }));
  on("#onOn", "onclick", () => { DZ.onionOn = !DZ.onionOn; dzOnion2Render(); dzOnionRender(); });
  on("#onFixAdd", "onclick", () => {
    const f = DZ.doc ? DZ.doc.frame : 1;
    dzOnionCfgSet(LOW.animation.onion.toggleFixed(dzOnionCfgActual(), f));
  });
  dzOnion2Render();
}

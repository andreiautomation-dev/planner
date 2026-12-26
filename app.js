// «Планировщик задач»: tasks — state, parsing, list, week, summary, PDF, saving to the sheet, form, voice input, theme, menus.
// Shares top-level names with the other page scripts (classic scripts, loaded in order: app.js, then notes.js).

const FILE_ID = "1R320oDlMzfjUMxhpg8dA8msA5xYZA-Io2s-T4Ljwvas";
const ICON = (name, cls) => '<svg class="ic' + (cls ? " " + cls : "") + '" aria-hidden="true" focusable="false"><use href="#ic-' + name + '"/></svg>';
const SHEETS = "Google Sheets", DRIVE = "Google Drive";
// the phone's «Back» closes what is open on top (a note, the task form) instead of leaving the app:
// each such layer adds a history entry; closing it on screen removes that entry again
const layers = []; let skipPop = 0;
function pushLayer(name, close) {
  if (layers.some((l) => l.name === name)) return;
  layers.push({ name, close });
  try { history.pushState({ layer: name }, ""); } catch (e) {}
}
function dropLayer(name) {
  const i = layers.findIndex((l) => l.name === name); if (i < 0) return;
  layers.splice(i, 1); skipPop++;
  try { history.back(); } catch (e) { skipPop--; }
}
window.addEventListener("popstate", () => { if (skipPop) { skipPop--; return; } const l = layers.pop(); if (l) l.close(); });
const TAB = "'Задачи'";
const COLS = ["Задача", "Проект", "Срок", "Приоритет", "Статус", "Заметка", "Выполнено", "Часы", "Закрыто"];
// every task has its own number in the column «ID», so two equal tasks (e.g. after «Дублировать») are never mixed up
const ID_COL = "ID";
const newId = () => "t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const HOURS_COL = "Часы";
const hoursOf = (t) => { const v = parseFloat(String(t[HOURS_COL] || "").replace(",", ".")); return isFinite(v) && v > 0 ? v : 0; };
const fmtH = (h) => (Math.round(h * 100) / 100).toLocaleString("ru-RU") + " ч";
const DONE_COL = "Выполнено"; // completion date, written by this page when a task is ticked
const FAILED_COL = "Закрыто"; // when «Не выполнено» was set: the archive counts its 30 days from here
const PRIO = { "Высокий": 0, "Средний": 1, "Низкий": 2 };
const BASE_STATUSES = ["В работе", "Ждёт", "Готово", "Не выполнено"];
const OPEN = "В работе"; // status of a new task; the old «Новая» is read as «В работе»
const DONE = "Готово", FAIL = "Не выполнено";
// dates that go with a change of status: the date of the new closing status is set, the date of the old one is cleared
const statusDates = (from, to) => {
  const d = {};
  if (to === DONE || from === DONE) d[DONE_COL] = to === DONE ? todayRu() : "";
  if (to === FAIL || from === FAIL) d[FAILED_COL] = to === FAIL ? todayRu() : "";
  return d;
};
const closed = (t) => t.kind === "done" || t.kind === "failed";

const state = { tasks: null, filter: "active", project: "", day: "", q: "", sort: "due", dir: 1, group: false, view: "list", weekOff: 0, updatedAt: null, loading: false, writes: 0 };
const $ = (id) => document.getElementById(id);
let mcp = null;

try {
  const s = JSON.parse(localStorage.getItem("planner.view") || "{}");
  if (s.filter) state.filter = s.filter;
  if (s.sort) state.sort = s.sort;
  if (s.dir === -1) state.dir = -1;
  if (s.view === "week") state.view = "week";
  state.group = s.group === undefined ? true : !!s.group;
} catch (e) {}
const saveView = () => { try { localStorage.setItem("planner.view", JSON.stringify({ filter: state.day ? state.dayFrom : state.filter, sort: state.sort, dir: state.dir, group: state.group, view: state.view })); } catch (e) {} };

// ---------- parsing ----------
function b64ToText(b64) {
  const bin = atob(b64.replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}
const looksB64 = (s) => typeof s === "string" && s.length > 8 && /^[A-Za-z0-9+/=\s]+$/.test(s);

function payloadOf(res) {
  let p = res && res.payload;
  if (typeof p === "string") { try { p = JSON.parse(p); } catch (e) {} }
  if (p && typeof p === "object") return p;
  for (const b of (res && res.content) || []) if (b && b.type === "text") { try { return JSON.parse(b.text); } catch (e) {} }
  return null;
}

function csvFromResult(res) {
  const blocks = (res && res.content) || [];
  for (const b of blocks) {
    if (b && b.type === "resource" && b.resource) {
      if (typeof b.resource.text === "string") return b.resource.text;
      if (looksB64(b.resource.blob)) return b64ToText(b.resource.blob);
    }
    if (b && typeof b.blob === "string" && looksB64(b.blob)) return b64ToText(b.blob);
  }
  const p = payloadOf(res);
  const cands = p ? [p.content, p.base64Content, p.data] : [];
  for (const c of cands) if (looksB64(c)) { try { return b64ToText(c); } catch (e) {} }
  return null;
}

function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const rows = []; let row = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function rowsFromReadContent(res) {
  const p = payloadOf(res);
  const txt = (p && p.fileContent) || "";
  const start = txt.indexOf("### Sheet Name: Задачи");
  if (start < 0) return null;
  const end = txt.indexOf("### Table Columns", start);
  const part = txt.slice(start, end < 0 ? undefined : end);
  return part.split("\n").filter((l) => l.trim().startsWith("|"))
    .map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim().replace(/\\_/g, "_")))
    .filter((r) => !r.every((c) => /^:?-*:?$/.test(c)));
}

const cellStr = (v) => (v === null || v === undefined ? "" : String(v)).trim();
const headerIndex = (rows) => rows.findIndex((r) => (r || []).map(cellStr).includes("Задача"));

function toTasks(rows) {
  const hi = headerIndex(rows);
  if (hi < 0) return null;
  const head = rows[hi].map(cellStr);
  const idx = COLS.map((c) => head.indexOf(c)), idI = head.indexOf(ID_COL);
  const out = [];
  rows.slice(hi + 1).forEach((r, i) => {
    r = r || [];
    const o = { row: hi + 2 + i };
    COLS.forEach((c, k) => { o[c] = idx[k] >= 0 ? cellStr(r[idx[k]]) : ""; });
    if (o["Статус"] === "Новая") o["Статус"] = OPEN;
    o[ID_COL] = idI >= 0 ? cellStr(r[idI]) : "";
    if (COLS.some((c) => o[c] !== "")) out.push(o);
  });
  return out;
}

function parseDate(s) {
  if (!s) return null;
  let m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/);
  if (m) return new Date(+m[3] + (m[3].length === 2 ? 2000 : 0), +m[2] - 1, +m[1]);
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return new Date(+m[3], +m[1] - 1, +m[2]);
  return null;
}
function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b === 1) return one;
  if (b >= 2 && b <= 4) return few;
  return many;
}

function classify(t) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = parseDate(t["Срок"]);
  const done = t["Статус"] === DONE;
  const diff = d ? Math.round((d - today) / 86400000) : null;
  let kind = "active";
  if (done) kind = "done";
  else if (t["Статус"] === FAIL) kind = "failed";
  else if (diff !== null && diff < 0) kind = "late";
  else if (diff === 0) kind = "today";
  let rel = "";
  if (diff !== null && !done && kind !== "failed") {
    if (diff < 0) rel = "просрочено на " + (-diff) + " " + plural(-diff, "день", "дня", "дней");
    else if (diff === 0) rel = "сегодня";
    else if (diff === 1) rel = "завтра";
    else rel = "через " + diff + " " + plural(diff, "день", "дня", "дней");
  }
  let lateDone = 0;
  const da = done ? parseDate(t[DONE_COL]) : null;
  if (da && d) lateDone = Math.round((da - d) / 86400000);
  return Object.assign(t, { kind, diff, date: d, rel, lateDone: lateDone > 0 ? lateDone : 0 });
}

// ---------- filters, search, sort ----------
const FILTERS = [
  // same order as the colour bar: row 1 late, not done, done; row 2 today, open, all
  ["late", "Просрочено", (t) => t.kind === "late"],
  ["failed", "Не выполнено", (t) => t.kind === "failed"],
  ["done", "Готово", (t) => t.kind === "done"],
  ["today", "Сегодня", (t) => t.kind === "today"],
  ["active", "Незавершённые", (t) => !closed(t)],
  ["all", "Все", () => true],
];
const norm = (s) => s.toLocaleLowerCase("ru").replace(/ё/g, "е");
// a day picked on the chart shows all its tasks; when the pick is taken off, the filter used before comes back
function pickDay(key) {
  if (key) { if (!state.day) state.dayFrom = state.filter; state.day = key; state.filter = "all"; }
  else if (state.day) { state.day = ""; state.filter = state.dayFrom || state.filter; }
}
const matchQ = (t) => !state.q || ["Задача", "Проект", "Заметка", "Статус"].some((c) => norm(t[c]).includes(norm(state.q)));
const scoped = () => (state.tasks || []).filter((t) => (!state.project || t["Проект"] === state.project) && matchQ(t));

function statuses() {
  const extra = (state.tasks || []).map((t) => t["Статус"]).filter((s) => s && !BASE_STATUSES.includes(s));
  return [...BASE_STATUSES, ...new Set(extra)];
}
function projects() {
  return [...new Set((state.tasks || []).map((t) => t["Проект"]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ru"));
}

// Sort keys. Empty values (no date, no project…) always go last, finished tasks always sink to the bottom.
const SORTS = [
  { key: "due", label: "Срок", asc: "сначала ранние сроки", desc: "сначала поздние сроки",
    val: (t) => (t.date ? t.date.getTime() : null) },
  { key: "prio", short: "Приор.", label: "Приоритет", asc: "сначала высокий приоритет", desc: "сначала низкий приоритет",
    val: (t) => (t["Приоритет"] in PRIO ? PRIO[t["Приоритет"]] : null) },
  { key: "status", label: "Статус", asc: "В работе → Ждёт → Готово", desc: "Готово → Ждёт → В работе",
    val: (t) => { const i = statuses().indexOf(t["Статус"]); return i < 0 ? null : i; } },
  { key: "proj", label: "Проект", asc: "проекты А → Я", desc: "проекты Я → А", val: (t) => t["Проект"] || null },
  { key: "title", short: "Имя", label: "Название", asc: "названия А → Я", desc: "названия Я → А", val: (t) => t["Задача"] || null },
];
if (!SORTS.some((s) => s.key === state.sort)) state.sort = "due";
const cmpVal = (a, b) => {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return typeof a === "string" ? a.localeCompare(b, "ru") : a - b;
};
function sorter(a, b) {
  const s = SORTS.find((x) => x.key === state.sort);
  const done = closed(a) - closed(b);
  if (done) return done;
  const va = s.val(a), vb = s.val(b);
  let c = (va === null || vb === null) ? cmpVal(va, vb) : cmpVal(va, vb) * state.dir;
  if (c) return c;
  // stable tie-breakers: due date, then priority, then title
  for (const k of ["due", "prio", "title"]) {
    if (k === s.key) continue;
    c = cmpVal(SORTS.find((x) => x.key === k).val(a), SORTS.find((x) => x.key === k).val(b));
    if (c) return c;
  }
  return 0;
}

function renderSort() {
  const cur = SORTS.find((x) => x.key === state.sort);
  const btn = $("sortBtn"); btn.textContent = "";
  const ic = document.createElement("span"); ic.className = "sort-ic"; ic.setAttribute("aria-hidden", "true"); ic.innerHTML = ICON("sort");
  const lb = document.createElement("span"); lb.className = "sort-lb"; lb.textContent = cur.label;
  const ar = document.createElement("b"); ar.textContent = state.dir === 1 ? "↑" : "↓"; ar.setAttribute("aria-hidden", "true");
  btn.append(ic, lb, ar);
  const hint = (state.dir === 1 ? cur.asc : cur.desc) + "; выполненные внизу";
  btn.setAttribute("aria-label", "Сортировка: " + cur.label + ", " + hint);
  btn.title = "Сортировка: " + hint;
  $("group").setAttribute("aria-pressed", String(state.group));
  $("group").hidden = state.view === "week";
  const vb = $("viewBtn"); vb.setAttribute("aria-pressed", String(state.view === "week"));
  vb.setAttribute("aria-label", state.view === "week" ? "Вид «Список»" : "Вид «Неделя»"); vb.title = vb.getAttribute("aria-label");

  const m = $("sortMenu"); m.textContent = "";
  const item = (text, on, fn, sub) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "mi"; b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-checked", String(on));
    const ck = document.createElement("i"); ck.textContent = on ? "✓" : ""; ck.setAttribute("aria-hidden", "true");
    const t = document.createElement("span"); t.textContent = text;
    b.append(ck, t);
    if (sub) { const sm = document.createElement("small"); sm.textContent = sub; t.append(sm); }
    b.addEventListener("click", () => { fn(); saveView(); renderSort(); renderList(); closeMenu(true); });
    m.append(b);
  };
  const h1 = document.createElement("div"); h1.className = "mh"; h1.textContent = "Сортировать по"; m.append(h1);
  for (const s of SORTS) item(s.label, s.key === state.sort, () => { if (state.sort !== s.key) { state.sort = s.key; state.dir = 1; } });
  const h2 = document.createElement("div"); h2.className = "mh"; h2.textContent = "Порядок"; m.append(h2);
  item("↑ " + cur.asc.replace(/^./, (c) => c.toUpperCase()), state.dir === 1, () => { state.dir = 1; });
  item("↓ " + cur.desc.replace(/^./, (c) => c.toUpperCase()), state.dir === -1, () => { state.dir = -1; });
  const foot = document.createElement("div"); foot.className = "mf"; foot.textContent = "Выполненные всегда внизу списка."; m.append(foot);
}
function openMenu() {
  $("sortMenu").hidden = false; $("sortBtn").setAttribute("aria-expanded", "true");
  const first = $("sortMenu").querySelector('[aria-checked="true"]'); if (first) first.focus();
}
function closeMenu(focusBtn) {
  if ($("sortMenu").hidden) return;
  $("sortMenu").hidden = true; $("sortBtn").setAttribute("aria-expanded", "false");
  if (focusBtn) $("sortBtn").focus();
}

// ---------- render ----------
const SHORT = { active: "Откр.", late: "Проср.", today: "Сегодня", done: "Готово", failed: "Не вып.", all: "Все" };
function renderFilters() {
  const box = $("filters"); box.textContent = "";
  const tasks = scoped();
  for (const [key, label, fn] of FILTERS) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "tile " + key; b.id = "f-" + key;
    b.setAttribute("aria-pressed", String(state.filter === key && !state.day));
    const n = document.createElement("b"); n.textContent = state.tasks ? String(tasks.filter(fn).length) : "–";
    const l = document.createElement("span"); const lw = document.createElement("i"); lw.className = "tw"; lw.textContent = label;
    const ln = document.createElement("i"); ln.className = "tn"; ln.textContent = SHORT[key]; l.append(lw, ln);
    b.setAttribute("aria-label", label + ": " + n.textContent);
    b.append(n, l);
    b.addEventListener("click", () => { state.filter = key; state.day = ""; saveView(); render(); });
    box.append(b);
  }
  const dr = $("dayRow"); dr.textContent = ""; dr.hidden = !state.day;
  if (state.day) {
    const c = document.createElement("button");
    c.type = "button"; c.className = "chip dayf"; c.id = "f-day";
    c.textContent = "Срок: " + bucketTitle(state.day) + "  ✕";
    c.setAttribute("aria-label", "Сбросить фильтр по сроку");
    c.addEventListener("click", () => { pickDay(""); render(); });
    dr.append(c);
  }
  const sel = $("project"), list = projects();
  sel.textContent = "";
  const o0 = document.createElement("option"); o0.value = ""; o0.textContent = "Все проекты"; sel.append(o0);
  for (const p of list) { const o = document.createElement("option"); o.value = p; o.textContent = p; sel.append(o); }
  if (state.project && !list.includes(state.project)) state.project = "";
  sel.value = state.project;
}

function highlight(el, text) {
  if (!state.q) { el.textContent = text; return; }
  const n = norm(text), q = norm(state.q);
  let i = 0, j;
  while ((j = n.indexOf(q, i)) >= 0) {
    el.append(text.slice(i, j));
    const m = document.createElement("mark"); m.textContent = text.slice(j, j + q.length); el.append(m);
    i = j + q.length;
  }
  el.append(text.slice(i));
}

// Compact due chip: "20.11 · −6 дн.", "26.11 · сегодня", "23.11 ⏱+2" (done late); full text in the tooltip
function dueChip(t) {
  const c = document.createElement("span"); c.className = "tag due-chip";
  if (!t.date) { c.textContent = t["Срок"] || "без срока"; c.classList.add("nodate"); return c; }
  const y = t.date.getFullYear(), now = new Date().getFullYear();
  const dd = String(t.date.getDate()).padStart(2, "0") + "." + String(t.date.getMonth() + 1).padStart(2, "0") + (y === now ? "" : "." + String(y).slice(2));
  const d = document.createElement("b"); d.textContent = dd; c.append(d);
  let full = "Срок " + t["Срок"];
  if (t.kind === "late") { const r = document.createElement("span"); r.className = "rl"; r.textContent = "−" + (-t.diff); c.append(r); full += ", " + t.rel; }
  else if (t.kind === "today") full += ", сегодня";
  else if (t.kind === "active" && t.rel) full += ", " + t.rel;
  if (t.lateDone) {
    const r = document.createElement("span"); r.className = "late-done"; r.textContent = "⏱+" + t.lateDone;
    c.append(r);
    full += ". Выполнено " + t[DONE_COL] + " — на " + t.lateDone + " " + plural(t.lateDone, "день", "дня", "дней") + " позже срока";
  }
  c.title = full; c.setAttribute("aria-label", full);
  return c;
}

// Dense row: status square, title, due date on the right. Tapping the row opens the details under it.
// One open task at a time, remembered by the task itself (not by its row number, which shifts after a delete or a new row)
let openTask = null;
function taskRow(t) {
  const row = document.createElement("article");
  const isOpen = t === openTask;
  row.className = "task " + t.kind + (t.saving ? " saving" : "") + (t.unsaved ? " unsaved" : "") + (isOpen ? " open" : "");
  const name = t["Задача"] || "без названия";
  const canWrite = !!mcp && !state.offline && !t.unsaved;
  const toggleOpen = () => {
    if (openTask === t) { openTask = null; row.classList.remove("open"); }
    else {
      openTask = t;
      document.querySelectorAll(".task.open").forEach((r) => { r.classList.remove("open"); const tt = r.querySelector(".title"); if (tt) tt.setAttribute("aria-expanded", "false"); });
      row.classList.add("open");
    }
    title.setAttribute("aria-expanded", String(row.classList.contains("open")));
  };
  row.addEventListener("click", (e) => { if (e.target.closest("button, select, a, input, textarea, [role=button]")) return; toggleOpen(); });
  const done = t.kind === "done", failed = t.kind === "failed";


  const title = document.createElement("div"); title.className = "title";
  title.tabIndex = 0; title.setAttribute("role", "button"); title.setAttribute("aria-expanded", String(isOpen));
  title.setAttribute("aria-label", "Подробности: " + name);
  title.addEventListener("click", toggleOpen);
  title.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleOpen(); } });
  if (t["Приоритет"] === "Высокий") { const pm = document.createElement("span"); pm.className = "prio-mark"; pm.textContent = "!"; pm.title = "Высокий приоритет"; title.append(pm); }
  highlight(title, t["Задача"] || "Без названия");

  const due = document.createElement("div"); due.className = "due-r"; due.append(dueChip(t));

  // details
  const det = document.createElement("div"); det.className = "det";
  const projLine = document.createElement("div"); projLine.className = "proj-line";
  if (t["Проект"]) { const sp = document.createElement("span"); sp.className = "proj"; sp.insertAdjacentHTML("beforeend", ICON("folder", "sm")); const nm = document.createElement("span"); highlight(nm, t["Проект"]); sp.append(nm); projLine.append(sp); }
  if (hoursOf(t)) { const h = document.createElement("span"); h.className = "hrs"; h.insertAdjacentHTML("beforeend", ICON("clock", "sm")); const hv = document.createElement("span"); hv.textContent = fmtH(hoursOf(t)); h.append(hv); projLine.append(h); }
  const meta = document.createElement("div"); meta.className = "meta";
  const tag = (txt, cls) => { if (!txt) return; const sp = document.createElement("span"); sp.className = "tag " + cls; highlight(sp, txt); meta.append(sp); };
  tag(t["Приоритет"], t["Приоритет"] === "Высокий" ? "p-high" : "");
  const st = document.createElement("select"); st.className = "st-sel";
  st.setAttribute("aria-label", "Статус задачи");
  const opts = statuses(); if (!t["Статус"]) opts.unshift("");
  for (const x of opts) { const o = document.createElement("option"); o.value = x; o.textContent = x || "—"; st.append(o); }
  st.value = t["Статус"]; st.disabled = !!t.saving || !canWrite;
  st.addEventListener("change", () => setStatus(t, st.value));
  meta.append(st);
  if (t.saving) { const sp = document.createElement("span"); sp.className = "tag"; sp.textContent = "сохраняю…"; meta.append(sp); }
  if (projLine.childNodes.length) det.append(projLine);
  det.append(meta);
  if (t["Заметка"]) { const n = document.createElement("p"); n.className = "note"; highlight(n, t["Заметка"]); det.append(n); }
  const acts = document.createElement("div"); acts.className = "det-acts";
  const act = (txt, fn, cls) => { const b = document.createElement("button"); b.type = "button"; b.className = "dbtn " + (cls || ""); b.textContent = txt; b.disabled = !!t.saving || !canWrite; b.addEventListener("click", fn); acts.append(b); return b; };
  if (done) act("Не выполнено", () => setStatus(t, FAIL), "fail");
  else if (!failed) act("Сделано", () => setStatus(t, DONE), "ok-b");
  // a «Не выполнено» task gets «Сделано» in its place: one tap sets the status to «Готово»
  if (failed) act("Сделано", () => setStatus(t, DONE), "ok-b");
  else if (!done) act("Не выполнено", () => setStatus(t, FAIL), "fail");
  const cp = act("На завтра", () => moveTomorrow(t)); cp.title = "Перенести на завтра";
  cp.setAttribute("aria-label", "Перенести задачу на завтра: " + name);
  act("Изменить", () => editTask(t), "edit-t");
  // «Дублировать» sits right above «Изменить»: a grid with one column per button, the copy in the last column of row 1
  const n = acts.children.length;
  acts.classList.add("grid"); acts.style.gridTemplateColumns = "repeat(" + n + ", auto)";
  const dup = act("Дублировать", () => duplicateTask(t), "edit-t dup-t");
  dup.setAttribute("aria-label", "Дублировать задачу: " + name);
  acts.prepend(dup);
  // «Удалить» above «Дублировать», filled red; no question: «Отменить» in the toast brings the task back
  const del = act("Удалить", () => deleteTask(t), "edit-t del-t");
  del.setAttribute("aria-label", "Удалить задачу: " + name);
  acts.prepend(del);
  // compact: priority and status sit left of «Удалить», the note left of «Дублировать»
  if (meta.parentNode === det) { meta.classList.add("in-acts"); acts.prepend(meta); }
  const noteEl = det.querySelector(":scope > .note");
  if (noteEl) { noteEl.classList.add("in-acts"); acts.prepend(noteEl); }
  else if (projLine.parentNode === det) { projLine.classList.add("in-acts"); acts.prepend(projLine); } // no note: project and hours go there
  det.append(acts);

  const info = document.createElement("div"); info.className = "info-l";
  const bits = [];
  if (hoursOf(t)) bits.push(fmtH(hoursOf(t)));
  if (t["Заметка"]) bits.push(t["Заметка"]);
  // hours are translated, the note is the user's own text and is not
  if (hoursOf(t)) { const h = document.createElement("span"); h.textContent = fmtH(hoursOf(t)); info.append(h); }
  if (t["Заметка"]) { const nt = document.createElement("span"); nt.setAttribute("data-noi18n", ""); nt.textContent = (hoursOf(t) ? " · " : "") + t["Заметка"]; info.append(nt); }
  row.append(title, due);
  if (bits.length) row.append(info);
  if (t.unsaved) {
    const u = document.createElement("div"); u.className = "unsv";
    const m = document.createElement("span"); m.textContent = "не записано"; u.append(m);
    const btn = (txt, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "dbtn"; b.textContent = txt; b.addEventListener("click", fn); u.append(b); };
    if (inOutbox(t)) { btn("Повторить", () => retryNew(t)); btn("Удалить", () => forgetNew(t)); }
    else { btn("Повторить", () => retryEdit(t)); if (!(editOf(t) || {}).revert) btn("Отменить", () => forgetEdit(t)); }
    row.append(u);
  }
  row.append(det);
  return row;
}

// ---------- PDF report ----------
// Builds a print-only page from the tasks currently on screen (same filters, search and sort) and opens
// the browser's print dialog, where «Save as PDF» is the destination. Text works in any language, the PDF is vector.
const RLANG = (() => { try { return localStorage.getItem("planner.lang") === "en" ? "en" : "ru"; } catch (e) { return "ru"; } })();
const RT = RLANG === "en" ? {
  title: "Task report", made: "Created", src: "Source: Google Sheet «Планировщик задач»", sel: "Selection",
  filter: "filter", project: "project", allProjects: "all projects", search: "search", day: "date", sort: "sorted by",
  sum: "Summary", total: "Tasks", done: "Done", open: "Open", late: "Overdue", failed: "Not done", today: "Due today", hours: "Hours",
  pct: "done", byProj: "By project", noProj: "No project", tasks: "Tasks", col: ["#", "Task", "Project", "Due", "Priority", "Status", "Done on", "Hours"],
  lateBy: (n) => n + " d overdue", lateDone: (n) => "+" + n + " d", empty: "No tasks match the current filters.",
  legend: ["open", "today", "overdue", "done", "not done"], file: "Task report",
  st: { "Новая": "New", "В работе": "In progress", "Ждёт": "Waiting", "Готово": "Done", "Не выполнено": "Not done" },
  pr: { "Высокий": "High", "Средний": "Medium", "Низкий": "Low" }, h: " h",
  fl: { active: "Open", late: "Overdue", today: "Today", done: "Done", failed: "Not done", all: "All" },
} : {
  title: "Отчёт по задачам", made: "Сформирован", src: "Источник: Google Таблица «Планировщик задач»", sel: "Выборка",
  filter: "фильтр", project: "проект", allProjects: "все проекты", search: "поиск", day: "срок", sort: "сортировка",
  sum: "Сводка", total: "Задач", done: "Готово", open: "Открыто", late: "Просрочено", failed: "Не выполнено", today: "На сегодня", hours: "Часы",
  pct: "выполнено", byProj: "По проектам", noProj: "Без проекта", tasks: "Задачи", col: ["№", "Задача", "Проект", "Срок", "Приоритет", "Статус", "Выполнено", "Часы"],
  lateBy: (n) => "−" + n + " дн.", lateDone: (n) => "+" + n + " дн.", empty: "Под текущие фильтры задач нет.",
  legend: ["в плане", "сегодня", "просрочено", "готово", "не выполнено"], file: "Отчёт по задачам",
  st: {}, pr: {}, h: " ч", fl: {},
};
const rH = (h) => (Math.round(h * 100) / 100).toLocaleString(RLANG === "en" ? "en-GB" : "ru-RU") + RT.h;
function reportItems() {
  const fn = FILTERS.find((f) => f[0] === state.filter)?.[2] || (() => true);
  return scoped().filter(fn).filter((t) => !state.day || bucketOf(t) === state.day).sort(sorter);
}
function reportModel() {
  const items = reportItems(), now = new Date(), pad = (n) => String(n).padStart(2, "0");
  const stamp = pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear() + ", " + pad(now.getHours()) + ":" + pad(now.getMinutes());
  const fl = FILTERS.find((f) => f[0] === state.filter);
  const sel = [RT.filter + ": " + (RT.fl[state.filter] || (fl ? fl[1] : state.filter)), RT.project + ": " + (state.project || RT.allProjects)];
  if (state.q) sel.push(RT.search + ": «" + state.q + "»");
  if (state.day) sel.push(RT.day + ": " + bucketTitle(state.day));
  const so = SORTS.find((x) => x.key === state.sort);
  if (so) sel.push(RT.sort + ": " + (RLANG === "en" ? ({ due: "Due", prio: "Priority", status: "Status", proj: "Project", title: "Title" })[so.key] || so.label : so.label) + ", " + (RLANG === "en" ? (state.dir > 0 ? "ascending" : "descending") : (state.dir > 0 ? so.asc : so.desc)));
  const cnt = (k) => items.filter((t) => t.kind === k).length;
  const done = cnt("done"), failed = cnt("failed"), late = cnt("late"), today = cnt("today"), active = cnt("active");
  const hrs = items.reduce((a, t) => a + hoursOf(t), 0), pct = items.length ? Math.round(done / items.length * 100) : 0;
  const by = new Map(); items.forEach((t) => { const k = t["Проект"] || ""; if (!by.has(k)) by.set(k, []); by.get(k).push(t); });
  const projects = (by.size > 1 || (by.size === 1 && !state.project)) ? {
    head: [RT.col[2], RT.total, RT.done, "%", RT.late, RT.hours],
    rows: [...by.keys()].sort((a, b) => (a || "￿").localeCompare(b || "￿", "ru")).map((k) => {
      const g = by.get(k), d = g.filter((t) => t.kind === "done").length, l = g.filter((t) => t.kind === "late").length, h = g.reduce((a, t) => a + hoursOf(t), 0);
      return [k || RT.noProj, String(g.length), String(d), Math.round(d / g.length * 100) + " %", l ? String(l) : "—", h ? rH(h) : "—"];
    }),
  } : null;
  return {
    t: RT, stamp, total: items.length, projects,
    fileName: RT.file + " " + now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()),
    metaLine: RT.made + ": " + stamp + " · " + RT.src, selLine: RT.sel + " — " + sel.join(" · "),
    cards: [[items.length, RT.total], [done + " · " + pct + " %", RT.done], [active + today + late, RT.open], [late, RT.late], [today, RT.today], [failed, RT.failed], [rH(hrs), RT.hours]],
    bar: [[done, "done"], [active, "active"], [today, "today"], [late, "late"], [failed, "failed"]],
    legend: [["active", RT.legend[0]], ["today", RT.legend[1]], ["late", RT.legend[2]], ["done", RT.legend[3]], ["failed", RT.legend[4]]],
    tasks: items.map((t, i) => ({
      n: i + 1, kind: t.kind, title: t["Задача"] || "—", note: t["Заметка"] || "", proj: t["Проект"] || "",
      due: t["Срок"] || "—", late: t.kind === "late" ? RT.lateBy(-t.diff) : "",
      prio: RT.pr[t["Приоритет"]] || t["Приоритет"] || "", status: RT.st[t["Статус"]] || t["Статус"] || "",
      doneOn: t[DONE_COL] || "", lateDone: t.lateDone ? RT.lateDone(t.lateDone) : "", hours: hoursOf(t) ? rH(hoursOf(t)) : "",
    })),
    offlineLine: state.offline && state.cachedAt ? (RLANG === "en" ? "Offline copy from " : "Копия без связи от ") + state.cachedAt.toLocaleString(RLANG === "en" ? "en-GB" : "ru-RU") : "",
  };
}
const scripts = new Map(); // a file that failed to load is asked for again next time
const loadScript = (src) => {
  if (!scripts.has(src)) scripts.set(src, new Promise((ok, fail) => {
    const s = document.createElement("script"); s.src = src; s.onload = ok;
    s.onerror = () => { s.remove(); scripts.delete(src); fail(new Error(src)); };
    document.head.append(s);
  }));
  return scripts.get(src);
};
let pdfBusy = false;
async function makePdf() {
  if (!state.tasks) { toast(RLANG === "en" ? "The tasks are not loaded yet." : "Задачи ещё не загружены."); return; }
  if (pdfBusy) return; pdfBusy = true;
  const btn = $("pdfBtn"); btn.disabled = true; btn.classList.add("busy");
  try {
    await loadScript("./vendor/jspdf.umd.min.js");
    await loadScript("./vendor/jspdf.plugin.autotable.min.js");
    await loadScript("./report.js");
    const m = reportModel(), doc = await window.PlannerReport.make(m);
    doc.save(m.fileName + ".pdf");
    toast((RLANG === "en" ? "PDF saved: " : "PDF сохранён: ") + m.fileName + ".pdf");
  } catch (e) {
    console.error(e);
    notice("err", RLANG === "en" ? "Could not create the PDF. Check the connection and try again." : "Не удалось создать PDF. Проверьте связь и попробуйте ещё раз.");
  } finally { pdfBusy = false; btn.disabled = false; btn.classList.remove("busy"); }
}
function renderList() {
  const list = $("list"); list.textContent = "";
  const empty = (txt) => { const e = document.createElement("div"); e.className = "empty"; e.textContent = txt; list.append(e); };
  if (!state.tasks) { empty(state.loading ? "Загружаю таблицу…" : "Таблица пока не загружена."); return; }
  const fn = FILTERS.find((f) => f[0] === state.filter)?.[2] || (() => true);
  // a change not written yet stays in sight with its «Повторить», even if the filter would hide the task now
  const items = scoped().filter((t) => fn(t) || (t.unsaved && editOf(t))).filter((t) => !state.day || bucketOf(t) === state.day).sort(sorter);
  if (state.view === "week") { renderWeek(list, items); return; }
  if (!items.length) {
    empty(!state.tasks.length ? "В таблице пока нет задач. Нажмите «+ Задача»." : state.q ? "По запросу «" + state.q + "» ничего не найдено." : "В этом фильтре задач нет.");
    return;
  }
  if (!state.group) { items.forEach((t) => list.append(taskRow(t))); return; }
  const groups = new Map();
  items.forEach((t) => { const k = t["Проект"] || ""; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); });
  const keys = [...groups.keys()].sort((a, b) => (a || "￿").localeCompare(b || "￿", "ru"));
  for (const k of keys) {
    const g = groups.get(k);
    const h = document.createElement("div"); h.className = "group-h";
    const n = document.createElement("span"); n.textContent = k || "Без проекта";
    const c = document.createElement("span"); c.textContent = g.length + " " + plural(g.length, "задача", "задачи", "задач");
    h.append(n, c); list.append(h);
    g.forEach((t) => list.append(taskRow(t)));
  }
}

// Week view: Monday–Sunday of the chosen week, tasks under each day by due date
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const ddmm = (d) => String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0");
function renderWeek(list, items) {
  const a = weekStart(state.weekOff), end = new Date(a); end.setDate(a.getDate() + 6);
  const nav = document.createElement("div"); nav.className = "week-nav";
  const btn = (txt, label, fn, cls) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "chip " + (cls || "");
    b.textContent = txt; b.setAttribute("aria-label", label); b.title = label; b.addEventListener("click", fn); return b;
  };
  const lbl = document.createElement("span"); lbl.className = "week-lbl";
  lbl.textContent = ddmm(a) + " – " + ddmm(end) + (state.weekOff === 0 ? "" : "");
  const mid = document.createElement("div"); mid.className = "week-mid"; mid.append(lbl);
  if (state.weekOff !== 0) mid.append(btn("Эта неделя", "Эта неделя", () => { state.weekOff = 0; renderList(); }, "week-now"));
  const pv = btn("", "Предыдущая неделя", () => { state.weekOff--; renderList(); }); pv.innerHTML = ICON("chev-l");
  const nx = btn("", "Следующая неделя", () => { state.weekOff++; renderList(); }); nx.innerHTML = ICON("chev-r");
  nav.append(pv, mid, nx);
  list.append(nav);
  const today = dayDate(0);
  for (let i = 0; i < 7; i++) {
    const d = new Date(a); d.setDate(a.getDate() + i);
    const di = items.filter((t) => t.date && sameDay(t.date, d));
    const h = document.createElement("div"); h.className = "group-h day-h";
    if (sameDay(d, today)) h.classList.add("is-today"); else if (d < today) h.classList.add("past");
    if (d.getDay() === 0 || d.getDay() === 6) h.classList.add("we");
    const n = document.createElement("span"); n.textContent = WD[d.getDay()] + ", " + ddmm(d) + (sameDay(d, today) ? " (сегодня)" : "");
    const c = document.createElement("span"); c.textContent = di.length ? di.length + " " + plural(di.length, "задача", "задачи", "задач") : "нет задач";
    if (!di.length) h.classList.add("empty-day");
    h.append(n, c); list.append(h);
    di.forEach((t) => list.append(taskRow(t)));
  }
  const nd = items.filter((t) => !t.date).length;
  if (nd) { const e = document.createElement("div"); e.className = "week-foot"; e.textContent = "Без срока: " + nd + " — видны в виде «Список»."; list.append(e); }
}

function renderClock() {
  const d = new Date(), en = document.documentElement.lang === "en";
  const wd = en ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()] : WD[d.getDay()].charAt(0).toUpperCase() + WD[d.getDay()].slice(1);
  const c = $("clock"); c.textContent = String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear() + " · ";
  const w = document.createElement("span"); w.className = "wd"; w.textContent = wd; c.append(w);
}
function renderSub() {
  renderClock();
  const sub = $("sub"); sub.textContent = "";
  sub.classList.toggle("off", !!state.offline);
  const dot = document.createElement("i"); dot.className = "dot"; dot.setAttribute("aria-hidden", "true"); sub.append(dot);
  if (state.offline && state.cachedAt) {
    sub.append("Без связи, копия от ");
    const m = document.createElement("span"); m.className = "mono";
    m.textContent = state.cachedAt.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    sub.append(m);
  } else if (state.updatedAt) {
    const u = document.createElement("span"); u.className = "upd";
    u.append("Обновлено ");
    const m = document.createElement("span"); m.className = "mono";
    m.textContent = state.updatedAt.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    u.append(m); sub.append(u);
  } else sub.append(state.loading ? "Загрузка…" : "Нет данных");
}

// ---------- chart ----------
// order of the colour bar and its legend, as the user asked: late, not done, done, today, planned
const KINDS = [["late", "Просрочено"], ["failed", "Не выполнено"], ["done", "Готово"], ["today", "Сегодня"], ["active", "В плане"]];
const WD = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
function dayDate(n) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; }
const fmtDay = (d) => WD[d.getDay()] + ", " + d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
let PAST = 7, FUTURE = 13;
function bucketOf(t) {
  if (t.diff === null) return "nodate";
  if (t.diff < -PAST) return "earlier";
  if (t.diff > FUTURE) return "later";
  return "d" + t.diff;
}
function bucketTitle(key) {
  if (key === "earlier") return "раньше недели назад";
  if (key === "later") return "позже двух недель";
  if (key === "nodate") return "без срока";
  const n = +key.slice(1);
  return fmtDay(dayDate(n)) + (n === 0 ? " (сегодня)" : n === 1 ? " (завтра)" : n === -1 ? " (вчера)" : "");
}

function renderViz() {
  const viz = $("viz");
  if (!state.tasks || !state.tasks.length) { viz.hidden = true; return; }
  viz.hidden = false;
  const tasks = scoped();
  const counts = { late: 0, today: 0, active: 0, done: 0, failed: 0 };
  tasks.forEach((t) => { counts[t.kind]++; });
  const prog = $("progress"); prog.textContent = "Готово ";
  const pm = document.createElement("span"); pm.className = "mono"; pm.textContent = counts.done + " из " + tasks.length; prog.append(pm);

  const stack = $("stack"); stack.textContent = "";
  for (const [k, label] of KINDS) {
    if (!counts[k]) continue;
    const s = document.createElement("div"); s.className = "seg " + k; s.style.flexGrow = String(counts[k]); s.title = label + ": " + counts[k];
    stack.append(s);
  }
  stack.setAttribute("aria-label", KINDS.map(([k, l]) => l + " " + counts[k]).join(", "));
  const keys = $("keys"); keys.textContent = "";
  for (const [k, label] of KINDS) {
    const s = document.createElement("span");
    const sw = document.createElement("i"); sw.className = "sw " + k;
    const n = document.createElement("b"); n.textContent = String(counts[k]);
    const l = document.createElement("span"); l.className = "kl"; l.textContent = label;
    s.append(sw, l, n); keys.append(s);
  }
  renderStats(tasks, counts);
  renderHours(tasks);
  renderProjects();

  // Due-date strip sized to the card: narrow = 6 back + 7 ahead, wide = 7 back + 13 ahead; plus "earlier"/"later"
  const cols = $("cols");
  // Range: 7 days back, then up to Sunday of next week (current week + next week)
  const narrow = viz.clientWidth < 560;
  const dow = (new Date().getDay() + 6) % 7; // Monday = 0
  PAST = 7; FUTURE = 6 - dow + 7;
  cols.classList.toggle("narrow", narrow);
  $("colsTitle").textContent = "Задачи по сроку: 7 дней назад, эта и следующая неделя. Зелёное — выполнено, красное — просрочено. Нажмите на столбец, чтобы показать его задачи.";
  const order = ["earlier"]; for (let i = -PAST; i <= FUTURE; i++) order.push("d" + i); order.push("later");
  const groups = {}; order.forEach((k) => { groups[k] = []; });
  tasks.forEach((t) => { const b = bucketOf(t); if (b && groups[b]) groups[b].push(t); });
  const max = Math.max(1, ...order.map((k) => groups[k].length));
  // on a phone the columns are wide enough for a finger and the strip scrolls sideways, starting two days before today
  const at = cols.scrollLeft;
  cols.textContent = ""; cols.style.gridTemplateColumns = "repeat(" + order.length + ", minmax(" + (narrow ? "26px" : "0") + ", 1fr))";
  for (const key of order) {
    const list = groups[key];
    const n = key.startsWith("d") ? +key.slice(1) : null;
    const c = document.createElement("button");
    c.type = "button"; c.className = "col"; c.id = "col-" + key;
    if (key === "earlier" || (n !== null && n < 0)) c.classList.add("past");
    c.setAttribute("aria-pressed", String(state.day === key));
    const cnt = { done: 0, late: 0, today: 0, active: 0, failed: 0 };
    list.forEach((t) => { cnt[t.kind]++; });
    c.setAttribute("aria-label", bucketTitle(key) + ": " + list.length + " " + plural(list.length, "задача", "задачи", "задач") +
      (cnt.done ? ", выполнено " + cnt.done : "") + (cnt.late ? ", просрочено " + cnt.late : ""));
    const plot = document.createElement("div"); plot.className = "plot";
    if (list.length) {
      const v = document.createElement("span"); v.className = "val"; v.textContent = String(list.length);
      const bar = document.createElement("span"); bar.className = "bar";
      bar.style.height = Math.max(6, Math.round((list.length / max) * 60)) + "px";
      for (const k of ["late", "today", "active", "failed", "done"]) {
        if (!cnt[k]) continue;
        const s = document.createElement("i"); s.className = "bs " + k; s.style.flexGrow = String(cnt[k]); bar.append(s);
      }
      plot.append(v, bar);
    }
    const xl = document.createElement("div"); xl.className = "xl";
    const b = document.createElement("b"); let small = "";
    if (key === "earlier") { b.textContent = "«"; small = "ран."; }
    else if (key === "later") { b.textContent = "»"; small = "дал."; }
    else {
      const d = dayDate(n);
      b.textContent = String(d.getDate()); small = WD[d.getDay()];
      if (d.getDay() === 0 || d.getDay() === 6) c.classList.add("we");
      if (d.getDay() === 1 && n > -PAST) c.classList.add("mon");
      if (n === 0) c.classList.add("is-today");
    }
    xl.append(b, small); c.append(plot, xl);
    const show = () => showTip(c, key, list);
    c.addEventListener("pointerenter", show); c.addEventListener("focus", show);
    c.addEventListener("pointerleave", hideTip); c.addEventListener("blur", hideTip);
    c.addEventListener("click", () => {
      hideTip();
      pickDay(state.day === key ? "" : key);
      render();
      if (state.day) $("filters").scrollIntoView({ block: "start" });
    });
    cols.append(c);
  }
  if (chartPlaced) cols.scrollLeft = at; else placeChart();
}
// the first time the strip is on screen it shows two days ago at its left edge; later it stays where the finger left it
let chartPlaced = false;
function placeChart() {
  const cols = $("cols"), c = $("col-d-2");
  if (chartPlaced || !c || !cols.clientWidth) return;
  cols.scrollLeft = c.offsetLeft; chartPlaced = true;
}
// Percentage stats: each shows the share, the counts behind it, and a thin meter
function renderStats(tasks, counts) {
  const total = tasks.length, closedN = counts.done + counts.failed;
  const open = counts.late + counts.today + counts.active;
  const dated = tasks.filter((t) => t.kind === "done" && parseDate(t[DONE_COL]) && t.date);
  const onTime = dated.filter((t) => !t.lateDone).length;
  const S = [
    { label: "Выполнено", n: counts.done, of: total, ofTxt: "задач", tone: "ok" },
    { label: "В срок", n: onTime, of: dated.length, ofTxt: "с датой", tone: "ok", hint: "среди выполненных, у которых записана дата выполнения" },
    { label: "Не выполнено", n: counts.failed, of: closedN, ofTxt: "закрытых", tone: "bad" },
    { label: "Просрочено", n: counts.late, of: open, ofTxt: "открытых", tone: "bad" },
  ];
  const box = $("stats"); box.textContent = "";
  for (const x of S) {
    const pct = x.of ? Math.round((x.n / x.of) * 100) : null;
    const c = document.createElement("div"); c.className = "stat " + x.tone;
    const v = document.createElement("div"); v.className = "pct";
    v.textContent = pct === null ? "—" : String(pct); if (pct !== null) { const u = document.createElement("small"); u.textContent = "%"; v.append(u); }
    const l = document.createElement("div"); l.className = "sl"; l.textContent = x.label;
    const m = document.createElement("div"); m.className = "meter";
    const f = document.createElement("i"); f.style.width = (pct || 0) + "%"; m.append(f);
    const d = document.createElement("div"); d.className = "sd"; d.textContent = x.of ? x.n + " из " + x.of + " " + x.ofTxt : "нет данных";
    if (x.hint) c.title = x.label + " — " + x.hint;
    c.append(v, l, m, d);
    c.setAttribute("aria-label", x.label + ": " + (pct === null ? "нет данных" : pct + " %, " + x.n + " из " + x.of + " " + x.ofTxt));
    c.setAttribute("role", "group");
    box.append(c);
  }
}

// hours booked on a task count in the week of its due date; without a due date, in the week it was done
function hoursDate(t) { return t.date || (t.kind === "done" && parseDate(t[DONE_COL])) || null; }
function weekStart(off) { const d = dayDate(0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * off); return d; }
function renderHours(tasks) {
  const box = $("hoursRow"); box.textContent = "";
  const total = tasks.reduce((a, t) => a + hoursOf(t), 0);
  if (!total) { box.hidden = true; return; }
  box.hidden = false;
  const sum = (off) => { const a = weekStart(off), b = weekStart(off + 1); return tasks.reduce((s, t) => { const d = hoursDate(t); return s + (d && d >= a && d < b ? hoursOf(t) : 0); }, 0); };
  for (const [label, v] of [["Эта неделя", sum(0)], ["Прошлая", sum(-1)], ["Всего", total]]) {
    const c = document.createElement("div"); c.className = "hcell";
    const l = document.createElement("span"); l.textContent = label;
    const b = document.createElement("b"); b.textContent = fmtH(v);
    c.append(l, b); box.append(c);
  }
}

// per-project table: tasks, done %, overdue, hours; tap a row to filter by that project
function renderProjects() {
  const box = $("ptab"); box.textContent = "";
  const all = (state.tasks || []).filter(matchQ);
  const by = new Map();
  all.forEach((t) => { const k = t["Проект"] || ""; if (!by.has(k)) by.set(k, []); by.get(k).push(t); });
  box.hidden = by.size === 0;
  if (box.hidden) return;
  const anyHours = all.some((t) => hoursOf(t));
  const head = document.createElement("div"); head.className = "pr ph" + (anyHours ? "" : " noh");
  for (const h of ["Проект", "Задач", "Готово", "Проср.", "Часы"]) { const c = document.createElement("span"); c.textContent = h; head.append(c); }
  box.append(head);
  const keys = [...by.keys()].sort((a, b) => (a || "\uffff").localeCompare(b || "\uffff", "ru"));
  for (const k of keys) {
    const g = by.get(k), done = g.filter((t) => t.kind === "done").length, late = g.filter((t) => t.kind === "late").length;
    const pct = Math.round((done / g.length) * 100), hrs = g.reduce((a, t) => a + hoursOf(t), 0);
    const r = document.createElement("button"); r.type = "button";
    r.className = "pr" + (anyHours ? "" : " noh") + (state.project === k && k ? " on" : "");
    r.setAttribute("aria-label", (k || "Без проекта") + ": задач " + g.length + ", выполнено " + pct + " %, просрочено " + late + (anyHours ? ", часов " + fmtH(hrs) : ""));
    const n = document.createElement("span"); n.className = "pn"; n.textContent = k || "Без проекта";
    const c = document.createElement("span"); c.className = "num"; c.textContent = String(g.length);
    const p = document.createElement("span"); p.className = "pp";
    const m = document.createElement("i"); m.className = "pm"; const f = document.createElement("i"); f.style.width = pct + "%"; m.append(f);
    const pv = document.createElement("b"); pv.textContent = pct + "%"; p.append(m, pv);
    const l = document.createElement("span"); l.className = "num" + (late ? " bad" : ""); l.textContent = late ? String(late) : "—";
    const h = document.createElement("span"); h.className = "num"; h.textContent = hrs ? fmtH(hrs) : "—";
    r.append(n, c, p, l, h);
    r.addEventListener("click", () => { if (!k) return; state.project = state.project === k ? "" : k; render(); });
    box.append(r);
  }
}

function showTip(col, key, list) {
  const tip = $("tip"); tip.textContent = "";
  const h = document.createElement("strong");
  h.textContent = bucketTitle(key).replace(/^./, (ch) => ch.toUpperCase()) + " · " + list.length + " " + plural(list.length, "задача", "задачи", "задач");
  tip.append(h);
  list.slice(0, 5).forEach((t) => { const d = document.createElement("div"); d.textContent = (t.kind === "done" ? "✓ " : t.kind === "failed" ? "✕ " : t.kind === "late" ? "! " : "• ") + (t["Задача"] || "Без названия"); tip.append(d); });
  if (list.length > 5) { const d = document.createElement("div"); d.textContent = "и ещё " + (list.length - 5); tip.append(d); }
  tip.hidden = false;
  const viz = $("viz").getBoundingClientRect(), r = col.getBoundingClientRect();
  const w = tip.offsetWidth, hgt = tip.offsetHeight;
  let left = r.left - viz.left + r.width / 2 - w / 2;
  left = Math.max(8, Math.min(left, viz.width - w - 8));
  tip.style.left = left + "px";
  tip.style.top = Math.max(4, r.top - viz.top - hgt - 6) + "px";
}
function hideTip() { $("tip").hidden = true; }

const NEW_PROJ = "\u0000new";
function renderForm() {
  // project picker: existing projects, «без проекта», or a new one typed in
  const ps = $("fProjSel"), keep = ps.value; ps.textContent = "";
  const opt = (v, t) => { const o = document.createElement("option"); o.value = v; o.textContent = t; ps.append(o); };
  opt("", "Без проекта");
  projects().forEach((p) => opt(p, p));
  // the list was re-read while the form is open: its own project and status stay available
  const open = !$("addForm").hidden;
  if (open && keep && keep !== NEW_PROJ && !projects().includes(keep)) opt(keep, keep);
  opt(NEW_PROJ, "+ Новый проект…");
  ps.value = [...ps.options].some((o) => o.value === keep) ? keep : (state.project || "");
  $("fProj").hidden = ps.value !== NEW_PROJ;
  const fs = $("fStatus"), cur = fs.value || OPEN; fs.textContent = "";
  const sts = statuses(); if (open && !sts.includes(cur)) sts.push(cur);
  sts.forEach((s) => { const o = document.createElement("option"); o.value = s; o.textContent = s; fs.append(o); });
  fs.value = cur;
}

function render() { renderSub(); renderViz(); renderFilters(); renderSort(); renderList(); renderForm(); renderArchive(); $("refresh").disabled = !mcp || state.loading; }

// ---------- notices & toast ----------
function notice(kind, text, action) {
  const n = $("notice"); n.textContent = "";
  if (!kind) { n.hidden = true; return; }
  n.className = "notice " + kind; n.hidden = false;
  const p = document.createElement("p"); p.textContent = text; n.append(p);
  if (action) {
    const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = action.label;
    b.addEventListener("click", action.run); n.append(b);
  }
}
// A question about one task or note (a failed write, a change made on two devices). Each has its own card,
// so a second failure does not replace the first; the card stays until one of its buttons is pressed.
const asks = new Map();
function ask(key, kind, text, actions) {
  dropAsk(key);
  const n = document.createElement("div"); n.className = "notice ask " + kind; n.setAttribute("role", "alert");
  const p = document.createElement("p"); p.textContent = text; n.append(p);
  for (const a of actions) {
    const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = a.label;
    b.addEventListener("click", () => { dropAsk(key); if (a.run) a.run(); }); n.append(b);
  }
  $("notice").after(n); asks.set(key, n);
  if (n.scrollIntoView) n.scrollIntoView({ block: "center" });
}
function dropAsk(key) { const n = asks.get(key); if (n) { n.remove(); asks.delete(key); } }
// Some app viewers size the page frame to the whole page height and scroll outside it.
// Then fixed-position layers sit at the page bottom, out of sight: place them next to the last tap instead.
let lastTapY = 0;
document.addEventListener("pointerdown", (e) => { lastTapY = e.pageY; }, true);
const tallFrame = () => window.innerHeight > (window.screen && window.screen.height ? window.screen.height : 1e9) + 80;
const docH = () => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
function placeNearTap(el, h) {
  const top = Math.max(8, Math.min(lastTapY - h / 2, docH() - h - 8));
  el.style.top = Math.round(top) + "px";
}

let toastTimer = 0;
function toast(text, undo) {
  const t = $("toast"); $("toastText").textContent = text;
  t.classList.toggle("anchored", tallFrame());
  if (tallFrame()) { t.hidden = false; placeNearTap(t, t.offsetHeight + 120); }
  const b = $("toastBtn"); b.hidden = !undo; b.onclick = () => { t.hidden = true; if (undo) undo(); };
  t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

// ---------- connector calls ----------
const call = (server, tool, input) => mcp.callTool(server, tool, input, { cache: false });

async function readSheetRows() {
  const res = await call(SHEETS, "get_values", { spreadsheetId: FILE_ID, range: TAB + "!A1:Z" });
  const p = payloadOf(res);
  if (!p || !Array.isArray(p.values)) throw { code: "parse_error" };
  return p.values;
}

async function fetchTasks() {
  try {
    const t = toTasks(await readSheetRows());
    if (!t) throw { code: "parse_error" };
    return t;
  } catch (e) {
    // Sheets connector unavailable: fall back to reading through Drive (view only)
    if (!e || !["server_not_connected", "not_in_manifest", "blocked_by_policy"].includes(e.code)) throw e;
  }
  const res = await call(DRIVE, "download_file_content", { fileId: FILE_ID, exportMimeType: "text/csv" });
  const csv = csvFromResult(res);
  if (csv !== null) { const t = toTasks(parseCsv(csv)); if (t) return t; }
  const rows = rowsFromReadContent(await call(DRIVE, "read_file_content", { fileId: FILE_ID }));
  const t = rows && toTasks(rows);
  if (!t) throw { code: "parse_error" };
  return t;
}

// ---------- writes: one request to the script (Code.gs) per action ----------
// The script finds the row by ID itself, so nothing depends on row numbers read earlier.
const SHEET = "Задачи";
// Reading waits for the end of writing: a list read half-way would show a task twice, not at all or with its old status
function beginWrite() { state.writes++; state.wseq = (state.wseq || 0) + 1; }
function endWrite() {
  state.writes--;
  if (state.writes) return;
  if (state.loadWanted && !state.loading) { state.loadWanted = false; load(true); }
  if (notes.wanted) { notes.wanted = false; loadNotes(); }
}
async function script(tool, input) {
  let p;
  try { p = payloadOf(await call(SHEETS, tool, input)); }
  catch (e) { throw e && /Неизвестная операция/.test(e.message || "") ? { code: "old_script" } : e; }
  if (!p) throw { code: "parse_error" };
  if (p.error) throw { code: p.error, cur: p.cur, fields: p.fields };
  return p;
}
const matchOf = (t) => (t[ID_COL] ? { [ID_COL]: t[ID_COL] } : { "Задача": t["Задача"], "Проект": t["Проект"], "Срок": t["Срок"] });
// the list may have been re-read since: the object that is on screen now for the same task
const live = (t) => (state.tasks || []).find((x) => x === t || (t[ID_COL] && x[ID_COL] === t[ID_COL])) || t;
// what the sheet really holds after the write (or instead of it)
function applyRow(t, cur) {
  if (!cur) return;
  COLS.concat(ID_COL).forEach((c) => { t[c] = cellStr(cur[c]); });
  if (t["Статус"] === "Новая") t["Статус"] = OPEN;
}
const todayRu = () => isoToRu(ruToIso(new Date()));

/** Write fields of a task; the screen shows them at once. opt: { was, msg, undo, retry } */
async function writeTask(t0, set, opt) {
  const t = live(t0);
  if (t.saving) return;
  const orig = {}; COLS.concat(ID_COL).forEach((c) => { orig[c] = t[c]; });
  const was = opt.was || {};
  if (!opt.was) Object.keys(set).forEach((k) => { if (k !== DONE_COL && k !== FAILED_COL) was[k] = orig[k] || ""; });
  const name = orig["Задача"] || "Без названия", key = "t:" + (orig[ID_COL] || name);
  dropAsk(key);
  // kept in this browser until the sheet confirms: a lost connection or a closed app does not lose the change
  const prior = editOf(orig), before = Object.assign({}, orig, prior ? prior.back : {});
  if (orig[ID_COL]) keepEdit(orig, set, was, opt.revert);
  Object.assign(t, set); t.saving = true; t.unsaved = false; beginWrite(); classify(t); render();
  try {
    const r = await script("save_row", { sheet: SHEET, match: matchOf(orig), row: t.row || 0, set, was });
    dropEdit(orig[ID_COL]);
    t.row = r.row; applyRow(t, r.cur);
    state.updatedAt = new Date();
    toast(opt.msg, opt.undo);
  } catch (err) {
    if (err && err.code === "network" && editOf(orig)) {
      t.unsaved = true; // the change stays on screen with «не записано» and its own «Повторить»
      toast("Нет связи: изменение осталось в списке с пометкой «не записано»");
      return;
    }
    dropEdit(orig[ID_COL]);
    Object.assign(t, before);
    if (err && err.code === "conflict" && opt.revert) {
      // undoing, while another device changed the same field: there is nothing to undo, the sheet's version stays
      applyRow(t, err.cur); toast("Задачу уже изменили на другом устройстве: оставлено то, что в таблице");
    } else if (err && err.code === "conflict") {
      applyRow(t, err.cur);
      const theirs = err.fields.map((f) => f + ": " + (cellStr(err.cur[f]) || "—")).join("; ");
      const mine = err.fields.map((f) => f + ": " + (set[f] || "—")).join("; ");
      const rest = {}; Object.keys(set).forEach((k) => { if (!err.fields.includes(k)) rest[k] = set[k]; });
      if (err.fields.includes("Статус")) { delete rest[DONE_COL]; delete rest[FAILED_COL]; }
      const restWas = {}; Object.keys(was).forEach((k) => { if (k in rest) restWas[k] = was[k]; });
      ask(key, "warn", "Задачу «" + name + "» уже изменили на другом устройстве. Сейчас в таблице: " + theirs + ". У вас: " + mine + ".", [
        { label: "Оставить моё", run: () => writeTask(t, set, Object.assign({}, opt, { was: {} })) },
        { label: "Оставить из таблицы", run: () => { if (Object.keys(rest).length) writeTask(t, rest, { was: restWas, msg: "Изменения сохранены" }); } },
      ]);
    } else actionError(err || {}, { key, name, retry: () => writeTask(t, set, Object.assign({}, opt, { was })) });
  } finally {
    t.saving = false; classify(t); if (state.tasks && !state.offline) saveCache();
    endWrite(); render();
  }
}

function setStatus(t, value, opts) {
  if (t.saving || value === t["Статус"]) { render(); return; }
  const prev = t["Статус"], dates = { [DONE_COL]: t[DONE_COL] || "", [FAILED_COL]: t[FAILED_COL] || "" };
  // «Отменить» brings back the old dates, not today's
  const set = Object.assign({ "Статус": value }, opts && opts.dates || statusDates(prev, value));
  const msg = value === DONE ? "Отмечено «Сделано»" : value === FAIL ? "Отмечено «Не выполнено»" : "Статус: " + value;
  return writeTask(t, set, { msg, undo: opts && opts.quiet ? null : () => setStatus(live(t), prev, { quiet: true, dates }) });
}
function isoToRu(v) { const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[3] + "." + m[2] + "." + m[1] : ""; }
function ruToIso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }

// a sentence starts with a capital letter: "проверить ПЛК" -> "Проверить ПЛК"
const capFirst = (s) => s ? s.charAt(0).toLocaleUpperCase() + s.slice(1) : s;

// what the form holds, as it goes to the sheet
function readForm() {
  return {
    "Задача": capFirst($("fTitle").value.trim()), "Проект": $("fProjSel").value === NEW_PROJ ? capFirst($("fProj").value.trim()) : $("fProjSel").value, "Срок": isoToRu($("fDue").value),
    "Приоритет": $("fPrio").value, "Статус": $("fStatus").value || OPEN, "Заметка": capFirst($("fNote").value.trim()),
    [HOURS_COL]: $("fHours").value.trim().replace(".", ","),
  };
}
function addTask(e) {
  e.preventDefault();
  const err = $("fErr"); err.hidden = true;
  const fields = readForm(), changed = (k) => !editing || fields[k] !== editForm[k];
  if (changed(HOURS_COL) && fields[HOURS_COL] && !(parseFloat(fields[HOURS_COL].replace(",", ".")) >= 0)) { err.textContent = "Часы — это число, например 1,5."; err.hidden = false; $("fHours").focus(); return; }
  if (!fields["Задача"]) { err.textContent = "Введите название задачи."; err.hidden = false; $("fTitle").focus(); return; }
  if (!mcp || state.offline || !state.tasks) { err.textContent = mcp ? "Нет связи с таблицей: сохранить сейчас нельзя." : "Здесь страница не может писать в Google Таблицу."; err.hidden = false; return; }
  if (editing) return saveEdit(fields);
  Object.assign(fields, statusDates("", fields["Статус"]));
  fields[ID_COL] = newId();
  // the form closes at once and the task shows in the list as «сохраняю…» until the sheet confirms
  $("addForm").reset(); $("fStatus").value = OPEN; $("fPrio").value = "Средний"; $("fProj").hidden = true;
  closeForm();
  sendNew(fields, "Задача добавлена в таблицу");
}

// ---------- new tasks that are not in the sheet yet ----------
// They are kept in this browser from the moment «Добавить» is pressed until the sheet confirms, so a lost connection
// or a closed app does not lose the text. In the list such a task says «не записано» and has its own «Повторить».
const OUTBOX = "planner.outbox.v1";
let outbox = [];
try { const o = JSON.parse(localStorage.getItem(OUTBOX) || "[]"); if (Array.isArray(o)) outbox = o.filter((x) => x && x[ID_COL]); } catch (e) {}
const saveOutbox = () => { try { localStorage.setItem(OUTBOX, JSON.stringify(outbox)); } catch (e) {} };
const dropOutbox = (id) => { outbox = outbox.filter((x) => x[ID_COL] !== id); saveOutbox(); };
const inOutbox = (t) => outbox.some((x) => x[ID_COL] === t[ID_COL]);
const written = () => (state.tasks || []).filter((t) => !inOutbox(t)); // tasks on screen that are in the sheet
// the list from the sheet plus what is still waiting; a task that did reach the sheet leaves the outbox
function withOutbox(tasks) {
  const ids = new Set(tasks.map((t) => t[ID_COL]));
  if (outbox.some((x) => ids.has(x[ID_COL]))) { outbox = outbox.filter((x) => !ids.has(x[ID_COL])); saveOutbox(); }
  return tasks.concat(outbox.map((f) => {
    const old = (state.tasks || []).find((t) => t[ID_COL] === f[ID_COL]);
    if (old) return old;
    const t = { row: null, unsaved: true }; COLS.forEach((c) => { t[c] = f[c] || ""; }); t[ID_COL] = f[ID_COL];
    return classify(t);
  }));
}
async function sendNew(fields, msg) {
  if (!outbox.some((x) => x[ID_COL] === fields[ID_COL])) { outbox.push(fields); saveOutbox(); }
  state.tasks = withOutbox(written());
  const t = state.tasks.find((x) => x[ID_COL] === fields[ID_COL]);
  t.saving = true; t.unsaved = false; beginWrite(); render();
  try {
    const r = await script("add_row", { sheet: SHEET, set: fields });
    dropOutbox(fields[ID_COL]);
    t.row = r.row; applyRow(t, r.cur);
    state.updatedAt = new Date();
    toast(msg);
  } catch (err) {
    t.unsaved = true;
    if (err && err.code === "network") toast("Нет связи: задача осталась в списке с пометкой «не записано»");
    else actionError(err || {}, { key: "t:" + fields[ID_COL], name: fields["Задача"] });
  } finally {
    t.saving = false; classify(t); if (!state.offline) saveCache();
    endWrite(); render();
  }
}
function retryNew(t) {
  if (t.saving) return;
  if (!mcp || state.offline) { toast("Нет связи с таблицей. Нажмите «Обновить», когда связь появится."); return; }
  const f = outbox.find((x) => x[ID_COL] === t[ID_COL]); if (!f) return;
  dropAsk("t:" + t[ID_COL]);
  sendNew(f, "Задача добавлена в таблицу");
}
function forgetNew(t) {
  const f = outbox.find((x) => x[ID_COL] === t[ID_COL]);
  dropOutbox(t[ID_COL]); dropAsk("t:" + t[ID_COL]);
  state.tasks = (state.tasks || []).filter((x) => x !== t); render();
  toast("Задача удалена", f && (() => { outbox.push(f); saveOutbox(); state.tasks = withOutbox(written()); render(); }));
}

// opt: { key, name, retry }: which task or note it is about; its card stays until a button is pressed
function actionError(err, opt) {
  opt = opt || {};
  const show = (kind, text, action) => {
    if (!action && opt.retry) action = { label: "Повторить", run: opt.retry };
    if (opt.key) ask(opt.key, kind, (opt.name ? "«" + opt.name + "». " : "") + text, [action, { label: "Закрыть" }].filter(Boolean));
    else notice(kind, text, action);
  };
  switch (err.code) {
    case "approval_required": show("warn", "Нужно ваше разрешение, чтобы страница записала изменения в Google Таблицу. Подтвердите запрос и повторите действие."); break;
    case "not_in_manifest": show("warn", "Запись в Google Таблицу для этой страницы выключена.", { label: "Открыть разрешения", run: openPermissions }); break;
    case "needs_reauth": show("err", "Подключение к Google Sheets устарело. Переподключите его в настройках коннекторов claude.ai и повторите."); break;
    case "server_not_connected": show("err", "Google Sheets не подключён. Без него можно только смотреть задачи; подключите его в настройках коннекторов claude.ai."); break;
    case "blocked_by_policy": show("err", "Политика организации запрещает этой странице писать в Google Таблицу."); break;
    case "old_script": show("warn", "Скрипт таблицы старый: вставьте новый Code.gs и выпустите новую версию развёртывания."); break;
    case "row_moved": show("warn", "Строка в таблице изменилась с момента загрузки. Обновите список и повторите.", { label: "Обновить", run: () => load() }); break;
    case "parse_error": show("err", "На листе «Задачи» не найден заголовок «Задача» или «Статус». Проверьте, что колонки не переименованы."); break;
    default: {
      // keep the generic sentence (it is translated) and add what the script said, so a failure can be traced
      const why = err.message ? String(err.message).slice(0, 160) : err.code === "network" ? "нет ответа от скрипта" : (err.code || "");
      show("err", "Не удалось сохранить в Google Таблицу. Изменение не записано, попробуйте ещё раз." + (why ? " (" + why + ")" : ""));
    }
  }
}

// ---------- archive: «Готово» older than ARCHIVE_DAYS go to the «Архив» sheet ----------
const ARCHIVE_DAYS = 30, ARCH = "Архив", ARCH_TAB = "'Архив'", ARCH_COL = "В архиве";
let archiveGid = null, archConfirm = false, archBusy = false;
const dayMs = 86400000;
function ageDays(doneAt, due) {
  const d = parseDate(doneAt) || parseDate(due);
  if (!d) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((today - d) / dayMs);
}
const isOld = (status, doneAt, due) => (status === DONE || status === FAIL) && (ageDays(doneAt, due) ?? -1) >= ARCHIVE_DAYS;
const oldTasks = () => (state.tasks || []).filter((t) => isOld(t["Статус"], t["Статус"] === FAIL ? t[FAILED_COL] : t[DONE_COL], t["Срок"]));

function renderArchive() {
  const box = $("arch"), n = oldTasks().length;
  box.hidden = !state.tasks || (!n && !archiveGid);
  if (box.hidden) return;
  const txt = $("archText"), go = $("archGo"), no = $("archNo"), link = $("archLink");
  link.hidden = !archiveGid;
  if (archiveGid) link.href = "https://docs.google.com/spreadsheets/d/" + FILE_ID + "/edit#gid=" + archiveGid;
  go.hidden = !n; no.hidden = !archConfirm || archBusy; go.disabled = archBusy || !mcp;
  if (!n) { txt.textContent = "Старых закрытых задач нет."; return; }
  const w = n + " " + plural(n, "закрытая задача", "закрытые задачи", "закрытых задач");
  txt.textContent = archBusy ? "Переношу в архив…" : archConfirm
    ? "Перенести " + n + " " + plural(n, "закрытую задачу", "закрытые задачи", "закрытых задач") + " на лист «Архив»? Строки уйдут с листа «Задачи», данные сохранятся в архиве."
    : w + " старше " + ARCHIVE_DAYS + " дней.";
  go.textContent = archConfirm ? "Перенести" : "В архив";
}

async function archiveOld() {
  if (!archConfirm) { archConfirm = true; renderArchive(); return; }
  archBusy = true; beginWrite(); renderArchive();
  try {
    // exactly the tasks counted on screen; one changed meanwhile no longer matches and stays
    const rows = oldTasks().filter((t) => !t.unsaved && !t.saving).map((t) => Object.assign(matchOf(t), { "Статус": t["Статус"], [DONE_COL]: t[DONE_COL] }));
    const r = await script("archive", { rows, date: todayRu() });
    if (r.sheetId !== null && r.sheetId !== undefined) archiveGid = r.sheetId;
    toast(r.moved ? "В архив перенесено: " + r.moved : "Переносить нечего");
  } catch (err) {
    actionError(err || {});
  } finally {
    archBusy = false; archConfirm = false; state.loadWanted = true; endWrite(); renderArchive();
  }
}

// ---------- loading ----------
let retried = false;
// last good copy of the list, kept in this browser so the page still shows tasks without a connection
const CACHE = "planner.cache.v1";
function saveCache() {
  try { localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), tasks: written().map((t) => { const o = { row: t.row, [ID_COL]: t[ID_COL] || "" }; COLS.forEach((c) => { o[c] = t[c]; }); return o; }) })); } catch (e) {}
}
function readCache() {
  try { const c = JSON.parse(localStorage.getItem(CACHE) || "null"); if (c && Array.isArray(c.tasks)) return c; } catch (e) {}
  return null;
}
function dropCache() { try { localStorage.removeItem(CACHE); } catch (e) {} }
function showCache(why) {
  const c = readCache();
  if (!c) return false;
  state.tasks = withOutbox(withEdits(c.tasks.map(classify), false)); state.offline = true; state.cachedAt = new Date(c.at);
  const at = state.cachedAt.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  notice("warn", why + " Показан список, сохранённый " + at + ". Изменения недоступны, пока нет связи.", mcp ? { label: "Повторить", run: () => load() } : null);
  return true;
}

async function load(quiet) {
  if (!mcp || state.loading) return;
  if (state.writes) { state.loadWanted = true; return; } // runs when the writes end
  const seq = state.wseq;
  state.loading = true;
  const btn = $("refresh"); btn.disabled = true; btn.classList.add("loading");
  if (!state.tasks) renderList();
  try {
    const tasks = await fetchTasks();
    if (state.wseq !== seq) { state.loadWanted = true; return; } // something was written meanwhile: this copy is already old
    state.tasks = withOutbox(withEdits(tasks.map(classify), true));
    // an undo made without a connection is written by itself now that the sheet answers
    const undos = state.tasks.filter((t) => t.unsaved && (editOf(t) || {}).revert);
    if (undos.length) setTimeout(() => undos.forEach((t) => { if (t.unsaved && !t.saving && !state.offline) retryEdit(t); }), 0);
    if (openTask && !state.tasks.includes(openTask)) {
      const o = openTask;
      openTask = state.tasks.find((t) => (o[ID_COL] ? t[ID_COL] === o[ID_COL] : t["Задача"] === o["Задача"] && t["Проект"] === o["Проект"] && t["Срок"] === o["Срок"])) || null;
    }
    // rows typed or copied straight in the sheet: the script gives them their own numbers, then the list is read again
    const noIds = tasks.some((t, i) => !t[ID_COL] || tasks.findIndex((x) => x[ID_COL] === t[ID_COL]) !== i);
    if (noIds && !state.idsAsked) fillIds();
    state.idsAsked = false;
    state.updatedAt = new Date();
    retried = false; state.offline = false; state.cachedAt = null;
    saveCache();
    if (!quiet || $("notice").classList.contains("warn")) notice(null);
    if (notes.offline) loadNotes(true); // the connection is back for the notes too
  } catch (err) {
    handleError(err || {});
  } finally {
    state.loading = false; btn.classList.remove("loading");
    render();
    if (state.loadWanted && !state.writes) { state.loadWanted = false; load(true); }
  }
}

async function fillIds() {
  beginWrite();
  try { await script("fill_ids", { sheet: SHEET }); state.idsAsked = true; state.loadWanted = true; } // asked once per reading: no endless loop
  catch (e) { /* old script or no connection: next time */ }
  finally { endWrite(); }
}

function handleError(err) {
  const retract = () => { state.tasks = null; state.offline = false; dropCache(); };
  switch (err.code) {
    case "needs_reauth": retract(); notice("err", "Подключение к Google устарело. Переподключите Google Sheets в настройках коннекторов claude.ai, затем нажмите «Обновить»."); break;
    case "server_not_connected": retract(); notice("err", "Google Sheets и Google Drive не подключены. Добавьте их в настройках коннекторов claude.ai."); break;
    case "selection_required": retract(); notice("warn", "Подключено несколько аккаунтов Google. Выберите нужный в запросе claude.ai и нажмите «Обновить»."); break;
    case "approval_required": retract(); notice("warn", "Странице нужно ваше разрешение, чтобы прочитать таблицу.", { label: "Разрешить и загрузить", run: () => load() }); break;
    case "not_in_manifest": retract(); notice("warn", "Доступ к таблице для этой страницы выключен.", { label: "Открыть разрешения", run: openPermissions }); break;
    case "blocked_by_policy": retract(); notice("err", "Политика организации запрещает этой странице читать таблицу."); break;
    case "tool_error": if (!state.tasks) showCache("Google не отдал таблицу."); else notice("err", "Google не отдал таблицу. Возможно, она удалена, в корзине или недоступна этому аккаунту."); break;
    case "parse_error": notice("err", "Таблица прочитана, но заголовок «Задача» не найден. Проверьте, что лист называется «Задачи» и колонки не переименованы."); break;
    case "not_granted": case "capability_disabled": case "capability_removed": noMcp(); break;
    default:
      if (err.retryable && !retried) {
        retried = true;
        const wait = Math.min(err.retryAfterMs || 0, 60000) + 800 + Math.random() * 1500;
        notice("warn", "Google не ответил, пробую ещё раз…");
        setTimeout(() => load(), wait);
      } else {
        if (state.tasks && !state.offline) notice("warn", "Не удалось обновить: показаны данные с прошлой загрузки.");
        else if (!showCache("Нет связи с Google Таблицей.")) notice("warn", "Не удалось загрузить таблицу. Попробуйте «Обновить» чуть позже.");
      }
  }
}

async function openPermissions() {
  try { const perms = await claude.use("permissions"); if (perms) await perms.manage(); }
  catch (e) { notice("warn", "Откройте меню разрешений артефакта и включите Google Sheets."); return; }
  load();
}
// Edit: the form closes at once and only the fields changed in it are written;
// a due date the form cannot show («до Нового года») stays as it is unless a new one is picked
// ---------- changes of tasks that are in the sheet, not written yet ----------
// { id, name, set, was, back }: «was» is what the sheet held before the first of these changes, so another device's change
// is still noticed; «back» is every field as it was on screen before, completion dates too, for «Отменить»
const EDITS = "planner.edits.v1";
let edits = [];
try { const o = JSON.parse(localStorage.getItem(EDITS) || "[]"); if (Array.isArray(o)) edits = o.filter((x) => x && x.id && x.set); } catch (e) {}
const saveEdits = () => { try { localStorage.setItem(EDITS, JSON.stringify(edits)); } catch (e) {} };
const editOf = (t) => (t && t[ID_COL] ? edits.find((x) => x.id === t[ID_COL]) : null);
function keepEdit(orig, set, was, revert) {
  const id = orig[ID_COL];
  const e = edits.find((x) => x.id === id) || { id, set: {}, was: {}, back: {} };
  e.name = orig["Задача"] || ""; e.back = e.back || {}; e.revert = !!revert;
  Object.keys(set).forEach((k) => { e.set[k] = set[k]; if (!(k in e.was) && k in was) e.was[k] = was[k]; if (!(k in e.back)) e.back[k] = orig[k] || ""; });
  edits = edits.filter((x) => x.id !== id).concat(e); saveEdits();
}
const dropEdit = (id) => { if (id && edits.some((x) => x.id === id)) { edits = edits.filter((x) => x.id !== id); saveEdits(); } };
// the list just read: a change that reached the sheet is forgotten, the others are shown again with «не записано»
function withEdits(tasks, fromSheet) {
  // a task deleted on another device: its change has nothing left to change
  if (fromSheet) {
    const gone = edits.filter((e) => !tasks.some((t) => t[ID_COL] === e.id));
    if (gone.length) {
      edits = edits.filter((e) => !gone.includes(e)); saveEdits();
      // said with the text, so it can be typed again
      gone.forEach((e) => ask("t:" + e.id, "warn", "Задачу «" + (e.name || "Без названия") + "» удалили на другом устройстве. Ваше изменение не записано: "
        + Object.keys(e.set).filter((k) => k !== DONE_COL && k !== FAILED_COL).map((k) => k + ": " + (e.set[k] || "—")).join("; ") + ".", [{ label: "Закрыть" }]));
    }
  }
  for (const t of tasks) {
    const e = editOf(t); if (!e) continue;
    if (fromSheet && Object.keys(e.set).every((k) => sameCell(t[k], e.set[k]))) { dropEdit(e.id); t.unsaved = false; continue; }
    if (!t.saving) { Object.assign(t, e.set); t.unsaved = true; classify(t); }
  }
  return tasks;
}
// the sheet may show a date written differently: «3.12.2026» is «03.12.2026»
function sameCell(a, b) {
  if (cellStr(a) === cellStr(b)) return true;
  const x = /\d/.test(cellStr(a)) && parseDate(cellStr(a)), y = /\d/.test(cellStr(b)) && parseDate(cellStr(b));
  return !!(x && y && x.getTime() === y.getTime());
}
function retryEdit(t) {
  if (t.saving) return;
  if (!mcp || state.offline) { toast("Нет связи с таблицей. Нажмите «Обновить», когда связь появится."); return; }
  const e = editOf(t); if (!e) { t.unsaved = false; render(); return; }
  writeTask(t, Object.assign({}, e.set), { was: Object.assign({}, e.was), revert: e.revert, msg: e.revert ? "Изменение отменено" : "Изменения сохранены" });
}
// «Отменить»: the task goes back to what it was before the change, dates too. The change may have reached the sheet
// with only its answer lost, so the old values are written back; if it never arrived, that write changes nothing.
// The undo is kept as such: it has no «Отменить» of its own and is written by itself after the next good reading.
function forgetEdit(t) {
  const e = editOf(t);
  if (e && e.revert) return;
  dropEdit(t[ID_COL]); dropAsk("t:" + t[ID_COL]);
  if (!e) { t.unsaved = false; render(); return; }
  const back = Object.assign({}, e.back || e.was), was = {};
  Object.keys(back).forEach((k) => { if (k !== DONE_COL && k !== FAILED_COL) was[k] = e.set[k] ?? ""; });
  t.unsaved = false;
  if (mcp && !state.offline) { writeTask(t, back, { was, revert: true, msg: "Изменение отменено" }); return; }
  Object.assign(t, back); keepEdit(Object.assign({}, t, e.set), back, was, true); t.unsaved = true; // written once the connection is back
  classify(t); render();
  toast("Изменение отменено, запишется при связи");
}

function saveEdit(fields) {
  const t = editing, set = {}, was = {};
  for (const k of Object.keys(fields)) if (fields[k] !== editForm[k]) { set[k] = fields[k]; was[k] = editWas[k]; }
  closeForm();
  if (!Object.keys(set).length) return;
  if ("Статус" in set) Object.assign(set, statusDates(editWas["Статус"], set["Статус"]));
  return writeTask(t, set, { was, msg: "Изменения сохранены" });
}

function noMcp() {
  state.tasks = null;
  if (!showCache("Здесь страница не может читать таблицу.")) notice("warn", "Здесь страница не может читать таблицу. Откройте артефакт на claude.ai или откройте таблицу напрямую.");
}

// ---------- form open/close ----------
// Copy: open the form pre-filled from a task, due tomorrow, status «В работе»; the date can be changed before saving
let editing = null; // task being edited, or null for new/copy
let editForm = {}, editWas = {}; // the form and the task as they were when it opened
const SAVE_NEW = "Добавить в таблицу", SAVE_EDIT = "Сохранить";
function fillForm(t) {
  $("addForm").reset();
  $("fTitle").value = t["Задача"] || "";
  const ps = $("fProjSel"), p = t["Проект"] || "";
  ps.value = p; if (ps.value !== p) { ps.value = NEW_PROJ; $("fProj").value = p; }
  $("fProj").hidden = ps.value !== NEW_PROJ;
  $("fPrio").value = t["Приоритет"] in PRIO ? t["Приоритет"] : "Средний";
  $("fNote").value = t["Заметка"] || "";
}
// Edit: same form, filled with the task as it is; «Сохранить» rewrites that row
function editTask(t) {
  if (!mcp || t.saving) return;
  fillForm(t);
  editing = t;
  $("formTitle").textContent = "Изменить задачу";
  $("fSave").textContent = SAVE_EDIT;
  $("fStatus").value = t["Статус"] || OPEN;
  $("fDue").value = t.date ? ruToIso(t.date) : "";
  $("fHours").value = t[HOURS_COL] || "";
  editForm = readForm(); editWas = {}; COLS.forEach((c) => { editWas[c] = t[c] || ""; });
  openForm("edit");
}
// «На завтра»: the task itself moves to tomorrow; a closed task is reopened («В работе», completion date cleared)
function moveTomorrow(t) {
  if (!mcp || t.saving) return;
  // overdue, today or no date: tomorrow; already tomorrow or later: one more day after its own date
  const due = parseDate(t["Срок"]), tmr = dayDate(1);
  const to = due && due >= tmr ? new Date(due.getFullYear(), due.getMonth(), due.getDate() + 1) : tmr;
  const set = { "Срок": isoToRu(ruToIso(to)) };
  if (closed(t)) Object.assign(set, { "Статус": OPEN }, statusDates(t["Статус"], OPEN));
  const back = {}; Object.keys(set).forEach((k) => { back[k] = t[k] || ""; });
  return writeTask(t, set, {
    msg: to.getTime() === tmr.getTime() ? "Перенесено на завтра" : "Перенесено на " + set["Срок"].slice(0, 5),
    undo: () => writeTask(t, back, { msg: "Срок возвращён" }),
  });
}

// «Удалить»: the row leaves the sheet at once; «Отменить» in the toast writes it back at the end of the list
async function deleteTask(t0) {
  const t = live(t0);
  if (!mcp || t.saving) return;
  const key = "t:" + (t[ID_COL] || t["Задача"]); dropAsk(key);
  t.saving = true; beginWrite(); render();
  try {
    const r = await script("delete_row", { sheet: SHEET, match: matchOf(t), row: t.row || 0 });
    const back = r.cur || Object.fromEntries(COLS.concat(ID_COL).map((c) => [c, t[c] || ""]));
    if (!back[ID_COL]) back[ID_COL] = newId();
    state.tasks = (state.tasks || []).filter((x) => x !== t);
    state.updatedAt = new Date(); saveCache();
    toast("Задача удалена", () => sendNew(back, "Задача возвращена"));
  } catch (ex) {
    actionError(ex || {}, { key, name: t["Задача"], retry: () => deleteTask(t) });
  } finally {
    t.saving = false; endWrite(); render();
  }
}

function copyTask(t) {
  editing = null; $("fSave").textContent = SAVE_NEW;
  $("addForm").reset();
  $("formTitle").textContent = "Копия задачи";
  $("fTitle").value = t["Задача"] || "";
  const ps = $("fProjSel"), p = t["Проект"] || "";
  ps.value = p; if (ps.value !== p) { ps.value = NEW_PROJ; $("fProj").value = p; }
  $("fProj").hidden = ps.value !== NEW_PROJ;
  $("fPrio").value = t["Приоритет"] in PRIO ? t["Приоритет"] : "Средний";
  $("fStatus").value = OPEN;
  $("fNote").value = t["Заметка"] || "";
  $("fDue").value = ruToIso(dayDate(1));
  openForm(true);
}
// Duplicate: the same task with the same date, project, priority, note and status «В работе»; the form opens so it can be changed
function duplicateTask(t) {
  if (!mcp || t.saving) return;
  editing = null; $("fSave").textContent = SAVE_NEW;
  fillForm(t);
  $("formTitle").textContent = "Дубликат задачи";
  $("fStatus").value = OPEN;
  $("fDue").value = t.date ? ruToIso(t.date) : "";
  openForm(true);
}
function openForm(isCopy) {
  const f = $("addForm"); if (f.hidden) pushLayer("form", closeForm); f.hidden = false; $("fErr").hidden = true;
  if (isCopy !== true && isCopy !== "edit" && $("formTitle").textContent !== "Новая задача") {
    // leaving a copy or edit draft: start a clean new task
    editing = null; $("fSave").textContent = SAVE_NEW;
    $("addForm").reset(); $("formTitle").textContent = "Новая задача"; renderForm(); $("fStatus").value = OPEN; $("fPrio").value = "Средний";
  }
  if (!$("fStatus").value) $("fStatus").value = OPEN;
  // a new task, not started yet, gets the project chosen in the filter
  const ps = $("fProjSel");
  if (isCopy !== true && isCopy !== "edit" && !$("fTitle").value) {
    ps.value = state.project && [...ps.options].some((o) => o.value === state.project) ? state.project : ""; $("fProj").hidden = true;
  }
  $("scrim").hidden = false; document.body.classList.add("modal"); f.scrollTop = 0;
  f.classList.toggle("anchored", tallFrame());
  if (tallFrame()) placeNearTap(f, f.offsetHeight); else f.style.top = "";
  hideTip(); closeMenu();
  setTimeout(() => { try { (isCopy === true ? $("fSave") : $("fTitle")).focus({ preventScroll: true }); } catch (e) {} }, 60);
}
// ---------- voice input (Web Speech API; Chrome on Android and desktop) ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let micRec = null;
function stopMic() { if (micRec) { const m = micRec; micRec = null; try { m.abort(); } catch (e) {} if (m.__btn) { m.__btn.classList.remove("on"); m.__btn.setAttribute("aria-label", "Голосовой ввод"); m.__btn.title = "Голосовой ввод"; } } }
function setupMic(id) {
  const f = $(id), wrap = document.createElement("div");
  wrap.className = "mic-wrap" + (f.tagName === "TEXTAREA" ? " ta" : "");
  f.parentNode.insertBefore(wrap, f); wrap.append(f);
  if (!SR) return;
  f.classList.add("has-mic");
  const b = document.createElement("button");
  b.type = "button"; b.innerHTML = ICON("mic"); b.className = "mic-btn"; b.setAttribute("aria-label", "Голосовой ввод"); b.title = "Голосовой ввод";
  wrap.append(b);
  // one tap turns the mic on and it records as one continuous session (no restarts, so no repeated beeps);
  // the second tap turns it off. The phone itself ends the session only after a long silence.
  // typing a correction stops the mic, so the next words do not overwrite the edit
  f.addEventListener("input", (e) => { if (e.isTrusted && micRec && micRec.__btn === b) stopMic(); });
  b.addEventListener("click", () => {
    if (micRec && micRec.__btn === b) { micRec.stop(); return; }
    stopMic();
    const err = (f.closest("form") && f.closest("form").querySelector(".err-text")) || $("fErr");
    err.hidden = true;
    const rec = new SR();
    let en = false; try { en = localStorage.getItem("planner.lang") === "en"; } catch (e) {}
    rec.lang = en ? "en-US" : "ru-RU"; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
    rec.__btn = b; micRec = rec;
    const setOn = (on) => { b.classList.toggle("on", on); b.setAttribute("aria-label", on ? "Остановить запись" : "Голосовой ввод"); b.title = b.getAttribute("aria-label"); };
    const list = !!f.__onPhrase; // the list field: every finished phrase becomes its own item
    let base = f.value.replace(/\s+$/, ""), used = 0, lastFinal = "";
    const cap = (t, after) => (!after.trim() || /[.!?…\n]$/.test(after) ? t.charAt(0).toLocaleUpperCase() + t.slice(1) : t);
    // some phones repeat earlier phrases inside later results: keep only the new part
    const fresh = (t) => { const a = lastFinal.toLowerCase(); return a && t.toLowerCase().startsWith(a) ? t.slice(lastFinal.length).trim() : t; };
    rec.onresult = (e) => {
      let interim = "";
      for (let i = used; i < e.results.length; i++) {
        const r = e.results[i], t = (r[0] && r[0].transcript || "").trim();
        if (!r.isFinal) { interim += (interim ? " " : "") + fresh(t); continue; }
        used = i + 1;
        const add = fresh(t); lastFinal = t;
        if (!add) continue;
        if (list) { f.value = add; f.__onPhrase(); base = ""; }
        else { base = (base ? base + (/\n$/.test(base) ? "" : " ") : "") + cap(add, base); }
      }
      interim = interim.trim();
      f.value = interim ? (base ? base + (/\n$/.test(base) ? "" : " ") : "") + cap(interim, base) : base;
    };
    rec.onerror = (e) => {
      if (e.error === "aborted" || e.error === "no-speech") return;
      err.textContent = e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "Нет доступа к микрофону. Разрешите микрофон для приложения в настройках телефона."
        : e.error === "network" ? "Для голосового ввода нужен интернет." : "Голосовой ввод не сработал. Попробуйте ещё раз.";
      err.hidden = false;
    };
    rec.onend = () => { if (micRec === rec) micRec = null; setOn(false); };
    setOn(true);
    try { rec.start(); } catch (e) { rec.onend(); }
  });
}

function closeForm() {
  stopMic(); dropLayer("form");
  $("addForm").hidden = true; $("scrim").hidden = true; document.body.classList.remove("modal");
  if (editing) { editing = null; $("fSave").textContent = SAVE_NEW; $("formTitle").textContent = "Новая задача"; $("addForm").reset(); renderForm(); }
}


// ---------- theme: Авто (system / claude.ai) → Тёмная → Светлая ----------
const THEMES = [["auto", "Авто", "◐"], ["dark", "Тёмная", "☾"], ["light", "Светлая", "☀"]];
let theme = "auto";
try { const u = localStorage.getItem("planner.theme"); if (u === "dark" || u === "light") theme = u; } catch (e) {}
function applyTheme() {
  const root = document.documentElement;
  if (theme === "auto") root.removeAttribute("data-ui"); else root.setAttribute("data-ui", theme);
  const t = THEMES.find((x) => x[0] === theme);
  $("themeTxt").textContent = t[1]; $("themeIco").innerHTML = '<svg class="ic" aria-hidden="true" focusable="false"><use href="#ic-' + ({ auto: "auto", dark: "moon", light: "sun" })[theme] + '"/></svg>';
  $("theme").setAttribute("aria-label", "Тема: " + t[1] + ". Нажмите, чтобы сменить");
  $("theme").title = "Тема: " + t[1];
  $("theme").dataset.mode = theme;
}
$("theme").addEventListener("click", () => {
  theme = THEMES[(THEMES.findIndex((x) => x[0] === theme) + 1) % THEMES.length][0];
  try { if (theme === "auto") localStorage.removeItem("planner.theme"); else localStorage.setItem("planner.theme", theme); } catch (e) {}
  applyTheme();
});
applyTheme();

// ---------- events ----------
$("refresh").addEventListener("click", () => { retried = false; load(); loadNotes(true); });
$("addBtn").addEventListener("click", () => openForm());

// summary: one line until tapped; the choice is remembered on this device
const vizOpen = (on) => {
  $("viz").classList.toggle("open", on); $("vizToggle").setAttribute("aria-expanded", String(on));
  if (on) placeChart();
  try { localStorage.setItem("planner.vizOpen", on ? "1" : "0"); } catch (e) {}
};
try { if (localStorage.getItem("planner.vizOpen") === "1") vizOpen(true); } catch (e) {}
$("vizToggle").addEventListener("click", () => vizOpen(!$("viz").classList.contains("open")));

// «⋮» menu: theme, refresh, PDF, sheet, language, connection
const moreMenu = $("moreMenu"), moreBtn = $("moreBtn");
const closeMore = (focus) => { if (moreMenu.hidden) return; moreMenu.hidden = true; moreBtn.setAttribute("aria-expanded", "false"); if (focus) moreBtn.focus(); };
moreBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const open = moreMenu.hidden; moreMenu.hidden = !open; moreBtn.setAttribute("aria-expanded", String(open));
  if (open) { const f = moreMenu.querySelector(".mitem:not([disabled])"); if (f) f.focus(); }
});
moreMenu.addEventListener("click", (e) => { const it = e.target.closest(".mitem"); if (it && it.id !== "theme") closeMore(); });
document.addEventListener("click", (e) => { if (!e.target.closest(".more-wrap")) closeMore(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMore(true); });

// ---------- morning reminders (Web Push through the sheet's script, Code.gs «push_on») ----------
// The script wakes the phone about 8:00 when tasks are due today or late; the service worker then asks
// the script for the text with this phone's own reminder secret (kept in the «planner-push» cache, not the key).
const PUSH_KEY = "planner.push", PUSH_CACHE = "planner-push";
const pushOk = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && !!(window.claude && window.claude.scriptUrl);
const pushOn = () => { try { return localStorage.getItem(PUSH_KEY) === "1" && Notification.permission === "granted"; } catch (e) { return false; } };
const renderPush = () => { $("pushItem").hidden = !pushOk(); $("pushTxt").textContent = pushOk() && pushOn() ? "8:00" : "выкл."; };
const b64bytes = (s) => { const b = atob(s.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
const pushConfig = (secret) => new Response(JSON.stringify({ url: window.claude.scriptUrl(), secret, lang: RLANG }), { headers: { "Content-Type": "application/json" } });
// the app language was switched after the reminders were turned on: the script and the service worker learn the new one
const PUSH_LANG = "planner.push.lang";
async function pushLanguage() {
  if (!pushOk() || !pushOn() || (localStorage.getItem(PUSH_LANG) || "ru") === RLANG) return;
  const c = await caches.open(PUSH_CACHE), r = await c.match("./push-config"), sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (!r || !sub) return;
  const { secret } = await r.json();
  await call(SHEETS, "push_on", { endpoint: sub.endpoint, secret, lang: RLANG });
  await c.put("./push-config", pushConfig(secret));
  localStorage.setItem(PUSH_LANG, RLANG);
}
async function pushEnable() {
  if (await Notification.requestPermission() !== "granted") { toast("Уведомления запрещены. Разрешите их для приложения в настройках Chrome."); return; }
  let key;
  try { key = payloadOf(await call(SHEETS, "push_key", {})).key; }
  catch (e) { toast(/Неизвестная операция/.test(e && e.message || "") ? "Сначала обновите скрипт таблицы (Code.gs) до новой версии." : "Не удалось включить напоминания. Проверьте связь."); return; }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  const same = sub && sub.options && sub.options.applicationServerKey && new Uint8Array(sub.options.applicationServerKey).join() === b64bytes(key).join();
  if (sub && !same) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64bytes(key) });
  const secret = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, "0")).join("");
  await (await caches.open(PUSH_CACHE)).put("./push-config", pushConfig(secret));
  const on = payloadOf(await call(SHEETS, "push_on", { endpoint: sub.endpoint, secret, test: true, lang: RLANG }));
  if (on && on.sent && (on.sent < 200 || on.sent > 299)) { // the push service refused the test message: the morning one would not come either
    await pushDisable(true);
    toast("Напоминания не включены: служба уведомлений отклонила пробное сообщение (код " + on.sent + ")."); return;
  }
  localStorage.setItem(PUSH_KEY, "1"); localStorage.setItem(PUSH_LANG, RLANG);
  toast("Напоминания включены: каждое утро около 8:00. Сейчас придёт пробное.");
}
async function pushDisable(quiet) {
  const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
  if (sub) { await call(SHEETS, "push_off", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
  await caches.delete(PUSH_CACHE).catch(() => {});
  localStorage.removeItem(PUSH_KEY);
  if (!quiet) toast("Напоминания выключены");
}
$("pushItem").addEventListener("click", async () => {
  try { await (pushOn() ? pushDisable() : pushEnable()); }
  catch (e) { toast("Не удалось изменить напоминания" + (e && e.message ? " (" + e.message + ")" : "")); }
  renderPush();
});
renderPush();

// ---------- versions at the bottom of «⋮»: the app (offline copy in use) and the sheet's script ----------
// «Приложение 55» tells whether the update reached the phone; «скрипт 4» whether Code.gs was updated (older scripts send no number)
const ver = { app: "", script: "" };
const renderVersion = () => {
  const en = document.documentElement.lang === "en";
  const parts = [];
  if (ver.app) parts.push((en ? "App " : "Приложение ") + ver.app);
  if (ver.script) parts.push((en ? "script " : "скрипт ") + (ver.script === "old" ? (en ? "old, update Code.gs" : "старый, обновите Code.gs") : ver.script));
  $("verLine").textContent = parts.join(" · ");
};
async function loadVersion() {
  try { const k = (await caches.keys()).map((x) => x.match(/^planner-shell-v(\d+)$/)).find(Boolean); if (k) ver.app = k[1]; } catch (e) {}
  try { const p = payloadOf(await call(SHEETS, "ping", {})); ver.script = p && p.version ? String(p.version) : "old"; } catch (e) {}
  renderVersion();
}
// the connection item is added to the menu later by adapter.js: keep the versions last
$("moreBtn").addEventListener("click", () => { const m = $("moreMenu"); if (m.lastElementChild !== $("verLine")) m.appendChild($("verLine")); });

// search lives in the «⋮» menu; the field shows above the list while it is open or has text
const showSearch = (on) => { $("searchRow").hidden = !on; if (on) setTimeout(() => $("q").focus(), 0); };
$("searchItem").addEventListener("click", () => showSearch($("searchRow").hidden));
$("q").addEventListener("blur", () => { if (!$("q").value.trim()) $("searchRow").hidden = true; });
$("fCancel").addEventListener("click", closeForm);
$("scrim").addEventListener("click", closeForm);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("addForm").hidden) closeForm(); });
$("addForm").addEventListener("submit", addTask);
setupMic("fTitle"); setupMic("fNote");

$("fProjSel").addEventListener("change", (e) => {
  const isNew = e.target.value === NEW_PROJ;
  $("fProj").hidden = !isNew;
  if (isNew) $("fProj").focus();
});
document.querySelectorAll(".quick button").forEach((b) => b.addEventListener("click", () => { $("fDue").value = ruToIso(dayDate(+b.dataset.d)); }));
let qTimer = 0;
$("q").addEventListener("input", (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { state.q = e.target.value.trim(); renderViz(); renderFilters(); renderList(); }, 120); });
$("sortBtn").addEventListener("click", (e) => { e.stopPropagation(); $("sortMenu").hidden ? openMenu() : closeMenu(); });
document.addEventListener("click", (e) => { if (!e.target.closest(".menu-wrap")) closeMenu(); });
document.addEventListener("keydown", (e) => {
  if ($("sortMenu").hidden) return;
  if (e.key === "Escape") closeMenu(true);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    const items = [...$("sortMenu").querySelectorAll(".mi")], i = items.indexOf(document.activeElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus(); e.preventDefault();
  }
});
$("archGo").addEventListener("click", archiveOld);
$("pdfBtn").addEventListener("click", makePdf);
$("archNo").addEventListener("click", () => { archConfirm = false; renderArchive(); });
$("project").addEventListener("change", (e) => { state.project = e.target.value; render(); });
$("viewBtn").addEventListener("click", () => { state.view = state.view === "week" ? "list" : "week"; state.weekOff = 0; saveView(); renderSort(); renderList(); });
$("group").addEventListener("click", () => { state.group = !state.group; saveView(); renderSort(); renderList(); });

let wasNarrow = null;
if (window.ResizeObserver) {
  const vizRO = new ResizeObserver(() => { const n = $("viz").clientWidth < 560; if (wasNarrow !== null && n !== wasNarrow && state.tasks) render(); wasNarrow = n; });
  vizRO.observe($("viz"));
}

// after midnight «Сегодня», «Просрочено» and the date in the header move on by themselves
let dayNow = todayRu();
function checkDay() {
  if (todayRu() === dayNow) return;
  dayNow = todayRu(); pickDay(""); // a day picked on the chart was counted from yesterday
  (state.tasks || []).forEach(classify); render();
}
setInterval(checkDay, 30000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkDay(); });

let lastAuto = Date.now();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.tasks && !state.writes && Date.now() - lastAuto > 60000) { lastAuto = Date.now(); load(true); loadNotes(true); }
});

// start-up waits for notes.js: the first load also reads the notes and opens the remembered tab
document.addEventListener("DOMContentLoaded", () => {
  { const c = readCache(); if (c) { state.tasks = withOutbox(c.tasks.map(classify)); state.cachedAt = new Date(c.at); state.offline = true; } }
  render();
  state.loading = true; if (!state.tasks) renderList();
  (window.claude && window.claude.use ? window.claude.use("mcp") : Promise.resolve(null))
    .then((m) => { state.loading = false; mcp = m; if (!mcp) { noMcp(); render(); } else { load(); loadNotes(); loadVersion(); pushLanguage().catch(() => {}); } setTab(tab); })
    .catch(() => { state.loading = false; noMcp(); render(); });
});

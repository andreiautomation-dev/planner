// «Планировщик задач»: notes — own sheet «Заметки», list mode with tick boxes, offline copy.
// Shares top-level names with the other page scripts (classic scripts, loaded in order: app.js, then notes.js).

// ---------- notes: own sheet «Заметки» (Заголовок, Текст, Изменено, ID), a tab next to «Задачи» ----------
const NOTES = "Заметки", NTAB = "'Заметки'", COPY = " (копия)", NHEAD = ["Заголовок", "Текст", "Изменено", "ID", "Закреплено"];
// a list line is «[ ] item» or «[x] item»; such lines stay readable in the sheet
const ITEM = /^\s*\[( |x|X|х|Х)\]\s?(.*)$/;
const isList = (text) => String(text || "").split("\n").some((l) => ITEM.test(l));
const countItems = (text) => { let n = 0, on = 0; for (const l of String(text || "").split("\n")) { const m = l.match(ITEM); if (m) { n++; if (m[1] !== " ") on++; } } return { n, on }; };
const notes = { list: null, loading: false, open: null, q: "", offline: false, ro: false };
// offline copy of the notes, like the one of the tasks: without a connection they can still be read
const NCACHE = "planner.notes.v1";
const saveNotesCache = () => { try { localStorage.setItem(NCACHE, JSON.stringify({ at: Date.now(), list: notes.list.filter((x) => x.sv).map((x) => ({ title: x.sv.title, text: x.sv.text, at: x.at, id: x.id, pin: x.sv.pin })) })); } catch (e) {} };
try { const c = JSON.parse(localStorage.getItem(NCACHE) || "null"); if (c && Array.isArray(c.list)) { notes.list = c.list.map(asSaved); notes.offline = true; } } catch (e) {}
// Text that is not in the sheet yet. It is kept in this browser from the moment of saving until the sheet confirms,
// so a lost connection or an app closed by the phone does not lose it. In the list such a note says «не записано».
// x.sv is what the sheet held when this note was last read (null: it was never written)
const NOUT = "planner.notes.outbox.v1";
let nout = [];
try { const o = JSON.parse(localStorage.getItem(NOUT) || "[]"); if (Array.isArray(o)) nout = o.filter((x) => x && x.id); } catch (e) {}
const saveNout = () => { try { localStorage.setItem(NOUT, JSON.stringify(nout)); } catch (e) {} };
const dropNout = (id) => { nout = nout.filter((x) => x.id !== id); saveNout(); };
const keepNout = (x) => { nout = nout.filter((o) => o.id !== x.id).concat({ id: x.id, title: x.title, text: x.text, pin: !!x.pin, at: x.at, sv: x.sv }); saveNout(); };
function asSaved(x) { x.sv = { title: x.title, text: x.text, pin: !!x.pin }; return x; }
const sameNote = (a, b) => a && b && a.title === b.title && a.text === b.text && !!a.pin === !!b.pin;
if (nout.length) { notes.list = mergeNotes(notes.list || []); notes.offline = true; }
const stampNow = () => { const d = new Date(); return isoToRu(ruToIso(d)) + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
let tab = "tasks";
try { if (localStorage.getItem("planner.tab") === "notes") tab = "notes"; } catch (e) {}
function setTab(t) {
  tab = t;
  try { localStorage.setItem("planner.tab", t); } catch (e) {}
  document.body.classList.toggle("notes-mode", t === "notes");
  $("tabTasks").setAttribute("aria-selected", String(t === "tasks"));
  $("tabNotes").setAttribute("aria-selected", String(t === "notes"));
  $("notesView").hidden = t !== "notes";
  const h1 = document.querySelector("header.appbar h1"); if (h1) h1.textContent = t === "notes" ? "Заметки" : "Задачи";
  if (t === "notes" && !notes.list && !notes.loading) loadNotes(); else renderNotes();
}
$("tabTasks").addEventListener("click", () => setTab("tasks"));
$("tabNotes").addEventListener("click", () => setTab("notes"));

async function readNotes() {
  const p = payloadOf(await call(SHEETS, "get_values", { spreadsheetId: FILE_ID, range: NTAB + "!A1:E" }));
  const rows = (p && p.values) || [];
  const head = (rows[0] || []).map(cellStr), ix = (c) => head.indexOf(c);
  const list = rows.slice(1).map((r, i) => ({ row: i + 2, title: cellStr(r[ix("Заголовок")]), text: String(r[ix("Текст")] == null ? "" : r[ix("Текст")]), at: cellStr(r[ix("Изменено")]), id: cellStr(r[ix("ID")]), pin: ix("Закреплено") >= 0 && !!cellStr(r[ix("Закреплено")]) }))
    .filter((n) => n.title || n.text).map(asSaved);
  return { rows, head, list };
}
// The list just read plus what is not written yet. Notes keep their objects, so an open editor stays tied to its note;
// a note being edited keeps the version it was opened with, otherwise a change from another device could not be noticed.
function mergeNotes(fresh) {
  const old = new Map((notes.list || []).map((x) => [x.id, x]));
  const out = new Map(nout.map((o) => [o.id, o]));
  const list = fresh.map((f) => {
    const x = old.get(f.id), o = out.get(f.id);
    out.delete(f.id);
    if (o && sameNote(o, f)) dropNout(f.id); // it did reach the sheet
    else if (o) return Object.assign(x || { id: f.id }, { title: o.title, text: o.text, pin: o.pin, at: o.at, sv: o.sv || f.sv, unsaved: true });
    if (!x) return f;
    if (x === notes.open && !$("noteEd").hidden) {
      if (editorDirty()) return x;
      Object.assign(x, f, { unsaved: false }); fillEditor(x);
      return x;
    }
    return Object.assign(x, f, { unsaved: false });
  });
  out.forEach((o) => { list.push(Object.assign(old.get(o.id) || { id: o.id }, o, { unsaved: true })); });
  return list;
}
// a note without its own ID (or with one that another row has too) cannot be told apart safely: it is only shown
function needIds(list) {
  const seen = new Set(); let bad = false;
  for (const f of list) { f.noid = !f.id || seen.has(f.id); if (f.noid) bad = true; else seen.add(f.id); }
  return bad;
}
async function loadNotes(quiet) {
  if (!mcp) { renderNotes(); return; }
  if (notes.loading) return;
  if (state.writes) { notes.wanted = true; return; } // runs when the writes end
  const seq = state.wseq;
  notes.loading = true; if (!quiet) renderNotes();
  try {
    let list = (await readNotes()).list;
    // a note typed or copied straight in the sheet has no ID or repeats one: the script gives it its own, then the list is read again
    if (needIds(list) && !notes.idsAsked) {
      notes.idsAsked = true;
      try { await script("fill_ids", { sheet: NOTES }); list = (await readNotes()).list; needIds(list); } catch (e) { /* old script or no connection */ }
    }
    if (state.wseq !== seq) { notes.wanted = true; return; } // something was written meanwhile
    notes.idsAsked = false;
    list = list.map((f) => (f.noid ? Object.assign(f, { id: "row" + f.row }) : f));
    notes.list = mergeNotes(list); notes.offline = false;
  }
  catch (err) { notes.offline = !!notes.list; notice("warn", notes.list ? "Не удалось обновить заметки: показана сохранённая копия." : "Не удалось загрузить заметки. Попробуйте ещё раз.", { label: "Повторить", run: () => loadNotes() }); }
  finally {
    notes.loading = false; renderNotes();
    if (notes.wanted && !state.writes) { notes.wanted = false; loadNotes(true); }
  }
}
function renderNotes() {
  if (notes.list && !notes.offline && !notes.loading) saveNotesCache();
  const n = notes.list ? notes.list.length : 0;
  $("notesN").textContent = notes.list ? String(n) : "";
  if (tab !== "notes") return;
  const box = $("notesList"); box.textContent = "";
  if (!notes.list) { const e = document.createElement("div"); e.className = "empty"; e.textContent = notes.loading ? "Загружаю заметки…" : "Заметки недоступны без связи с таблицей."; box.append(e); return; }
  const q = norm(notes.q.trim());
  const shown = notes.list.filter((x) => !q || norm(x.title + " " + x.text).includes(q))
    .sort((a, b) => (b.pin - a.pin) || (b.id || "").localeCompare(a.id || "")); // pinned, then newest first
  if (((notes.offline && !notes.loading) || state.offline || !mcp)) { const o = document.createElement("p"); o.className = "notes-off"; o.textContent = "Нет связи с таблицей: показана сохранённая копия, заметки можно только читать."; box.append(o); }
  if (!shown.length) { const e = document.createElement("div"); e.className = "empty"; e.textContent = q ? "Ничего не найдено." : "Заметок пока нет. Нажмите «+», чтобы написать первую."; box.append(e); return; }
  for (const x of shown) {
    const c = document.createElement("button"); c.type = "button"; c.className = "note-card" + (x.saving ? " saving" : "") + (x.unsaved ? " unsaved" : "") + (x.pin ? " pinned" : "");
    const list = isList(x.text), lines = x.text.split("\n");
    const plain = (l) => { const m = l.match(ITEM); return m ? m[2] : l; };
    const hd = document.createElement("span"); hd.className = "nc-head";
    if (x.pin) { const pi = document.createElement("span"); pi.className = "nc-pin"; pi.innerHTML = ICON("pin"); pi.title = "Закреплена"; hd.append(pi); }
    const h = document.createElement("span"); h.className = "nc-title"; h.textContent = x.title || plain(lines[0] || "") || "Без заголовка";
    hd.append(h);
    if (list) { const k = countItems(x.text), cn = document.createElement("span"); cn.className = "nc-cnt"; cn.setAttribute("data-noi18n", ""); cn.textContent = k.on + " / " + k.n; cn.title = "Отмечено " + k.on + " из " + k.n; hd.append(cn); }
    const b = document.createElement("span"); b.className = "nc-text";
    // a list shows what is still left to do, a text shows its first lines
    b.textContent = list ? lines.filter((l) => { const m = l.match(ITEM); return m && m[1] === " " && m[2].trim(); }).map((l) => l.match(ITEM)[2].trim()).join(", ")
      : (x.title ? x.text : lines.slice(1).join("\n"));
    const d = document.createElement("span"); d.className = "nc-date"; d.setAttribute("data-noi18n", ""); d.textContent = x.saving ? "сохраняю…" : x.at;
    c.append(hd); if (b.textContent.trim()) c.append(b); c.append(d);
    c.addEventListener("click", () => openNote(x));
    box.append(c);
    if (x.unsaved && !x.saving) {
      const u = document.createElement("div"); u.className = "unsv note-unsv";
      const m = document.createElement("span"); m.textContent = "не записано"; u.append(m);
      const btn = (txt, fn) => { const b2 = document.createElement("button"); b2.type = "button"; b2.className = "dbtn"; b2.textContent = txt; b2.addEventListener("click", fn); u.append(b2); };
      btn("Повторить", async () => {
        if (!mcp) return;
        // the connection may be back: read the sheet first, then write
        const idle = () => new Promise((ok) => { const w = () => (notes.loading || state.loading ? setTimeout(w, 100) : ok()); w(); });
        await idle(); // a reading already on its way decides first
        if (state.offline || notes.offline) { await Promise.all([state.offline ? load(true) : null, loadNotes(true)]); await idle(); }
        if (state.offline || notes.offline) { toast("Нет связи с таблицей. Нажмите «Повторить», когда связь появится."); return; }
        const y = notes.list.find((n) => n.id === x.id) || x;
        if (y.unsaved && !y.saving) pushNote(y);
      });
      btn("Удалить", () => deleteNote(x));
      box.append(u);
    }
  }
}
$("noteQ").addEventListener("input", (e) => { notes.q = e.target.value; renderNotes(); });
$("noteAdd").addEventListener("click", () => openNote(null));

function openNote(x) {
  const ro = !mcp || state.offline || notes.offline || !!(x && x.noid);
  if (ro && !x) { notice("warn", "Нет связи с таблицей: заметки сейчас нельзя изменить."); return; }
  if (x && x.saving) return;
  notes.open = x; notes.ro = ro;
  $("noteEd").classList.toggle("ro", ro);
  $("neTitle").readOnly = ro; $("neText").readOnly = ro;
  for (const id of ["neMode", "neClear", "nePin", "neSave"]) $(id).disabled = ro;
  $("neTitle").value = x ? x.title : ""; $("neText").value = x ? x.text : ""; $("neItem").value = "";
  $("neDate").textContent = x && x.at ? x.at : "";
  $("neDel").hidden = !x || ro; $("neErr").hidden = !ro;
  if (ro) $("neErr").textContent = x && x.noid && !notes.offline && mcp && !state.offline
    ? "У этой заметки в таблице нет своего номера (ID): её можно только читать. Обновите скрипт таблицы."
    : "Нет связи с таблицей: заметку можно только читать.";
  setPin(!!(x && x.pin));
  setListMode(!!(x && isList(x.text)));
  if ($("noteEd").hidden) pushLayer("note", () => commitNote(true));
  $("noteEd").hidden = false; document.body.classList.add("modal");
  if (!x) setTimeout(() => { try { $("neTitle").focus({ preventScroll: true }); } catch (e) {} }, 60);
  else if (!ro) loadNotes(true); // it may have been changed on another device: an untouched editor shows the new text
}
function fillEditor(x) {
  $("neTitle").value = x.title; $("neText").value = x.text; $("neDate").textContent = x.at || "";
  setPin(!!x.pin); setListMode(listMode ? isList(x.text) || !x.text : isList(x.text));
}
const editorNow = () => ({ title: capFirst($("neTitle").value.trim()), text: $("neText").value.replace(/\s+$/, ""), pin: edPin });
const editorDirty = () => {
  const x = notes.open;
  return !x || $("neItem").value.trim() !== "" || !!document.querySelector(".ni.editing") || micRec !== null
    || $("neTitle").value !== x.title || $("neText").value.replace(/\s+$/, "") !== x.text.replace(/\s+$/, "") || edPin !== !!x.pin;
};
function closeNote() { stopMic(); dropLayer("note"); $("noteEd").hidden = true; document.body.classList.remove("modal"); notes.open = null; }
// «Назад» keeps what was changed, the same as «Сохранить»: ticks in a shopping list must not be lost
$("neBack").addEventListener("click", () => commitNote(true));
$("noteEd").addEventListener("keydown", (e) => { if (e.key === "Escape") commitNote(true); });

// ---------- list mode: «[ ] item» lines as rows with a tick box ----------
let listMode = false, edPin = false;
let itemEdit = null; // the item open for editing in place: finish(true) keeps what was typed
const flushItem = () => { if (itemEdit) itemEdit(true); };
function setPin(on) { edPin = on; $("nePin").setAttribute("aria-pressed", String(on)); $("nePin").title = on ? "Открепить" : "Закрепить наверху"; $("nePin").setAttribute("aria-label", $("nePin").title); }
$("nePin").addEventListener("click", () => setPin(!edPin));
function setListMode(on) {
  listMode = on;
  $("noteEd").classList.toggle("list-mode", on);
  $("neList").hidden = !on; $("neAddRow").hidden = !on || notes.ro;
  $("neMode").textContent = on ? "Как текст" : "Сделать списком";
  renderItems();
}
const edLines = () => $("neText").value.split("\n");
function setLines(lines) { $("neText").value = lines.join("\n").replace(/\s+$/, ""); renderItems(); }
$("neMode").addEventListener("click", () => {
  if (!listMode) {
    // every non-empty line becomes an item; lines that are already items stay as they are
    setLines(edLines().filter((l) => l.trim()).map((l) => (ITEM.test(l) ? l : "[ ] " + capFirst(l.trim()))));
    setListMode(true);
    try { $("neItem").focus({ preventScroll: true }); } catch (e) {}
  } else setListMode(false);
});
function renderItems() {
  const k = countItems($("neText").value);
  $("neCount").textContent = listMode && k.n ? "Отмечено " + k.on + " из " + k.n : "";
  $("neClear").hidden = !listMode || !k.on;
  if (!listMode) return;
  const box = $("neList"); box.textContent = "";
  const lines = edLines();
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    const m = l.match(ITEM), r = document.createElement("div");
    if (!m) { r.className = "ni plain"; r.setAttribute("role", "listitem"); const t = document.createElement("span"); t.className = "ni-t"; t.textContent = l; r.append(t); box.append(r); return; }
    const on = m[1] !== " ";
    r.className = "ni" + (on ? " on" : ""); r.setAttribute("role", "checkbox"); r.setAttribute("aria-checked", String(on)); r.tabIndex = 0;
    const bx = document.createElement("span"); bx.className = "ni-box"; bx.setAttribute("aria-hidden", "true");
    const t = document.createElement("span"); t.className = "ni-t"; t.textContent = m[2];
    r.append(bx, t);
    const toggle = () => { const ls = edLines(); ls[i] = (on ? "[ ] " : "[x] ") + m[2]; setLines(ls); };
    // a long press (a right click on the computer, F2 on the keyboard) opens the item for editing in place
    const edit = () => {
      if (r.classList.contains("editing")) return;
      if (navigator.vibrate) try { navigator.vibrate(20); } catch (e) {}
      r.classList.add("editing");
      const inp = document.createElement("input"); inp.type = "text"; inp.className = "ni-in"; inp.value = m[2]; inp.maxLength = 300;
      inp.setAttribute("aria-label", "Изменить пункт"); inp.autocapitalize = "sentences"; inp.enterKeyHint = "done";
      t.replaceWith(inp);
      let done = false;
      const finish = (save) => {
        if (done) return; done = true; if (itemEdit === finish) itemEdit = null;
        const v = capFirst(inp.value.trim()), ls = edLines();
        if (save && v !== m[2]) { if (v) ls[i] = (on ? "[x] " : "[ ] ") + v; else ls.splice(i, 1); }
        setLines(ls);
      };
      inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
      inp.addEventListener("blur", () => finish(true));
      itemEdit = finish;
      inp.addEventListener("click", (e) => e.stopPropagation());
      inp.addEventListener("pointerdown", (e) => e.stopPropagation());
      setTimeout(() => { try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {} }, 0);
    };
    if (notes.ro) r.setAttribute("aria-disabled", "true");
    else {
      let timer = 0, long = false;
      const clear = () => { clearTimeout(timer); r.classList.remove("press"); };
      r.addEventListener("pointerdown", (e) => { if (e.button || r.classList.contains("editing")) return; long = false; r.classList.add("press"); timer = setTimeout(() => { long = true; r.classList.remove("press"); edit(); }, 500); });
      r.addEventListener("pointerup", clear); r.addEventListener("pointerleave", clear); r.addEventListener("pointercancel", clear);
      r.addEventListener("contextmenu", (e) => { e.preventDefault(); clear(); if (!long) { long = true; edit(); } });
      r.addEventListener("click", () => { if (r.classList.contains("editing")) return; if (long) { long = false; return; } toggle(); });
    }
    r.addEventListener("keydown", (e) => { if (r.classList.contains("editing") || notes.ro) return; if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); } else if (e.key === "F2") { e.preventDefault(); edit(); } });
    box.append(r);
  });
  if (!box.childNodes.length) { const e = document.createElement("div"); e.className = "ni-empty"; e.textContent = "Список пуст. Напишите пункт ниже или скажите его в микрофон."; box.append(e); }
}
// «хлеб, молоко, яйца» becomes three items
function addItems() {
  stopMic(); // the dictated text is final once «+» is pressed
  const v = $("neItem").value.trim(); if (!v) return;
  // a comma between two digits belongs to the number: «Кабель 3x2,5 мм» stays one item
  const items = v.replace(/(\d),(?=\d)/g, "$1\u0001").split(/\s*[,;]\s*/).map((s1) => capFirst(s1.replace(/\u0001/g, ",").trim())).filter(Boolean);
  setLines(edLines().filter((l, i, a) => l.trim() || i < a.length - 1).concat(items.map((s1) => "[ ] " + s1)));
  $("neItem").value = "";
  const box = $("neList"); box.scrollTop = box.scrollHeight;
  try { $("neItem").focus({ preventScroll: true }); } catch (e) {}
}
$("neItemAdd").addEventListener("click", addItems);
$("neItem").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addItems(); } });
$("neClear").addEventListener("click", () => {
  const before = $("neText").value;
  setLines(edLines().filter((l) => { const m = l.match(ITEM); return !(m && m[1] !== " "); }));
  toast("Отмеченные убраны", () => { $("neText").value = before; renderItems(); });
});

// save what is in the editor; with close it also leaves the editor
function commitNote(close) {
  if (notes.ro) { if (close) closeNote(); return; } // read-only copy: nothing to save
  flushItem(); // system «Back», «Заметки» or the app going to the background: the item being edited is kept too
  const { title, text, pin } = editorNow();
  const x = notes.open;
  if (!title && !text.trim()) {
    if (!close) return; // the app goes to the background with an empty editor
    if (!x && close) { closeNote(); return; } // an empty new note: nothing to keep
    $("neErr").textContent = "Заметка пустая: напишите заголовок или текст."; $("neErr").hidden = false;
    pushLayer("note", () => commitNote(true)); // «Back» already took the editor's history entry: the next «Back» comes here again
    return;
  }
  if (close) closeNote();
  if (x) { if (!editorSame(x, { title, text, pin })) { Object.assign(x, { title, text, pin, at: stampNow() }); pushNote(x); } return; }
  const nx = { id: "n" + Date.now(), at: stampNow(), title, text, pin, sv: null };
  notes.list = (notes.list || []).concat(nx);
  if (!close) { notes.open = nx; $("neDel").hidden = false; }
  pushNote(nx);
}
const editorSame = (x, v) => x.title === v.title && x.text.replace(/\s+$/, "") === v.text && !!x.pin === v.pin;
$("noteEd").addEventListener("submit", (e) => { e.preventDefault(); commitNote(true); });
// the phone may close the app in the background: keep the ticks made so far
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && !$("noteEd").hidden) commitNote(false); });

// Write a note to the sheet: a new one as a new row, a known one only in the fields that changed.
// If the same field was changed on another device, both versions stay: theirs in the note, ours in a copy.
const nFields = (v) => ({ "Заголовок": v.title, "Текст": v.text, "Закреплено": v.pin ? "да" : "" });
function applyNote(x, cur) {
  Object.assign(x, { title: cellStr(cur["Заголовок"]), text: cur["Текст"] || "", at: cur["Изменено"] || "", pin: !!cur["Закреплено"] });
}
async function pushNote(x) {
  keepNout(x);
  if (!notes.list.includes(x)) notes.list = notes.list.filter((n) => n.id !== x.id).concat(x); // the list was re-read meanwhile
  if (x.saving) { x.again = true; return; } // changed while the previous version is on its way: goes right after it
  dropAsk("n:" + x.id);
  x.saving = true; x.unsaved = false; beginWrite(); renderNotes();
  const sent = { title: x.title, text: x.text, pin: !!x.pin, at: x.at };
  const addNew = () => script("add_row", { sheet: NOTES, create: NHEAD, set: Object.assign(nFields(sent), { "Изменено": sent.at, "ID": x.id }) });
  try {
    let r;
    if (x.sv) {
      const now = nFields(sent), old = nFields(x.sv), set = {}, was = {};
      for (const k of Object.keys(now)) if (now[k] !== old[k]) { set[k] = now[k]; was[k] = old[k]; }
      set["Изменено"] = sent.at;
      try { r = await script("save_row", { sheet: NOTES, match: { "ID": x.id }, row: x.row || 0, set, was }); }
      catch (e) { if (!e || e.code !== "row_moved") throw e; r = await addNew(); } // deleted elsewhere: the text is kept
    } else {
      r = await addNew();
      // an earlier version of this note had reached the sheet, only its answer was lost
      const got = r.existed && { title: cellStr(r.cur["Заголовок"]), text: r.cur["Текст"] || "", pin: !!r.cur["Закреплено"] };
      if (got && !sameNote(got, sent)) r = await script("save_row", { sheet: NOTES, match: { "ID": x.id }, set: Object.assign(nFields(sent), { "Изменено": sent.at }) });
    }
    x.row = r.row; x.sv = sent;
    if (!x.again) {
      const editing = notes.open === x && !$("noteEd").hidden;
      const untouched = !editing || !editorDirty();
      if (r.cur && untouched) { applyNote(x, r.cur); asSaved(x); if (editing) fillEditor(x); }
      dropNout(x.id);
    } else keepNout(x);
    toast("Заметка сохранена");
  } catch (err) {
    if (err && err.code === "conflict") keepBoth(x, err.cur);
    else {
      x.unsaved = true;
      if (err && err.code === "network") toast("Нет связи: заметка осталась в списке с пометкой «не записано»");
      else actionError(err || {}, { key: "n:" + x.id, name: x.title });
    }
  } finally {
    const again = x.again && !x.unsaved; x.again = false; x.saving = false;
    endWrite(); renderNotes();
    if (again) pushNote(x);
  }
}
function keepBoth(x, cur) {
  const copy = { id: "n" + Date.now(), title: (x.title || x.text.split("\n")[0].replace(ITEM, "$2").slice(0, 60)) + COPY, text: x.text, pin: false, at: stampNow(), sv: null };
  dropNout(x.id); x.again = false;
  applyNote(x, cur); asSaved(x);
  notes.list = notes.list.concat(copy);
  if (notes.open === x && !$("noteEd").hidden) { notes.open = copy; $("neTitle").value = copy.title; setPin(false); } // the editor holds our version
  ask("n:" + x.id, "warn", "Заметку «" + (x.title || "Без заголовка") + "» изменили на другом устройстве. Сохранены обе версии, ваша: «" + copy.title + "».", [{ label: "Закрыть" }]);
  pushNote(copy);
}
$("neDel").addEventListener("click", () => { const x = notes.open; closeNote(); if (x) deleteNote(x); });
async function deleteNote(x) {
  if (x.saving || x.noid) return; // without its own ID the script could delete another row
  dropAsk("n:" + x.id);
  const back = { title: x.title, text: x.text, pin: !!x.pin, at: x.at };
  const undo = () => { const y = Object.assign({ id: x.id, sv: null }, back); notes.list = notes.list.filter((n) => n.id !== x.id).concat(y); pushNote(y); };
  if (!x.sv) { // never written: nothing to delete in the sheet
    dropNout(x.id); notes.list = notes.list.filter((n) => n !== x); renderNotes(); toast("Заметка удалена", undo); return;
  }
  x.saving = true; beginWrite(); renderNotes();
  try {
    await script("delete_row", { sheet: NOTES, match: { "ID": x.id }, row: x.row || 0 });
    dropNout(x.id);
    notes.list = notes.list.filter((n) => n !== x);
    toast("Заметка удалена", undo);
  } catch (err) {
    actionError(err || {}, { key: "n:" + x.id, name: x.title, retry: () => deleteNote(x) });
  } finally { x.saving = false; endWrite(); renderNotes(); }
}
setupMic("neTitle"); setupMic("neText"); setupMic("neItem");

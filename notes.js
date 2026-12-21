// «Планировщик задач»: notes — own sheet «Заметки», list mode with tick boxes, offline copy.
// Shares top-level names with the other page scripts (classic scripts, loaded in order: app.js, then notes.js).

// ---------- notes: own sheet «Заметки» (Заголовок, Текст, Изменено, ID), a tab next to «Задачи» ----------
const NOTES = "Заметки", NTAB = "'Заметки'", NHEAD = ["Заголовок", "Текст", "Изменено", "ID", "Закреплено"];
// a list line is «[ ] item» or «[x] item»; such lines stay readable in the sheet
const ITEM = /^\s*\[( |x|X|х|Х)\]\s?(.*)$/;
const isList = (text) => String(text || "").split("\n").some((l) => ITEM.test(l));
const countItems = (text) => { let n = 0, on = 0; for (const l of String(text || "").split("\n")) { const m = l.match(ITEM); if (m) { n++; if (m[1] !== " ") on++; } } return { n, on }; };
const notes = { list: null, loading: false, open: null, q: "", offline: false, ro: false };
// offline copy of the notes, like the one of the tasks: without a connection they can still be read
const NCACHE = "planner.notes.v1";
const saveNotesCache = () => { try { localStorage.setItem(NCACHE, JSON.stringify({ at: Date.now(), list: notes.list.map((x) => ({ title: x.title, text: x.text, at: x.at, id: x.id, pin: !!x.pin })) })); } catch (e) {} };
try { const c = JSON.parse(localStorage.getItem(NCACHE) || "null"); if (c && Array.isArray(c.list)) { notes.list = c.list; notes.offline = true; } } catch (e) {}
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
    .filter((n) => n.title || n.text);
  return { rows, head, list };
}
async function loadNotes() {
  if (!mcp) { renderNotes(); return; }
  notes.loading = true; renderNotes();
  try { notes.list = (await readNotes()).list; notes.offline = false; }
  catch (err) { notes.offline = !!notes.list; notice("warn", notes.list ? "Не удалось обновить заметки: показана сохранённая копия." : "Не удалось загрузить заметки. Попробуйте ещё раз.", { label: "Повторить", run: loadNotes }); }
  finally { notes.loading = false; renderNotes(); }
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
    const c = document.createElement("button"); c.type = "button"; c.className = "note-card" + (x.saving ? " saving" : "") + (x.pin ? " pinned" : "");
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
  }
}
$("noteQ").addEventListener("input", (e) => { notes.q = e.target.value; renderNotes(); });
$("noteAdd").addEventListener("click", () => openNote(null));

function openNote(x) {
  const ro = !mcp || state.offline || notes.offline;
  if (ro && !x) { notice("warn", "Нет связи с таблицей: заметки сейчас нельзя изменить."); return; }
  if (x && x.saving) return;
  notes.open = x; notes.ro = ro;
  $("noteEd").classList.toggle("ro", ro);
  $("neTitle").readOnly = ro; $("neText").readOnly = ro;
  for (const id of ["neMode", "neClear", "nePin", "neSave"]) $(id).disabled = ro;
  $("neTitle").value = x ? x.title : ""; $("neText").value = x ? x.text : ""; $("neItem").value = "";
  $("neDate").textContent = x && x.at ? x.at : "";
  $("neDel").hidden = !x || ro; $("neErr").hidden = !ro;
  if (ro) $("neErr").textContent = "Нет связи с таблицей: заметку можно только читать.";
  setPin(!!(x && x.pin));
  setListMode(!!(x && isList(x.text)));
  if ($("noteEd").hidden) pushLayer("note", () => commitNote(true));
  $("noteEd").hidden = false; document.body.classList.add("modal");
  if (!x) setTimeout(() => { try { $("neTitle").focus({ preventScroll: true }); } catch (e) {} }, 60);
}
function closeNote() { stopMic(); dropLayer("note"); $("noteEd").hidden = true; document.body.classList.remove("modal"); notes.open = null; }
// «Назад» keeps what was changed, the same as «Сохранить»: ticks in a shopping list must not be lost
$("neBack").addEventListener("click", () => commitNote(true));
$("noteEd").addEventListener("keydown", (e) => { if (e.key === "Escape") commitNote(true); });

// the sheet is made on the first note: header row, then rows below it
async function ensureNotesSheet() {
  const r = await readNotes();
  if (r.rows.length && r.head.includes("ID")) {
    if (!r.head.includes("Закреплено")) { await call(SHEETS, "update_values", { spreadsheetId: FILE_ID, range: NTAB + "!E1", values: [["Закреплено"]] }); r.head[4] = "Закреплено"; }
    return r;
  }
  await call(SHEETS, "update_spreadsheet", { spreadsheetId: FILE_ID, requests: [{ addSheet: { properties: { title: NOTES } } }] });
  await call(SHEETS, "update_values", { spreadsheetId: FILE_ID, range: NTAB + "!A1", values: [NHEAD] });
  return { rows: [NHEAD], head: NHEAD.slice(), list: [] };
}
async function locateNote(id) {
  const r = await ensureNotesSheet();
  const k = r.rows.findIndex((row, i) => i > 0 && cellStr(row[r.head.indexOf("ID")]) === id);
  if (k < 0) throw { code: "row_moved" };
  return { row: k + 1, r };
}
const noteLine = (x) => [x.title, x.text, x.at, x.id, x.pin ? "да" : ""];

// ---------- list mode: «[ ] item» lines as rows with a tick box ----------
let listMode = false, edPin = false;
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
        if (done) return; done = true;
        const v = capFirst(inp.value.trim()), ls = edLines();
        if (save && v !== m[2]) { if (v) ls[i] = (on ? "[x] " : "[ ] ") + v; else ls.splice(i, 1); }
        setLines(ls);
      };
      inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
      inp.addEventListener("blur", () => finish(true));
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
  const items = v.split(/\s*[,;]\s*/).map((s1) => capFirst(s1.trim())).filter(Boolean);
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
  const title = capFirst($("neTitle").value.trim()), text = $("neText").value.replace(/\s+$/, ""), pin = edPin;
  const x = notes.open;
  if (!title && !text.trim()) {
    if (!x && close) { closeNote(); return; } // an empty new note: nothing to keep
    $("neErr").textContent = "Заметка пустая: напишите заголовок или текст."; $("neErr").hidden = false; return;
  }
  if (close) closeNote();
  if (x) { if (x.title === title && x.text === text && !!x.pin === pin) return; saveNote(x, { title, text, pin }); }
  else {
    const nx = Object.assign({ id: "n" + Date.now(), at: stampNow(), saving: true }, { title, text, pin });
    if (!close) { notes.open = nx; $("neDel").hidden = false; }
    nx.__p = addNote({ title, text, pin }, nx);
  }
}
$("noteEd").addEventListener("submit", (e) => { e.preventDefault(); commitNote(true); });
// the phone may close the app in the background: keep the ticks made so far
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && notes.open && !$("noteEd").hidden) commitNote(false); });
async function addNote(fields, x) {
  x = x || Object.assign({ id: "n" + Date.now(), at: stampNow(), saving: true }, fields);
  notes.list = (notes.list || []).concat(x); state.writes++; renderNotes();
  try {
    await ensureNotesSheet();
    await call(SHEETS, "append_values", { spreadsheetId: FILE_ID, range: NTAB + "!A1", values: [noteLine(x)] });
    x.saving = false; toast("Заметка сохранена");
  } catch (err) {
    notes.list = notes.list.filter((n) => n !== x);
    actionError(err || {}, false, () => addNote(fields));
  } finally { state.writes--; renderNotes(); }
}
async function saveNote(x, fields) {
  if (x.__p) { try { await x.__p; } catch (e) {} delete x.__p; } // the note is still being added
  const orig = { title: x.title, text: x.text, at: x.at, pin: x.pin };
  Object.assign(x, fields, { at: stampNow(), saving: true }); state.writes++; renderNotes();
  try {
    const { row } = await locateNote(x.id);
    await call(SHEETS, "update_values", { spreadsheetId: FILE_ID, range: NTAB + "!A" + row + ":E" + row, values: [noteLine(x)] });
    x.saving = false; toast("Заметка сохранена");
  } catch (err) {
    Object.assign(x, orig); x.saving = false;
    actionError(err || {}, false, () => saveNote(x, fields));
  } finally { state.writes--; renderNotes(); }
}
let notesGid = null;
$("neDel").addEventListener("click", () => { const x = notes.open; closeNote(); if (x) deleteNote(x); });
async function deleteNote(x) {
  x.saving = true; state.writes++; renderNotes();
  try {
    const { row } = await locateNote(x.id);
    if (notesGid === null) {
      const p = payloadOf(await call(SHEETS, "get_spreadsheet", { spreadsheetId: FILE_ID, fields: ["sheets.properties.sheetId", "sheets.properties.title"] }));
      const s0 = ((p && (p.sheets || (p.content && p.content.sheets))) || []).find((s1) => s1.properties && s1.properties.title === NOTES);
      notesGid = s0 ? s0.properties.sheetId : null;
    }
    if (notesGid === null) throw { code: "parse_error" };
    await call(SHEETS, "update_spreadsheet", { spreadsheetId: FILE_ID, requests: [{ deleteDimension: { range: { sheetId: notesGid, dimension: "ROWS", startIndex: row - 1, endIndex: row } } }] });
    notes.list = notes.list.filter((n) => n !== x);
    toast("Заметка удалена", async () => {
      x.saving = false; notes.list = notes.list.concat(x); renderNotes();
      try { await call(SHEETS, "append_values", { spreadsheetId: FILE_ID, range: NTAB + "!A1", values: [noteLine(x)] }); toast("Заметка возвращена"); }
      catch (e) { notes.list = notes.list.filter((n) => n !== x); actionError(e || {}); renderNotes(); }
    });
  } catch (err) {
    actionError(err || {}, false, () => deleteNote(x));
  } finally { x.saving = false; state.writes--; renderNotes(); }
}
setupMic("neTitle"); setupMic("neText"); setupMic("neItem");

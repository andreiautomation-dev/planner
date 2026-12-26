/**
 * Планировщик задач — серверная часть для приложения на телефоне.
 * Вставляется в Google Таблицу «Планировщик задач»: Расширения → Apps Script.
 *
 * Отвечает на запросы приложения теми же операциями, что использует страница в claude.ai:
 * get_values, update_values, append_values, get_spreadsheet, update_spreadsheet.
 * Действия со строками — один запрос на действие, строку скрипт находит сам по ID:
 * save_row (изменить), add_row (добавить), delete_row (удалить), archive (перенести в «Архив»), fill_ids (раздать ID).
 * Работает только с этой таблицей и только при верном ключе.
 * Напоминания: push_key, push_on, push_off — утреннее уведомление о задачах на сегодня (около 8:00).
 *
 * Ключ: функция setup → «Выполнить», ключ в журнале. Адрес: Управление развертываниями → URL веб-приложения.
 */

/** Номер версии скрипта: приложение показывает его в меню «⋮» («скрипт 6»). Увеличивать при каждой правке. */
var SCRIPT_VERSION = 6;

function setup() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('TOKEN');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    props.setProperty('TOKEN', key);
  }
  Logger.log('Ключ для приложения: ' + key);
  return key;
}

/**
 * Ключ для приложения. Адрес берите в «Начать развертывание → Управление развертываниями» (ссылка …/exec).
 * Код подключения = адрес, пробел, ключ.
 */
function connectionCode() {
  return setup();
}

/** New key: the old one stops working on every phone at once. */
function resetKey() {
  PropertiesService.getScriptProperties().deleteProperty('TOKEN');
  return setup();
}

function doGet() {
  return out_({ ok: true, app: 'planner', hint: 'Это адрес для приложения «Планировщик задач».' });
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ error: { code: 'bad_request' } }); }
  // the phone asks for the reminder text with its own reminder secret, not with the key
  if (req.tool === 'push_text') return out_({ payload: pushText_(req.input || {}) });
  var key = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!key || req.token !== key) return out_({ error: { code: 'forbidden' } });
  // reads run side by side; only writes wait for each other, so two phones never write over each other
  var lock = READS_[req.tool] ? null : LockService.getScriptLock();
  try {
    if (lock) lock.waitLock(20000);
    return out_({ payload: handle_(req.tool, req.input || {}) });
  } catch (err) {
    return out_({ error: { code: 'tool_error', message: String(err && err.message || err) } });
  } finally {
    try { if (lock) lock.releaseLock(); } catch (e2) {}
  }
}
var READS_ = { ping: 1, get_values: 1, get_spreadsheet: 1, push_key: 1 };

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(tool, input) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  switch (tool) {
    case 'ping':
      return { title: ss.getName(), push: 1, version: SCRIPT_VERSION };

    case 'push_key':
      return { key: vapid_().pub };

    case 'push_on': {
      if (!/^https:\/\/[\w.-]+\//.test(String(input.endpoint || '')) || !/^[0-9a-f]{32,}$/.test(String(input.secret || ''))) throw new Error('Нет адреса уведомлений');
      var subs = subs_().filter(function (x) { return x.e !== input.endpoint; });
      subs.push({ e: String(input.endpoint), s: String(input.secret), t: input.test ? 1 : 0, l: input.lang === 'en' ? 'en' : 'ru', at: new Date().toISOString() });
      saveSubs_(subs.slice(-10));
      pushTrigger_(true);
      var sent = input.test ? sendPush_(input.endpoint) : 0;
      return { on: true, phones: subs.length, sent: sent, hour: PUSH_HOUR };
    }

    case 'push_off': {
      var left = subs_().filter(function (x) { return x.e !== input.endpoint; });
      saveSubs_(left);
      if (!left.length) pushTrigger_(false);
      return { on: false, phones: left.length };
    }

    case 'get_values': {
      var r = range_(ss, input.range);
      if (!r) return { range: input.range, values: [] };
      return { range: input.range, values: trim_(r.getDisplayValues()) };
    }

    case 'update_values': {
      var start = range_(ss, input.range);
      if (!start) throw new Error('Нет листа для ' + input.range);
      var vals = input.values || [];
      if (!vals.length) return {};
      var width = Math.max.apply(null, vals.map(function (row) { return row.length; }));
      var grid = vals.map(function (row) { var a = row.slice(); while (a.length < width) a.push(''); return a.map(cell_); });
      start.getSheet().getRange(start.getRow(), start.getColumn(), grid.length, width).setValues(grid);
      return { updatedRows: grid.length };
    }

    case 'append_values': {
      var sh = sheet_(ss, input.range);
      if (!sh) throw new Error('Нет листа для ' + input.range);
      (input.values || []).forEach(function (row) { sh.appendRow(row.map(cell_)); });
      return { appended: (input.values || []).length };
    }

    case 'save_row':
      return saveRow_(ss, input);

    case 'add_row':
      return addRow_(ss, input);

    case 'delete_row':
      return deleteRow_(ss, input);

    case 'archive':
      return archive_(ss, input);

    case 'fill_ids':
      return fillIds_(ss, input);

    case 'get_spreadsheet':
      return { sheets: ss.getSheets().map(function (s) { return { properties: { sheetId: s.getSheetId(), title: s.getName() } }; }) };

    case 'update_spreadsheet': {
      var replies = [];
      (input.requests || []).forEach(function (q) {
        if (q.addSheet) {
          var t = q.addSheet.properties && q.addSheet.properties.title;
          var ns = ss.getSheetByName(t) || ss.insertSheet(t);
          replies.push({ addSheet: { properties: { sheetId: ns.getSheetId(), title: ns.getName() } } });
        } else if (q.deleteDimension) {
          var dr = q.deleteDimension.range;
          var target = ss.getSheets().filter(function (s) { return s.getSheetId() === dr.sheetId; })[0];
          if (!target) throw new Error('Нет листа с id ' + dr.sheetId);
          if (dr.dimension !== 'ROWS') throw new Error('Поддерживается удаление только строк');
          target.deleteRows(dr.startIndex + 1, dr.endIndex - dr.startIndex);
          replies.push({});
        } else {
          throw new Error('Операция не поддерживается');
        }
      });
      return { replies: replies };
    }
  }
  throw new Error('Неизвестная операция: ' + tool);
}

var ID_ = 'ID', DONE_AT_ = ['Выполнено', 'Закрыто'];

function str_(v) { return String(v === null || v === undefined ? '' : v).trim(); }

/** The sheet as the user sees it: { sh, grid (display values), hi (header row, 0-based), head }. No header: null. */
function table_(ss, name) {
  var sh = ss.getSheetByName(name);
  if (!sh) return null;
  var lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  if (lastRow < 1) return { sh: sh, grid: [], hi: -1, head: [] };
  var grid = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues(), hi = -1;
  for (var i = 0; i < grid.length && hi < 0; i++) {
    var line = grid[i].map(str_);
    if (line.indexOf('Задача') >= 0 || line.indexOf('Заголовок') >= 0) hi = i;
  }
  var head = hi < 0 ? [] : grid[hi].map(str_);
  while (head.length && head[head.length - 1] === '') head.pop();
  return { sh: sh, grid: grid, hi: hi, head: head };
}

/** Row number (1-based) of the first row whose shown text equals every field of «match»; the hint is tried first. -1: none. */
function find_(t, match, hint) {
  var keys = Object.keys(match || {});
  if (!keys.length) return -1;
  var same = function (r) {
    return r && keys.every(function (k) { var c = t.head.indexOf(k); return c >= 0 && str_(r[c]) === str_(match[k]); });
  };
  hint = +hint || 0;
  if (hint > t.hi + 1 && hint <= t.grid.length && same(t.grid[hint - 1])) return hint;
  for (var j = t.hi + 1; j < t.grid.length; j++) if (same(t.grid[j])) return j + 1;
  return -1;
}

/** Column index of a field; a column that is not there yet is added after the last one. */
function colOf_(t, name) {
  var c = t.head.indexOf(name);
  if (c < 0) { t.head.push(name); c = t.head.length - 1; t.sh.getRange(t.hi + 1, c + 1).setValue(name); }
  return c;
}

function asObject_(head, row) {
  var o = {};
  head.forEach(function (h, i) { if (h && !(h in o)) o[h] = String(row[i] === null || row[i] === undefined ? '' : row[i]); });
  return o;
}
/** The row as it is shown now, after a write: Google may turn «1.1.27» into «01.01.2027». */
function current_(t, row) { return asObject_(t.head, t.sh.getRange(row, 1, 1, t.head.length).getDisplayValues()[0]); }

/** Same value for the user: equal text, the same date written differently, or the old status «Новая». */
function equal_(a, b) {
  a = str_(a); b = str_(b);
  if (a === b) return true;
  var full = /^(\d{1,2}\.\d{1,2}\.\d{2,4}|\d{4}-\d{1,2}-\d{1,2})$/;
  if (full.test(a) && full.test(b)) return dayNum_(a) === dayNum_(b);
  return (a === 'Новая' ? 'В работе' : a) === (b === 'Новая' ? 'В работе' : b);
}

/**
 * save_row: find a row and write fields in one call.
 * input: { sheet, match: { 'ID': … }, row: hint (1-based), set: { 'Статус': … }, was: { 'Статус': what the page showed before } }
 * With «was», a field changed meanwhile on another device is not overwritten: nothing is written and
 * { error: 'conflict', fields: […], cur: {…} } is returned. Columns from «set» missing in the header are added.
 * Returns { row, cur } or { error: 'row_moved' } when no row matches any more.
 */
function saveRow_(ss, input) {
  var t = table_(ss, input.sheet || 'Задачи');
  if (!t) throw new Error('Нет листа ' + input.sheet);
  if (t.hi < 0) return { error: 'parse_error' };
  var row = find_(t, input.match, input.row);
  if (row < 0) return { error: 'row_moved' };
  var now = asObject_(t.head, t.grid[row - 1]), set = {}, was = input.was || {};
  Object.keys(input.set || {}).forEach(function (k) { set[k] = input.set[k]; });
  var clash = Object.keys(was).filter(function (k) { return k in set && !equal_(now[k], was[k]) && !equal_(now[k], set[k]); });
  if (clash.length) return { error: 'conflict', fields: clash, row: row, cur: now };
  // already closed the same way on another device: its date stays
  if ('Статус' in was && 'Статус' in set && !equal_(was['Статус'], now['Статус']) && equal_(now['Статус'], set['Статус'])) {
    DONE_AT_.forEach(function (k) { delete set[k]; });
  }
  var put = {};
  Object.keys(set).forEach(function (k) {
    if (t.head.indexOf(k) < 0 && str_(set[k]) === '') return; // nothing to clear in a column that does not exist
    put[colOf_(t, k)] = cell_(set[k]);
  });
  // one write for the whole span of changed cells; the cells in between keep their value or formula
  var cols = Object.keys(put).map(Number);
  if (cols.length) {
    var c0 = Math.min.apply(null, cols), n = Math.max.apply(null, cols) - c0 + 1;
    var r = t.sh.getRange(row, c0 + 1, 1, n), vals = r.getValues()[0], forms = r.getFormulas()[0];
    r.setValues([vals.map(function (v, i) { return (c0 + i) in put ? put[c0 + i] : (forms[i] || cell_(v)); })]);
  }
  return { row: row, cur: current_(t, row) };
}

/**
 * add_row: { sheet, set: { 'Задача': …, 'ID': … }, create: header of a sheet that may not exist yet }.
 * A repeated request (the answer was lost on the way) finds the ID in the sheet and adds nothing.
 */
function addRow_(ss, input) {
  var name = input.sheet || 'Задачи', set = input.set || {}, t = table_(ss, name);
  if (input.create && (!t || !t.grid.length)) {
    var ns = t ? t.sh : ss.insertSheet(name);
    ns.getRange(1, 1, 1, input.create.length).setValues([input.create]);
    t = { sh: ns, grid: [input.create.slice()], hi: 0, head: input.create.slice() };
  }
  if (!t) throw new Error('Нет листа ' + name);
  if (t.hi < 0) return { error: 'parse_error' };
  if (str_(set[ID_])) {
    var there = find_(t, { 'ID': set[ID_] });
    if (there > 0) return { row: there, existed: true, cur: asObject_(t.head, t.grid[there - 1]) };
  }
  Object.keys(set).forEach(function (k) { if (str_(set[k]) !== '') colOf_(t, k); });
  var line = t.head.map(function (h) { return cell_(set[h]); });
  t.sh.appendRow(line);
  var row = t.sh.getLastRow();
  return { row: row, cur: current_(t, row) };
}

/** delete_row: { sheet, match, row: hint }. Returns { cur: the deleted row } or { gone: true } when its ID is not there any more. */
function deleteRow_(ss, input) {
  var t = table_(ss, input.sheet || 'Задачи');
  if (!t) throw new Error('Нет листа ' + input.sheet);
  var row = find_(t, input.match, input.row);
  if (row < 0) return (input.match || {})[ID_] ? { gone: true } : { error: 'row_moved' };
  var cur = asObject_(t.head, t.grid[row - 1]);
  t.sh.deleteRow(row);
  return { row: row, cur: cur };
}

/**
 * archive: { rows: [match, …], date: 'ДД.ММ.ГГГГ' } — closed tasks move from «Задачи» to «Архив».
 * A task that changed since the page showed it stays. If a run was cut off after copying,
 * the next one finds the copy by ID and only deletes the row from «Задачи».
 */
function archive_(ss, input) {
  var stampCol = 'В архиве', t = table_(ss, 'Задачи');
  if (!t || t.hi < 0) return { error: 'parse_error' };
  var pick = [];
  (input.rows || []).forEach(function (m) {
    var free = t.grid.map(function (r, i) { return pick.indexOf(i + 1) < 0 ? r : null; });
    var row = find_({ grid: free, hi: t.hi, head: t.head }, m);
    if (row > 0) pick.push(row);
  });
  var a = table_(ss, 'Архив');
  if (!pick.length) return { moved: 0, sheetId: a ? a.sh.getSheetId() : null };
  if (!a || !a.grid.length) {
    var want = t.head.filter(String).concat(stampCol), ns = a ? a.sh : ss.insertSheet('Архив');
    ns.getRange(1, 1, 1, want.length).setValues([want]);
    a = { sh: ns, grid: [want], hi: 0, head: want.slice() };
  }
  if (a.hi < 0) throw new Error('На листе «Архив» нет заголовка «Задача»');
  t.head.concat(stampCol).forEach(function (h) { if (h) colOf_(a, h); });
  pick.forEach(function (row) {
    var o = asObject_(t.head, t.grid[row - 1]);
    var copied = o[ID_] && a.grid.some(function (r, i) {
      if (i <= a.hi) return false;
      var x = asObject_(a.head, r);
      return Object.keys(o).every(function (k) { return equal_(x[k], o[k]); });
    });
    if (copied) return;
    o[stampCol] = input.date || '';
    a.sh.appendRow(a.head.map(function (h) { return cell_(o[h]); }));
  });
  SpreadsheetApp.flush(); // the copies are in the sheet before anything is deleted
  pick.sort(function (x, y) { return y - x; }).forEach(function (row) { t.sh.deleteRow(row); });
  return { moved: pick.length, sheetId: a.sh.getSheetId() };
}

/**
 * fill_ids: { sheet: 'Задачи' | 'Заметки' } — a number for every row without one, and a new one for a copied row
 * that repeats an ID. Other cells are not touched. A note written by hand in the sheet gets its ID here too.
 */
function fillIds_(ss, input) {
  var notes = (input || {}).sheet === 'Заметки', t = table_(ss, notes ? 'Заметки' : 'Задачи');
  if (notes && !t) return { filled: 0 };
  if (!t || t.hi < 0) return { error: 'parse_error' };
  var had = t.head.slice(), c = colOf_(t, ID_), seen = {}, n = 0;
  for (var i = t.hi + 1; i < t.grid.length; i++) {
    var id = str_(t.grid[i][c]);
    var filled = had.some(function (h, k) { return h && h !== ID_ && str_(t.grid[i][k]) !== ''; });
    if (id && !seen[id]) { seen[id] = 1; continue; }
    if (!filled) continue;
    id = (notes ? 'n' : 't') + Date.now().toString(36) + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
    seen[id] = 1; n++;
    t.sh.getRange(i + 1, c + 1).setValue(id);
  }
  return { filled: n };
}

/** Text stays text: dates like 26.11.2026 and hours like 1,5 are written as the page sends them. */
function cell_(v) {
  if (v === null || v === undefined) return '';
  return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
}

function sheet_(ss, a1) {
  var m = String(a1 || '').match(/^'?(.*?)'?!/);
  return m ? ss.getSheetByName(m[1]) : ss.getSheets()[0];
}

/** A1 ranges as the page sends them: 'Лист'!A1:Z, 'Лист'!1:1, 'Лист'!E7, 'Лист'!A2:H2 */
function range_(ss, a1) {
  var sh = sheet_(ss, a1);
  if (!sh) return null;
  var ref = String(a1).split('!')[1] || 'A1';
  var lastRow = Math.max(sh.getLastRow(), 1), lastCol = Math.max(sh.getLastColumn(), 1);
  var m = ref.match(/^([A-Z]+)(\d*)(?::([A-Z]*)(\d*))?$/i);
  if (m) {
    var c1 = col_(m[1]), r1 = m[2] ? +m[2] : 1;
    if (m[3] === undefined) return sh.getRange(r1, c1);
    var c2 = m[3] ? col_(m[3]) : lastCol, r2 = m[4] ? +m[4] : lastRow;
    if (!m[3] && m[4]) c2 = lastCol;
    return sh.getRange(r1, c1, Math.max(1, r2 - r1 + 1), Math.max(1, c2 - c1 + 1));
  }
  var rows = ref.match(/^(\d+):(\d+)$/);
  if (rows) return sh.getRange(+rows[1], 1, +rows[2] - +rows[1] + 1, lastCol);
  return sh.getRange(ref);
}

function col_(letters) {
  var n = 0;
  String(letters).toUpperCase().split('').forEach(function (ch) { n = n * 26 + (ch.charCodeAt(0) - 64); });
  return n;
}

/** Like the Sheets API: drop empty trailing cells and empty trailing rows. */
function trim_(grid) {
  var out = grid.map(function (row) {
    var a = row.slice();
    while (a.length && a[a.length - 1] === '') a.pop();
    return a;
  });
  while (out.length && !out[out.length - 1].length) out.pop();
  return out;
}

// ---------- напоминания: утреннее push-уведомление ----------
// Раз в день около PUSH_HOUR скрипт считает задачи на сегодня и просроченные и, если они есть,
// будит телефоны через Web Push (без содержимого). Телефон сам спрашивает текст (push_text) своим секретом.
// Адреса телефонов и ключ подписи VAPID хранятся в свойствах скрипта, листы таблицы не меняются.
var PUSH_HOUR = 8;
var PUSH_TZ = 'Europe/Kiev';
var PUSH_CONTACT = 'https://andreiautomation-dev.github.io/planner/';

/** Запускается триггером каждое утро. Можно выполнить и вручную, чтобы проверить. */
function morningPush() {
  var sum = summary_();
  if (!sum.count) return 'Задач на сегодня нет, уведомление не нужно';
  var subs = subs_(), keep = [];
  // one phone that does not answer must not stop the others; it is tried again tomorrow
  subs.forEach(function (x) {
    var code = 0;
    try { code = sendPush_(x.e); } catch (e) { code = 0; }
    if (code !== 404 && code !== 410) keep.push(x);
  });
  if (keep.length !== subs.length) saveSubs_(keep);
  return 'Отправлено: ' + keep.length;
}

function subs_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PUSH_SUBS') || '[]'); } catch (e) { return []; }
}
function saveSubs_(subs) { PropertiesService.getScriptProperties().setProperty('PUSH_SUBS', JSON.stringify(subs)); }

function pushTrigger_(on) {
  var has = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === 'morningPush'; });
  if (on && !has.length) ScriptApp.newTrigger('morningPush').timeBased().atHour(PUSH_HOUR).nearMinute(0).everyDays(1).inTimezone(PUSH_TZ).create();
  if (!on) has.forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

/** Текст уведомления для телефона с этим секретом: пробное после включения, иначе задачи на сегодня. */
function pushText_(input) {
  var subs = subs_(), me = null;
  subs.forEach(function (x) { if (input.secret && x.s === String(input.secret)) me = x; });
  if (!me) return { error: 'forbidden' };
  if (me.t) {
    me.t = 0; saveSubs_(subs);
    if (me.l === 'en') return { title: 'Reminders are on', body: 'Every morning about ' + PUSH_HOUR + ':00 you will see the tasks due today and the overdue ones here.' };
    return { title: 'Напоминания включены', body: 'Каждое утро около ' + PUSH_HOUR + ':00 здесь будут задачи на сегодня и просроченные.' };
  }
  var sum = summary_(), en = me.l === 'en';
  if (!sum.count) return en ? { title: 'Task planner', body: 'No tasks for today.' } : { title: 'Планировщик задач', body: 'На сегодня задач нет.' };
  var head = [];
  if (sum.today) head.push((en ? 'Today: ' : 'Сегодня: ') + sum.today);
  if (sum.late) head.push((en ? 'Overdue: ' : 'Просрочено: ') + sum.late);
  return { title: head.join(' · '), body: sum.titles.slice(0, 4).map(function (t) { return '• ' + t; }).join('\n') + (sum.count > 4 ? (en ? '\n and ' + (sum.count - 4) + ' more' : '\n и ещё ' + (sum.count - 4)) : '') };
}

/** Незакрытые задачи со сроком сегодня или раньше (просроченные первыми). */
function summary_() {
  var t = table_(SpreadsheetApp.getActiveSpreadsheet(), 'Задачи');
  var out = { today: 0, late: 0, count: 0, titles: [] };
  // the header is found the same way as for saving: it may stand below a title or empty rows
  if (!t || t.hi < 0) return out;
  var v = t.grid, h = t.head;
  var cT = h.indexOf('Задача'), cD = h.indexOf('Срок'), cS = h.indexOf('Статус');
  if (cT < 0 || cD < 0) return out;
  var today = Number(Utilities.formatDate(new Date(), PUSH_TZ, 'yyyyMMdd'));
  var late = [], now = [];
  for (var i = t.hi + 1; i < v.length; i++) {
    var st = cS >= 0 ? String(v[i][cS]).trim() : '';
    if (st === 'Готово' || st === 'Не выполнено' || !String(v[i][cT]).trim()) continue;
    var d = dayNum_(v[i][cD]);
    if (!d || d > today) continue;
    (d < today ? late : now).push({ d: d, t: String(v[i][cT]).trim() });
  }
  late.sort(function (a, b) { return a.d - b.d; });
  out.today = now.length; out.late = late.length; out.count = now.length + late.length;
  out.titles = late.concat(now).map(function (x) { return x.t; });
  return out;
}

/** «21.12.2026», «21.12.26», «2026-12-21» → 20261221 */
function dayNum_(s) {
  s = String(s || '').trim();
  var m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
  if (m) { var y = +m[3]; if (y < 100) y += 2000; return y * 10000 + (+m[2]) * 100 + (+m[1]); }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  return m ? (+m[1]) * 10000 + (+m[2]) * 100 + (+m[3]) : 0;
}

/** Будит один телефон. Возвращает код ответа сервиса уведомлений (201 — принято, 404/410 — телефон отписался). */
function sendPush_(endpoint) {
  var key = vapid_(), aud = String(endpoint).match(/^https:\/\/[^\/]+/)[0];
  var jwt = jwt_(key, { aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: PUSH_CONTACT });
  var res = UrlFetchApp.fetch(endpoint, {
    method: 'post', muteHttpExceptions: true,
    headers: { Authorization: 'vapid t=' + jwt + ', k=' + key.pub, TTL: '43200', Urgency: 'high' },
  });
  return res.getResponseCode();
}

// ---------- VAPID: подпись ES256 (ECDSA P-256 + SHA-256) ----------
var P256_ = {
  p: BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
  n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
  G: [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')],
};

/** Пара ключей создаётся один раз и хранится в свойствах скрипта. */
function vapid_() {
  var props = PropertiesService.getScriptProperties(), d = props.getProperty('PUSH_D');
  if (!d) { d = bigHex_(rand_()); props.setProperty('PUSH_D', d); }
  var dd = BigInt('0x' + d), Q = mul_(dd, P256_.G);
  return { d: dd, pub: b64u_([4].concat(bytes32_(Q[0]), bytes32_(Q[1]))) };
}

function jwt_(key, claims) {
  var head = b64u_(utf8_(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))) + '.' + b64u_(utf8_(JSON.stringify(claims)));
  var n = P256_.n, e = big_(sha256_(utf8_(head))) % n, r = BigInt(0), s = BigInt(0);
  while (r === BigInt(0) || s === BigInt(0)) {
    var k = rand_();
    r = mul_(k, P256_.G)[0] % n;
    s = (inv_(k, n) * ((e + r * key.d) % n)) % n;
  }
  return head + '.' + b64u_(bytes32_(r).concat(bytes32_(s)));
}

// random number in [1, n-1] from the script's secure UUIDs
function rand_() {
  var x = BigInt(0);
  while (x === BigInt(0)) x = big_(sha256_(utf8_(Utilities.getUuid() + Utilities.getUuid() + Date.now()))) % P256_.n;
  return x;
}

function mod_(a, m) { var r = a % m; return r < BigInt(0) ? r + m : r; }
function inv_(a, m) {
  var t = BigInt(0), nt = BigInt(1), r = m, nr = mod_(a, m);
  while (nr !== BigInt(0)) { var q = r / nr, x = t - q * nt; t = nt; nt = x; x = r - q * nr; r = nr; nr = x; }
  return mod_(t, m);
}
function add_(A, B) {
  var p = P256_.p;
  if (!A) return B; if (!B) return A;
  var l;
  if (A[0] === B[0]) {
    if (mod_(A[1] + B[1], p) === BigInt(0)) return null;
    l = mod_(BigInt(3) * A[0] * A[0] - BigInt(3), p) * inv_(BigInt(2) * A[1], p) % p;
  } else {
    l = mod_(B[1] - A[1], p) * inv_(B[0] - A[0], p) % p;
  }
  var x = mod_(l * l - A[0] - B[0], p);
  return [x, mod_(l * (A[0] - x) - A[1], p)];
}
function mul_(k, P) {
  var R = null, Q = P;
  while (k > BigInt(0)) { if (k & BigInt(1)) R = add_(R, Q); Q = add_(Q, Q); k >>= BigInt(1); }
  return R;
}

function sha256_(bytes) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes.map(function (b) { return b > 127 ? b - 256 : b; })).map(function (b) { return b & 255; }); }
function utf8_(s) { return Utilities.newBlob(s).getBytes().map(function (b) { return b & 255; }); }
function b64u_(bytes) { return Utilities.base64EncodeWebSafe(bytes.map(function (b) { return b > 127 ? b - 256 : b; })).replace(/=+$/, ''); }
function big_(bytes) { return BigInt('0x' + (bytes.map(function (b) { return ('0' + b.toString(16)).slice(-2); }).join('') || '0')); }
function bigHex_(x) { return ('0'.repeat(64) + x.toString(16)).slice(-64); }
function bytes32_(x) { var h = bigHex_(x), out = []; for (var i = 0; i < 64; i += 2) out.push(parseInt(h.substr(i, 2), 16)); return out; }

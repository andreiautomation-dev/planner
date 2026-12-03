/**
 * Планировщик задач — серверная часть для приложения на телефоне.
 * Вставляется в Google Таблицу «Планировщик задач»: Расширения → Apps Script.
 *
 * Отвечает на запросы приложения теми же операциями, что использует страница в claude.ai:
 * get_values, update_values, append_values, save_row, get_spreadsheet, update_spreadsheet.
 * Работает только с этой таблицей и только при верном ключе.
 *
 * Ключ: функция setup → «Выполнить», ключ в журнале. Адрес: Управление развертываниями → URL веб-приложения.
 */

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
  var key = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!key || req.token !== key) return out_({ error: { code: 'forbidden' } });
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    return out_({ payload: handle_(req.tool, req.input || {}) });
  } catch (err) {
    return out_({ error: { code: 'tool_error', message: String(err && err.message || err) } });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(tool, input) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  switch (tool) {
    case 'ping':
      return { title: ss.getName() };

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

/**
 * save_row: find a task's row and write fields in one call (instead of read + write + write from the page).
 * input: { sheet: 'Задачи', match: { 'Задача': …, 'Проект': …, 'Срок': … }, row: hint (1-based), set: { 'Статус': …, 'Выполнено': … } }
 * The row is matched on the text the sheet shows; columns from «set» missing in the header are added after the last one.
 * Returns { row } or { error: 'row_moved' } when no row matches any more.
 */
function saveRow_(ss, input) {
  var sh = ss.getSheetByName(input.sheet || 'Задачи');
  if (!sh) throw new Error('Нет листа ' + input.sheet);
  var lastRow = sh.getLastRow(), lastCol = Math.max(sh.getLastColumn(), 1);
  if (lastRow < 1) return { error: 'parse_error' };
  var grid = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  var str = function (v) { return String(v === null || v === undefined ? '' : v).trim(); };
  var hi = -1;
  for (var i = 0; i < grid.length; i++) { if (grid[i].map(str).indexOf('Задача') >= 0) { hi = i; break; } }
  if (hi < 0) return { error: 'parse_error' };
  var head = grid[hi].map(str);
  while (head.length && head[head.length - 1] === '') head.pop();
  var match = input.match || {}, keys = Object.keys(match);
  var same = function (r) {
    return r && keys.every(function (k) { var c = head.indexOf(k); return c >= 0 && str(r[c]) === str(match[k]); });
  };
  var row = -1, hint = +input.row || 0;
  if (hint > hi + 1 && hint <= grid.length && same(grid[hint - 1])) row = hint;
  else for (var j = hi + 1; j < grid.length; j++) { if (same(grid[j])) { row = j + 1; break; } }
  if (row < 0) return { error: 'row_moved' };
  var set = input.set || {};
  Object.keys(set).forEach(function (k) {
    var c = head.indexOf(k);
    if (c < 0) { head.push(k); c = head.length - 1; sh.getRange(hi + 1, c + 1).setValue(k); }
    sh.getRange(row, c + 1).setValue(cell_(set[k] === null || set[k] === undefined ? '' : set[k]));
  });
  return { row: row };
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

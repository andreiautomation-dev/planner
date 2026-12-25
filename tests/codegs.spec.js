// Code.gs runs here in Node with stand-ins for Google's services: the reminder signature must be
// valid ES256 (checked by Node's own crypto) and the morning text must count the right tasks.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");
const { test, expect } = require("@playwright/test");

const CODE = fs.readFileSync(path.resolve(__dirname, "../apps-script/Code.gs"), "utf8");
const signed = (a) => Array.from(a, (b) => (b > 127 ? b - 256 : b));
const unsigned = (a) => Buffer.from(a.map((b) => b & 255));

// a sheet over a grid of strings; formulas[«r,c»] marks a formula cell (1-based); every write is logged
function fakeSheet(rows, writes, formulas) {
  const width = () => Math.max(...rows.map((r) => r.length));
  const range = (r, c, nr = 1, nc = 1) => {
    const cell = (i, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? "";
    const grid = (f) => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => f(i, j)));
    return {
      getDisplayValues: () => grid((i, j) => String(cell(i, j))),
      getValues: () => grid(cell),
      getFormulas: () => grid((i, j) => formulas[(r + i) + "," + (c + j)] || ""),
      setValue: (v) => { writes.push(["setValue", r, c]); (rows[r - 1] = rows[r - 1] || [])[c - 1] = v; },
      setValues: (vs) => { writes.push(["setValues", r, c, nr, nc]); vs.forEach((row, i) => row.forEach((v, j) => { (rows[r - 1 + i] = rows[r - 1 + i] || [])[c - 1 + j] = v; })); },
    };
  };
  return { getLastRow: () => rows.length, getLastColumn: width, getRange: range, getDataRange: () => range(1, 1, rows.length, width()) };
}

function gas({ rows, today = "20261221", code = 201, formulas = {} } = {}) {
  const props = {}, fetches = [], triggers = [], locks = [], writes = [];
  const ctx = {
    Utilities: {
      DigestAlgorithm: { SHA_256: "sha256" },
      computeDigest: (alg, v) => signed(crypto.createHash(alg).update(typeof v === "string" ? Buffer.from(v) : unsigned(v)).digest()),
      newBlob: (s) => ({ getBytes: () => signed(Buffer.from(s, "utf8")) }),
      base64EncodeWebSafe: (v) => unsigned(v).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"),
      getUuid: () => crypto.randomUUID(),
      formatDate: () => today,
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; } }) },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => { const b = { timeBased: () => b, atHour: (h) => { b.h = h; return b; }, nearMinute: () => b, everyDays: () => b, inTimezone: (z) => { b.z = z; return b; }, create: () => { const t = { getHandlerFunction: () => fn, hour: b.h, tz: b.z }; triggers.push(t); return t; } }; return b; },
    },
    UrlFetchApp: { fetch: (url, o) => { fetches.push({ url, o }); return { getResponseCode: () => (typeof code === "function" ? code(url) : code) }; } },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getName: () => "Планировщик задач", getSheetByName: (n) => (n === "Задачи" && rows ? fakeSheet(rows, writes, formulas) : null) }) },
    LockService: { getScriptLock: () => ({ waitLock() { locks.push(1); }, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ setMimeType: () => JSON.parse(s) }) },
    Logger: { log() {} },
    BigInt, JSON, Math, Date, String, Number,
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx);
  props.TOKEN = "k".repeat(40);
  const post = (tool, input, token = props.TOKEN) => ctx.doPost({ postData: { contents: JSON.stringify({ token, tool, input }) } });
  return { ctx, props, fetches, triggers, post, locks, writes, rows };
}

const HEAD = ["Задача", "Проект", "Срок", "Приоритет", "Статус", "Заметка", "Выполнено", "Часы", "ID"];
const ROWS = [HEAD,
  ["Сегодняшняя", "", "21.12.2026", "", "В работе", "", "", "", "t1"],
  ["Старая", "", "19.12.2026", "", "Ждёт", "", "", "", "t2"],
  ["Готовая", "", "21.12.2026", "", "Готово", "", "21.12.2026", "", "t3"],
  ["Не вышло", "", "20.12.2026", "", "Не выполнено", "", "", "", "t4"],
  ["Завтрашняя", "", "22.12.2026", "", "В работе", "", "", "", "t5"],
  ["Без срока", "", "", "", "В работе", "", "", "", "t6"]];
const EP = "https://fcm.googleapis.com/fcm/send/abc:123";
const SECRET = "a1".repeat(16);

test.describe("Code.gs: напоминания", () => {
  test("подпись VAPID проверяется стандартной криптографией", () => {
    const g = gas({ rows: ROWS });
    const pub = g.post("push_key", {}).payload.key;
    expect(pub).toMatch(/^[A-Za-z0-9_-]{87}$/);
    // the public key belongs to the stored private key
    const ecdh = crypto.createECDH("prime256v1"); ecdh.setPrivateKey(Buffer.from(g.props.PUSH_D, "hex"));
    expect(ecdh.getPublicKey().toString("base64url")).toBe(pub);
    // the same key on the next call
    expect(g.post("push_key", {}).payload.key).toBe(pub);

    const r = g.post("push_on", { endpoint: EP, secret: SECRET, test: true }).payload;
    expect(r).toMatchObject({ on: true, phones: 1, sent: 201, hour: 8 });
    expect(g.fetches).toHaveLength(1);
    const auth = g.fetches[0].o.headers.Authorization;
    const m = auth.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/);
    expect(m).not.toBeNull();
    expect(m[4]).toBe(pub);
    expect(JSON.parse(Buffer.from(m[1], "base64url"))).toEqual({ typ: "JWT", alg: "ES256" });
    const claims = JSON.parse(Buffer.from(m[2], "base64url"));
    expect(claims.aud).toBe("https://fcm.googleapis.com");
    expect(claims.sub).toMatch(/^https:\/\//);
    expect(claims.exp - Date.now() / 1000).toBeGreaterThan(11 * 3600);
    const key = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: Buffer.from(pub, "base64url").subarray(1, 33).toString("base64url"), y: Buffer.from(pub, "base64url").subarray(33).toString("base64url") }, format: "jwk" });
    const ok = crypto.verify("sha256", Buffer.from(m[1] + "." + m[2]), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(m[3], "base64url"));
    expect(ok).toBe(true);
    // a trigger at 8 in Kyiv time
    expect(g.triggers).toHaveLength(1);
    expect(g.triggers[0]).toMatchObject({ hour: 8, tz: "Europe/Kiev" });
  });

  test("десять подписей подряд все верны", () => {
    const g = gas({ rows: ROWS });
    const pub = Buffer.from(g.post("push_key", {}).payload.key, "base64url");
    const key = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") }, format: "jwk" });
    for (let i = 0; i < 10; i++) {
      const [h, c, s] = g.ctx.jwt_(g.ctx.vapid_(), { aud: "https://x", exp: 1, sub: "https://y" }).split(".");
      expect(crypto.verify("sha256", Buffer.from(h + "." + c), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))).toBe(true);
    }
  });

  test("текст уведомления: пробный, потом задачи на сегодня и просроченные", () => {
    const g = gas({ rows: ROWS });
    g.post("push_on", { endpoint: EP, secret: SECRET, test: true });
    expect(g.post("push_text", { secret: "bad" + SECRET }, "").payload).toEqual({ error: "forbidden" });
    expect(g.post("push_text", { secret: SECRET }, "").payload.title).toBe("Напоминания включены");
    const t = g.post("push_text", { secret: SECRET }, "").payload;
    expect(t.title).toBe("Сегодня: 1 · Просрочено: 1");
    expect(t.body).toBe("• Старая\n• Сегодняшняя");
  });

  test("27: телефон с английским приложением получает английский текст", () => {
    const g = gas({ rows: ROWS });
    g.post("push_on", { endpoint: EP, secret: SECRET, test: true, lang: "en" });
    expect(g.post("push_text", { secret: SECRET }, "").payload.title).toBe("Reminders are on");
    expect(g.post("push_text", { secret: SECRET }, "").payload.title).toBe("Today: 1 · Overdue: 1");
  });

  test("утренняя рассылка: только когда есть задачи, отписавшиеся телефоны удаляются", () => {
    const g = gas({ rows: ROWS, code: (u) => (u.endsWith("gone") ? 410 : 201) });
    g.post("push_on", { endpoint: EP, secret: SECRET });
    g.post("push_on", { endpoint: EP + "gone", secret: "b2".repeat(16) });
    expect(g.fetches).toHaveLength(0);
    expect(g.ctx.morningPush()).toBe("Отправлено: 1");
    expect(g.fetches.map((f) => f.url)).toEqual([EP, EP + "gone"]);
    expect(JSON.parse(g.props.PUSH_SUBS).map((x) => x.e)).toEqual([EP]);

    const empty = gas({ rows: [HEAD, ROWS[5]] });
    empty.post("push_on", { endpoint: EP, secret: SECRET });
    expect(empty.ctx.morningPush()).toMatch(/нет/);
    expect(empty.fetches).toHaveLength(0);
  });

  test("выключение убирает телефон и триггер; без ключа операции недоступны", () => {
    const g = gas({ rows: ROWS });
    expect(g.post("push_key", {}, "wrong").error.code).toBe("forbidden");
    g.post("push_on", { endpoint: EP, secret: SECRET });
    expect(g.triggers).toHaveLength(1);
    expect(g.post("push_off", { endpoint: EP }).payload).toEqual({ on: false, phones: 0 });
    expect(g.triggers).toHaveLength(0);
    expect(g.post("push_on", { endpoint: "javascript:x", secret: SECRET }).error.code).toBe("tool_error");
  });
});

test.describe("Code.gs: скорость", () => {
  test("чтение без очереди, запись в очереди; ping отдаёт версию", () => {
    const g = gas({ rows: ROWS.map((r) => r.slice()) });
    expect(g.post("ping", {}).payload.version).toBeGreaterThanOrEqual(5);
    g.post("get_values", { range: "'Задачи'!A1:Z" });
    expect(g.locks).toHaveLength(0);
    g.post("save_row", { sheet: "Задачи", match: { ID: "t1" }, set: { "Статус": "Готово" } });
    expect(g.locks).toHaveLength(1);
  });

  test("save_row пишет строку одной записью и не трогает формулы между полями", () => {
    const rows = ROWS.map((r) => r.slice());
    rows[2][5] = 42; // F3 shows a formula result
    const g = gas({ rows, formulas: { "3,6": "=1+41" } });
    const r = g.post("save_row", { sheet: "Задачи", match: { ID: "t2" }, set: { "Статус": "Готово", "Выполнено": "21.12.2026" } }).payload;
    expect(r).toMatchObject({ row: 3, cur: { "Статус": "Готово", "Выполнено": "21.12.2026", ID: "t2" } });
    expect(g.writes).toEqual([["setValues", 3, 5, 1, 3]]);
    expect(g.rows[2].slice(4, 7)).toEqual(["Готово", "=1+41", "21.12.2026"]);
    expect(g.rows[2][0]).toBe("Старая");
  });

  test("save_row с новой колонкой дописывает заголовок", () => {
    const g = gas({ rows: ROWS.map((r) => r.slice()) });
    g.post("save_row", { sheet: "Задачи", match: { ID: "t5" }, set: { "Новая": "x" } });
    expect(g.rows[0][9]).toBe("Новая");
    expect(g.rows[5][9]).toBe("x");
  });
});

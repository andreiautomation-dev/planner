// Test helpers: the page is served from the repository files and the Google Apps Script is replaced
// by an in-memory spreadsheet, so the tests need no network and no real table.
const fs = require("fs");
const vm = require("vm");
const crypto = require("crypto");
const path = require("path");
const { test: base, expect } = require("@playwright/test");

const ROOT = path.resolve(__dirname, "..");
const APP = "https://planner.test/index.html";
const NOW = new Date("2026-12-21T10:00:00");

// date «DD.MM.YYYY» n days from the fixed test day
const day = (n) => { const d = new Date(NOW); d.setDate(d.getDate() + n); return String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear(); };
const HEAD = ["Задача", "Проект", "Срок", "Приоритет", "Статус", "Заметка", "Выполнено", "Часы", "ID"];

// The real Code.gs runs over a table in memory, so the tests check the page together with the script.
const CODE = fs.readFileSync(path.join(ROOT, "apps-script/Code.gs"), "utf8");
const NEW_OPS = ["add_row", "delete_row", "archive", "fill_ids"]; // not known to script version 4

class FakeSheet {
  constructor(sheets) {
    this.sheets = {}; this.ids = {}; this.calls = []; this.log = [];
    this.fail = false;       // no connection
    this.loseAnswer = null;  // name of an operation that is carried out while its answer is lost (once)
    this.delay = 0;          // ms on the way there and on the way back
    for (const [k, v] of Object.entries(sheets)) this.sheets[k] = v.map((r) => r.slice());
    const book = {
      getName: () => "Планировщик задач",
      getSheetByName: (n) => (this.sheets[n] ? this.api(n) : null),
      getSheets: () => Object.keys(this.sheets).map((n) => this.api(n)),
      insertSheet: (n) => { this.sheets[n] = []; return this.api(n); },
    };
    this.ctx = vm.createContext({
      SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {} },
      Utilities: { getUuid: () => crypto.randomUUID() },
      BigInt, JSON, Math, Date, String, Number,
    });
    vm.runInContext(CODE, this.ctx);
  }
  // the part of Google's Sheet object that Code.gs uses
  api(name) {
    const g = this.sheets[name];
    const val = (v) => (typeof v === "string" && v.startsWith("'") ? v.slice(1) : v);
    const filled = (r) => r && r.some((v) => v !== "" && v != null);
    const lastRow = () => { let n = g.length; while (n && !filled(g[n - 1])) n--; return n; };
    const put = (r, c, v) => { while (g.length < r) g.push([]); const row = g[r - 1]; while (row.length < c) row.push(""); row[c - 1] = val(v); };
    if (!(name in this.ids)) this.ids[name] = 100 + Object.keys(this.ids).length;
    return {
      getName: () => name, getSheetId: () => this.ids[name], getLastRow: lastRow,
      getLastColumn: () => Math.max(0, ...g.map((r) => r.length)),
      deleteRow: (r) => { g.splice(r - 1, 1); }, deleteRows: (r, n) => { g.splice(r - 1, n); },
      appendRow: (row) => { const r = lastRow() + 1; row.forEach((v, i) => put(r, i + 1, v)); },
      getRange: (r, c, nr = 1, nc = 1) => {
        const grid = (f) => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => f((g[r - 1 + i] || [])[c - 1 + j] ?? "")));
        return {
          getRow: () => r, getColumn: () => c, getSheet: () => this.api(name),
          getValues: () => grid((v) => v), getDisplayValues: () => grid(String), getFormulas: () => grid(() => ""),
          setValue: (v) => put(r, c, v), setValues: (vs) => vs.forEach((row, i) => row.forEach((v, j) => put(r + i, c + j, v))),
        };
      },
    };
  }
  handle(tool, input) {
    this.calls.push(tool); this.log.push({ tool, input });
    switch (tool) {
      case "ping": return this.version ? { title: "Планировщик задач", version: this.version } : { title: "Планировщик задач" };
      case "push_key": if (this.oldScript) throw new Error("Неизвестная операция: push_key"); return { key: "BPm0dA3SqvMm7Ds2Jg0ZHtwD7HUYmbkjVE_39GzLjL5vKGHmMSs6LyGfKpWdw0dZ-ZTyobCCMZ7bOfAMJaVgSkQ" };
      case "push_on": this.push = input; return { on: true, phones: 1, sent: this.pushCode || 201, hour: 8 };
      case "push_off": this.pushOff = input; return { on: false, phones: 0 };
    }
    if (this.oldScript && NEW_OPS.includes(tool)) throw new Error("Неизвестная операция: " + tool);
    return JSON.parse(JSON.stringify(this.ctx.handle_(tool, input)));
  }
  // rows of «Задачи» as objects
  tasks() { const g = this.sheets["Задачи"], h = g[0]; return g.slice(1).filter((r) => r && r.some((v) => v !== "" && v != null)).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""]))); }
}

const test = base.extend({
  sheet: async ({}, use) => { await use(new FakeSheet({ "Задачи": [HEAD.slice()] })); },
  lang: ["ru", { option: true }],
  app: async ({ page, sheet, lang }, use) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(NOW);
    await page.addInitScript((lang) => {
      if (sessionStorage.getItem("__init")) return; // keep storage across reloads inside one test
      sessionStorage.setItem("__init", "1");
      localStorage.clear();
      localStorage.setItem("planner.app.conn", JSON.stringify({ url: "https://script.google.com/macros/s/test/exec", token: "t".repeat(30) }));
      if (lang === "en") localStorage.setItem("planner.lang", "en");
    }, lang);
    await page.route(/script\.google\.com/, async (route) => {
      if (route.request().method() === "GET") return route.fulfill({ status: 200, contentType: "application/json", body: '{"ok":true}' });
      if (sheet.fail) return route.abort();
      if (sheet.htmlError) return route.fulfill({ status: 200, contentType: "text/html", body: "<html>Ошибка Google</html>" });
      if (sheet.hang) return; // connected, but no answer ever comes
      const q = JSON.parse(route.request().postData());
      if (sheet.delay) await new Promise((r) => setTimeout(r, sheet.delay));
      let body;
      try { body = { payload: sheet.handle(q.tool, q.input || {}) }; } catch (e) { body = { error: { code: "tool_error", message: e.message } }; }
      if (sheet.delay) await new Promise((r) => setTimeout(r, sheet.delay));
      if (sheet.loseAnswer === q.tool) { sheet.loseAnswer = null; return route.abort(); }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
    });
    await page.route(/planner\.test/, (route) => {
      const p = decodeURIComponent(new URL(route.request().url()).pathname);
      return route.fulfill({ path: path.join(ROOT, p === "/" ? "index.html" : p) }).catch(() => route.fulfill({ status: 404, body: "" }));
    });
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
    const app = {
      errors,
      async open(tab) {
        if (tab) await page.addInitScript((t) => localStorage.setItem("planner.tab", t), tab);
        await page.goto(APP);
        await expect(page.locator("#notice.warn, #notice.err")).toHaveCount(0);
      },
      task: (title) => page.locator(".task", { hasText: title }).first(),
      async openTask(title) { const t = app.task(title); await t.click(); await expect(page.locator(".task.open")).toHaveCount(1); return page.locator(".task.open"); },
      toast: () => page.locator("#toastText"),
      noHorizontalScroll: () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    };
    await use(app);
    expect(errors, "ошибки JavaScript на странице").toEqual([]);
  },
});

module.exports = { test, expect, day, HEAD, FakeSheet, NOW };

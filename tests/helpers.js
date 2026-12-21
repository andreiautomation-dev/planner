// Test helpers: the page is served from the repository files and the Google Apps Script is replaced
// by an in-memory spreadsheet, so the tests need no network and no real table.
const path = require("path");
const { test: base, expect } = require("@playwright/test");

const ROOT = path.resolve(__dirname, "..");
const APP = "https://planner.test/index.html";
const NOW = new Date("2026-12-21T10:00:00");

// date «DD.MM.YYYY» n days from the fixed test day
const day = (n) => { const d = new Date(NOW); d.setDate(d.getDate() + n); return String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear(); };
const HEAD = ["Задача", "Проект", "Срок", "Приоритет", "Статус", "Заметка", "Выполнено", "Часы", "ID"];

const colNum = (letters) => letters.toUpperCase().split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

// «'Лист'!A1:Z», «'Лист'!E1», «'Лист'!1:1»
function parseRange(a1) {
  const m = String(a1).match(/^'?(.*?)'?!([A-Z]*)(\d*)(?::([A-Z]*)(\d*))?$/);
  if (!m) throw new Error("bad range " + a1);
  return { sheet: m[1], c: m[2] ? colNum(m[2]) : 0, r: m[3] ? +m[3] - 1 : 0 };
}

class FakeSheet {
  constructor(sheets) { this.sheets = {}; this.ids = {}; this.calls = []; this.fail = false; let id = 100; for (const [k, v] of Object.entries(sheets)) { this.sheets[k] = v.map((r) => r.slice()); this.ids[k] = id++; } }
  // sheets put straight into this.sheets by a test get an id too
  idsFor() { for (const t of Object.keys(this.sheets)) if (!(t in this.ids)) this.ids[t] = 500 + Object.keys(this.ids).length; }
  grid(name) { if (!this.sheets[name]) throw new Error("Нет листа " + name); return this.sheets[name]; }
  handle(tool, input) {
    this.calls.push(tool);
    switch (tool) {
      case "ping": return this.version ? { title: "Планировщик задач", version: this.version } : { title: "Планировщик задач" };
      case "push_key": if (this.oldScript) throw new Error("Неизвестная операция: push_key"); return { key: "BPm0dA3SqvMm7Ds2Jg0ZHtwD7HUYmbkjVE_39GzLjL5vKGHmMSs6LyGfKpWdw0dZ-ZTyobCCMZ7bOfAMJaVgSkQ" };
      case "push_on": this.push = input; return { on: true, phones: 1, sent: 201, hour: 8 };
      case "push_off": this.pushOff = input; return { on: false, phones: 0 };
      case "get_values": { const { sheet } = parseRange(input.range); return { values: this.sheets[sheet] ? this.sheets[sheet].map((r) => r.map(String)) : [] }; }
      case "update_values": {
        const { sheet, c, r } = parseRange(input.range); const g = this.grid(sheet);
        input.values.forEach((row, k) => { g[r + k] = g[r + k] || []; row.forEach((v, j) => { while (g[r + k].length < c + j) g[r + k].push(""); g[r + k][c + j] = v; }); });
        return { updatedRows: input.values.length };
      }
      case "append_values": { const { sheet } = parseRange(input.range); this.grid(sheet).push(...input.values.map((r) => r.slice())); return { appended: input.values.length }; }
      case "get_spreadsheet": this.idsFor(); return { sheets: Object.keys(this.sheets).map((t) => ({ properties: { sheetId: this.ids[t], title: t } })) };
      case "update_spreadsheet": {
        const replies = [];
        for (const q of input.requests) {
          if (q.addSheet) { const t = q.addSheet.properties.title; if (!this.sheets[t]) { this.sheets[t] = []; this.ids[t] = 900 + Object.keys(this.ids).length; } replies.push({ addSheet: { properties: { sheetId: this.ids[t], title: t } } }); }
          else if (q.deleteDimension) { this.idsFor(); const d = q.deleteDimension.range; const t = Object.keys(this.ids).find((k) => this.ids[k] === d.sheetId); this.sheets[t].splice(d.startIndex, d.endIndex - d.startIndex); replies.push({}); }
        }
        return { replies };
      }
      case "save_row": {
        const g = this.grid(input.sheet || "Задачи"), head = g[0].map(String), keys = Object.keys(input.match);
        const same = (r) => r && keys.every((k) => head.indexOf(k) >= 0 && String(r[head.indexOf(k)] ?? "") === String(input.match[k]));
        let row = -1; const hint = +input.row || 0;
        if (hint > 1 && same(g[hint - 1])) row = hint; else for (let j = 1; j < g.length; j++) if (same(g[j])) { row = j + 1; break; }
        if (row < 0) return { error: "row_moved" };
        for (const [k, v] of Object.entries(input.set)) { let c = head.indexOf(k); if (c < 0) { head.push(k); g[0].push(k); c = head.length - 1; } while (g[row - 1].length <= c) g[row - 1].push(""); g[row - 1][c] = v; }
        return { row };
      }
    }
    throw new Error("Неизвестная операция: " + tool);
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
      const q = JSON.parse(route.request().postData());
      let body;
      try { body = { payload: sheet.handle(q.tool, q.input || {}) }; } catch (e) { body = { error: { code: "tool_error", message: e.message } }; }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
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

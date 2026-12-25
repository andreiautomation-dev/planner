// Google, the site or the network fail for a while: the saved list stays and the app recovers by itself.
const fs = require("fs"), path = require("path"), vm = require("vm");
const { test, expect, day } = require("./helpers");
const row = (t, id, due = 0) => [t, "", day(due), "Средний", "В работе", "", "", "", id];
// the page waits 30 s for an answer; here half a second is enough
const hurry = (page) => page.addInitScript(() => { const st = window.setTimeout; window.setTimeout = (f, ms, ...a) => st(f, ms === 30000 ? 500 : ms, ...a); });

test("13: страница ошибки Google не открывает окно подключения", async ({ page, app, sheet }) => {
  sheet.sheets["Задачи"].push(row("Шкаф", "a"));
  await app.open(); await expect(page.locator(".task")).toHaveCount(1);
  sheet.htmlError = true;
  await page.reload();
  await expect(page.locator("#notice")).toContainText("Показан список, сохранённый", { timeout: 10000 });
  await expect(page.locator(".cfg-scrim")).toHaveCount(0);
  await expect(page.locator(".task")).toHaveCount(1);
  sheet.htmlError = false;
  await page.locator("#notice button").click();
  await expect(page.locator("#sub")).toContainText("Обновлено");
});

test("14: сеть зависла: ожидание кончается, задача остаётся «не записано»", async ({ page, app, sheet }) => {
  await hurry(page); await app.open(); await expect(page.locator("#list")).toContainText("пока нет задач");
  sheet.hang = true;
  await page.click("#addBtn"); await page.fill("#fTitle", "Кабель"); await page.click("#fSave");
  await expect(page.locator(".task.saving")).toHaveCount(1);
  await expect(page.locator(".task.unsaved")).toHaveCount(1);
  sheet.hang = false;
  await page.locator(".unsv button", { hasText: "Повторить" }).click();
  await expect.poll(() => sheet.tasks().length).toBe(1);
});

test("18: PDF создаётся со второй попытки, если файл не загрузился", async ({ page, app, sheet }) => {
  sheet.sheets["Задачи"].push(row("Шкаф", "a"));
  await app.open(); await expect(page.locator(".task")).toHaveCount(1);
  let bad = true;
  await page.route(/jspdf\.umd/, (r) => (bad ? r.abort() : r.fallback()));
  const pdf = async () => { await page.click("#moreBtn"); await page.click("#pdfBtn"); };
  await pdf(); await expect(page.locator("#notice")).toContainText("Не удалось создать PDF");
  bad = false;
  const got = page.waitForEvent("download"); await pdf();
  expect(fs.readFileSync(await (await got).path()).subarray(0, 5).toString()).toBe("%PDF-");
  await expect(app.toast()).toContainText("PDF сохранён");
});

test("19: в полночь день меняется сам", async ({ page, app, sheet }) => {
  sheet.sheets["Задачи"].push(row("Шкаф", "a"));
  await page.addInitScript(() => { const si = window.setInterval; window.setInterval = (f, ms) => si(f, ms / 100); });
  await app.open(); await expect(page.locator(".task.today")).toHaveCount(1);
  await page.clock.setFixedTime(new Date("2026-12-22T00:00:10"));
  await expect(page.locator(".task.late")).toHaveCount(1);
  await expect(page.locator("#clock")).toContainText("22.12.2026");
});

// sw.js in Node with stand-ins for the browser's caches and network
function worker(fetch) {
  const stores = new Map(), on = {};
  const url = (r) => new URL(typeof r === "string" ? r : r.url, "https://planner.test/").href;
  const store = (n) => { if (!stores.has(n)) stores.set(n, new Map()); const m = stores.get(n); return { match: async (r) => m.get(url(r))?.clone(), put: async (r, v) => { m.set(url(r), v); }, addAll: async () => {} }; };
  class Req { constructor(r, o = {}) { this.url = url(r); this.method = "GET"; this.mode = r.mode || "no-cors"; this.cache = o.cache; } }
  const self = { addEventListener: (t, f) => { on[t] = f; }, clients: { claim: async () => {} }, skipWaiting: async () => {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../sw.js"), "utf8"), {
    self, fetch, Request: Req, URL, Date, Promise, location: { origin: "https://planner.test" }, setTimeout: (f, ms) => setTimeout(f, ms / 100),
    caches: { open: async (n) => store(n), keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n) },
  });
  return {
    stores, store,
    get: async (p, mode = "no-cors") => { let r; on.fetch({ request: { url: url(p), method: "GET", mode }, respondWith: (x) => { r = x; } }); return (await r).text(); },
    activate: async () => { let p; on.activate({ waitUntil: (x) => { p = x; } }); await p; },
  };
}
const name = fs.readFileSync(path.join(__dirname, "../sw.js"), "utf8").match(/planner-shell-v\d+/)[0];

test("15: ошибка сайта и зависшая сеть: открывается сохранённая копия, ошибка не запоминается", async () => {
  let answer = async () => new Response("новая");
  const w = worker(() => answer());
  expect(await w.get("./", "navigate")).toBe("новая");
  answer = async () => new Response("ошибка 503", { status: 503 });
  expect(await w.get("./", "navigate")).toBe("новая");
  answer = async () => new Response("нет такой", { status: 404 });
  expect(await w.get("./", "navigate")).toBe("новая");
  answer = () => new Promise(() => {});
  expect(await w.get("./", "navigate")).toBe("новая");
  answer = async () => { throw new Error("offline"); };
  expect(await w.get("./", "navigate")).toBe("новая");
  answer = async () => new Response("свежая");
  expect(await w.get("./", "navigate")).toBe("свежая");
});

test("25: обновление удаляет только свои старые копии", async () => {
  const w = worker(async () => new Response(""));
  for (const n of ["planner-shell-v1", name, "planner-push", "naladchik-v3"]) w.store(n);
  await w.activate();
  expect([...w.stores.keys()].sort()).toEqual(["naladchik-v3", "planner-push", name].sort());
});

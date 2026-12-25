// Lists, chart, dates of closing, button labels, English texts and the PDF font.
const fs = require("fs"), path = require("path");
const { test, expect, day, HEAD } = require("./helpers");
const row = (t, id, o = {}) => HEAD.map((h) => ({ "Задача": t, "Срок": day(0), "Приоритет": "Средний", "Статус": "В работе", ID: id, ...o })[h] ?? "");
const NHEAD = ["Заголовок", "Текст", "Изменено", "ID", "Закреплено"];

test("16: запятая между цифрами не делит пункт", async ({ page, app, sheet }) => {
  sheet.sheets["Заметки"] = [NHEAD, ["Купить", "[ ] Клеммы", "21.12.2026 09:00", "n1", ""]];
  await app.open("notes"); await page.click(".note-card");
  await page.fill("#neItem", "кабель 3x2,5 мм, 2 розетки;гильзы 1,5,лента"); await page.click("#neItemAdd");
  await expect(page.locator("#neText")).toHaveValue("[ ] Клеммы\n[ ] Кабель 3x2,5 мм\n[ ] 2 розетки\n[ ] Гильзы 1,5\n[ ] Лента");
});

test("17: в шрифте PDF есть технические знаки", async ({ page, app, sheet }) => {
  sheet.sheets["Задачи"].push(row("R ≤ 4,7 кΩ → ΔT ≥ 5 °C 😀", "a"));
  await app.open();
  for (const f of ["Regular", "Bold"]) {
    const d = fs.readFileSync(path.join(__dirname, "../vendor/Roboto-" + f + ".ttf")), have = new Set();
    let cmap = 0; for (let i = 0; i < d.readUInt16BE(4); i++) if (d.toString("latin1", 12 + 16 * i, 16 + 16 * i) === "cmap") cmap = d.readUInt32BE(20 + 16 * i);
    for (let i = 0; i < d.readUInt16BE(cmap + 2); i++) {
      const s = cmap + d.readUInt32BE(cmap + 8 + 8 * i); if (d.readUInt16BE(s) !== 4) continue;
      const n = d.readUInt16BE(s + 6); for (let k = 0; k < n; k += 2) for (let c = d.readUInt16BE(s + 16 + n + k); c <= d.readUInt16BE(s + 14 + k); c++) have.add(c);
    }
    expect([..."≤≥→ΩΔ≠≈±°µ²³×№√∞⌀□šžіїґ"].filter((c) => !have.has(c.codePointAt(0))), f).toEqual([]);
  }
  await page.click("#moreBtn"); const got = page.waitForEvent("download"); await page.click("#pdfBtn");
  expect(fs.readFileSync(await (await got).path()).subarray(0, 5).toString()).toBe("%PDF-");
});

// the phone's own font may be wider than the one here, so the buttons are checked with a wide one too
for (const font of ["", "DejaVu Sans"]) for (const width of [320, 340, 353, 360, 375, 379, 393, 412])
  test("20: надписи внутри кнопок, " + width + " px" + (font && ", широкий шрифт"), async ({ page, app, sheet }) => {
    await page.setViewportSize({ width, height: 760 });
    if (font) await page.addInitScript((f) => addEventListener("DOMContentLoaded", () => document.documentElement.style.setProperty("--font-body", `"${f}"`)), font);
    sheet.sheets["Задачи"].push(row("Шкаф", "a"));
    await app.open(); await app.openTask("Шкаф");
    const out = await page.evaluate(() => [...document.querySelectorAll(".task.open .dbtn")].filter((b) => { const r = document.createRange(); r.selectNodeContents(b); const t = r.getBoundingClientRect(), c = b.getBoundingClientRect(), k = b.closest(".task").getBoundingClientRect(); return t.left < c.left + 2 || t.right > c.right - 2 || c.right > k.right; }).map((b) => b.textContent));
    expect(out).toEqual([]);
  });

test("21: «Не выполнено» сегодня не попадает в старые, дата пишется в «Закрыто»", async ({ page, app, sheet }) => {
  sheet.sheets["Задачи"].push(row("Старый срок", "a", { "Срок": day(-60) }));
  await app.open();
  await (await app.openTask("Старый срок")).locator("button", { hasText: "Не выполнено" }).click();
  await expect.poll(() => sheet.tasks()[0]["Закрыто"]).toBe(day(0));
  await page.click("#vizToggle"); await expect(page.locator("#arch")).toBeHidden();
  await page.click("#toastBtn");
  await expect.poll(() => sheet.tasks()[0]["Статус"]).toBe("В работе");
  expect(sheet.tasks()[0]["Закрыто"]).toBe("");
});

test("22 и 26: столбец графика под палец, после снятия дня возвращается прежний фильтр", async ({ page, app, sheet }) => {
  sheet.sheets["Задачи"].push(row("Шкаф", "a"));
  await app.open(); await page.click("#f-today"); await page.click("#vizToggle");
  const box = await page.locator("#col-d0").boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(24);
  expect(box.x + box.width).toBeLessThan(200); // today and the days ahead are on screen without scrolling
  await page.click("#col-d0"); await expect(page.locator("#f-day")).toBeVisible();
  await page.click("#col-d0"); await expect(page.locator("#f-today")).toHaveAttribute("aria-pressed", "true");
  await page.click("#col-d1"); await page.click("#f-day");
  await expect(page.locator("#f-today")).toHaveAttribute("aria-pressed", "true");
});

test("26: название таблицы в шапке читается (контраст не ниже 4,5)", async ({ page, app }) => {
  await app.open();
  const c = await page.evaluate(() => {
    const lum = (s) => { const v = s.match(/[\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const e = document.querySelector(".src"); let b = e; while (/, 0\)$|transparent/.test(getComputedStyle(b).backgroundColor)) b = b.parentElement;
    const [x, y] = [lum(getComputedStyle(e).color), lum(getComputedStyle(b).backgroundColor)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05);
  });
  expect(c).toBeGreaterThanOrEqual(4.5);
});

test.describe("27: английский", () => {
  test.use({ lang: "en" });
  test("подсказка списка и окно подключения", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Купить", "[x] A\n[ ] B\n[ ] C", "21.12.2026 09:00", "n1", ""]];
    await app.open("notes");
    await expect(page.locator(".nc-cnt")).toHaveAttribute("title", "Ticked 1 of 3");
    await page.click("#tabTasks"); await page.click("#moreBtn"); await page.locator(".mitem", { hasText: "Connection settings" }).click();
    await expect(page.locator("#cfgUrl")).toHaveAttribute("placeholder", /exec {2}key$/);
  });
});

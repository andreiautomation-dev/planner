// The bottom line of «⋮»: the app version from the offline copy in use and the version of the sheet's script
const { test, expect } = require("./helpers");

test.describe("версии в меню «⋮»", () => {
  test("показывает приложение и скрипт, строка последняя в меню", async ({ page, app, sheet }) => {
    sheet.version = 4;
    await page.addInitScript(() => { caches.open("planner-shell-v57"); });
    await app.open();
    await page.click("#moreBtn");
    await expect(page.locator("#verLine")).toHaveText("Приложение 57 · скрипт 4");
    expect(await page.evaluate(() => document.getElementById("moreMenu").lastElementChild.id)).toBe("verLine");
  });

  test("старый скрипт без номера просит обновить Code.gs", async ({ page, app }) => {
    await app.open();
    await page.click("#moreBtn");
    await expect(page.locator("#verLine")).toHaveText("скрипт старый, обновите Code.gs");
  });
});

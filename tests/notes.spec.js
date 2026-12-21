const { test, expect } = require("./helpers");

const NHEAD = ["Заголовок", "Текст", "Изменено", "ID", "Закреплено"];

test.describe("заметки", () => {
  test("первая заметка создаёт лист «Заметки» с заголовком", async ({ page, app, sheet }) => {
    await app.open("notes");
    await expect(page.locator("#notesList")).toContainText("Заметок пока нет");
    await page.click("#noteAdd");
    await page.fill("#neTitle", "идея");
    await page.fill("#neText", "Отчёт по часам");
    await page.click("#neSave");
    await expect.poll(() => (sheet.sheets["Заметки"] || []).length).toBe(2);
    expect(sheet.sheets["Заметки"][0]).toEqual(NHEAD);
    expect(sheet.sheets["Заметки"][1].slice(0, 2)).toEqual(["Идея", "Отчёт по часам"]);
  });

  test("список: галочки, пункты через «+», правка долгим нажатием, «Убрать отмеченные»", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Покупки", "[ ] Хлеп\n[x] Молоко", "21.12.2026 09:00", "n1", ""]];
    await app.open("notes");
    await expect(page.locator(".note-card .nc-cnt")).toHaveText("1 / 2");
    await page.click(".note-card");
    const text = () => page.locator("#neText").inputValue();

    await page.locator(".ni", { hasText: "Хлеп" }).click();
    expect(await text()).toBe("[x] Хлеп\n[x] Молоко");

    await page.fill("#neItem", "яйца, сыр");
    expect(await text()).toBe("[x] Хлеп\n[x] Молоко"); // nothing is added before «+»
    await page.click("#neItemAdd");
    expect(await text()).toBe("[x] Хлеп\n[x] Молоко\n[ ] Яйца\n[ ] Сыр");

    await page.locator(".ni", { hasText: "Хлеп" }).click({ button: "right" }); // long press on a computer
    await page.fill(".ni-in", "хлеб");
    await page.press(".ni-in", "Enter");
    expect(await text()).toBe("[x] Хлеб\n[x] Молоко\n[ ] Яйца\n[ ] Сыр");

    await page.click("#neClear");
    expect(await text()).toBe("[ ] Яйца\n[ ] Сыр");
    await page.click("#toastBtn");
    expect(await text()).toBe("[x] Хлеб\n[x] Молоко\n[ ] Яйца\n[ ] Сыр");

    await page.click("#nePin");
    await page.click("#neBack");
    await expect.poll(() => sheet.sheets["Заметки"][1][1]).toBe("[x] Хлеб\n[x] Молоко\n[ ] Яйца\n[ ] Сыр");
    expect(sheet.sheets["Заметки"][1][4]).toBe("да");
  });

  test("системная «Назад» закрывает заметку и сохраняет её", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Покупки", "[ ] Хлеб", "21.12.2026 09:00", "n1", ""]];
    await app.open("notes");
    await page.click(".note-card");
    await page.locator(".ni", { hasText: "Хлеб" }).click();
    await page.goBack();
    await expect(page.locator("#noteEd")).toBeHidden();
    expect(page.url()).toContain("index.html");
    await expect.poll(() => sheet.sheets["Заметки"][1][1]).toBe("[x] Хлеб");
  });

  test("удаление заметки и «Отменить»", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Первая", "текст", "21.12.2026 09:00", "n1", ""]];
    await app.open("notes");
    await page.click(".note-card");
    await page.click("#neDel");
    await expect.poll(() => sheet.sheets["Заметки"].length).toBe(1);
    await page.click("#toastBtn");
    await expect.poll(() => sheet.sheets["Заметки"].length).toBe(2);
  });

  test("без связи заметки видны из копии и открываются только для чтения", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Покупки", "[ ] Хлеб", "21.12.2026 09:00", "n1", ""]];
    await app.open("notes");
    await expect(page.locator(".note-card")).toHaveCount(1);
    sheet.fail = true;
    await page.reload();
    await expect(page.locator(".notes-off")).toBeVisible({ timeout: 10000 });
    await page.click(".note-card");
    await expect(page.locator("#neTitle")).toHaveJSProperty("readOnly", true);
    await expect(page.locator("#neSave")).toBeHidden();
    await page.locator(".ni", { hasText: "Хлеб" }).click({ force: true });
    await expect(page.locator("#neText")).toHaveValue("[ ] Хлеб");
  });
});

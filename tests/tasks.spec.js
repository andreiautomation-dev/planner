const { test, expect, day } = require("./helpers");

test.describe("задачи", () => {
  test("старые задачи получают ID одним запросом, новые сразу", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"] = [["Задача", "Проект", "Срок", "Приоритет", "Статус"], ["Проверить шкаф", "Линия 2", day(0), "Средний", "В работе"], ["Акт", "", day(1), "Высокий", "Ждёт"]];
    await app.open();
    await expect.poll(() => sheet.sheets["Задачи"][0][5]).toBe("ID");
    const ids = sheet.tasks().map((t) => t.ID);
    expect(ids.every((x) => /^t[0-9a-z]+$/.test(x))).toBe(true);
    expect(new Set(ids).size).toBe(2);

    await page.click("#addBtn");
    await page.fill("#fTitle", "новая задача");
    await page.click("#fSave");
    await expect.poll(() => sheet.tasks().length).toBe(3);
    const t = sheet.tasks()[2];
    expect(t["Задача"]).toBe("Новая задача"); // first letter capitalised
    expect(t["Статус"]).toBe("В работе");
    expect(t.ID).toMatch(/^t/);
    await page.reload();
    expect(sheet.calls.filter((c) => c === "update_values").length).toBe(1); // IDs are written once
  });

  test("«Сделано» ставит статус и дату, «Отменить» возвращает", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(["Калибровка PT-101", "Насосная", day(0), "Средний", "В работе", "", "", "", "t1"]);
    await app.open();
    const open = await app.openTask("Калибровка PT-101");
    await open.locator("button", { hasText: "Сделано" }).click();
    await expect.poll(() => sheet.tasks()[0]["Статус"]).toBe("Готово");
    expect(sheet.tasks()[0]["Выполнено"]).toBe(day(0));
    await page.click("#toastBtn");
    await expect.poll(() => sheet.tasks()[0]["Статус"]).toBe("В работе");
    expect(sheet.tasks()[0]["Выполнено"]).toBe("");
  });

  test("из двух одинаковых задач меняется именно открытая (по ID)", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(["Купить кабель", "Линия", day(0), "Средний", "В работе", "", "", "", "t1"]);
    sheet.sheets["Задачи"].push(["Купить кабель", "Линия", day(0), "Средний", "В работе", "вторая копия", "", "", "t2"]);
    await app.open();
    await page.locator(".task", { hasText: "вторая копия" }).click();
    await page.locator(".task.open button", { hasText: "Сделано" }).click();
    await expect.poll(() => sheet.tasks()[1]["Статус"]).toBe("Готово");
    expect(sheet.tasks()[0]["Статус"]).toBe("В работе");
  });

  test("«На завтра»: сегодняшняя на завтра, завтрашняя на +1 день", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(["Сегодняшняя", "", day(0), "Средний", "В работе", "", "", "", "t1"]);
    sheet.sheets["Задачи"].push(["Завтрашняя", "", day(1), "Средний", "В работе", "", "", "", "t2"]);
    await app.open();
    await (await app.openTask("Сегодняшняя")).locator("button", { hasText: "На завтра" }).click();
    await expect.poll(() => sheet.tasks()[0]["Срок"]).toBe(day(1));
    await (await app.openTask("Завтрашняя")).locator("button", { hasText: "На завтра" }).click();
    await expect.poll(() => sheet.tasks()[1]["Срок"]).toBe(day(2));
  });

  test("закрытая задача после «На завтра» снова «В работе»", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(["Готовая", "", day(-1), "Средний", "Готово", "", day(-1), "", "t1"]);
    await app.open();
    await page.locator("#filters > *").nth(5).click(); // «Все»
    await app.task("Готовая").click();
    await app.task("Готовая").locator("button", { hasText: "На завтра" }).click();
    await expect.poll(() => sheet.tasks()[0]["Статус"]).toBe("В работе");
    expect(sheet.tasks()[0]["Срок"]).toBe(day(1));
    expect(sheet.tasks()[0]["Выполнено"]).toBe("");
  });

  test("«Удалить» убирает строку сразу, «Отменить» возвращает", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(["Первая", "", day(0), "Средний", "В работе", "", "", "", "t1"]);
    sheet.sheets["Задачи"].push(["Вторая", "", day(0), "Средний", "В работе", "", "", "", "t2"]);
    await app.open();
    await (await app.openTask("Первая")).locator("button", { hasText: "Удалить" }).click();
    await expect.poll(() => sheet.tasks().map((t) => t["Задача"])).toEqual(["Вторая"]);
    await expect(page.locator(".task.open")).toHaveCount(0); // no other task opens by itself
    await page.click("#toastBtn");
    await expect.poll(() => sheet.tasks().map((t) => t["Задача"]).sort()).toEqual(["Вторая", "Первая"]);
    expect(sheet.tasks().find((t) => t["Задача"] === "Первая").ID).toBe("t1");
  });

  test("«Изменить» сохраняет новое название", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(["Старое название", "", day(0), "Средний", "В работе", "", "", "", "t1"]);
    await app.open();
    await (await app.openTask("Старое название")).locator("button", { hasText: "Изменить" }).click();
    await page.fill("#fTitle", "Новое название");
    await page.click("#fSave");
    await expect.poll(() => sheet.tasks()[0]["Задача"]).toBe("Новое название");
    expect(sheet.tasks()[0].ID).toBe("t1");
  });

  test("«Дублировать» открывает форму и создаёт вторую задачу с новым ID", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(["Обход линии", "Линия 2", day(0), "Высокий", "Ждёт", "", "", "2", "t1"]);
    await app.open();
    await (await app.openTask("Обход линии")).locator("button", { hasText: "Дублировать" }).click();
    await expect(page.locator("#fStatus")).toHaveValue("В работе");
    await page.click("#fSave");
    await expect.poll(() => sheet.tasks().length).toBe(2);
    const [a, b] = sheet.tasks();
    expect(b["Задача"]).toBe("Обход линии");
    expect(b["Проект"]).toBe("Линия 2");
    expect(b.ID).not.toBe(a.ID);
  });

  test("системная «Назад» закрывает форму, а не приложение", async ({ page, app }) => {
    await app.open();
    await page.click("#addBtn");
    await expect(page.locator("#addForm")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#addForm")).toBeHidden();
    expect(page.url()).toContain("index.html");
  });
});

// Nothing the user wrote may be lost or land in another row: quick deletes, lost connection, two devices, lost answers.
const { test, expect, day, HEAD } = require("./helpers");

const row = (title, id, o = {}) => HEAD.map((h) => ({ "Задача": title, "Срок": day(0), "Приоритет": "Средний", "Статус": "В работе", ID: id, ...o })[h] ?? "");
const NHEAD = ["Заголовок", "Текст", "Изменено", "ID", "Закреплено"];
const titles = (sheet) => sheet.tasks().map((t) => t["Задача"]);
const btn = (loc, name) => loc.getByRole("button", { name, exact: false }).first();
const allFilter = (page) => page.click("#f-all");
const menu = async (page, id) => { await page.click("#moreBtn"); await page.click(id); };
async function edit(page, app, title, fill) {
  await (await app.openTask(title)).locator("button", { hasText: "Изменить" }).click();
  await expect(page.locator("#fTitle")).toBeFocused(); // the form moves the focus there itself a moment after opening
  await fill(); await page.click("#fSave");
}

test.describe("сохранность задач", () => {
  test("1: два быстрых удаления убирают именно эти две задачи", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Alpha", "a"), row("Beta", "b"), row("Gamma", "c"), row("Delta", "d"));
    await app.open(); await expect(page.locator(".task")).toHaveCount(4);
    sheet.delay = 300;
    await (await app.openTask("Alpha")).locator(".del-t").click();
    await app.task("Gamma").click();
    await app.task("Gamma").locator(".del-t").click();
    await expect.poll(() => titles(sheet)).toEqual(["Beta", "Delta"]);
    await expect(page.locator(".task")).toHaveCount(2);
    await expect(app.task("Delta")).toBeVisible();
  });

  test("2: задачи, добавленные без связи, остаются в списке и записываются по «Повторить»", async ({ page, app, sheet }) => {
    await app.open(); await expect(page.locator("#list")).toContainText("пока нет задач");
    sheet.fail = true;
    for (const t of ["Первая", "Вторая"]) { await page.click("#addBtn"); await page.fill("#fTitle", t); await page.click("#fSave"); await expect(app.task(t).locator(".unsv")).toContainText("не записано"); }
    await page.reload(); // the app was closed by the phone
    await expect(page.locator(".task.unsaved")).toHaveCount(2);
    sheet.fail = false;
    await page.reload();
    await expect(page.locator("#sub")).toContainText("Обновлено");
    await expect(page.locator(".task.unsaved")).toHaveCount(2);
    await app.task("Первая").locator(".unsv button", { hasText: "Повторить" }).click();
    await expect.poll(() => titles(sheet)).toEqual(["Первая"]);
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    await app.task("Вторая").locator(".unsv button", { hasText: "Удалить" }).click();
    await expect(page.locator(".task")).toHaveCount(1);
    await page.reload(); await expect(page.locator(".task")).toHaveCount(1);
    expect(titles(sheet)).toEqual(["Первая"]);
  });

  test("3: правка заметки не возвращает старый статус", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Шкаф", "a"));
    await app.open(); await expect(page.locator(".task")).toHaveCount(1);
    Object.assign(sheet.sheets["Задачи"][1], { 4: "Готово", 6: day(0) }); // the phone
    await edit(page, app, "Шкаф", () => page.fill("#fNote", "Сверить схему"));
    await expect.poll(() => sheet.tasks()[0]["Заметка"]).toBe("Сверить схему");
    expect(sheet.tasks()[0]).toMatchObject({ "Статус": "Готово", "Выполнено": day(0) });
    await allFilter(page); await expect(page.locator(".task.done")).toHaveCount(1); // the screen shows the sheet
  });

  for (const mine of [true, false]) {
    test("3: одно поле изменено на двух устройствах, оставить " + (mine ? "моё" : "из таблицы"), async ({ page, app, sheet }) => {
      sheet.sheets["Задачи"].push(row("Шкаф", "a", { "Заметка": "Было" }));
      await app.open(); await expect(page.locator(".task")).toHaveCount(1);
      sheet.sheets["Задачи"][1][5] = "С телефона";
      await edit(page, app, "Шкаф", async () => { await page.fill("#fNote", "С компьютера"); await page.fill("#fHours", "2"); });
      const card = page.locator(".notice.ask");
      await expect(card).toContainText("Сейчас в таблице: Заметка: С телефона. У вас: Заметка: С компьютера.");
      expect(sheet.tasks()[0]["Заметка"]).toBe("С телефона");
      await btn(card, mine ? "Оставить моё" : "Оставить из таблицы").click();
      await expect.poll(() => sheet.tasks()[0]["Часы"]).toBe("2");
      expect(sheet.tasks()[0]["Заметка"]).toBe(mine ? "С компьютера" : "С телефона");
      await expect(card).toHaveCount(0);
    });
  }

  test("6: ответ потерялся, повтор не создаёт вторую задачу", async ({ page, app, sheet }) => {
    await app.open(); await expect(page.locator("#list")).toContainText("пока нет задач");
    sheet.loseAnswer = "add_row";
    await page.click("#addBtn"); await page.fill("#fTitle", "Кабель"); await page.click("#fSave");
    await app.task("Кабель").locator(".unsv button", { hasText: "Повторить" }).click();
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
    await expect(app.toast()).toContainText("добавлена");
    expect(titles(sheet)).toEqual(["Кабель"]);
  });

  test("6: задача дошла без ответа, «Обновить» снимает пометку", async ({ page, app, sheet }) => {
    await app.open(); await expect(page.locator("#list")).toContainText("пока нет задач");
    sheet.loseAnswer = "add_row";
    await page.click("#addBtn"); await page.fill("#fTitle", "Кабель"); await page.click("#fSave");
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    await menu(page, "#refresh");
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
    await expect(page.locator(".task")).toHaveCount(1);
  });

  test("7: «Обновить» во время записи ждёт её конца", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Шкаф", "a"));
    await app.open(); await expect(page.locator(".task")).toHaveCount(1); await allFilter(page);
    sheet.delay = 200;
    await page.click("#addBtn"); await page.fill("#fTitle", "Новая"); await page.click("#fSave");
    await (await app.openTask("Шкаф")).locator("button", { hasText: "Сделано" }).click();
    sheet.log.length = 0;
    await menu(page, "#refresh");
    const seen = new Set();
    for (let i = 0; i < 25; i++) { seen.add(await page.locator(".task").count()); await page.waitForTimeout(50); }
    expect([...seen]).toEqual([2]);
    await expect(page.locator(".task.done")).toHaveCount(1);
    const reads = sheet.log.map((x) => x.tool);
    expect(reads.lastIndexOf("get_values")).toBeGreaterThan(reads.lastIndexOf("save_row"));
  });

  test("7: запись, начатая во время чтения, не затирается старым списком", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Шкаф", "a"));
    await app.open(); await expect(page.locator(".task")).toHaveCount(1); await allFilter(page);
    await app.openTask("Шкаф");
    sheet.delay = 300;
    await menu(page, "#refresh");
    await page.waitForTimeout(350); // the old list is on its way back
    await app.task("Шкаф").locator("button", { hasText: "Сделано" }).click();
    for (let i = 0; i < 20; i++) { expect(await page.locator(".task.done").count()).toBe(1); await page.waitForTimeout(50); }
  });

  test("8: повтор архива после потерянного ответа не создаёт дублей", async ({ page, app, sheet }) => {
    const old = { "Срок": day(-40), "Статус": "Готово", "Выполнено": day(-40) };
    sheet.sheets["Задачи"].push(row("Старая", "a", old), row("Свежая", "b"), row("Старая 2", "c", old));
    // cut off after copying: the copy is there, the task was not deleted
    sheet.sheets["Архив"] = [[...HEAD, "В архиве"], [...row("Старая", "a", old), day(0)]];
    await app.open(); await page.click("#vizToggle");
    await page.click("#archGo"); await page.click("#archGo");
    await expect.poll(() => titles(sheet)).toEqual(["Свежая"]);
    expect(sheet.sheets["Архив"].slice(1).map((r) => r[0])).toEqual(["Старая", "Старая 2"]);
    await expect(app.toast()).toContainText("В архив перенесено: 2");
  });

  test("9 и 23: ID получают только пустые ячейки и копии строк, отметка попадает в свою задачу", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("A", "a"), row("B", ""), row("C", "c"), row("D", "d"), row("C копия", "c"));
    sheet.delay = 100;
    await app.open(); await expect(page.locator(".task")).toHaveCount(5);
    await (await app.openTask("A")).locator(".del-t").click();
    await app.task("D").click(); await app.task("D").locator("button", { hasText: "Сделано" }).click();
    await expect.poll(() => sheet.tasks().map((t) => t["Задача"] + ":" + t["Статус"])).toEqual(["B:В работе", "C:В работе", "D:Готово", "C копия:В работе"]);
    await expect.poll(() => new Set(sheet.tasks().map((t) => t.ID)).size).toBe(4);
    const id = Object.fromEntries(sheet.tasks().map((t) => [t["Задача"], t.ID]));
    expect(id).toMatchObject({ C: "c", D: "d" });
    expect(id.B).toMatch(/^t/);
  });

  test("10: «Отменить» возвращает прежнюю дату выполнения", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Акт", "a", { "Статус": "Готово", "Выполнено": day(-16) }));
    await app.open(); await allFilter(page);
    await (await app.openTask("Акт")).locator("select").selectOption("В работе");
    await expect.poll(() => sheet.tasks()[0]["Выполнено"]).toBe("");
    await page.click("#toastBtn");
    await expect.poll(() => sheet.tasks()[0]).toMatchObject({ "Статус": "Готово", "Выполнено": day(-16) });
  });

  test("11: правка давно готовой задачи не меняет дату на экране", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Акт", "a", { "Срок": day(-16), "Статус": "Готово", "Выполнено": day(-16) }));
    await app.open(); await allFilter(page);
    await edit(page, app, "Акт", () => page.fill("#fNote", "Подписан"));
    await expect.poll(() => sheet.tasks()[0]["Заметка"]).toBe("Подписан");
    await expect(page.locator(".task.saving")).toHaveCount(0);
    await expect(page.locator(".late-done")).toHaveCount(0);
    expect(sheet.tasks()[0]["Выполнено"]).toBe(day(-16));
  });

  test("12: непонятный срок не стирается, год из двух цифр читается", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Отчёт", "a", { "Срок": "до Нового года" }), row("План", "b", { "Срок": "15.01.27" }));
    await app.open();
    await edit(page, app, "Отчёт", () => page.fill("#fNote", "Черновик"));
    await expect.poll(() => sheet.tasks()[0]["Заметка"]).toBe("Черновик");
    expect(sheet.tasks()[0]["Срок"]).toBe("до Нового года");
    await expect(app.task("План").locator(".due-chip b")).toHaveText("15.01.27");
    await (await app.openTask("План")).locator("button", { hasText: "Изменить" }).click();
    await expect(page.locator("#fDue")).toHaveValue("2027-01-15");
  });

  test("старый скрипт: ничего не удаляет и просит обновить Code.gs", async ({ page, app, sheet }) => {
    sheet.oldScript = true;
    sheet.sheets["Задачи"].push(row("A", "a"));
    await app.open();
    await (await app.openTask("A")).locator(".del-t").click();
    await expect(page.locator(".notice.ask")).toContainText("Скрипт таблицы старый");
    expect(titles(sheet)).toEqual(["A"]);
  });
});

test.describe("сохранность заметок", () => {
  const notes = (sheet) => sheet.sheets["Заметки"].slice(1).map((r) => [r[0], r[1]]);
  const hide = (page) => page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });
  const list = (text) => [NHEAD, ["Покупки", text, "21.12.2026 09:00", "n1", ""]];

  test("1: два быстрых удаления", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ...[1, 2, 3, 4, 5].map((i) => ["Заметка " + i, "т", "21.12.2026 09:00", "n" + i, ""])];
    await app.open("notes"); await expect(page.locator(".note-card")).toHaveCount(5);
    sheet.delay = 200;
    for (const i of [1, 3]) { await page.locator(".note-card", { hasText: "Заметка " + i }).click(); await page.click("#neDel"); }
    await expect.poll(() => notes(sheet).map((n) => n[0])).toEqual(["Заметка 2", "Заметка 4", "Заметка 5"]);
  });

  test("4: при открытии видна свежая версия с другого устройства", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = list("[ ] Кабель");
    await app.open("notes"); await expect(page.locator(".note-card")).toHaveCount(1);
    sheet.sheets["Заметки"][1][1] = "[ ] Кабель\n[ ] Предохранители";
    await page.click(".note-card");
    await expect(page.locator(".ni")).toHaveCount(2);
    await page.locator(".ni", { hasText: "Кабель" }).click(); await page.click("#neBack");
    await expect.poll(() => notes(sheet)).toEqual([["Покупки", "[x] Кабель\n[ ] Предохранители"]]);
  });

  test("4: одновременная правка сохраняет обе версии", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = list("[ ] Кабель");
    await app.open("notes"); await page.click(".note-card");
    await page.locator(".ni", { hasText: "Кабель" }).click();
    sheet.sheets["Заметки"][1][1] = "[ ] Кабель\n[ ] Предохранители";
    await page.click("#neBack");
    await expect.poll(() => notes(sheet)).toEqual([["Покупки", "[ ] Кабель\n[ ] Предохранители"], ["Покупки (копия)", "[x] Кабель"]]);
    await expect(page.locator(".notice.ask")).toContainText("Сохранены обе версии");
    await expect(page.locator(".note-card")).toHaveCount(2);
  });

  test("4: «Обновить» перечитывает и заметки", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = list("[ ] Кабель");
    await app.open("notes"); await expect(page.locator(".note-card")).toContainText("Кабель");
    sheet.sheets["Заметки"][1][1] = "[ ] Клеммы";
    await page.evaluate(() => document.getElementById("refresh").click());
    await expect(page.locator(".note-card")).toContainText("Клеммы");
  });

  test("5: новая заметка сохраняется при уходе в фон, дальше правится та же", async ({ page, app, sheet }) => {
    await app.open("notes"); await page.click("#noteAdd");
    await page.fill("#neTitle", "Идея"); await page.fill("#neText", "раз");
    await hide(page);
    await expect.poll(() => (sheet.sheets["Заметки"] || []).length).toBe(2);
    await page.fill("#neText", "раз два"); await page.click("#neBack");
    await expect.poll(() => notes(sheet)).toEqual([["Идея", "раз два"]]);
  });

  test("заметка без связи не теряется после закрытия приложения", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = list("[ ] Кабель");
    await app.open("notes"); await page.click(".note-card"); await page.waitForTimeout(200);
    sheet.fail = true;
    await page.locator(".ni", { hasText: "Кабель" }).click(); await page.click("#neBack");
    await expect(page.locator(".note-unsv")).toContainText("не записано");
    sheet.fail = false; await page.reload();
    await expect(page.locator(".notes-off")).toHaveCount(0);
    await page.locator(".note-unsv button", { hasText: "Повторить" }).click();
    await expect.poll(() => notes(sheet)).toEqual([["Покупки", "[x] Кабель"]]);
    await expect(page.locator(".note-unsv")).toHaveCount(0);
  });
});

// Second independent review (app 58, script 5): findings 28, 30–39. Finding 29 stays as it is (user's choice).
const fs = require("fs"), path = require("path"), vm = require("vm");
const { test, expect, day, FakeSheet, HEAD } = require("./helpers");

const NHEAD = ["Заголовок", "Текст", "Изменено", "ID", "Закреплено"];
const row = (t, id, more = {}) => { const r = [t, more.proj || "", day(more.due || 0), "Средний", "В работе", more.note || "", "", more.hours || "", id]; return r; };
const back = (page) => page.evaluate(() => history.back());
const hide = (page) => page.evaluate(() => { Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" }); document.dispatchEvent(new Event("visibilitychange")); });

test.describe("заметки", () => {
  test("28: правка пункта сохраняется системной «Назад» и при уходе в фон", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Покупки", "[ ] Хлеб\n[ ] Соль", "", "n1", ""]];
    await app.open("notes");
    await page.click(".note-card");
    await page.locator(".ni", { hasText: "Хлеб" }).click({ button: "right" });
    await expect(page.locator(".ni-in")).toBeFocused();
    await page.fill(".ni-in", "Хлеб белый");
    await back(page);
    await expect(page.locator("#noteEd")).toBeHidden();
    await expect.poll(() => sheet.sheets["Заметки"][1][1]).toBe("[ ] Хлеб белый\n[ ] Соль");

    await page.click(".note-card");
    await page.locator(".ni", { hasText: "Соль" }).click({ button: "right" });
    await expect(page.locator(".ni-in")).toBeFocused();
    await page.fill(".ni-in", "Соль крупная");
    await hide(page);
    await expect.poll(() => sheet.sheets["Заметки"][1][1]).toBe("[ ] Хлеб белый\n[ ] Соль крупная");
  });

  test("31: заметки без ID и с повтором ID получают свои номера, удаляется нужная строка", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Клапаны", "a", "", "", ""], ["Насосы", "b", "", "", ""], ["Дубль", "c", "", "n1", ""], ["Дубль копия", "d", "", "n1", ""]];
    await app.open("notes");
    await expect(page.locator(".note-card")).toHaveCount(4);
    const ids = () => sheet.sheets["Заметки"].slice(1).map((r) => r[3]);
    await expect.poll(() => new Set(ids().filter(Boolean)).size).toBe(4);
    expect(ids()[2]).toBe("n1"); // the first one keeps its number
    await page.locator(".note-card", { hasText: "Насосы" }).click();
    await page.click("#neDel");
    await expect.poll(() => sheet.sheets["Заметки"].slice(1).map((r) => r[0])).toEqual(["Клапаны", "Дубль", "Дубль копия"]);
  });

  test("31: со старым скриптом заметка без ID только читается и не удаляется", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Клапаны", "a", "", "", ""], ["Насосы", "b", "", "", ""]];
    const orig = sheet.handle.bind(sheet);
    sheet.handle = (tool, input) => (tool === "fill_ids" ? { filled: 0 } : orig(tool, input));
    await app.open("notes");
    await page.locator(".note-card", { hasText: "Насосы" }).click();
    await expect(page.locator("#neErr")).toContainText("нет своего номера");
    await expect(page.locator("#neDel")).toBeHidden();
    await expect(page.locator("#neTitle")).toHaveJSProperty("readOnly", true);
  });

  test("32: пустая заметка: вторая «Назад» не закрывает приложение", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD, ["Старая", "текст", "", "n1", ""]];
    await app.open("notes");
    await page.click(".note-card");
    await page.fill("#neTitle", ""); await page.fill("#neText", "");
    await back(page);
    await expect(page.locator("#neErr")).toContainText("Заметка пустая");
    await back(page);
    await page.waitForTimeout(200);
    expect(page.url()).toContain("planner.test");
    await expect(page.locator("#noteEd")).toBeVisible();
    await page.fill("#neTitle", "Новая");
    await back(page);
    await expect(page.locator("#noteEd")).toBeHidden();
    await expect.poll(() => sheet.sheets["Заметки"][1][0]).toBe("Новая");
  });

  test("36: «Повторить» без связи не ссылается на «Обновить»", async ({ page, app, sheet }) => {
    sheet.sheets["Заметки"] = [NHEAD];
    await app.open("notes");
    sheet.fail = true;
    await page.click("#noteAdd"); await page.fill("#neTitle", "Без связи"); await page.click("#neSave");
    await expect(page.locator(".note-unsv")).toBeVisible();
    await page.evaluate(() => { notes.offline = true; });
    await page.locator(".note-unsv button", { hasText: "Повторить" }).click();
    await expect(app.toast()).toHaveText("Нет связи с таблицей. Нажмите «Повторить», когда связь появится.");
    sheet.fail = false; // the connection is back: the same button reads the sheet and writes
    await page.locator(".note-unsv button", { hasText: "Повторить" }).click();
    await expect.poll(() => sheet.sheets["Заметки"].slice(1).map((r) => r[0])).toEqual(["Без связи"]);
    await expect(page.locator(".note-unsv")).toHaveCount(0);
  });
});

test.describe("задачи", () => {
  test("30: правка задачи без связи хранится в браузере и после перезапуска", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Проверить ПЛК", "t1"));
    await app.open();
    let t = await app.openTask("Проверить ПЛК");
    await t.getByRole("button", { name: "Изменить" }).click();
    sheet.fail = true;
    await page.fill("#fNote", "Длинная заметка по пуску");
    await page.click("#fSave");
    await expect(page.locator(".task.unsaved")).toContainText("Длинная заметка по пуску");
    await page.reload();
    await expect(page.locator(".task.unsaved")).toContainText("Длинная заметка по пуску");
    sheet.fail = false;
    await page.reload();
    await expect(page.locator(".task.unsaved")).toContainText("Длинная заметка по пуску");
    await page.locator(".unsv button", { hasText: "Повторить" }).click();
    await expect.poll(() => sheet.tasks()[0]["Заметка"]).toBe("Длинная заметка по пуску");
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
    // the browser forgets the change once the sheet's answer arrives
    await expect.poll(() => page.evaluate(() => localStorage.getItem("planner.edits.v1"))).toBe("[]");
    await expect(page.locator(".task.saving")).toHaveCount(0);
  });

  test("30: «Сделано» без связи и «Отменить» возвращает как в таблице", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Шкаф", "t1"));
    await app.open();
    const t = await app.openTask("Шкаф");
    sheet.fail = true;
    await t.getByRole("button", { name: "Сделано" }).click();
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    sheet.fail = false;
    await page.locator(".unsv button", { hasText: "Отменить" }).click();
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
    await expect(page.locator(".task", { hasText: "Шкаф" })).not.toHaveClass(/done/);
    expect(sheet.tasks()[0]["Статус"]).toBe("В работе");
  });

  test("30: изменение дошло, ответ потерян: после чтения пометка уходит сама", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Насос", "t1"));
    await app.open();
    const t = await app.openTask("Насос");
    sheet.loseAnswer = "save_row";
    await t.getByRole("button", { name: "На завтра" }).click();
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    await page.evaluate(() => load());
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
    expect(sheet.tasks()[0]["Срок"]).toBe(day(1));
  });

  test("30: «Отменить» возвращает и дату выполнения; дошедшая запись тоже отменяется в таблице", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(["Готовая", "", day(0), "Средний", "Готово", "", day(-10), "", "t1"], row("Шкаф", "t2"));
    await app.open(); await page.click("#f-all");
    sheet.fail = true;
    await page.evaluate(() => setStatus(state.tasks[0], "В работе"));
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    sheet.fail = false;
    await page.locator(".unsv button", { hasText: "Отменить" }).click();
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
    expect(await page.evaluate(() => [state.tasks[0]["Статус"], state.tasks[0]["Выполнено"]])).toEqual(["Готово", day(-10)]);
    expect(sheet.tasks()[0]).toMatchObject({ "Статус": "Готово", "Выполнено": day(-10) });

    sheet.loseAnswer = "save_row"; // written, but the answer is lost
    await page.evaluate(() => setStatus(state.tasks[1], "Готово"));
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    expect(sheet.tasks()[1]["Статус"]).toBe("Готово");
    await page.locator(".unsv button", { hasText: "Отменить" }).click();
    await expect.poll(() => sheet.tasks()[1]["Статус"]).toBe("В работе");
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
  });

  test("30: отмена без связи хранится как отмена: второго «Отменить» нет, после чтения пишется сама", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Шкаф", "t1"));
    await app.open();
    sheet.loseAnswer = "save_row"; // «Готово» reached the sheet, only the answer was lost
    await page.evaluate(() => setStatus(state.tasks[0], "Готово"));
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    sheet.fail = true;
    await page.locator(".unsv button", { hasText: "Отменить" }).click();
    await expect(page.locator(".unsv button", { hasText: "Повторить" })).toHaveCount(1);
    await expect(page.locator(".unsv button", { hasText: "Отменить" })).toHaveCount(0);
    expect(sheet.tasks()[0]["Статус"]).toBe("Готово");
    sheet.fail = false;
    await page.evaluate(() => load());
    await expect.poll(() => sheet.tasks()[0]["Статус"]).toBe("В работе");
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
  });

  test("30: отмена, а то же поле изменили на другом устройстве: остаётся версия таблицы", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Шкаф", "t1", { note: "старое" }));
    await app.open();
    sheet.fail = true;
    await page.evaluate(() => writeTask(state.tasks[0], { "Заметка": "моё" }, { msg: "ок" }));
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    sheet.fail = false; sheet.sheets["Задачи"][1][5] = "с телефона";
    await page.locator(".unsv button", { hasText: "Отменить" }).click();
    await expect(app.toast()).toHaveText("Задачу уже изменили на другом устройстве: оставлено то, что в таблице");
    await expect(page.locator(".notice.ask")).toHaveCount(0);
    expect(sheet.tasks()[0]["Заметка"]).toBe("с телефона");
    expect(await page.evaluate(() => state.tasks[0]["Заметка"])).toBe("с телефона");
  });

  test("30: задачу удалили на другом устройстве: незаписанная правка показана текстом", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Шкаф", "t1"), row("Другая", "t2"));
    await app.open();
    sheet.fail = true;
    await page.evaluate(() => writeTask(state.tasks[0], { "Заметка": "длинный текст" }, { msg: "ок" }));
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    sheet.sheets["Задачи"].splice(1, 1); sheet.fail = false;
    await page.evaluate(() => load());
    await expect(page.locator(".notice.ask")).toContainText("Задачу «Шкаф» удалили на другом устройстве. Ваше изменение не записано: Заметка: длинный текст.");
    expect(await page.evaluate(() => localStorage.getItem("planner.edits.v1"))).toBe("[]");
  });

  test("30: дата в таблице без нуля: дошедшая правка не остаётся «не записано»", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Насос", "t1"));
    await app.open();
    sheet.loseAnswer = "save_row";
    await page.evaluate(() => writeTask(state.tasks[0], { "Срок": "03.12.2026" }, { msg: "ок" }));
    await expect(page.locator(".task.unsaved")).toHaveCount(1);
    sheet.sheets["Задачи"][1][2] = "3.12.2026";
    await page.evaluate(() => load());
    await expect(page.locator(".task.unsaved")).toHaveCount(0);
  });

  test("37: проект из фильтра подставляется в новую задачу", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("А", "t1", { proj: "Цех" }), row("Б", "t2", { proj: "Дом" }));
    await app.open();
    await page.selectOption("#project", "Цех");
    await page.click("#addBtn");
    await expect(page.locator("#fProjSel")).toHaveValue("Цех");
    await page.fill("#fTitle", "В");
    await page.click("#fSave");
    await expect.poll(() => sheet.tasks().map((x) => x["Проект"])).toEqual(["Цех", "Дом", "Цех"]);
    await page.click("#addBtn"); await page.click("#fCancel");
    await page.selectOption("#project", "");
    await page.click("#addBtn");
    await expect(page.locator("#fProjSel")).toHaveValue(""); // the filter is off again: no project
  });
});

test.describe("EN", () => {
  test.use({ lang: "en" });
  test("39: текст пользователя не переводится, «Без проекта» и причина ошибки переводятся", async ({ page, app, sheet }) => {
    sheet.sheets["Задачи"].push(row("Task one", "t1", { note: "Проект", hours: "2" }), row("Task two", "t2"));
    sheet.sheets["Заметки"] = [NHEAD, ["Задачи", "[ ] Готово\n[x] Bread", "", "n1", ""]];
    await app.open();
    await expect(page.locator(".info-l").first()).toHaveText("2 h · Проект");
    await page.click("#vizToggle");
    await expect(page.locator(".pn", { hasText: "No project" })).toHaveCount(1);
    await page.click("#vizToggle");
    const t = await app.openTask("Task two");
    sheet.fail = true;
    await page.evaluate(() => actionError({ code: "network" }, {}));
    await expect(page.locator("#notice")).toContainText("(no answer from the script)");
    sheet.fail = false;
    await page.click("#tabNotes");
    await expect(page.locator(".note-card .nc-title")).toHaveText("Задачи");
    await expect(page.locator(".note-card .nc-text")).toHaveText("Готово");
    await page.click(".note-card");
    await expect(page.locator(".ni-t").first()).toHaveText("Готово");
  });
});

// ---------- Code.gs ----------
const CODE = fs.readFileSync(path.join(__dirname, "../apps-script/Code.gs"), "utf8");
test.describe("Code.gs", () => {
  test("31: fill_ids раздаёт номера заметкам и не трогает задачи", () => {
    const s = new FakeSheet({ "Задачи": [HEAD.slice(), ["Т", "", "", "", "", "", "", "", "t1"]], "Заметки": [NHEAD, ["А", "a", "", "", ""], ["Б", "b", "", "n1", ""], ["В", "c", "", "n1", ""]] });
    expect(s.handle("fill_ids", { sheet: "Заметки" }).filled).toBe(2);
    const ids = s.sheets["Заметки"].slice(1).map((r) => r[3]);
    expect(ids[1]).toBe("n1");
    expect(new Set(ids).size).toBe(3);
    expect(ids[0]).toMatch(/^n/);
    expect(s.sheets["Задачи"][1][8]).toBe("t1");
    expect(new FakeSheet({ "Задачи": [HEAD.slice()] }).handle("fill_ids", { sheet: "Заметки" })).toEqual({ filled: 0 });
    expect(s.handle("ping", {}) && s.ctx.SCRIPT_VERSION).toBe(6);
  });

  const gas = (rows, code) => {
    const props = { TOKEN: "k".repeat(40) }, sent = [];
    const sheet = { getLastRow: () => rows.length, getLastColumn: () => Math.max(...rows.map((r) => r.length)),
      getRange: (r, c, nr = 1, nc = 1) => ({ getDisplayValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => String((rows[r - 1 + i] || [])[c - 1 + j] ?? ""))) }) };
    const ctx = vm.createContext({
      Utilities: { formatDate: () => "20261221", getUuid: () => require("crypto").randomUUID(), DigestAlgorithm: {}, computeDigest: () => new Array(32).fill(1), newBlob: (s) => ({ getBytes: () => Array.from(Buffer.from(s)) }), base64EncodeWebSafe: (v) => Buffer.from(v.map((b) => b & 255)).toString("base64") },
      PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; } }) },
      UrlFetchApp: { fetch: (u) => { sent.push(u); return { getResponseCode: () => code(u) }; } },
      SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => (n === "Задачи" ? sheet : null) }) },
      BigInt, JSON, Math, Date, String, Number,
    });
    vm.runInContext(CODE, ctx);
    ctx.vapid_ = () => ({ d: BigInt(5), pub: "pub" }); ctx.jwt_ = () => "jwt"; // the signature is checked in codegs.spec.js
    return { ctx, props, sent };
  };

  test("34: сбой сети у одного телефона не мешает остальным", () => {
    const g = gas([HEAD, ["Сегодня", "", "21.12.2026", "", "В работе", "", "", "", "t1"]], (u) => { if (u.includes("bad")) throw new Error("DNS error"); return 201; });
    g.props.PUSH_SUBS = JSON.stringify([{ e: "https://push.example/bad", s: "1" }, { e: "https://push.example/ok", s: "2" }]);
    expect(() => g.ctx.morningPush()).not.toThrow();
    expect(g.sent).toEqual(["https://push.example/bad", "https://push.example/ok"]);
    expect(JSON.parse(g.props.PUSH_SUBS)).toHaveLength(2); // the failed phone is tried again tomorrow
  });

  test("35: заголовок не в первой строке: задачи на сегодня всё равно находятся", () => {
    const g = gas([["Планировщик задач"], [], HEAD, ["Сегодня", "", "21.12.2026", "", "В работе", "", "", "", "t1"], ["Старая", "", "19.12.2026", "", "Ждёт", "", "", "", "t2"]], () => 201);
    const s = g.ctx.summary_();
    expect([s.today, s.late, s.titles]).toEqual([1, 1, ["Старая", "Сегодня"]]);
  });
});

// ---------- sw.js ----------
test("33: касание уведомления открывает окно планировщика, а не другого приложения на том же сайте", async () => {
  const on = {}, done = [];
  const run = (wins) => {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../sw.js"), "utf8"), {
      self: { addEventListener: (t, f) => { on[t] = f; }, registration: { scope: "https://x.github.io/planner/" }, location: { origin: "https://x.github.io" },
        clients: { matchAll: async () => wins, openWindow: (u) => done.push("open " + u) } },
      caches: {}, fetch: () => {}, URL, Response, Request: function () {},
    });
    let p; on.notificationclick({ notification: { close() {} }, waitUntil: (x) => { p = x; } });
    return p;
  };
  await run([{ url: "https://x.github.io/naladchik/", focus: () => done.push("naladchik") }, { url: "https://x.github.io/planner/index.html", focus: () => done.push("planner") }]);
  expect(done).toEqual(["planner"]);
  done.length = 0;
  await run([{ url: "https://x.github.io/naladchik/", focus: () => done.push("naladchik") }]);
  expect(done).toEqual(["open https://x.github.io/planner/"]);
});

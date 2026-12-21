const { test, expect, day } = require("./helpers");

const ROWS = [["Задача", "Проект", "Срок", "Приоритет", "Статус", "Заметка", "Выполнено", "Часы", "ID"],
  ["Проверить шкаф ET200SP на линии 2 и сверить с исполнительной схемой", "Линия 2", day(-2), "Высокий", "В работе", "Длинная заметка к задаче для проверки переноса строк", "", "1,5", "t1"],
  ["Обновить проект PCS7 на ES", "Котельная", day(0), "Средний", "Ждёт", "", "", "2", "t2"],
  ["Калибровка датчика PT-101", "Насосная", day(-1), "Средний", "Готово", "", day(-1), "", "t3"],
  ["Проверка аварийных блокировок", "Насосная", day(-3), "Средний", "Не выполнено", "", "", "", "t4"],
  ["Купить кабель", "", "", "Низкий", "В работе", "", "", "", "t5"]];

for (const width of [320, 360]) {
  for (const scheme of ["light", "dark"]) {
    for (const lang of ["ru", "en"]) {
      test.describe(`${width} px, ${scheme}, ${lang}`, () => {
        test.use({ viewport: { width, height: 760 }, colorScheme: scheme, lang });
        test("все экраны без прокрутки вбок", async ({ page, app, sheet }) => {
          sheet.sheets["Задачи"] = ROWS.map((r) => r.slice());
          sheet.sheets["Заметки"] = [["Заголовок", "Текст", "Изменено", "ID", "Закреплено"], ["Покупки", "[ ] Хлеб\n[x] Молоко", "21.12.2026 09:00", "n1", "да"]];
          await app.open();
          await expect(page.locator(".task")).toHaveCount(3); // «Готово» и «Не выполнено» скрыты фильтром «Незавершённые»
          expect(await app.noHorizontalScroll(), "список").toBe(true);
          await app.task("Проверить шкаф").click();
          expect(await app.noHorizontalScroll(), "раскрытая задача").toBe(true);
          await page.click("#vizToggle");
          expect(await app.noHorizontalScroll(), "сводка").toBe(true);
          await page.click("#viewBtn");
          expect(await app.noHorizontalScroll(), "неделя").toBe(true);
          await page.click("#addBtn");
          expect(await app.noHorizontalScroll(), "форма").toBe(true);
          await page.click("#fCancel");
          await page.click("#tabNotes");
          await expect(page.locator(".note-card")).toHaveCount(1);
          await page.click(".note-card");
          expect(await app.noHorizontalScroll(), "заметка").toBe(true);
        });
      });
    }
  }
}

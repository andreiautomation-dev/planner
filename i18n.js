// Russian / English switch for the planner. The page is written in Russian; in English mode every
// interface text is translated on the fly as the page renders it. Task data (titles, notes, projects)
// is never translated, and values written to the sheet stay as they are («Готово», «Высокий» …).
(function () {
  "use strict";
  var KEY = "planner.lang";
  var lang = "ru";
  try { lang = localStorage.getItem(KEY) === "en" ? "en" : "ru"; } catch (e) {}

  function setLang(l) { try { localStorage.setItem(KEY, l); } catch (e) {} location.reload(); }

  function addSwitch() {
    var menu = document.getElementById("moreMenu") || document.querySelector(".actions");
    if (!menu || document.getElementById("langBtn")) return;
    var b = document.createElement("button");
    b.type = "button"; b.id = "langBtn"; b.className = "mitem lang-btn"; b.setAttribute("role", "menuitem");
    var code = document.createElement("span"); code.className = "lang-code"; code.textContent = lang === "en" ? "RU" : "EN";
    var name = document.createElement("span"); name.className = "ml"; name.textContent = lang === "en" ? "Русский" : "English";
    b.append(code, name);
    b.setAttribute("aria-label", lang === "en" ? "Переключить на русский" : "Switch to English");
    b.setAttribute("data-noi18n", "");
    b.addEventListener("click", function () { setLang(lang === "en" ? "ru" : "en"); });
    menu.insertBefore(b, menu.firstChild);
  }
  document.addEventListener("DOMContentLoaded", addSwitch);
  if (lang !== "en") return;

  document.documentElement.lang = "en";

  // ---------- exact texts ----------
  var D = {
    "Планировщик задач": "Task planner",
    "Задачи": "Tasks", "Ещё": "More", "Тема": "Theme", "Копия на завтра": "Copy to tomorrow", "Заметки": "Notes", "Раздел": "Section", "Поиск по заметкам": "Search notes", "Новая заметка": "New note", "Назад к заметкам": "Back to notes", "Заголовок": "Title", "Текст заметки": "Note text", "Сохранить": "Save", "Загружаю заметки…": "Loading notes…", "Заметки недоступны без связи с таблицей.": "Notes are unavailable without a connection to the sheet.", "Ничего не найдено.": "Nothing found.", "Заметок пока нет. Нажмите «+», чтобы написать первую.": "No notes yet. Tap «+» to write the first one.", "Без заголовка": "Untitled", "Заметка сохранена": "Note saved", "Заметка удалена": "Note deleted", "Заметка возвращена": "Note restored", "Заметка пустая: напишите заголовок или текст.": "The note is empty: write a title or text.", "Сделать списком": "Make a list", "Изменить пункт": "Edit item", "Пункты списка": "List items", "Не удалось обновить заметки: показана сохранённая копия.": "Could not refresh notes: showing the saved copy.", "Нет связи с таблицей: показана сохранённая копия, заметки можно только читать.": "No connection to the sheet: showing the saved copy, notes are read-only.", "Нет связи с таблицей: заметку можно только читать.": "No connection to the sheet: the note is read-only.", "Сделать задачей на сегодня?": "Make it a task for today?", "Создать задачу": "Create task", "Как текст": "As text", "Убрать отмеченные": "Remove ticked", "Отмеченные убраны": "Ticked items removed", "Новый пункт": "New item", "Добавить пункт": "Add item", "Удерживайте пункт, чтобы сделать из него задачу на сегодня.": "Hold an item to make it a task for today.", "Список пуст. Напишите пункт ниже или скажите его в микрофон.": "The list is empty. Type an item below or say it into the mic.", "Закрепить наверху": "Pin to top", "Открепить": "Unpin", "Закреплена": "Pinned", "Нет связи с таблицей: задачу сейчас не создать.": "No connection to the sheet: the task cannot be created now.", "В листе «Задачи» не хватает колонок. Добавьте задачу через «+».": "The «Задачи» sheet is missing columns. Add the task with «+».", "Не удалось загрузить заметки. Попробуйте ещё раз.": "Could not load notes. Try again.", "Нет связи с таблицей: заметки сейчас нельзя изменить.": "No connection to the sheet: notes cannot be changed now.", "Повторить": "Retry", "Перенести на завтра": "Move to tomorrow", "Перенесено на завтра": "Moved to tomorrow", "Удалить": "Delete", "Задача удалена": "Task deleted", "Задача возвращена": "Task restored", "На завтра": "Tomorrow", "Изменить": "Edit",
    "не записано": "not saved", "Закрыть": "Close", "Срок возвращён": "Date restored",
    "Оставить моё": "Keep mine", "Оставить из таблицы": "Keep the sheet's",
    "Нет связи: задача осталась в списке с пометкой «не записано»": "No connection: the task stays in the list marked «not saved»",
    "Нет связи: заметка осталась в списке с пометкой «не записано»": "No connection: the note stays in the list marked «not saved»",
    "Нет связи с таблицей. Нажмите «Обновить», когда связь появится.": "No connection to the sheet. Tap «Refresh» when it is back.",
    "Нет связи с таблицей. Нажмите «Повторить», когда связь появится.": "No connection to the sheet. Tap «Retry» when it is back.",
    "Нет связи: изменение осталось в списке с пометкой «не записано»": "No connection: the change stays in the list marked «not saved»",
    "Изменение отменено": "Change undone", "Задачу уже изменили на другом устройстве: оставлено то, что в таблице": "The task was already changed on another device: the sheet's version stays", "Изменение отменено, запишется при связи": "Change undone, it is written when the connection is back", "нет ответа от скрипта": "no answer from the script",
    "У этой заметки в таблице нет своего номера (ID): её можно только читать. Обновите скрипт таблицы.": "This note has no ID of its own in the sheet: it is read-only. Update the sheet's script.",
    "Скрипт таблицы старый: вставьте новый Code.gs и выпустите новую версию развёртывания.": "The sheet's script is old: paste the new Code.gs and release a new deployment version.",
    "Снять «Не выполнено»": "Unmark «Not done»", "Снять «Сделано»": "Unmark «Done»", "Высокий приоритет": "High priority",
    "Данные из Google Таблицы «Планировщик задач»": "Data from the Google Sheet «Планировщик задач»",
    "· обновлено": "· updated", "Google Таблица «Планировщик задач»": "Google Sheet «Планировщик задач»", "Синхр.": "Sync", "Без связи, копия от": "Offline, copy from", "Загрузка…": "Loading…", "Нет данных": "No data", "Обновлено": "Updated", "· без связи, копия от": "· offline, copy from",
    "Задача": "Task", "Новая задача": "New task", "Изменить задачу": "Edit task", "Копия задачи": "Task copy", "Дубликат задачи": "Duplicate task", "Дублировать": "Duplicate",
    "Обновить": "Refresh", "Напоминания": "Reminders", "выкл.": "off",
    "Напоминания выключены": "Reminders are off", "Не удалось изменить напоминания": "Could not change reminders",
    "Напоминания включены: каждое утро около 8:00. Сейчас придёт пробное.": "Reminders are on: every morning about 8:00. A test one is on its way.",
    "Сначала обновите скрипт таблицы (Code.gs) до новой версии.": "Update the sheet's script (Code.gs) to the new version first.",
    "Не удалось включить напоминания. Проверьте связь.": "Could not turn reminders on. Check the connection.",
    "Уведомления запрещены. Разрешите их для приложения в настройках Chrome.": "Notifications are blocked. Allow them for the app in Chrome settings.", "Открыть Google Таблицу": "Open Google Sheet", "Тема оформления": "Theme",
    "Авто": "Auto", "Тёмная": "Dark", "Светлая": "Light",
    "Сводка": "Summary", "Сводка по задачам": "Task summary",
    "Просрочено": "Overdue", "Сегодня": "Today", "В плане": "Planned", "Готово": "Done", "Не выполнено": "Not done",
    "Незавершённые": "Open", "Все": "All", "Откр.": "Open", "Проср.": "Overdue", "Не вып.": "Not done",
    "Выполнено": "Done", "В срок": "On time",
    "Эта неделя": "This week", "Прошлая": "Last week", "Всего": "Total",
    "Проект": "Project", "Задач": "Tasks", "Часы": "Hours", "Без проекта": "No project",
    "Задачи по сроку: 7 дней назад, эта и следующая неделя. Зелёное — выполнено, красное — просрочено. Нажмите на столбец, чтобы показать его задачи.":
      "Tasks by due date: last 7 days, this week and next week. Green is done, red is overdue. Tap a column to show its tasks.",
    "ран.": "earl.", "дал.": "later",
    "пн": "Mo", "вт": "Tu", "ср": "We", "чт": "Th", "пт": "Fr", "сб": "Sa", "вс": "Su",
    "Старых закрытых задач нет.": "No old closed tasks.", "В архив": "Archive", "Перенести": "Move", "Отмена": "Cancel",
    "Открыть архив": "Open archive", "Переношу в архив…": "Moving to archive…", "Переносить нечего": "Nothing to move",
    "Поиск по задачам": "Search tasks", "Поиск": "Search", "Поиск, фильтры и сортировка": "Search, filters and sorting",
    "Фильтр по состоянию": "Filter by state", "Все проекты": "All projects",
    "Группировать по проектам": "Group by project", "Сбросить фильтр по сроку": "Clear the date filter",
    "Сортировать по": "Sort by", "Порядок": "Order", "Выполненные всегда внизу списка.": "Closed tasks always stay at the bottom.",
    "Срок": "Due", "Приоритет": "Priority", "Статус": "Status", "Название": "Title", "Приор.": "Prio.", "Имя": "Title",
    "Сначала ранние сроки": "Earliest due first", "Сначала поздние сроки": "Latest due first",
    "Сначала высокий приоритет": "High priority first", "Сначала низкий приоритет": "Low priority first",
    "В работе → Ждёт → Готово": "In progress → Waiting → Done", "Готово → Ждёт → В работе": "Done → Waiting → In progress", "Новая → В работе → Ждёт": "New → In progress → Waiting", "Ждёт → В работе → Новая": "Waiting → In progress → New",
    "Проекты А → Я": "Projects A → Z", "Проекты Я → А": "Projects Z → A", "Названия А → Я": "Titles A → Z", "Названия Я → А": "Titles Z → A",
    "Новая": "New", "В работе": "In progress", "Ждёт": "Waiting",
    "Высокий": "High", "Средний": "Medium", "Низкий": "Low",
    "Статус задачи": "Task status", "сохраняю…": "saving…",
    "Сделано": "Done", "Снять отметку «Сделано»": "Unmark «Done»", "Снять отметку «Не выполнено»": "Unmark «Not done»",
    "Копировать на завтра": "Copy to tomorrow",
    "Загружаю таблицу…": "Loading the sheet…", "Таблица пока не загружена.": "The sheet is not loaded yet.",
    "В этом фильтре задач нет.": "No tasks in this filter.", "В таблице пока нет задач. Нажмите «+ Задача».": "No tasks yet. Tap «+ Task».",
    "Проект": "Project", "Срок ": "Due ", "Заметка": "Note", "Через неделю": "In a week", "Завтра": "Tomorrow",
    "+ Новый проект…": "+ New project…", "Название нового проекта": "New project name", "напр. 1,5": "e.g. 1.5",
    "Добавить в таблицу": "Add to sheet", "Сохраняю…": "Saving…",
    "Введите название задачи.": "Enter a task title.", "Часы — это число, например 1,5.": "Hours must be a number, e.g. 1.5.",
    "Нет связи с таблицей: сохранить сейчас нельзя.": "No connection to the sheet: cannot save right now.",
    "Здесь страница не может писать в Google Таблицу.": "This page cannot write to the Google Sheet here.",
    "Отменить": "Undo", "Отмечено «Сделано»": "Marked «Done»", "Отмечено «Не выполнено»": "Marked «Not done»",
    "Задача добавлена в таблицу": "Task added to the sheet", "Изменения сохранены": "Changes saved",
    "Открыть разрешения": "Open permissions", "Разрешить и загрузить": "Allow and load",
    "Не удалось загрузить таблицу. Попробуйте «Обновить» чуть позже.": "Could not load the sheet. Try «Refresh» a bit later.",
    "Не удалось обновить: показаны данные с прошлой загрузки.": "Could not refresh: showing data from the last load.",
    "Не удалось сохранить в Google Таблицу. Изменение не записано, попробуйте ещё раз.": "Could not save to the Google Sheet. The change was not written, please try again.",
    "Строка в таблице изменилась с момента загрузки. Обновите список и повторите.": "The row changed in the sheet since loading. Refresh the list and try again.",
    "На листе «Задачи» не найден заголовок «Задача» или «Статус». Проверьте, что колонки не переименованы.": "The «Задачи» sheet has no «Задача» or «Статус» header. Check that the columns were not renamed.",
    "Таблица прочитана, но заголовок «Задача» не найден. Проверьте, что лист называется «Задачи» и колонки не переименованы.": "The sheet was read but the «Задача» header was not found. Check that the sheet is named «Задачи» and the columns were not renamed.",
    "Google не ответил, пробую ещё раз…": "Google did not answer, retrying…",
    "Задачи скопированы в «Архив», но таблицу за это время меняли, поэтому строки на листе «Задачи» я не удалил. Удалите их вручную или повторите позже.": "Tasks were copied to «Архив», but the sheet changed meanwhile, so their rows on «Задачи» were not deleted. Delete them by hand or try again later.",
    // connection screen (phone app)
    "Подключение к таблице": "Connect to the sheet", "Код подключения": "Connection code", "Подключить": "Connect", "Проверяю…": "Checking…", "https://script.google.com/macros/s/…/exec  ключ": "https://script.google.com/macros/s/…/exec  key",
    "Настройки подключения": "Connection settings",
    "Вставьте код подключения: адрес веб-приложения скрипта (оканчивается на /exec), пробел и ключ из журнала функции setup. Это нужно сделать один раз на этом телефоне.":
      "Paste the connection code: the script's web app address (ends with /exec), a space and the key from the log of the setup function. You only do this once on this phone.",
    "Ключ не подошёл. Скопируйте его заново из журнала скрипта.": "The key did not match. Copy it again from the script log.",
    "Скрипт ответил не так, как ожидалось. Проверьте адрес и что при развёртывании выбран доступ «Все».": "The script answered unexpectedly. Check the address and that access «Anyone» was chosen when deploying.",
    "В коде не найден адрес вида https://script.google.com/macros/s/…/exec": "No address like https://script.google.com/macros/s/…/exec in the code",
    "В коде не найден ключ: скопируйте строку из журнала целиком.": "No key in the code: copy the whole line from the log.",
    "Нет ответа от скрипта. Проверьте интернет и адрес.": "No answer from the script. Check the internet and the address.",
    "Не удалось подключиться.": "Could not connect.",
    "нет данных": "no data", "Голосовой ввод": "Voice input", "Остановить запись": "Stop recording",
    "Нет доступа к микрофону. Разрешите микрофон для приложения в настройках телефона.": "No microphone access. Allow the microphone for the app in the phone settings.",
    "Речь не распознана. Нажмите микрофон и говорите сразу.": "No speech recognised. Tap the microphone and start speaking right away.",
    "Для голосового ввода нужен интернет.": "Voice input needs an internet connection.", "Голосовой ввод не сработал. Попробуйте ещё раз.": "Voice input failed. Please try again.", "нет задач": "no tasks",
    "Отчёт в PDF": "PDF report", "Вид «Неделя»": "Week view", "Вид «Список»": "List view", "Предыдущая неделя": "Previous week", "Следующая неделя": "Next week", "Сортировка": "Sort",
    "В срок — среди выполненных, у которых записана дата выполнения": "On time — among done tasks that have a completion date", "без срока": "no date", "без названия": "untitled", "Без названия": "Untitled",
  };

  // ---------- texts with numbers or names ----------
  var WD = { "пн": "Mon", "вт": "Tue", "ср": "Wed", "чт": "Thu", "пт": "Fri", "сб": "Sat", "вс": "Sun" };
  var REL = { "сегодня": "today", "завтра": "tomorrow", "вчера": "yesterday" };
  function pl(n, w) { return n + " " + w + (+n === 1 ? "" : "s"); }
  function days(n) { return pl(n, "day"); }
  function day(s) { // "чт, 03.12 (завтра)" / "раньше недели назад" …
    var m = s.match(/^(пн|вт|ср|чт|пт|сб|вс), (\d\d\.\d\d)(?: \((сегодня|завтра|вчера)\))?$/);
    if (m) return WD[m[1]] + ", " + m[2] + (m[3] ? " (" + REL[m[3]] + ")" : "");
    return { "раньше недели назад": "more than a week ago", "позже двух недель": "later than two weeks", "без срока": "no date" }[s] || s;
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function phrases(s) { // system sentences built from parts
    return s
      .replace(/просрочено на (\d+) (?:день|дня|дней)/g, function (_, n) { return days(n) + " overdue"; })
      .replace(/через (\d+) (?:день|дня|дней)/g, function (_, n) { return "in " + days(n); })
      .replace(/ — на (\d+) (?:день|дня|дней) позже срока/g, function (_, n) { return " — " + days(n) + " late"; })
      .replace(/^Срок /, "Due ").replace(/\. Выполнено /, ". Done ")
      .replace(/, (сегодня|завтра)/g, function (_, w) { return ", " + REL[w]; });
  }
  var R = [
    [/^Изменить задачу: ([\s\S]*)$/, function (m) { return "Edit task: " + m[1]; }],
    [/^Не удалось сохранить в Google Таблицу\. Изменение не записано, попробуйте ещё раз\. \(([\s\S]*)\)$/, function (m) { return "Could not save to the Google Sheet. The change was not written, please try again. (" + tr(m[1]) + ")"; }],
    [/^Задачу «([\s\S]*)» уже изменили на другом устройстве\. Сейчас в таблице: ([\s\S]*)\. У вас: ([\s\S]*)\.$/, function (m) {
      var f = function (s) { return s.replace(/(^|; )(Задача|Проект|Срок|Приоритет|Статус|Заметка|Часы): /g, function (_, a, k) { return a + D[k] + ": "; }); };
      return "Task «" + m[1] + "» was already changed on another device. In the sheet: " + f(m[2]) + ". Yours: " + f(m[3]) + "."; }],
    [/^Задачу «([\s\S]*)» удалили на другом устройстве\. Ваше изменение не записано: ([\s\S]*)\.$/, function (m) {
      return "Task «" + m[1] + "» was deleted on another device. Your change was not saved: " + m[2].replace(/(^|; )(Задача|Проект|Срок|Приоритет|Статус|Заметка|Часы): /g, function (_, a, k) { return a + D[k] + ": "; }) + "."; }],
    [/^Заметку «([\s\S]*)» изменили на другом устройстве\. Сохранены обе версии, ваша: «([\s\S]*)»\.$/, function (m) { return "Note «" + m[1] + "» was changed on another device. Both versions are saved, yours: «" + m[2] + "»."; }],
    [/^«([\s\S]*)»\. ((?:Не удалось сохранить|Скрипт таблицы|Строка в таблице)[\s\S]*)$/, function (m) { return "«" + m[1] + "». " + tr(m[2]); }],
    [/^Напоминания не включены: служба уведомлений отклонила пробное сообщение \(код (\d+)\)\.$/, function (m) { return "Reminders are not on: the push service refused the test message (code " + m[1] + ")."; }],
    [/^Подробности: ([\s\S]*)$/, function (m) { return "Details: " + m[1]; }],
    [/^Копировать задачу на завтра: ([\s\S]*)$/, function (m) { return "Copy task to tomorrow: " + m[1]; }],
    [/^Перенести задачу на завтра: ([\s\S]*)$/, function (m) { return "Move task to tomorrow: " + m[1]; }],
    [/^Удалить задачу: ([\s\S]*)$/, function (m) { return "Delete task: " + m[1]; }],
    [/^Перенесено на (\d\d\.\d\d)$/, function (m) { return "Moved to " + m[1]; }],
    [/^Отмечено (\d+) из (\d+)$/, function (m) { return "Ticked " + m[1] + " of " + m[2]; }],
    [/^Дублировать задачу: ([\s\S]*)$/, function (m) { return "Duplicate task: " + m[1]; }],
    [/^(Сделано|Не выполнено|Снять отметку «Сделано»|Снять отметку «Не выполнено»): ([\s\S]*)$/, function (m) { return D[m[1]] + ": " + m[2]; }],
    [/^По запросу «([\s\S]*)» ничего не найдено\.$/, function (m) { return "Nothing found for «" + m[1] + "»."; }],
    [/^Готово: подключено к таблице «([\s\S]*)»\.$/, function (m) { return "Done: connected to the sheet «" + m[1] + "»."; }],
    [/^([\s\S]*): задач (\d+), выполнено (\d+) %, просрочено (\d+)(?:, часов ([\s\S]*))?$/, function (m) {
      return (m[1] === "Без проекта" ? "No project" : m[1]) + ": " + pl(m[2], "task") + ", " + m[3] + " % done, " + m[4] + " overdue" + (m[5] ? ", " + hours(m[5]) : ""); }],
    [/^(просрочено на \d+ (?:день|дня|дней)|через \d+ (?:день|дня|дней)|сегодня|завтра)$/, function (m) { return phrases(m[1]).replace(/^(сегодня|завтра)$/, function (w) { return REL[w]; }); }],
    [/^Срок \d/, function (m, s) { return phrases(s); }],
    [/^Срок: ([\s\S]*?)(\s*✕)?$/, function (m) { return "Due: " + day(m[1]) + (m[2] || ""); }],
    [/^(\d+) из (\d+)(?: (задач|с датой|закрытых|открытых))?$/, function (m) {
      return m[1] + " of " + m[2] + (m[3] ? " " + { "задач": "tasks", "с датой": "with date", "закрытых": "closed", "открытых": "open" }[m[3]] : ""); }],
    [/^(\d+) (?:задача|задачи|задач)$/, function (m) { return pl(m[1], "task"); }],
    [/^(◷ )?([\d,.]+) ч$/, function (m) { return (m[1] || "") + hours(m[2] + " ч"); }],
    [/^([\s\S]+) · (\d+) (?:задача|задачи|задач)$/, function (m) { return cap(day(m[1].charAt(0).toLowerCase() + m[1].slice(1))) + " · " + pl(m[2], "task"); }],
    [/^([\s\S]+): (\d+) (?:задача|задачи|задач)(?:, выполнено (\d+))?(?:, просрочено (\d+))?$/, function (m) {
      return day(m[1]) + ": " + pl(m[2], "task") + (m[3] ? ", " + m[3] + " done" : "") + (m[4] ? ", " + m[4] + " overdue" : ""); }],
    [/^(\d+) закрыт(?:ая задача|ые задачи|ых задач) старше (\d+) дней\.$/, function (m) { return pl(m[1], "closed task") + " older than " + m[2] + " days."; }],
    [/^Перенести (\d+) закрыт(?:ую задачу|ые задачи|ых задач) на лист «Архив»\? Строки уйдут с листа «Задачи», данные сохранятся в архиве\.$/, function (m) {
      return "Move " + pl(m[1], "closed task") + " to the «Архив» sheet? The rows leave «Задачи»; the data stays in the archive."; }],
    [/^В архив перенесено: (\d+)$/, function (m) { return "Moved to archive: " + m[1]; }],
    [/^Статус: ([\s\S]+)$/, function (m) { return "Status: " + (D[m[1]] || m[1]); }],
    [/^Тема: (Авто|Тёмная|Светлая)(\. Нажмите, чтобы сменить)?$/, function (m) { return "Theme: " + D[m[1]] + (m[2] ? ". Tap to change" : ""); }],
    [/^Сортировка: ([\s\S]+)$/, function (m) { return "Sort: " + sortText(m[1]); }],
    [/^([↑↓]) ([\s\S]+)$/, function (m) { return m[1] + " " + (D[m[2]] || m[2]); }],
    [/^([\s\S]+): (\d+ %, )?(\d+ из \d+ [^,]+|нет данных)$/, function (m) { return (D[m[1]] || m[1]) + ": " + (m[2] || "") + tr(m[3]); }],
    [/^([\s\S]+): (\d+|–)$/, function (m) { return (D[m[1]] || m[1]) + ": " + m[2]; }],
    [/^([\s\S]*?)\s*Показан список, сохранённый ([\s\S]+?)\. Изменения недоступны, пока нет связи\.$/, function (m) {
      return (D[m[1].trim()] || m[1].trim()) + " Showing the list saved " + m[2] + ". Changes are unavailable while offline."; }],
    [/^((?:Просрочено|Сегодня|В плане|Готово|Не выполнено) \d+)(?:, (?:Просрочено|Сегодня|В плане|Готово|Не выполнено) \d+)+$/, function (m, s) {
      return s.split(", ").map(function (x) { var k = x.replace(/ \d+$/, ""); return D[k] + x.slice(k.length); }).join(", "); }],
    [/^(пн|вт|ср|чт|пт|сб|вс), \d\d\.\d\d(?: \((?:сегодня|завтра|вчера)\))?$/, function (m, s) { return day(s); }],
    [/^Без срока: (\d+) — видны в виде «Список»\.$/, function (m) { return "No due date: " + m[1] + " — shown in List view."; }],
    [/^Нет связи с Google Таблицей\.$/, function () { return "No connection to the Google Sheet."; }],
  ];
  function hours(s) { var m = s.match(/([\d,.]+) ч/); return m ? m[1].replace(",", ".") + " h" : s; }
  function sortText(s) { // "Срок, сначала ранние сроки; выполненные внизу"
    var m = s.match(/^([^,]+), ([^;]+);\s*выполненные внизу$/);
    if (m) return (D[m[1]] || m[1]) + ", " + (D[cap(m[2])] || m[2]).toLowerCase() + "; closed tasks at the bottom";
    m = s.match(/^([^;]+);\s*выполненные внизу$/);
    if (m) return (D[cap(m[1])] || m[1]).toLowerCase() + "; closed tasks at the bottom";
    return D[s] || D[cap(s)] || s;
  }

  function tr(s) {
    if (!s || !/[А-Яа-яЁё]/.test(s)) return s;
    var t = s.trim();
    if (D.hasOwnProperty(t)) return s.replace(t, D[t]);
    for (var i = 0; i < R.length; i++) {
      var m = t.match(R[i][0]);
      if (m) return s.replace(t, R[i][1](m, t));
    }
    return s;
  }

  // user data is never translated
  var SKIP = ".title, .note, .proj, .pn, .group-h:not(.day-h) > span:first-child, #tip > div, datalist, #langBtn, [data-noi18n], .nc-title, .nc-text, .ni-t";
  // words the page puts in place of empty user text: translated even there
  var STUB = { "Без проекта": 1, "Без заголовка": 1, "Без названия": 1, "без названия": 1 };
  function skipped(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest(SKIP)) return true;
    if (el.tagName === "OPTION" && el.parentNode && (el.parentNode.id === "project" || el.parentNode.id === "fProjSel")) return el.value !== "" && el.value !== "\u0000new";
    return false;
  }
  var ATTRS = ["placeholder", "aria-label", "title"];
  var busy = false;
  function doNode(n) {
    if (n.nodeType === 3) {
      if (skipped(n.parentElement) && !STUB[n.nodeValue.trim()]) return;
      var v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v;
    } else if (n.nodeType === 1) {
      if (n.tagName === "SCRIPT" || n.tagName === "STYLE") return;
      var sk = skipped(n);
      if (!sk || n.matches(".title, .copy-btn, .check, .nc-cnt, .src")) ATTRS.forEach(function (a) { if (n.hasAttribute(a)) { var o = n.getAttribute(a), v = tr(o); if (v !== o) n.setAttribute(a, v); } });
      if (sk) { for (var k = n.firstChild; k; k = k.nextSibling) if (k.nodeType === 3 && STUB[k.nodeValue.trim()]) doNode(k); return; }
      for (var c = n.firstChild; c; c = c.nextSibling) doNode(c);
    }
  }
  var mo = new MutationObserver(function (list) {
    if (busy) return; busy = true;
    try {
      list.forEach(function (r) {
        if (r.type === "characterData") doNode(r.target);
        else if (r.type === "attributes") doNode(r.target);
        else r.addedNodes.forEach(doNode);
      });
      if (document.title !== "Task planner" && /Планировщик/.test(document.title)) document.title = "Task planner";
    } finally { busy = false; }
  });
  mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  document.addEventListener("DOMContentLoaded", function () { doNode(document.body); document.title = "Task planner"; });
})();

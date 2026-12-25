// «⋮ → Напоминания»: the phone subscribes to Web Push and hands the script its address and a reminder secret.
// The browser's push service is replaced by a stand-in (headless Chromium has none).
const { test, expect } = require("./helpers");

const fakePush = () => {
  window.__perm = "default";
  Object.defineProperty(Notification, "permission", { get: () => window.__perm });
  Notification.requestPermission = async () => (window.__perm = window.__answer || "granted");
  let sub = null;
  const pm = {
    getSubscription: async () => sub,
    subscribe: async (o) => { window.__subKey = Array.from(o.applicationServerKey); sub = { endpoint: "https://fcm.googleapis.com/fcm/send/test-phone", options: o, unsubscribe: async () => { sub = null; window.__unsub = true; return true; } }; return sub; },
  };
  Object.defineProperty(navigator.serviceWorker, "ready", { get: () => Promise.resolve({ pushManager: pm }) });
};

test.describe("напоминания", () => {
  test("включить и выключить в меню «⋮»", async ({ page, app, sheet }) => {
    await page.addInitScript(fakePush);
    await app.open();
    await page.click("#moreBtn");
    await expect(page.locator("#pushItem")).toBeVisible();
    await expect(page.locator("#pushTxt")).toHaveText("выкл.");
    await page.click("#pushItem");
    await expect(app.toast()).toContainText("Напоминания включены");
    expect(sheet.push).toMatchObject({ endpoint: "https://fcm.googleapis.com/fcm/send/test-phone", test: true });
    expect(sheet.push.secret).toMatch(/^[0-9a-f]{40}$/);
    expect(await page.evaluate(() => window.__subKey.length)).toBe(65);
    // the service worker finds the script address and the same secret, but not the key
    const cfg = await page.evaluate(async () => (await (await caches.open("planner-push")).match("./push-config")).json());
    expect(cfg).toEqual({ url: expect.stringMatching(/^https:\/\/script\.google\.com\//), secret: sheet.push.secret, lang: "ru" });
    await page.click("#moreBtn");
    await expect(page.locator("#pushTxt")).toHaveText("8:00");

    await page.click("#pushItem");
    await expect(app.toast()).toContainText("Напоминания выключены");
    expect(sheet.pushOff).toEqual({ endpoint: "https://fcm.googleapis.com/fcm/send/test-phone" });
    expect(await page.evaluate(() => window.__unsub)).toBe(true);
    expect(await page.evaluate(() => caches.has("planner-push"))).toBe(false);
    await page.click("#moreBtn");
    await expect(page.locator("#pushTxt")).toHaveText("выкл.");
  });

  test("старый скрипт: просит обновить Code.gs", async ({ page, app, sheet }) => {
    sheet.oldScript = true;
    await page.addInitScript(fakePush);
    await app.open();
    await page.click("#moreBtn");
    await page.click("#pushItem");
    await expect(app.toast()).toContainText("обновите скрипт таблицы");
    expect(sheet.push).toBeUndefined();
  });

  test("24: служба уведомлений отклонила пробное: напоминания не включаются", async ({ page, app, sheet }) => {
    sheet.pushCode = 403;
    await page.addInitScript(fakePush);
    await app.open();
    await page.click("#moreBtn");
    await page.click("#pushItem");
    await expect(app.toast()).toContainText("не включены");
    await expect(app.toast()).toContainText("403");
    expect(sheet.pushOff).toBeTruthy();
    await page.click("#moreBtn");
    await expect(page.locator("#pushTxt")).toHaveText("выкл.");
  });

  test("уведомления запрещены: напоминания не включаются", async ({ page, app, sheet }) => {
    await page.addInitScript(() => { window.__answer = "denied"; });
    await page.addInitScript(fakePush);
    await app.open();
    await page.click("#moreBtn");
    await page.click("#pushItem");
    await expect(app.toast()).toContainText("Уведомления запрещены");
    expect(sheet.push).toBeUndefined();
    await page.click("#moreBtn");
    await expect(page.locator("#pushTxt")).toHaveText("выкл.");
  });
});

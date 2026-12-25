// Phone app build: replaces claude.ai connectors with the Apps Script in the user's own Google Sheet.
// The page asks claude.use("mcp") for Google Sheets operations; here they go to the script by HTTPS.
(function () {
  "use strict";
  var KEY = "planner.app.conn";
  var conn = null;
  try { conn = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) {}

  function configured() { return !!(conn && conn.url && conn.token); }

  var WAIT = 30000; // ms: a hung connection must not leave a task «сохраняю…» for ever
  // checking: the call comes from the setup window, so a wrong address is worth telling at once
  async function post(tool, input, checking) {
    if (!configured()) { showSetup(); throw { code: "not_configured" }; }
    var res, text, j, stop = new AbortController(), timer = setTimeout(function () { stop.abort(); }, WAIT);
    try {
      res = await fetch(conn.url, { method: "POST", redirect: "follow", signal: stop.signal, body: JSON.stringify({ token: conn.token, tool: tool, input: input || {} }) });
      text = await res.text();
    } catch (e) {
      throw { code: "network", retryable: true };
    } finally { clearTimeout(timer); }
    if (!res.ok) throw { code: "network", retryable: res.status >= 500 };
    try { j = JSON.parse(text); } catch (e) {
      // A page instead of data. With a connection that worked before it is a passing Google error: the saved list stays.
      // In the setup window it means that the script is not published for «Все» (Anyone) or the address is wrong.
      if (!checking) throw { code: "network", retryable: true };
      showSetup("Скрипт ответил не так, как ожидалось. Проверьте адрес и что при развёртывании выбран доступ «Все».");
      throw { code: "not_configured" };
    }
    if (j.error) {
      if (j.error.code === "forbidden") { showSetup("Ключ не подошёл. Скопируйте его заново из журнала скрипта."); throw { code: "not_configured" }; }
      throw { code: j.error.code || "tool_error", message: j.error.message };
    }
    return { payload: j.payload };
  }

  var mcp = Object.freeze({
    callTool: function (server, tool, input) {
      if (server !== "Google Sheets") return Promise.reject({ code: "server_not_connected" });
      return post(tool, input);
    },
  });
  window.claude = Object.freeze({
    use: function (name) { return Promise.resolve(name === "mcp" ? mcp : null); },
    // the script address, for the morning reminders (the service worker asks it for the text)
    scriptUrl: function () { return conn && conn.url || ""; },
  });

  // ---------- connection setup screen ----------
  var css = "\
.cfg-scrim{position:fixed;inset:0;z-index:60;background:var(--surface,#f8f9ff);overflow-y:auto;padding:max(24px,env(safe-area-inset-top)) 16px 32px}\
.cfg{max-width:520px;margin:0 auto;display:flex;flex-direction:column;gap:14px;font-family:var(--font-body,system-ui)}\
.cfg h2{margin:8px 0 0;font-size:1.6rem;font-weight:600}\
.cfg p{margin:0;color:var(--on-variant,#43474e);font-size:.9rem;line-height:1.45}\
.cfg label{display:flex;flex-direction:column;gap:6px;font-size:.8rem;font-weight:500;color:var(--on-variant,#43474e)}\
.cfg input,.cfg textarea{font:inherit;font-size:16px;min-height:52px;padding:12px 14px;border-radius:12px;border:1px solid var(--outline,#73777f);background:var(--sc-low,#fff);color:var(--on-surface,#191c20)}\
.cfg .row{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}\
.cfg .msg{padding:12px 14px;border-radius:14px;font-size:.88rem}\
.cfg .msg.err{background:var(--error-container,#ffdad6);color:var(--on-error-container,#410002)}\
.cfg .msg.ok{background:var(--ok-container,#d6f5d1);color:var(--on-ok-container,#0f3a14)}\
.cfg-link{display:block;margin:28px auto 0;font:inherit;font-size:.82rem;color:var(--on-variant,#43474e);background:none;border:0;text-decoration:underline;cursor:pointer;padding:10px}";

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text) e.textContent = text;
    return e;
  }

  var shown = false;
  function showSetup(problem) {
    if (shown) { var m0 = document.getElementById("cfgMsg"); if (problem && m0) { m0.textContent = problem; m0.className = "msg err"; m0.hidden = false; } return; }
    shown = true;
    var st = el("style"); st.textContent = css; document.head.appendChild(st);
    var scrim = el("div", { class: "cfg-scrim", role: "dialog", "aria-modal": "true", "aria-labelledby": "cfgTitle" });
    var box = el("form", { class: "cfg", novalidate: "" });
    box.append(
      el("h2", { id: "cfgTitle" }, "Подключение к таблице"),
      el("p", null, "Вставьте код подключения: адрес веб-приложения скрипта (оканчивается на /exec), пробел и ключ из журнала функции setup. Это нужно сделать один раз на этом телефоне.")
    );
    var lu = el("label", null, "Код подключения");
    var iu = el("textarea", { id: "cfgUrl", rows: "4", autocomplete: "off", autocapitalize: "off", spellcheck: "false", placeholder: "https://script.google.com/macros/s/…/exec  ключ" });
    lu.append(iu);
    var lk = el("label", null, "");
    var ik = { value: "", focus: function () {} };
    var msg = el("div", { id: "cfgMsg", class: "msg", role: "status" }); msg.hidden = true;
    var row = el("div", { class: "row" });
    var cancel = el("button", { type: "button", class: "btn" }, "Отмена");
    var go = el("button", { type: "submit", class: "btn primary" }, "Подключить");
    row.append(cancel, go);
    box.append(lu, msg, row);
    scrim.append(box);
    document.body.appendChild(scrim);
    if (conn) iu.value = (conn.url || "") + " " + (conn.token || "");
    cancel.hidden = !configured();
    if (problem) { msg.textContent = problem; msg.className = "msg err"; msg.hidden = false; }
    cancel.addEventListener("click", function () { scrim.remove(); shown = false; });
    box.addEventListener("submit", async function (e) {
      e.preventDefault();
      // the code is "<script url> <key>"; any surrounding text from the log is ignored
      var raw = iu.value, mu = raw.match(/https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/);
      var url = mu ? mu[0] : raw.trim();
      var rest = mu ? raw.replace(mu[0], " ") : "";
      var mk = rest.match(/[A-Za-z0-9]{20,}/), token = mk ? mk[0] : "";
      if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
        msg.textContent = "В коде не найден адрес вида https://script.google.com/macros/s/…/exec"; msg.className = "msg err"; msg.hidden = false; iu.focus(); return;
      }
      if (token.length < 20) { msg.textContent = "В коде не найден ключ: скопируйте строку из журнала целиком."; msg.className = "msg err"; msg.hidden = false; iu.focus(); return; }
      go.disabled = true; go.textContent = "Проверяю…"; msg.hidden = true;
      var prev = conn; conn = { url: url, token: token };
      try {
        var r = await post("ping", {}, true);
        try { localStorage.setItem(KEY, JSON.stringify(conn)); } catch (e2) {}
        msg.textContent = "Готово: подключено к таблице «" + ((r.payload && r.payload.title) || "") + "»."; msg.className = "msg ok"; msg.hidden = false;
        setTimeout(function () { location.reload(); }, 700);
      } catch (err) {
        conn = prev;
        if (!document.getElementById("cfgMsg").classList.contains("err")) {
          msg.textContent = err && err.code === "network" ? "Нет ответа от скрипта. Проверьте интернет и адрес." : "Не удалось подключиться.";
          msg.className = "msg err"; msg.hidden = false;
        }
        go.disabled = false; go.textContent = "Подключить";
      }
    });
    setTimeout(function () { iu.focus(); }, 50);
  }

  document.addEventListener("DOMContentLoaded", function () {
    var wrap = document.querySelector(".wrap");
    if (wrap) {
      var menu = document.getElementById("moreMenu");
      var b = el("button", menu ? { type: "button", class: "mitem", role: "menuitem" } : { type: "button", class: "cfg-link" }, "");
      if (menu) {
        b.innerHTML = '<svg class="ic" aria-hidden="true" focusable="false"><use href="#ic-key"/></svg><span class="ml"></span>';
        b.querySelector(".ml").textContent = "Настройки подключения";
      } else b.textContent = "Настройки подключения";
      b.addEventListener("click", function () { showSetup(); });
      (menu || wrap).appendChild(b);
      var st = el("style"); st.textContent = css; document.head.appendChild(st);
    }
    if (!configured()) showSetup();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("./sw.js").catch(function () {}); });
  }
})();

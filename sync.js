/* v11.14 Google sign-in + Drive appDataFolder sync for دار حفص.
   - token lives in memory and localStorage (darhafs.session-token) so the
     session survives closing the app; a token left in the old sessionStorage
     is moved over once on first read
   - file: appDataFolder / dar-hafs.json
   - merge on updatedAt with a device id: pull, merge, push
   - locked to one account; everything degrades when offline or signed out
   - automatic: debounced push after a local change, silent restore on open,
     pull + merge when the tab comes back; a push always follows a pull and a
     device with nothing local never pushes blind */
(function () {
  var CLIENT_ID = "904244623439-abc7dkgrc8kmcj3km5e9rk0vtn6btpmk.apps.googleusercontent.com";
  var SCOPE = "openid email profile https://www.googleapis.com/auth/drive.appdata";
  var SCOPE_LIST = SCOPE.split(" ");
  var OWNER = "mahmouedsamy155@gmail.com";
  var FILE = "dar-hafs.json";
  var TKEY = "darhafs.session-token";
  var IDSKEY = "darhafs.sync.ids";
  var DEVKEY = "darhafs.sync.device";
  var DRIVE = "https://www.googleapis.com/drive/v3";
  var UPLOAD = "https://www.googleapis.com/upload/drive/v3";
  var PUSH_DELAY = 2500;
  var RETRY_DELAY = 45000;
  var FOCUS_GAP = 20000;
  var HEARTBEAT = 5 * 60 * 1000;

  var state = { status: "signed-out", email: "", name: "", lastSync: null, busy: false, error: "", note: "", pending: false };
  var sessionRestored = false;
  var listeners = [];
  var token = null;
  var tokenClient = null;
  var gisPromise = null;
  var timer = null;
  var pushTimer = null;
  var retryTimer = null;
  var restoring = false;
  var inSync = false;
  var dirty = false;
  var pulledThisSession = false;
  var lastFocusSync = 0;

  function emit() {
    listeners.slice().forEach(function (fn) { try { fn(state); } catch (e) {} });
  }
  function set(patch) {
    for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) state[k] = patch[k];
    emit();
  }

  function deviceId() {
    var d = null;
    try { d = localStorage.getItem(DEVKEY); } catch (e) {}
    if (!d) {
      d = "dev-" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      try { localStorage.setItem(DEVKEY, d); } catch (e) {}
    }
    return d;
  }

  function store() { return window.__dhStore || null; }

    function countRecords(data) {
    var n = 0;
    Object.keys(data || {}).forEach(function (t) { if (data[t] && data[t].length) n += data[t].length; });
    return n;
  }

  function loadGis() {
    if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
    if (gisPromise) return gisPromise;
    gisPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { gisPromise = null; reject(new Error("تعذر تحميل تسجيل جوجل. اتأكد من الاتصال بالإنترنت.")); };
      document.head.appendChild(s);
    });
    return gisPromise;
  }

  function readToken() {
    if (token && token.expires_at > Date.now() + 60000) return token;
    var raw = null;
    try { raw = localStorage.getItem(TKEY); } catch (e) {}
    if (!raw) {
      /* one-time move of a token left in the old session store */
      try {
        var legacy = sessionStorage.getItem(TKEY);
        if (legacy) { raw = legacy; localStorage.setItem(TKEY, legacy); sessionStorage.removeItem(TKEY); }
      } catch (e) {}
    }
    if (raw) {
      try {
        var t = JSON.parse(raw);
        if (t && t.access_token && t.expires_at > Date.now() + 60000) { token = t; return t; }
      } catch (e) {}
    }
    return null;
  }
  function writeToken(t) {
    token = t;
    try { t ? localStorage.setItem(TKEY, JSON.stringify(t)) : localStorage.removeItem(TKEY); } catch (e) {}
    try { sessionStorage.removeItem(TKEY); } catch (e) {}
  }
  function savedAccount() {
    try { return localStorage.getItem("darhafs.account") || ""; } catch (e) { return ""; }
  }

  function requestToken(interactive) {
    return loadGis().then(function () {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var retried = false;
        function done(resp) {
          if (settled) return;
          settled = true;
          if (!resp || resp.error) { reject(new Error(resp && resp.error === "access_denied" ? "تم إلغاء تسجيل الدخول" : "تعذر تسجيل الدخول بجوجل")); return; }
          var ok = true;
          try { ok = google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE_LIST[0], SCOPE_LIST[1], SCOPE_LIST[2], SCOPE_LIST[3]); } catch (e) { ok = true; }
          if (!ok && !retried) {
            retried = true;
            try { tokenClient.requestAccessToken({ prompt: "consent" }); return; } catch (e) {}
          }
          if (!ok) { reject(new Error("جوجل مدّتش صلاحية Drive. جرّب تسجيل الدخول تاني ووافق على كل الصلاحيات.")); return; }
          writeToken({ access_token: resp.access_token, expires_at: Date.now() + (Number(resp.expires_in || 3600) - 60) * 1000, scope: resp.scope || SCOPE });
          resolve(token);
        }
        try {
          var loginHint = "";
          try { loginHint = localStorage.getItem("darhafs.account") || ""; } catch (e) {}
          tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: CLIENT_ID,
            login_hint: loginHint || undefined,
            scope: SCOPE,
            ux_mode: "popup",
            callback: done,
            error_callback: function (err) {
              if (settled) return;
              settled = true;
              var t = (err && (err.type || err.message)) || "";
              var msg = t === "popup_closed" ? "اتقفلت نافذة تسجيل الدخول قبل ما تكمّل."
                : t === "popup_failed_to_open" ? "المتصفح منع فتح نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة وجرّب تاني."
                : "تعذر تسجيل الدخول بجوجل" + (t ? " (" + t + ")" : "");
              reject(new Error(msg));
            }
          });
          tokenClient.requestAccessToken(interactive ? { prompt: "" } : { prompt: "none" });
        } catch (e) { reject(e); }
      });
    });
  }

  function api(url, opts) {
    var t = readToken();
    if (!t) return Promise.reject(new Error("انتهت جلسة جوجل. سجّل الدخول تاني."));
    opts = opts || {};
    opts.headers = opts.headers || {};
    opts.headers.Authorization = "Bearer " + t.access_token;
    return fetch(url, opts).then(function (r) {
      if (r.status === 401) { writeToken(null); throw new Error("انتهت جلسة جوجل. سجّل الدخول تاني."); }
      if (!r.ok) return r.text().then(function (txt) { throw new Error("Drive: " + r.status + " " + txt.slice(0, 120)); });
      return r;
    });
  }

  function whoAmI() {
    return api("https://www.googleapis.com/oauth2/v3/userinfo").then(function (r) { return r.json(); });
  }

  function findFile() {
    var q = encodeURIComponent("name='" + FILE + "' and trashed=false");
    return api(DRIVE + "/files?spaces=appDataFolder&q=" + q + "&fields=files(id,name,modifiedTime)").then(function (r) { return r.json(); })
      .then(function (j) { return (j.files && j.files[0]) || null; });
  }

  function downloadFile(id) {
    return api(DRIVE + "/files/" + id + "?alt=media").then(function (r) { return r.text(); })
      .then(function (txt) { try { return JSON.parse(txt); } catch (e) { return null; } });
  }

  function uploadFile(id, body) {
    var boundary = "dh" + Math.random().toString(36).slice(2);
    var meta = { name: FILE };
    if (!id) meta.parents = ["appDataFolder"];
    var payload = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify(meta) +
      "\r\n--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + body + "\r\n--" + boundary + "--";
    var url = UPLOAD + "/files" + (id ? "/" + id : "") + "?uploadType=multipart&fields=id,modifiedTime";
    return api(url, { method: id ? "PATCH" : "POST", headers: { "Content-Type": "multipart/related; boundary=" + boundary }, body: payload })
      .then(function (r) { return r.json(); });
  }

  function recTs(r) {
    if (!r) return 0;
    var v = r.updated_at || r.updatedAt || r.modified_at || r.created_at || 0;
    var t = typeof v === "number" ? v : Date.parse(v);
    return isNaN(t) ? 0 : t;
  }

  function readIds() {
    try { return JSON.parse(localStorage.getItem(IDSKEY) || "{}") || {}; } catch (e) { return {}; }
  }
  function writeIds(map) {
    try { localStorage.setItem(IDSKEY, JSON.stringify(map)); } catch (e) {}
  }

  function tombstonesFrom(localData, lastIds) {
    var tomb = {}, now = Date.now();
    Object.keys(lastIds || {}).forEach(function (t) {
      var cur = {};
      (localData[t] || []).forEach(function (r) { if (r && r.id) cur[r.id] = 1; });
      Object.keys(lastIds[t] || {}).forEach(function (id) {
        if (!cur[id]) { tomb[t] = tomb[t] || {}; tomb[t][id] = now; }
      });
    });
    return tomb;
  }

  function idsOf(data) {
    var out = {};
    Object.keys(data || {}).forEach(function (t) {
      out[t] = {};
      (data[t] || []).forEach(function (r) { if (r && r.id) out[t][r.id] = 1; });
    });
    return out;
  }

  function merge(local, remote, tombLocal) {
    var out = { version: 2, app: "dar-hafs", updatedAt: new Date().toISOString(), deviceId: deviceId(), org: null, data: {}, tomb: {} };
    var lt = tombLocal || {}, rt = (remote && remote.tomb) || {};
    function addTomb(src) {
      Object.keys(src || {}).forEach(function (t) {
        out.tomb[t] = out.tomb[t] || {};
        Object.keys(src[t] || {}).forEach(function (id) { out.tomb[t][id] = Math.max(out.tomb[t][id] || 0, Number(src[t][id]) || 0); });
      });
    }
    addTomb(rt); addTomb(lt);
    var tables = {};
    Object.keys((local && local.data) || {}).forEach(function (t) { tables[t] = 1; });
    Object.keys((remote && remote.data) || {}).forEach(function (t) { tables[t] = 1; });
    Object.keys(tables).forEach(function (t) {
      var map = {};
      ((remote && remote.data && remote.data[t]) || []).forEach(function (r) {
        if (r && r.id) map[r.id] = { r: r, ts: recTs(r) };
      });
      ((local && local.data && local.data[t]) || []).forEach(function (r) {
        if (!r || !r.id) return;
        var e = map[r.id], ts = recTs(r);
        if (!e || ts >= e.ts) map[r.id] = { r: r, ts: ts };
      });
      var tomb = out.tomb[t] || {};
      out.data[t] = Object.keys(map).map(function (k) { return map[k]; })
        .filter(function (e) { return !(tomb[e.r.id] && tomb[e.r.id] >= e.ts); })
        .map(function (e) { return e.r; });
    });
    out.org = (local && local.org) || (remote && remote.org) || null;
    return out;
  }

  /* one pass: pull, merge, push. A push always comes after a pull, and a
     device with no local records never pushes on its own. */
  async function doSync(opts) {
    opts = opts || {};
    var interactive = opts.interactive !== false;
    var st = store();
    if (!st) throw new Error("التطبيق لسه بيحمّل");
    if (state.status !== "signed-in") throw new Error("سجّل الدخول بجوجل الأول");
    if (navigator.onLine === false) throw new Error("مفيش إنترنت دلوقتي. المزامنة هتكمل لما الاتصال يرجع.");
    if (state.busy) return state;
    set({ busy: true, error: "", note: "" });
    inSync = true;
    try {
      if (!readToken()) {
        var renewed = null;
        try { renewed = await requestToken(!!interactive); } catch (e0) { renewed = null; }
        if (!renewed) { if (!interactive) throw new Error("NO_TOKEN"); }
      }
      var localBackup = await st.backup();
      var beforeJson = JSON.stringify((localBackup && localBackup.data) || {});
      var lastIds = readIds();
      var tombLocal = tombstonesFrom((localBackup && localBackup.data) || {}, lastIds);
      var localCount = countRecords(localBackup && localBackup.data);
      var f = await findFile();
      var remote = null, id = null;
      if (f) { pulledThisSession = true; remote = await downloadFile(f.id); id = f.id; }
      if (localCount === 0 && !remote) {
        set({ busy: false, note: "" });
        return state;
      }
      var merged = merge(localBackup, remote, tombLocal);
      var changed = JSON.stringify(merged.data || {}) !== beforeJson;
      await st.restore(merged);
      await uploadFile(id, JSON.stringify(merged));
      writeIds(idsOf(merged.data));
      dirty = false;
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      set({ busy: false, lastSync: new Date().toISOString(), error: "", note: "", pending: false });
      try { window.dispatchEvent(new CustomEvent("dh-sync-done", { detail: { updatedAt: merged.updatedAt } })); } catch (e) {}
      if (opts.reload) {
        try { window.dispatchEvent(new Event("dh-data-reload")); } catch (e) {}
        if (changed) setTimeout(function () { try { location.reload(); } catch (e) {} }, 700);
      } else if (changed) {
        try { window.dispatchEvent(new Event("dh-data-reload")); } catch (e) {}
      }
      return state;
    } catch (e) {
      var msg = (e && e.message) || "تعذرت المزامنة";
      if (interactive) {
        set({ busy: false, error: msg, note: "" });
      } else if (msg === "NO_TOKEN") {
        set({ busy: false, error: "", note: "جلسة جوجل خلصت. اضغط «الدخول بجوجل» عشان المزامنة ترجع." });
      } else {
        set({ busy: false, error: "", note: "لسه فيه تغييرات ما اتزامنتش، هنحاول تاني لوحدنا." });
      }
      throw e;
    } finally {
      inSync = false;
    }
  }

  function scheduleRetry() {
    if (retryTimer) return;
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (dirty && state.status === "signed-in") schedulePush();
    }, RETRY_DELAY);
  }

  function schedulePush() {
    if (state.status !== "signed-in") return;
    if (navigator.onLine === false) return;
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(function () {
      pushTimer = null;
      if (!dirty) return;
      if (state.status !== "signed-in") return;
      if (state.busy) { schedulePush(); return; }
      doSync({ interactive: false }).catch(function () { scheduleRetry(); });
    }, PUSH_DELAY);
  }

  function onLocalChange() {
    if (inSync) return;
    dirty = true;
    if (state.status === "signed-in") set({ pending: true });
    schedulePush();
  }

  function startHeartbeat() {
    if (timer) return;
    timer = setInterval(function () {
      if (document.visibilityState === "visible" && state.status === "signed-in") {
        doSync({ interactive: false }).catch(function () {});
      }
    }, HEARTBEAT);
  }

  function pullOnReturn() {
    if (state.status !== "signed-in" || state.busy) return;
    if (Date.now() - lastFocusSync < FOCUS_GAP) return;
    lastFocusSync = Date.now();
    doSync({ interactive: false }).catch(function () {});
  }

  function signOut(silent) {
    writeToken(null);
    if (!silent) { try { localStorage.removeItem("darhafs.account"); } catch (e) {} }
    if (timer) { clearInterval(timer); timer = null; }
    if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    dirty = false;
    set({ status: "signed-out", email: "", name: "", lastSync: null, busy: false, error: silent ? "" : "", note: "", pending: false });
  }

  function signIn() {
    sessionRestored = false;
    set({ busy: true, error: "", note: "" });
    return requestToken(false)
      .then(function () { return whoAmI(); })
      .then(function (me) {
        var email = (me && me.email) || "";
        if (email.toLowerCase() !== OWNER) {
          writeToken(null);
          set({ status: "signed-out", busy: false, email: "", name: "", error: "الحساب ده (" + email + ") مش حساب الدار. سجّل الدخول بحساب " + OWNER });
          return state;
        }
        try { localStorage.setItem("darhafs.account", email); } catch (e) {}
        set({ status: "signed-in", email: email, name: me.name || "", busy: false, note: "" });
        startHeartbeat();
        return doSync({ reload: false }).catch(function () { return state; });
      })
      .catch(function (e) {
        set({ busy: false, error: (e && e.message) || "تعذر تسجيل الدخول" });
        return state;
      });
  }

  function syncNow() { return doSync({ reload: true }).catch(function () { return state; }); }


  window.dhSync = {
    get: function () { return state; },
    subscribe: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },
    signIn: signIn,
    signOut: function () { signOut(false); },
    syncNow: syncNow,
    isConfigured: function () { return !!CLIENT_ID; },
    owner: OWNER
  };

  window.addEventListener("dh-data-changed", onLocalChange);

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") pullOnReturn();
  });
  window.addEventListener("focus", function () { pullOnReturn(); });
  window.addEventListener("online", function () {
    if (state.status === "signed-in") schedulePush();
  });

  var tries = 0;
  var resumeTried = false;
  /* quiet token refresh: no prompt, using the account already saved on this device */
  function resumeSession() {
    if (resumeTried || state.busy) return;
    var savedEmail = savedAccount();
    if (!savedEmail) return;
    if (readToken()) return;
    resumeTried = true;
    set({ busy: true, error: "" });
    requestToken(false).then(whoAmI).then(function (me) {
      var email = (me && me.email) || "";
      if (email.toLowerCase() !== OWNER) {
        writeToken(null);
        set({ status: "signed-out", busy: false, email: savedEmail, error: "", note: "" });
        return;
      }
      try { localStorage.setItem("darhafs.account", email); } catch (e) {}
      set({ status: "signed-in", email: email, name: me.name || "", busy: false, error: "", note: "" });
      startHeartbeat();
      doSync({ reload: false }).catch(function () {});
    }).catch(function () {
      /* the browser may hold the silent request back; stay signed in and retry on the first tap */
      resumeTried = false;
      set({ status: "signed-in", email: savedEmail, name: "", busy: false, error: "", note: "الجلسة محفوظة على الجهاز. المزامنة هتكمل لوحدها أول ما تلمس الشاشة." });
      armResumeOnGesture();
    });
  }
  function armResumeOnGesture() {
    var once = function () {
      document.removeEventListener("pointerdown", once, true);
      setTimeout(resumeSession, 60);
    };
    document.addEventListener("pointerdown", once, true);
  }
  function restoreAccountViewOnly() {
    if (sessionRestored) return;
    sessionRestored = true;
    var savedEmail = savedAccount();
    var savedToken = readToken();
    if (savedToken) {
      set({ status: "signed-in", email: savedEmail || OWNER, name: "", busy: false, error: "", note: "متصل. اضغط مزامنة الآن للقراءة أو التحديث." });
      startHeartbeat();
      armResumeOnGesture();
    } else if (savedEmail) {
      set({ status: "signed-in", email: savedEmail, name: "", busy: false, error: "", note: "الجلسة محفوظة على الجهاز. المزامنة هتكمل لوحدها." });
      armResumeOnGesture();
      setTimeout(resumeSession, 400);
    }
  }
  (function waitStore() {
    if (store()) { restoreAccountViewOnly(); return; }
    if (++tries > 120) return;
    setTimeout(waitStore, 100);
  })();
})();

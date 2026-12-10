/* v11.11 Google sign-in + Drive appDataFolder sync for دار حفص.
   - token lives in memory + sessionStorage only (never localStorage)
   - file: appDataFolder / dar-hafs.json
   - merge on updatedAt with a device id: pull, merge, push
   - locked to one account; everything degrades when offline or signed out */
(function () {
  var CLIENT_ID = "904244623439-abc7dkgrc8kmcj3km5e9rk0vtn6btpmk.apps.googleusercontent.com";
  var SCOPE = "openid email profile https://www.googleapis.com/auth/drive.appdata";
  var SCOPE_LIST = SCOPE.split(" ");
  var OWNER = "mahmouedsamy155@gmail.com";
  var FILE = "dar-hafs.json";
  var TKEY = "dh_gtoken";
  var IDSKEY = "dh_sync_ids";
  var DEVKEY = "dh_sync_device";
  var DRIVE = "https://www.googleapis.com/drive/v3";
  var UPLOAD = "https://www.googleapis.com/upload/drive/v3";

  var state = { status: "signed-out", email: "", name: "", lastSync: null, busy: false, error: "", note: "" };
  var listeners = [];
  var token = null;
  var tokenClient = null;
  var gisPromise = null;
  var timer = null;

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
    try {
      var raw = sessionStorage.getItem(TKEY);
      if (raw) {
        var t = JSON.parse(raw);
        if (t && t.access_token && t.expires_at > Date.now() + 60000) { token = t; return t; }
      }
    } catch (e) {}
    return null;
  }
  function writeToken(t) {
    token = t;
    try { t ? sessionStorage.setItem(TKEY, JSON.stringify(t)) : sessionStorage.removeItem(TKEY); } catch (e) {}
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
          try { console.info("[dh-sync] token received, scope=" + (resp.scope || "")); } catch (e) {}
          writeToken({ access_token: resp.access_token, expires_at: Date.now() + (Number(resp.expires_in || 3600) - 60) * 1000, scope: resp.scope || SCOPE });
          resolve(token);
        }
        try {
          tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: CLIENT_ID,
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
              try { console.warn("[dh-sync] sign-in error:", t || "unknown"); } catch (e) {}
              reject(new Error(msg));
            }
          });
          tokenClient.requestAccessToken(interactive ? { prompt: "" } : { prompt: "" });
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

  function doSync(opts) {
    var st = store();
    if (!st) return Promise.reject(new Error("التطبيق لسه بيحمّل"));
    if (state.status !== "signed-in") return Promise.reject(new Error("سجّل الدخول بجوجل الأول"));
    if (navigator.onLine === false) return Promise.reject(new Error("مفيش إنترنت دلوقتي. المزامنة هتكمل لما الاتصال يرجع."));
    if (state.busy) return Promise.resolve(state);
    set({ busy: true, error: "" });
    return Promise.resolve()
      .then(function () { return readToken() || requestToken(true); })
      .then(function () { return st.backup(); })
      .then(function (localBackup) {
        var beforeJson = JSON.stringify(localBackup.data || {});
        var lastIds = readIds();
        var tombLocal = tombstonesFrom(localBackup.data || {}, lastIds);
        return findFile()
          .then(function (f) {
            if (!f) return { remote: null, id: null };
            return downloadFile(f.id).then(function (remote) { return { remote: remote, id: f.id }; });
          })
          .then(function (got) {
            var merged = merge(localBackup, got.remote, tombLocal);
            var body = JSON.stringify(merged);
            var changed = JSON.stringify(merged.data || {}) !== beforeJson;
            return st.restore(merged)
              .then(function () { return uploadFile(got.id, body); })
              .then(function () { writeIds(idsOf(merged.data)); merged.__changed = changed; return merged; });
          });
      })
      .then(function (merged) {
        set({ busy: false, lastSync: new Date().toISOString(), error: "" });
        try { window.dispatchEvent(new CustomEvent("dh-sync-done", { detail: { updatedAt: merged.updatedAt } })); } catch (e) {}
        if (opts && opts.reload) {
          try { window.dispatchEvent(new Event("dh-data-reload")); } catch (e) {}
          if (merged && merged.__changed) setTimeout(function () { try { location.reload(); } catch (e) {} }, 700);
        }
        return state;
      })
      .catch(function (e) {
        set({ busy: false, error: (e && e.message) || "تعذرت المزامنة" });
        throw e;
      });
  }

  function signOut(silent) {
    writeToken(null);
    if (timer) { clearInterval(timer); timer = null; }
    set({ status: "signed-out", email: "", name: "", lastSync: null, busy: false, error: silent ? "" : "", note: "" });
  }

  function signIn() {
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
        set({ status: "signed-in", email: email, name: me.name || "", busy: false });
        if (!timer) timer = setInterval(function () { if (document.visibilityState === "visible") doSync().catch(function () {}); }, 5 * 60 * 1000);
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
    owner: OWNER,
    __test: { merge: merge, recTs: recTs, tombstonesFrom: tombstonesFrom, idsOf: idsOf }
  };

  setTimeout(function () { loadGis().catch(function () {}); }, 1500);

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && state.status === "signed-in") doSync().catch(function () {});
  });
  window.addEventListener("online", function () {
    if (state.status === "signed-in") doSync().catch(function () {});
  });
})();

/* v11.10 motion system: shared timings with the other app.
   hold 90ms · fast 180ms · base 220ms · slow 260ms · cubic-bezier(0.2,0.8,0.2,1)
   Data commits first: this file only animates what React already rendered.
   Rows are matched by parent + index, because React rebuilds the row nodes. */
(function () {
  var EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
  var HOLD = 90, FAST = 180, BASE = 220, SLOW = 260;
  var reduce = false;
  try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}

  var st = document.createElement("style");
  st.textContent =
    ".dh-settle{animation:dhSettle " + SLOW + "ms " + EASE + " both}" +
    "@keyframes dhSettle{0%{background-color:rgba(201,162,39,0)}25%{background-color:rgba(201,162,39,.32)}100%{background-color:rgba(201,162,39,0)}}" +
    ".dh-ghost{position:fixed;margin:0;padding:0;z-index:55;pointer-events:none;overflow:hidden;opacity:1}" +
    "@media (prefers-reduced-motion: reduce){.dh-settle{animation:none!important}}";
  document.head.appendChild(st);
  if (reduce) return;

  var save = null; // {parent, index, at}

  function rowsList() {
    return Array.prototype.slice.call(document.querySelectorAll("main tr, main .rounded-xl.border, main .dh-row"));
  }

  function rowOf(node) {
    var el = node;
    while (el && el !== document.body) {
      var r = el.getBoundingClientRect();
      var cls = (el.className || "").toString();
      if (r.height > 44 && (el.tagName === "TR" || /rounded-xl|rounded-lg|dh-row/.test(cls))) return el;
      el = el.parentElement;
    }
    return null;
  }

  document.addEventListener("pointerdown", function (e) {
    try {
    ctx = null; save = null;
    var btn = e.target && e.target.closest ? e.target.closest("button,a") : null;
    var row = rowOf(btn);
    var vis = rowsList().filter(function (k) { return k.getBoundingClientRect().top > 0; });
    var idx = vis.indexOf(row);
    var label = (btn.getAttribute("aria-label") || "") + " " + btn.textContent;
    var isDelete = /حذف|مسح|إزالة/.test(label) || !!btn.querySelector("svg.lucide-trash2,svg.lucide-trash-2,svg.lucide-trash");
    var rect = row.getBoundingClientRect();
    if (isDelete) {
      var clone = null;
      try { clone = row.cloneNode(true); } catch (err) {}
      var visible = function () { return rowsList().filter(function (k) { return k.getBoundingClientRect().top > 0; }); };
      var job = { rect: rect, clone: clone, row: row, index: idx, count: visible().length };
      (function waitGone(t0) {
        if (visible().length >= job.count) {
          if (Date.now() - t0 < 3000) requestAnimationFrame(function () { waitGone(t0); });
          return;
        }
        var ph = document.createElement("div");
        ph.className = "dh-leaving";
        ph.style.cssText = "height:" + job.rect.height + "px;overflow:hidden;opacity:1;transition:none;margin:0;padding:0";
        var inner = document.createElement("div");
        inner.style.cssText = "height:" + job.rect.height + "px;overflow:hidden";
        try {
          if (job.clone.tagName === "TR") {
            var t = document.createElement("table");
            t.style.cssText = "width:" + job.rect.width + "px;border-collapse:collapse";
            var tb = document.createElement("tbody");
            tb.appendChild(job.clone);
            t.appendChild(tb);
            inner.appendChild(t);
          } else {
            job.clone.style.width = job.rect.width + "px";
            inner.appendChild(job.clone);
          }
        } catch (e) {}
        ph.appendChild(inner);
        var list = visible();
        var anchor = list[job.index] || null;
        try {
          if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(ph, anchor);
          else mainEl().appendChild(ph);
        } catch (e) { return; }
        setTimeout(function () {
          ph.style.transition = "height " + BASE + "ms " + EASE + ", opacity " + FAST + "ms " + EASE;
          ph.style.height = "0px";
          ph.style.opacity = "0";
        }, HOLD);
        var kill = function () { ph.remove(); };
        ph.addEventListener("transitionend", kill, { once: true });
        setTimeout(kill, HOLD + BASE + 150);
      })(Date.now());
    } else {
      save = { index: idx, top: rect.top, at: Date.now() };
    }
    } catch (err) {}
  }, true);

  function ghost(c) {
    try {
      var wrap = document.createElement("div");
      wrap.className = "dh-ghost";
      wrap.style.cssText = "left:" + c.rect.left + "px;top:" + c.rect.top + "px;width:" + c.rect.width + "px;height:" + c.rect.height + "px";
      var node = c.clone;
      if (node.tagName === "TR") {
        var t = document.createElement("table");
        t.style.cssText = "width:" + c.rect.width + "px;border-collapse:collapse";
        var tb = document.createElement("tbody");
        tb.appendChild(node);
        t.appendChild(tb);
        wrap.appendChild(t);
      } else {
        node.style.width = c.rect.width + "px";
        wrap.appendChild(node);
      }
      document.body.appendChild(wrap);
      setTimeout(function () {
        wrap.style.transition = "height " + BASE + "ms " + EASE + ", opacity " + FAST + "ms " + EASE;
        wrap.style.height = "0px";
        wrap.style.opacity = "0";
      }, HOLD);
      setTimeout(function () { wrap.remove(); }, HOLD + BASE + 100);
    } catch (e) {}
  }

  function settleRow(s) {
    setTimeout(function () {
      var row = null, list = rowsList(), best = 1e9;
      for (var i = 0; i < list.length; i++) {
        var d = Math.abs(list[i].getBoundingClientRect().top - s.top);
        if (d < best) { best = d; row = list[i]; }
      }
      if (best > 120) return;
      if (!row) return;
      row.classList.add("dh-settle");
      setTimeout(function () { row.classList.remove("dh-settle"); }, SLOW + 100);
    }, HOLD);
  }

  var obs = new MutationObserver(function (muts) {
    try {
    var removed = false, changed = false, i, j;
    for (i = 0; i < muts.length; i++) {
      var m = muts[i];
      if (m.type === "childList" && m.removedNodes && m.removedNodes.length) { removed = true; changed = true; }
      else if (m.type === "childList" && m.addedNodes && m.addedNodes.length) { changed = true; }
      else if (m.type === "characterData") { changed = true; }
    }
    if (!changed) return;

    if (save && Date.now() - save.at < 1500) { var s = save; save = null; settleRow(s); }
    } catch (err) {}
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
})();

/* v11.76.56: انتقال ناعم بين الصفحات (200ms) - يحترم تقليل الحركة */
(function () {
  var reduce = false;
  try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
  if (reduce) return;
  var last = "";
  function paint() {
    var main = document.querySelector("main");
    if (!main) return;
    var el = main.firstElementChild;
    if (!el) return;
    el.classList.remove("dh-page-in");
    void el.offsetWidth;
    el.classList.add("dh-page-in");
    setTimeout(function () { try { el.classList.remove("dh-page-in"); } catch (e) {} }, 420);
  }
  function onRoute() {
    var h = location.hash || "";
    if (h === last) return;
    last = h;
    setTimeout(paint, 40);
  }
  window.addEventListener("hashchange", onRoute);
  setTimeout(onRoute, 500);
})();

/* v11.76.66: نبضة خفيفة مع كل ضغطة على زر/أيقونة، وتأكيد بصري بعد الحفظ */
(function () {
  var reduce = false;
  try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
  if (reduce) return;
  document.addEventListener("pointerdown", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var el = t.closest("button, [role='button'], .dh-btn, .dh-chip-btn, a[href]");
    if (!el) return;
    el.classList.remove("dh-tap");
    void el.offsetWidth;
    el.classList.add("dh-tap");
    setTimeout(function () { el.classList.remove("dh-tap"); }, 240);
  }, true);
})();

/* v11.76.66: تأكيد بصري لتسجيل الحضور وحفظ الاشتراك */
(function () {
  var reduce = false;
  try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}
  if (reduce) return;
  function pulse(el, cls, ms) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(function () { el.classList.remove(cls); }, ms);
  }
  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var seg = t.closest(".dh-seg-btn");
    if (seg) {
      pulse(seg, "dh-att-pop", 360);
      var attRow = seg.closest("tr, .dh-att-row, .dh-card, .rounded-xl");
      pulse(attRow || seg, "dh-row-saved", 560);
    }
    var save = t.closest(".dh-attendance-save, .dh-sub2 button, .dh-sub-row button, .dh-items-cell button");
    if (save) {
      var row = save.closest(".dh-sub2, .dh-sub-row, tr");
      pulse(row || save, "dh-row-saved", 620);
    }
  }, true);
})();

/* Quran reader module.
   Standalone: no build step, no dependencies. Mount it with
     createQuranReader(document.querySelector('#quran'), { surahs: window.QR_SURAHS })
   Text: Tanzil Uthmani (Hafs) through the AlQuran Cloud API, cached on the device.
   Audio: full-surah recitation (Mishary Alafasy) from the Islamic Network CDN. */

(function (global) {
  var API = 'https://api.alquran.cloud/v1/surah/';
  var AUDIO = 'https://cdn.islamic.network/quran/audio-surah/128/ar.alafasy/';
  var TEXT_CACHE = 'darhafs.quran.surah:';
  var FONT_KEY = 'darhafs.quran.font';
  var LAST_KEY = 'darhafs.quran.last';

  var DEFAULTS = {
    surahs: null, // [{ n, name, ayahs, type }]
    startSurah: 1,
    reciter: 'ar.alafasy',
  };

  function readCache(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeCache(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* storage full or blocked: the reader still works online */
    }
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function createQuranReader(root, options) {
    var config = Object.assign({}, DEFAULTS, options || {});
    var state = {
      surah: Number(readCache(LAST_KEY) || config.startSurah) || 1,
      font: Number(readCache(FONT_KEY) || 28),
      pen: false,
      loading: false,
    };

    root.classList.add('qr');
    root.innerHTML = '';

    /* ------------------------------- toolbar ------------------------------- */
    var bar = el('div', 'qr__bar');
    var title = el('h2', 'qr__title', 'القرآن الكريم');

    var select = el('select', 'qr__select');
    select.setAttribute('aria-label', 'اختيار السورة');

    var pageWrap = document.createElement('label');
    pageWrap.style.display = 'flex';
    pageWrap.style.alignItems = 'center';
    pageWrap.style.gap = '6px';
    pageWrap.style.fontSize = '13px';
    pageWrap.style.color = 'var(--qr-muted)';
    pageWrap.appendChild(document.createTextNode('صفحة'));
    var pageInput = el('input', 'qr__input');
    pageInput.type = 'number';
    pageInput.min = '1';
    pageInput.max = '604';
    pageInput.inputMode = 'numeric';
    pageInput.setAttribute('aria-label', 'رقم الصفحة');
    pageWrap.appendChild(pageInput);

    var goBtn = el('button', 'qr__btn', 'انتقال');
    goBtn.type = 'button';

    var prevBtn = el('button', 'qr__btn', 'السابقة');
    prevBtn.type = 'button';
    var nextBtn = el('button', 'qr__btn', 'التالية');
    nextBtn.type = 'button';

    var zoomOut = el('button', 'qr__btn', 'أ-');
    zoomOut.type = 'button';
    zoomOut.setAttribute('aria-label', 'تصغير الخط');
    var zoomIn = el('button', 'qr__btn', 'أ+');
    zoomIn.type = 'button';
    zoomIn.setAttribute('aria-label', 'تكبير الخط');

    var penBtn = el('button', 'qr__btn', 'قلم');
    penBtn.type = 'button';
    penBtn.setAttribute('aria-pressed', 'false');
    var clearBtn = el('button', 'qr__btn', 'مسح');
    clearBtn.type = 'button';

    bar.appendChild(title);
    bar.appendChild(select);
    bar.appendChild(pageWrap);
    bar.appendChild(goBtn);
    bar.appendChild(prevBtn);
    bar.appendChild(nextBtn);
    bar.appendChild(zoomOut);
    bar.appendChild(zoomIn);
    bar.appendChild(penBtn);
    bar.appendChild(clearBtn);

    /* -------------------------------- stage -------------------------------- */
    var status = el('div', 'qr__status');
    var stage = el('div', 'qr__stage');
    var page = el('div', 'qr__page');
    var canvas = el('canvas', 'qr__pen');
    stage.appendChild(page);
    stage.appendChild(canvas);

    /* -------------------------------- audio -------------------------------- */
    var audioBar = el('div', 'qr__audio');
    var audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'none';
    audioBar.appendChild(audio);

    root.appendChild(bar);
    root.appendChild(status);
    root.appendChild(stage);
    root.appendChild(audioBar);

    /* ------------------------------- helpers ------------------------------- */
    function setStatus(text) {
      status.textContent = text || '';
    }

    function surahMeta(n) {
      var list = config.surahs || [];
      for (var i = 0; i < list.length; i += 1) {
        if (Number(list[i].n) === Number(n)) return list[i];
      }
      return null;
    }

    function applyFont() {
      page.style.setProperty('--qr-font', state.font + 'px');
      writeCache(FONT_KEY, state.font);
    }

    function fillSelect() {
      var list = config.surahs || [];
      select.innerHTML = '';
      list.forEach(function (surah) {
        var option = document.createElement('option');
        option.value = String(surah.n);
        option.textContent = surah.n + '. ' + String(surah.name).replace(/^سُورَةُ\s*/, '');
        select.appendChild(option);
      });
      select.value = String(state.surah);
    }

    /* ------------------------------ rendering ------------------------------ */
    function render(surah) {
      page.innerHTML = '';

      var head = el('div', 'qr__surah-head');
      head.appendChild(el('h3', 'qr__surah-name', surah.name));
      head.appendChild(
        el(
          'p',
          'qr__surah-meta',
          surah.revelationType === 'Meccan' ? 'مكية' : 'مدنية',
        ),
      );
      head.lastChild.textContent += ' · ' + surah.numberOfAyahs + ' آية';
      page.appendChild(head);

      if (surah.number !== 1 && surah.number !== 9) {
        page.appendChild(el('span', 'qr__bismillah', 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ'));
      }

      var body = el('div', 'qr__text');
      var lastPage = 0;

      surah.ayahs.forEach(function (ayah) {
        if (ayah.page && ayah.page !== lastPage) {
          if (lastPage !== 0) {
            var marker = el('span', 'qr__page-marker', 'صفحة ' + ayah.page);
            marker.dataset.page = String(ayah.page);
            body.appendChild(marker);
          }
          lastPage = ayah.page;
        }
        var span = el('span', 'qr__ayah');
        span.dataset.ayah = String(ayah.numberInSurah);
        span.dataset.page = String(ayah.page || '');
        span.appendChild(document.createTextNode(String(ayah.text).replace(/^\uFEFF/, '') + ' '));
        span.appendChild(el('span', 'qr__num', String(ayah.numberInSurah)));
        body.appendChild(span);
        body.appendChild(document.createTextNode(' '));
      });

      page.appendChild(body);
      applyFont();
    }

    function loadSurah(number, options) {
      var target = Number(number);
      if (!target || target < 1 || target > 114) return;
      state.surah = target;
      writeCache(LAST_KEY, target);
      select.value = String(target);
      audio.src = AUDIO + target + '.mp3';
      var meta = surahMeta(target);
      pageInput.value = '';

      var cached = readCache(TEXT_CACHE + target);
      if (cached) {
        render(cached);
        setStatus('');
        if (options && options.page) jumpToPage(options.page);
        return;
      }

      state.loading = true;
      setStatus('جارٍ تحميل السورة…');
      page.innerHTML = '';
      fetch(API + target + '/quran-uthmani')
        .then(function (response) {
          if (!response.ok) throw new Error('http ' + response.status);
          return response.json();
        })
        .then(function (payload) {
          var surah = payload.data;
          writeCache(TEXT_CACHE + target, surah);
          render(surah);
          setStatus(meta ? meta.ayahs + ' آية · محفوظة على هذا الجهاز' : '');
          if (options && options.page) jumpToPage(options.page);
        })
        .catch(function () {
          setStatus('تعذّر تحميل السورة. تحقّق من الاتصال ثم أعد المحاولة.');
        })
        .then(function () {
          state.loading = false;
        });
    }

    function jumpToPage(pageNumber) {
      var target = Number(pageNumber);
      if (!target) return;
      var nodes = page.querySelectorAll('[data-page]');
      var found = null;
      for (var i = 0; i < nodes.length; i += 1) {
        if (Number(nodes[i].dataset.page) === target) {
          found = nodes[i];
          break;
        }
      }
      if (!found) {
        setStatus('الصفحة ' + target + ' ليست داخل هذه السورة');
        return;
      }
      page.querySelectorAll('.qr__ayah--target').forEach(function (node) {
        node.classList.remove('qr__ayah--target');
      });
      if (found.classList.contains('qr__ayah')) found.classList.add('qr__ayah--target');
      stage.scrollTo({ top: Math.max(0, found.offsetTop - 80), behavior: 'smooth' });
      setStatus('صفحة ' + target);
    }

    /* --------------------------------- pen --------------------------------- */
    function sizeCanvas() {
      var rect = stage.getBoundingClientRect();
      var ratio = window.devicePixelRatio || 1;
      var saved = canvas.width && canvas.height ? canvas.toDataURL() : null;
      canvas.width = Math.round(rect.width * ratio);
      canvas.height = Math.round(rect.height * ratio);
      canvas.style.width = rect.width + 'px';
      canvas.style.height = rect.height + 'px';
      var context = canvas.getContext('2d');
      context.scale(ratio, ratio);
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.lineWidth = 2.5;
      context.strokeStyle = '#c0392b';
      if (saved) {
        var image = new Image();
        image.onload = function () {
          context.drawImage(image, 0, 0, rect.width, rect.height);
        };
        image.src = saved;
      }
    }

    var drawing = false;

    function pointFrom(event) {
      var rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    canvas.addEventListener('pointerdown', function (event) {
      if (!state.pen) return;
      drawing = true;
      canvas.setPointerCapture(event.pointerId);
      var point = pointFrom(event);
      var context = canvas.getContext('2d');
      context.beginPath();
      context.moveTo(point.x, point.y);
    });

    canvas.addEventListener('pointermove', function (event) {
      if (!drawing) return;
      var point = pointFrom(event);
      var context = canvas.getContext('2d');
      context.lineTo(point.x, point.y);
      context.stroke();
    });

    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (name) {
      canvas.addEventListener(name, function () {
        drawing = false;
      });
    });

    function togglePen(on) {
      state.pen = on == null ? !state.pen : on;
      canvas.classList.toggle('qr__pen--on', state.pen);
      penBtn.setAttribute('aria-pressed', state.pen ? 'true' : 'false');
      if (state.pen) sizeCanvas();
    }

    function clearPen() {
      var context = canvas.getContext('2d');
      context.clearRect(0, 0, canvas.width, canvas.height);
    }

    /* ------------------------------- controls ------------------------------ */
    select.addEventListener('change', function () {
      loadSurah(select.value);
    });
    prevBtn.addEventListener('click', function () {
      loadSurah(Math.max(1, state.surah - 1));
    });
    nextBtn.addEventListener('click', function () {
      loadSurah(Math.min(114, state.surah + 1));
    });
    goBtn.addEventListener('click', function () {
      jumpToPage(pageInput.value);
    });
    pageInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') jumpToPage(pageInput.value);
    });
    zoomIn.addEventListener('click', function () {
      state.font = Math.min(52, state.font + 2);
      applyFont();
    });
    zoomOut.addEventListener('click', function () {
      state.font = Math.max(18, state.font - 2);
      applyFont();
    });
    penBtn.addEventListener('click', function () {
      togglePen();
    });
    clearBtn.addEventListener('click', function () {
      clearPen();
    });
    window.addEventListener('resize', function () {
      if (state.pen) sizeCanvas();
    });

    /* --------------------------------- boot -------------------------------- */
    function boot() {
      if (config.surahs && config.surahs.length) {
        fillSelect();
        loadSurah(state.surah);
        return;
      }
      fetch('https://api.alquran.cloud/v1/surah')
        .then(function (response) {
          return response.json();
        })
        .then(function (payload) {
          config.surahs = payload.data.map(function (surah) {
            return {
              n: surah.number,
              name: surah.name,
              ayahs: surah.numberOfAyahs,
              type: surah.revelationType,
            };
          });
          fillSelect();
          loadSurah(state.surah);
        })
        .catch(function () {
          setStatus('تعذّر تحميل قائمة السور. تحقّق من الاتصال.');
        });
    }

    boot();

    return {
      goToSurah: loadSurah,
      goToPage: jumpToPage,
      togglePen: togglePen,
      clearPen: clearPen,
    };
  }

  global.createQuranReader = createQuranReader;
})(window);

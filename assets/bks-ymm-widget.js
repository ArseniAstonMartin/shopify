/**
 * BestKeyShop vehicle search (Make / Model / Year) — loads theme CSV directly.
 */
(function () {
  if (window.__bksYmmWidget) return;
  window.__bksYmmWidget = true;

  var CSV_FALLBACK =
    'https://bestkeyshop.com/cdn/shop/t/13/assets/s1zifj-t0_myshopify_com.csv?v=20260526ymm';

  function csvUrl() {
    if (window.bksEasysearchDbUrl) return window.bksEasysearchDbUrl;
    return CSV_FALLBACK;
  }

  function parseCsv(text) {
    var tree = {};
    var lines = text.split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line) continue;
      var parts = line.split(',');
      if (parts.length < 4) continue;
      var make = (parts[0] || '').trim();
      var model = (parts[1] || '').trim();
      var year = (parts[2] || '').trim();
      var tail = (parts[3] || '').trim();
      if (!make || !model || !year || !tail) continue;
      if (!tree[make]) tree[make] = {};
      if (!tree[make][model]) tree[make][model] = {};
      var url = tail;
      if (url.indexOf('>>') === 0) url = '/products/' + url.slice(2).split('$$$')[0];
      else if (url.indexOf('%3E%3E') === 0) url = '/products/' + url.slice(6).split('$$$')[0];
      tree[make][model][year] = url;
    }
    return tree;
  }

  function fillSelect(sel, items, placeholder) {
    if (!sel) return;
    sel.innerHTML = '';
    var ph = document.createElement('option');
    ph.value = '';
    ph.textContent = placeholder;
    sel.appendChild(ph);
    items.sort(function (a, b) {
      var na = parseInt(a, 10);
      var nb = parseInt(b, 10);
      if (!isNaN(na) && !isNaN(nb)) return na - nb;
      return String(a).localeCompare(String(b));
    });
    items.forEach(function (item) {
      var o = document.createElement('option');
      o.value = item;
      o.textContent = item;
      sel.appendChild(o);
    });
  }

  function initWidget(root, tree) {
    var makeSel = root.querySelector('[data-bks-ymm-make]');
    var modelSel = root.querySelector('[data-bks-ymm-model]');
    var yearSel = root.querySelector('[data-bks-ymm-year]');
    var btn = root.querySelector('[data-bks-ymm-search]');
    if (!makeSel || !modelSel || !yearSel) return;

    fillSelect(makeSel, Object.keys(tree), 'Select Make');

    makeSel.addEventListener('change', function () {
      var m = makeSel.value;
      var models = m && tree[m] ? Object.keys(tree[m]) : [];
      fillSelect(modelSel, models, 'Select Model');
      fillSelect(yearSel, [], 'Select Year');
    });

    modelSel.addEventListener('change', function () {
      var m = makeSel.value;
      var mo = modelSel.value;
      var years = m && mo && tree[m] && tree[m][mo] ? Object.keys(tree[m][mo]) : [];
      fillSelect(yearSel, years, 'Select Year');
    });

    function go() {
      var m = makeSel.value;
      var mo = modelSel.value;
      var y = yearSel.value;
      if (!m || !mo || !y || !tree[m] || !tree[m][mo] || !tree[m][mo][y]) return;
      window.location.href = tree[m][mo][y];
    }

    if (btn) btn.addEventListener('click', go);
    yearSel.addEventListener('change', function () {
      if (yearSel.value) go();
    });
  }

  function ensureRoots() {
    var roots = document.querySelectorAll('[data-bks-ymm-root]');
    if (roots.length) return roots;
    var host =
      document.querySelector('.easysearch-header-block') ||
      document.querySelector('.header__easysearch') ||
      document.querySelector('[class*="easysearch"]');
    if (!host || !host.parentNode) return roots;
    var wrap = document.createElement('div');
    wrap.className = 'bks-ymm-widget';
    wrap.setAttribute('data-bks-ymm-root', '');
    wrap.innerHTML =
      '<div class="bks-ymm-widget__inner"><span class="bks-ymm-widget__label">Search By Vehicle</span>' +
      '<div class="bks-ymm-widget__fields">' +
      '<div class="bks-ymm-field"><select data-bks-ymm-make aria-label="Make"><option value="">Select Make</option></select></div>' +
      '<div class="bks-ymm-field"><select data-bks-ymm-model aria-label="Model"><option value="">Select Model</option></select></div>' +
      '<div class="bks-ymm-field"><select data-bks-ymm-year aria-label="Year"><option value="">Select Year</option></select></div>' +
      '<button type="button" class="bks-ymm-widget__btn" data-bks-ymm-search aria-label="Search">' +
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">' +
      '<path d="M10.5 3a7.5 7.5 0 1 1 4.95 13.09l4.22 4.22-1.06 1.06-4.22-4.22A7.5 7.5 0 0 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 1 0 0-11Z"/></svg></button></div></div>';
    host.parentNode.insertBefore(wrap, host);
    host.hidden = true;
    host.style.display = 'none';
    return document.querySelectorAll('[data-bks-ymm-root]');
  }

  function mount() {
    var roots = ensureRoots();
    if (!roots.length) return;
    fetch(csvUrl(), { cache: 'reload', credentials: 'omit' })
      .then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.text();
      })
      .then(function (text) {
        var tree = parseCsv(text);
        window.__bksYmmTree = tree;
        roots.forEach(function (root) {
          initWidget(root, tree);
        });
        document.querySelectorAll('.easysearch-header-block').forEach(function (el) {
          el.style.display = 'none';
        });
      })
      .catch(function () {});
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
  window.addEventListener('load', mount);
})();

/**
 * Runs even when storefront HTML is cached (loaded via ScriptTag or qty-cart-fix).
 * 1) Reload EasySearch YMM from full theme CSV
 * 2) Fix mainland description text overlapping spec tables
 */
(function () {
  if (window.__bksForceFixLoaded) return;
  window.__bksForceFixLoaded = true;

  function bksCsvUrl() {
    if (window.bksEasysearchDbUrl) return window.bksEasysearchDbUrl;
    return 'https://bestkeyshop.com/cdn/shop/t/13/assets/s1zifj-t0_myshopify_com.csv?v=20260525fix';
  }
  var CSV_URL = bksCsvUrl();

  function injectMainlandCss() {
    if (document.getElementById('bks-mainland-layout-fix')) return;
    var s = document.createElement('style');
    s.id = 'bks-mainland-layout-fix';
    s.textContent =
      '.bks-mainland-product-copy{display:flow-root;clear:both}' +
      '.bks-mainland-product-copy p{margin-top:0!important;margin-bottom:1rem!important;font-weight:400!important}' +
      '.bks-mainland-product-copy .bks-spec-table{margin:1.25rem 0 1rem;display:table;table-layout:fixed;width:100%}' +
      '.bks-mainland-product-copy .bks-fitment-note{margin-top:1rem!important;padding-top:.75rem;clear:both;word-break:break-word}' +
      '.tt-collapse-content .bks-mainland-product-copy,.tab-pane .bks-mainland-product-copy{clear:both}';
    document.head.appendChild(s);
  }

  function reloadYmm() {
    var es = window.easysearch;
    if (!es || !es.Papa || !es._papaparseChunkHandler || !es._papaparseCompleteHandler) return false;
    var ranged =
      es.settings && es.settings.form ? es.settings.form.ranged_field : 2;
    if (es.settings && es.settings.form) es.settings.form.db = CSV_URL;
    es.dbSRC = CSV_URL;
    es.tree = {};
    fetch(CSV_URL, { cache: 'reload', credentials: 'omit' })
      .then(function (r) {
        if (!r.ok) throw new Error(r.status);
        return r.text();
      })
      .then(function (text) {
        es.Papa.parse(text, {
          download: false,
          header: false,
          skipEmptyLines: true,
          delimiter: ',',
          chunk: function (chunk) {
            es._papaparseChunkHandler(chunk, ranged);
          },
          complete: function () {
            es._papaparseCompleteHandler();
            if (typeof es.renderWidgets === 'function') es.renderWidgets();
          },
        });
      })
      .catch(function () {});
    return true;
  }

  function tryReload() {
    injectMainlandCss();
    return reloadYmm();
  }

  injectMainlandCss();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tryReload);
  } else {
    tryReload();
  }
  window.addEventListener('load', tryReload);
  [800, 2000, 5000, 10000].forEach(function (ms) {
    setTimeout(tryReload, ms);
  });

  document.addEventListener('easysearch_tree_inited', function () {
    var es = window.easysearch;
    if (!es) return;
    var src = es.dbSRC || (es.settings && es.settings.form && es.settings.form.db) || '';
    if (src.indexOf('/t/2/') !== -1 || src.indexOf('1776854626') !== -1) reloadYmm();
  });
})();

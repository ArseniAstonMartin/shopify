(function () {
  if (window.__bksEasysearchOverride) return;
  window.__bksEasysearchOverride = true;

  var CSV_URL =
    window.bksEasysearchDbUrl ||
    'https://bestkeyshop.com/cdn/shop/t/13/assets/s1zifj-t0_myshopify_com.csv?v=20260527ymm2';

  window.__bksFixEasysearchLinks = fixTreeProductLinks;

  function fixTreeProductLinks(es) {
    if (!es || !es.tree) return;
    function walk(node) {
      if (!node || typeof node !== 'object') return;
      for (var k in node) {
        var v = node[k];
        if (typeof v === 'string' && v.indexOf('/collections/all/') === 0) {
          var tail = v.replace('/collections/all/', '');
          var bits = tail.split('$$$');
          var handle = bits[0];
          var kind = bits[1] || '';
          if (kind.charAt(0) === 'p') node[k] = '/products/' + handle;
        } else if (typeof v === 'object') walk(v);
      }
    }
    walk(es.tree);
  }

  function reloadYmm() {
    var es = window.easysearch;
    if (!es || !es.Papa || !es._papaparseChunkHandler || !es._papaparseCompleteHandler) return false;
    var ranged = es.settings && es.settings.form ? es.settings.form.ranged_field : 2;
    if (es.settings && es.settings.form) es.settings.form.db = CSV_URL;
    es.dbSRC = CSV_URL;
    es.tree = {};
    fetch(CSV_URL, { cache: 'reload', credentials: 'omit' })
      .then(function (r) {
        return r.text();
      })
      .then(function (text) {
        es.Papa.parse(text, {
          download: false,
          header: false,
          skipEmptyLines: true,
          delimiter: ',',
          chunk: function (c) {
            es._papaparseChunkHandler(c, ranged);
          },
          complete: function () {
            es._papaparseCompleteHandler();
            fixTreeProductLinks(es);
            if (typeof es.renderWidgets === 'function') es.renderWidgets();
          },
        });
      })
      .catch(function () {});
    return true;
  }

  function run() {
    reloadYmm();
  }

  document.addEventListener('easysearch_tree_inited', function () {
    reloadYmm();
  });
  document.addEventListener('easysearch_settings_inited', function () {
    reloadYmm();
  });

  window.addEventListener('load', run);
  [300, 1000, 2500, 6000].forEach(function (ms) {
    setTimeout(run, ms);
  });
})();

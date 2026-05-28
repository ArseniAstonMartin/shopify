/**
 * Mobile: show YMM in header (widget mounts there). Desktop: unchanged.
 * No DOM moves — moving nodes broke EasySearch click handlers.
 */
(function () {
  if (window.__bksEasysearchPlacementCss) return;
  window.__bksEasysearchPlacementCss = true;
  var style = document.createElement('style');
  style.id = 'bks-easysearch-placement';
  style.textContent =
    '@media screen and (max-width:1024px){' +
    '.easysearch-header-block{display:block!important;flex:1 1 100%!important;width:100%!important;max-width:100%!important;}' +
    '.easysearch-main-block{display:none!important;}' +
    '.tt-mobile-header .easysearch-header-block,.tt-stuck-nav .easysearch-header-block{margin:8px 0 4px;}' +
    '}';
  document.head.appendChild(style);
})();

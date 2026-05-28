/**
 * Mega menu / dropdown images use data-src + LazyLoad. Hidden panels never
 * intersect the viewport, so images can stay "Pending" forever. Hydrate on open.
 */
(function () {
  document.addEventListener(
    'click',
    function (e) {
      var a = e.target.closest('a.bks-nav-no-navigate');
      if (!a || a.getAttribute('href') !== '#') return;
      e.preventDefault();
    },
    true
  );

  function hydrateImages(root) {
    if (!root || !root.querySelectorAll) return;
    root.querySelectorAll('img.lazyload').forEach(function (img) {
      var ds = img.getAttribute('data-src');
      var dss = img.getAttribute('data-srcset');
      if (ds) {
        img.setAttribute('src', ds);
        img.removeAttribute('data-src');
      }
      if (dss) {
        img.setAttribute('srcset', dss);
        img.removeAttribute('data-srcset');
      }
      img.classList.remove('lazyload');
    });
  }

  function bindMenu(root) {
    if (!root) return;
    root.querySelectorAll('li.dropdown').forEach(function (li) {
      li.addEventListener(
        'mouseenter',
        function () {
          hydrateImages(li);
        },
        { passive: true }
      );
      li.addEventListener('focusin', function () {
        hydrateImages(li);
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      bindMenu(document.querySelector('.tt-desctop-menu'));
      var mob = document.querySelector('.panel-menu.mobile-main-menu');
      if (mob) {
        mob.addEventListener(
          'pointerdown',
          function () {
            hydrateImages(mob);
          },
          { passive: true }
        );
      }
    });
  } else {
    bindMenu(document.querySelector('.tt-desctop-menu'));
    var mobOpen = document.querySelector('.panel-menu.mobile-main-menu');
    if (mobOpen) {
      mobOpen.addEventListener(
        'pointerdown',
        function () {
          hydrateImages(mobOpen);
        },
        { passive: true }
      );
    }
  }
})();

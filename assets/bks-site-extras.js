(function () {
  if (window.__bksSiteExtrasLoaded) return;
  window.__bksSiteExtrasLoaded = true;

  /* --- Плавающая панель соцсетей: всплывает при прокрутке вверх (один клон, без дублей) --- */
  function initFooterFloat() {
    if (window.__bksFooterFloatInit) return;
    var source = document.querySelector('footer .social-bar-wrap');
    var host = document.getElementById('bks-footer-float');
    if (!source || !host) return;

    var inner = host.querySelector('.bks-footer-float__inner');
    if (!inner) return;

    window.__bksFooterFloatInit = true;
    inner.innerHTML = '';
    inner.appendChild(source.cloneNode(true));

    var lastY = window.pageYOffset || document.documentElement.scrollTop || 0;
    var ticking = false;
    var minScroll = 160;
    var deltaThreshold = 6;
    var hideTimer = null;

    function setVisible(show) {
      host.classList.toggle('is-visible', !!show);
      host.setAttribute('aria-hidden', show ? 'false' : 'true');
    }

    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        var y = window.pageYOffset || document.documentElement.scrollTop || 0;
        var delta = lastY - y;
        var docH = document.documentElement.scrollHeight || 0;
        var viewH = window.innerHeight || 0;
        var nearFooter = y + viewH > docH - 120;

        if (y < minScroll || nearFooter) {
          setVisible(false);
        } else if (delta > deltaThreshold) {
          setVisible(true);
          if (hideTimer) clearTimeout(hideTimer);
          hideTimer = setTimeout(function () {
            setVisible(false);
          }, 4200);
        } else if (delta < -deltaThreshold) {
          setVisible(false);
        }

        lastY = y;
        ticking = false;
      });
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    host.addEventListener('mouseenter', function () {
      if (hideTimer) clearTimeout(hideTimer);
    });
    host.addEventListener('mouseleave', function () {
      if (host.classList.contains('is-visible')) {
        hideTimer = setTimeout(function () {
          setVisible(false);
        }, 1800);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFooterFloat, { once: true });
  } else {
    initFooterFloat();
  }
})();

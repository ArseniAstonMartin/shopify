(function () {
  if (window.__qtyCartFixLoaded) return;
  window.__qtyCartFixLoaded = true;

  var CART_URL = '/cart.js';
  var ADD_URL = '/cart/add.js';
  var CHANGE_URL = '/cart/change.js';
  var UNTRACKED_MAX = 9999;

  var cartState = null;
  var cartQueue = Promise.resolve();
  var pendingQty = Object.create(null);
  var syncingVariants = Object.create(null);

  var SVG_MINUS =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="20" height="20" aria-hidden="true"><path fill-rule="evenodd" d="M4.25 12a.75.75 0 0 1 .75-.75h14a.75.75 0 0 1 0 1.5H5a.75.75 0 0 1-.75-.75Z" clip-rule="evenodd"/></svg>';
  var SVG_PLUS =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" width="20" height="20" aria-hidden="true"><path fill-rule="evenodd" d="M12 3.75a.75.75 0 0 1 .75.75v6.75h6.75a.75.75 0 0 1 0 1.5h-6.75v6.75a.75.75 0 0 1-1.5 0v-6.75H4.5a.75.75 0 0 1 0-1.5h6.75V4.5a.75.75 0 0 1 .75-.75Z" clip-rule="evenodd"/></svg>';

  function clampInt(n, min, max) {
    n = parseInt(n, 10);
    if (isNaN(n)) n = min;
    if (n < min) n = min;
    if (max != null && n > max) n = max;
    return n;
  }

  function hasPending(variantId) {
    return Object.prototype.hasOwnProperty.call(pendingQty, variantId);
  }

  function parseInventory(form) {
    var map = Object.create(null);
    if (!form) return map;
    var raw = form.getAttribute('data-bks-inventory') || '';
    raw.split(',').forEach(function (part) {
      if (!part) return;
      var c = part.indexOf(':');
      if (c < 1) return;
      map[part.slice(0, c)] = part.slice(c + 1);
    });
    if (Object.keys(map).length) return map;
    var card = form.closest('.bks-product-card');
    var legacy = card ? card.getAttribute('data-quantity') || '' : '';
    legacy.split(';').forEach(function (seg) {
      if (!seg) return;
      var d = seg.indexOf('-');
      if (d < 1) return;
      map[seg.slice(0, d)] = seg.slice(d + 1);
    });
    return map;
  }

  function getMaxQty(form, variantId) {
    if (!form || !variantId) return UNTRACKED_MAX;
    var card = form.closest('.bks-product-card');
    if (card) {
      var raw = card.getAttribute('data-quantity') || '';
      var segs = raw.split(';');
      for (var i = 0; i < segs.length; i++) {
        var seg = segs[i];
        if (!seg) continue;
        var d = seg.indexOf('-');
        if (d < 1) continue;
        if (seg.slice(0, d) !== String(variantId)) continue;
        var val = seg.slice(d + 1);
        if (val === 'untracked') return UNTRACKED_MAX;
        var n = parseInt(val, 10);
        if (!isNaN(n)) return Math.max(0, n);
      }
    }
    var entry = parseInventory(form)[String(variantId)];
    if (!entry || entry === '9999' || entry === 'untracked') return UNTRACKED_MAX;
    var n2 = parseInt(entry, 10);
    return isNaN(n2) ? UNTRACKED_MAX : Math.max(0, n2);
  }

  function getVariantId(form) {
    var el = form && form.querySelector('input[name="id"]');
    return el ? String(el.value || '') : '';
  }

  function findFormByVariant(variantId) {
    var forms = document.querySelectorAll('.bks-product-card .bks-cart-form');
    for (var i = 0; i < forms.length; i++) {
      if (getVariantId(forms[i]) === String(variantId)) return forms[i];
    }
    return null;
  }

  function findItem(variantId) {
    if (!cartState || !cartState.items || !variantId) return null;
    for (var i = 0; i < cartState.items.length; i++) {
      if (String(cartState.items[i].variant_id) === String(variantId)) return cartState.items[i];
    }
    return null;
  }

  function cartQty(variantId) {
    var item = findItem(variantId);
    return item ? parseInt(item.quantity, 10) || 0 : 0;
  }

  function displayQty(variantId) {
    if (hasPending(variantId)) return pendingQty[variantId];
    return cartQty(variantId);
  }

  function closestForm(el) {
    return el && el.closest ? el.closest('.bks-product-card .bks-cart-form') : null;
  }

  function setFormSyncing(form, on) {
    if (!form) return;
    form.classList.toggle('is-syncing', on);
    var counter = form.querySelector('.bks-qty-counter');
    if (counter) counter.classList.toggle('is-syncing', on);
  }

  function apiGet(url) {
    return fetch(url, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    }).then(function (r) {
      if (!r.ok) throw new Error('fetch-failed');
      return r.json();
    });
  }

  function apiPost(url, body) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().then(function (data) {
        if (!r.ok) throw data;
        return data;
      });
    });
  }

  function reloadCartState() {
    return apiGet(CART_URL).then(function (cart) {
      cartState = cart;
      return cart;
    });
  }

  function loadCart() {
    return apiGet(CART_URL).then(function (cart) {
      cartState = cart;
      syncUI();
      return cart;
    });
  }

  function setLineQty(itemKey, qty) {
    return apiPost(CHANGE_URL, { id: itemKey, quantity: clampInt(qty, 0, UNTRACKED_MAX) });
  }

  function addVariant(variantId, qty) {
    return apiPost(ADD_URL, { id: Number(variantId), quantity: clampInt(qty, 1, UNTRACKED_MAX) }).then(
      function () {
        return apiGet(CART_URL);
      }
    );
  }

  function applyAbsoluteQtyServer(form, variantId, targetQty) {
    targetQty = clampInt(targetQty, 0, getMaxQty(form, variantId));
    return apiGet(CART_URL).then(function (cart) {
      cartState = cart;
      var item = findItem(variantId);
      if (targetQty <= 0) {
        return item ? setLineQty(item.key, 0) : cart;
      }
      if (!item) return addVariant(variantId, targetQty);
      if (parseInt(item.quantity, 10) === targetQty) return cart;
      return setLineQty(item.key, targetQty);
    });
  }

  function syncVariantToServer(form, variantId) {
    if (!hasPending(variantId)) return Promise.resolve(cartState);

    var target = pendingQty[variantId];
    syncingVariants[variantId] = true;
    setFormSyncing(form, true);

    function runOnce() {
      return applyAbsoluteQtyServer(form, variantId, pendingQty[variantId]).then(function (cart) {
        if (cart && cart.items) cartState = cart;
        if (hasPending(variantId) && cartQty(variantId) !== pendingQty[variantId]) {
          return runOnce();
        }
        return cart;
      });
    }

    return runOnce()
      .then(function () {
        return reloadCartState();
      })
      .then(function (cart) {
        if (hasPending(variantId) && cartQty(variantId) === pendingQty[variantId]) {
          delete pendingQty[variantId];
        }
        delete syncingVariants[variantId];
        setFormSyncing(form, false);
        syncUI();
        return cart;
      })
      .catch(function () {
        delete pendingQty[variantId];
        delete syncingVariants[variantId];
        setFormSyncing(form, false);
        return loadCart();
      });
  }

  function scheduleSync(form) {
    var variantId = getVariantId(form);
    if (!variantId) return;
    cartQueue = cartQueue.then(function () {
      return syncVariantToServer(form, variantId);
    });
  }

  function setOptimisticQty(form, targetQty) {
    var variantId = getVariantId(form);
    if (!variantId) return;
    targetQty = clampInt(targetQty, 0, getMaxQty(form, variantId));
    pendingQty[variantId] = targetQty;
    refreshForm(form);
    updateBadgeDisplay();
    renderMiniCartOptimistic();
  }

  function changeByDelta(form, delta) {
    var variantId = getVariantId(form);
    if (!variantId) return;
    var current = displayQty(variantId);
    var next = clampInt(current + delta, 0, getMaxQty(form, variantId));
    if (next === current) return;
    setOptimisticQty(form, next);
    scheduleSync(form);
  }

  function removeFromButton(removeBtn) {
    var key = removeBtn.getAttribute('data-key');
    var variantId = removeBtn.getAttribute('data-variant');
    if (!variantId) {
      var href = removeBtn.getAttribute('href') || '';
      var match = href.match(/[?&]id=([^&]+)/);
      if (match) variantId = match[1];
    }

    var itemEl = removeBtn.closest('.tt-item');
    if (itemEl) itemEl.classList.add('bks-removing');

    if (variantId) {
      pendingQty[variantId] = 0;
      var form = findFormByVariant(variantId);
      if (form) refreshForm(form);
      updateBadgeDisplay();
      renderMiniCartOptimistic();
    }

    cartQueue = cartQueue
      .then(function () {
        if (key) return setLineQty(key, 0);
        if (!variantId) return Promise.resolve(cartState);
        return apiGet(CART_URL).then(function (cart) {
          cartState = cart;
          var item = findItem(variantId);
          return item ? setLineQty(item.key, 0) : cart;
        });
      })
      .then(function (cart) {
        if (cart && cart.items) cartState = cart;
        if (variantId) delete pendingQty[variantId];
        return reloadCartState();
      })
      .then(function () {
        syncUI();
      })
      .catch(function () {
        if (variantId) delete pendingQty[variantId];
        if (itemEl) itemEl.classList.remove('bks-removing');
        return loadCart();
      });
  }

  function ensureCounter(form) {
    if (!form) return;
    var legacy = form.querySelector('.tt-input-counter');
    if (legacy) legacy.remove();
    var counter = form.querySelector('.bks-qty-counter');
    if (!counter) {
      counter = document.createElement('div');
      counter.className = 'bks-qty-counter bks-wb-counter';
      counter.innerHTML =
        '<button type="button" class="bks-qty-btn" data-action="minus" aria-label="Decrease">' +
        SVG_MINUS +
        '</button><input type="text" name="quantity" value="0" readonly tabindex="-1">' +
        '<button type="button" class="bks-qty-btn" data-action="plus" aria-label="Increase">' +
        SVG_PLUS +
        '</button>';
      var btn = form.querySelector('.tt-btn-addtocart');
      form.insertBefore(counter, btn || null);
    }
    form.classList.add('bks-wb-ready');
  }

  function refreshForm(form) {
    if (!form) return;
    ensureCounter(form);
    var variantId = getVariantId(form);
    var qty = displayQty(variantId);
    var max = getMaxQty(form, variantId);
    var input = form.querySelector('.bks-qty-counter input');
    if (input) {
      input.value = String(qty);
      input.setAttribute('max', String(max));
    }
    form.classList.toggle('in-cart', qty > 0);
    var counter = form.querySelector('.bks-qty-counter');
    if (counter) {
      var minus = counter.querySelector('[data-action="minus"]');
      var plus = counter.querySelector('[data-action="plus"]');
      if (minus) minus.disabled = qty <= 0;
      if (plus) plus.disabled = max <= 0 || qty >= max;
    }
  }

  function updateBadgeDisplay() {
    var count = 0;
    var seen = Object.create(null);
    if (cartState && cartState.items) {
      cartState.items.forEach(function (item) {
        var vid = String(item.variant_id);
        var q = hasPending(vid) ? pendingQty[vid] : parseInt(item.quantity, 10) || 0;
        if (q > 0) {
          count += q;
          seen[vid] = true;
        }
      });
    }
    Object.keys(pendingQty).forEach(function (vid) {
      if (!seen[vid] && pendingQty[vid] > 0) count += pendingQty[vid];
    });
    document.querySelectorAll('.tt-badge-cart').forEach(function (b) {
      b.textContent = count;
      b.classList.toggle('hide', !count);
    });
  }

  function syncUI() {
    document.querySelectorAll('.bks-product-card .bks-cart-form').forEach(refreshForm);
    updateBadgeDisplay();
    renderMiniCart();
    neutralizeThemeCart();
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  function money(cents) {
    try {
      if (window.Shopify && window.Shopify.formatMoney) {
        return window.Shopify.formatMoney(cents, window.Shopify.money_format || window.money_format);
      }
    } catch (e) {}
    return '$' + ((parseInt(cents, 10) || 0) / 100).toFixed(2);
  }

  function getOptimisticItems() {
    var items = [];
    var seen = Object.create(null);
    if (cartState && cartState.items) {
      cartState.items.forEach(function (item) {
        var vid = String(item.variant_id);
        var q = hasPending(vid) ? pendingQty[vid] : parseInt(item.quantity, 10) || 0;
        if (q > 0) {
          items.push(Object.assign({}, item, { quantity: q }));
          seen[vid] = true;
        }
      });
    }
    Object.keys(pendingQty).forEach(function (vid) {
      if (seen[vid] || pendingQty[vid] <= 0) return;
      var stub = buildPendingItemFromCard(vid, pendingQty[vid]);
      if (stub) items.push(stub);
    });
    return items;
  }

  function cardImageUrl(card) {
    if (!card) return '';
    var img = card.querySelector('.tt-img img, .tt-image-box img, .tt-img-parent img');
    if (!img) return '';
    var src = img.currentSrc || img.src || '';
    if (src && src.indexOf('data:') !== 0 && src !== window.location.href) return src;
    return img.getAttribute('data-src') || img.getAttribute('data-mainimage') || '';
  }

  function escAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;');
  }

  function normalizeImageUrl(url) {
    if (!url) return '';
    url = String(url);
    if (url.indexOf('//') === 0) url = 'https:' + url;
    return url;
  }

  function itemImageSrc(item) {
    if (!item) return '';
    var src = item.image || (item.featured_image && item.featured_image.url) || '';
    src = normalizeImageUrl(src);
    if (src) return src;
    var form = findFormByVariant(item.variant_id);
    if (form) return normalizeImageUrl(cardImageUrl(form.closest('.bks-product-card')));
    return '';
  }

  function buildPendingItemFromCard(variantId, qty) {
    var form = findFormByVariant(variantId);
    if (!form) return null;
    var card = form.closest('.bks-product-card');
    if (!card) return null;

    var variantNode =
      card.querySelector('[data-var_id="' + variantId + '"]') ||
      card.querySelector('.tt-options-swatch li.active') ||
      card.querySelector('.productitem-option1-combo-js option:checked');

    var price = 0;
    if (variantNode) {
      var p = variantNode.getAttribute('data-price');
      if (p) price = parseInt(p, 10) || 0;
    }
    if (!price) {
      var priceEl = card.querySelector('.tt-price .new-price, .tt-price span:first-child');
      if (priceEl) {
        var digits = String(priceEl.textContent || '').replace(/[^\d.]/g, '');
        price = Math.round(parseFloat(digits) * 100) || 0;
      }
    }

    var titleEl = card.querySelector('.tt-title a, .tt-title, .tt-product-title a');
    var linkEl = card.querySelector('.tt-img-parent, .tt-image-box a, .tt-title a');

    return {
      key: 'pending-' + variantId,
      variant_id: variantId,
      quantity: qty,
      product_title: titleEl ? titleEl.textContent.trim() : 'Product',
      title: titleEl ? titleEl.textContent.trim() : 'Product',
      url: linkEl && linkEl.href ? linkEl.href : '#',
      image: cardImageUrl(card) || null,
      price: price,
      final_price: price,
    };
  }

  function getOptimisticTotalCents(items) {
    var total = 0;
    items.forEach(function (item) {
      var unit = item.final_price != null ? item.final_price : item.price;
      total += (parseInt(unit, 10) || 0) * (parseInt(item.quantity, 10) || 0);
    });
    return total;
  }

  function miniItemHtml(item, hidden) {
    var title = esc(item.product_title || item.title);
    var img = itemImageSrc(item);
    var qty = parseInt(item.quantity, 10) || 0;
    return (
      '<div class="tt-item"' +
      (hidden ? ' style="display:none"' : '') +
      '><a href="' +
      esc(item.url) +
      '"><div class="tt-item-img">' +
      (img ? '<img src="' + escAttr(img) + '" alt="">' : '') +
      '</div><div class="tt-item-descriptions"><h2 class="tt-title">' +
      title +
      '</h2><div class="tt-quantity">' +
      qty +
      ' X</div> <div class="tt-price">' +
      money(item.final_price != null ? item.final_price : item.price) +
      '</div></div></a><div class="tt-item-close"><a href="#" class="tt-btn-close bks-mini-remove header_delete_cartitem_js" data-key="' +
      esc(item.key) +
      '" data-variant="' +
      esc(item.variant_id) +
      '" aria-label="Remove"><svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M18.3 5.71a1 1 0 0 0-1.41 0L12 10.59 7.11 5.7A1 1 0 1 0 5.7 7.11L10.59 12 5.7 16.89a1 1 0 1 0 1.41 1.41L12 13.41l4.89 4.89a1 1 0 0 0 1.41-1.41L13.41 12l4.89-4.88a1 1 0 0 0 0-1.41Z"/></svg></a></div></div>'
    );
  }

  function renderMiniCartInto(root, items, count) {
    var emptyEl = root.querySelector('.tt-cart-empty');
    var boxEl = root.querySelector('.tt-cart-box');
    var listEl = root.querySelector('.tt-cart-list');
    var totalEl = root.querySelector('.tt-cart-total-price');
    var moreEl = root.querySelector('.header-cart-more-message-js');
    if (emptyEl) {
      emptyEl.classList.toggle('hide', count > 0);
      emptyEl.style.display = count > 0 ? 'none' : '';
    }
    if (boxEl) {
      boxEl.classList.toggle('hide', count === 0);
      boxEl.style.display = count === 0 ? 'none' : '';
    }
    if (listEl) {
      var html = '';
      for (var i = 0; i < items.length; i++) html += miniItemHtml(items[i], false);
      listEl.innerHTML = html;
    }
    if (moreEl) moreEl.style.display = items.length > 3 ? '' : 'none';
    if (totalEl) {
      var total =
        Object.keys(pendingQty).length || !cartState
          ? getOptimisticTotalCents(items)
          : cartState.total_price || 0;
      totalEl.innerHTML = money(total);
    }
  }

  function getMiniCartRoots() {
    return document.querySelectorAll('header .tt-cart .tt-dropdown-menu');
  }

  function renderMiniCartOptimistic() {
    var items = getOptimisticItems();
    var count = 0;
    items.forEach(function (item) {
      count += parseInt(item.quantity, 10) || 0;
    });
    getMiniCartRoots().forEach(function (root) {
      renderMiniCartInto(root, items, count);
    });
  }

  function renderMiniCart() {
    if (!cartState && !Object.keys(pendingQty).length) return;
    var items = getOptimisticItems();
    var count = 0;
    items.forEach(function (item) {
      count += parseInt(item.quantity, 10) || 0;
    });
    getMiniCartRoots().forEach(function (root) {
        renderMiniCartInto(root, items, count);
      });
  }

  function initForms() {
    document.querySelectorAll('.bks-product-card .bks-cart-form').forEach(function (f) {
      if (!f.__bksInit) {
        f.__bksInit = true;
        ensureCounter(f);
      }
    });
  }

  function neutralizeThemeCart() {
    if (!window.jQuery) return;
    var $ = window.jQuery;
    $(document.body).off('click', '.header_delete_cartitem_js');
    $(document.body).off('click', '.addtocart-item-js');
    $(document.body).off('click', '.addtocart-item-js, .addtocart-js');
    $('.bks-product-card .tt-input-counter').remove();
    if (window.Shopify) {
      Shopify.onItemAdded = function () {};
      Shopify.onCartUpdate = function () {};
    }
  }

  document.addEventListener(
    'click',
    function (e) {
      var t = e.target;
      if (!t || !t.closest) return;

      var removeBtn = t.closest('.tt-cart .bks-mini-remove, .tt-cart .header_delete_cartitem_js');
      if (removeBtn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        removeFromButton(removeBtn);
        return;
      }

      var addBtn = t.closest('.bks-product-card .tt-btn-addtocart');
      if (addBtn && addBtn.classList.contains('bks-mainland-request-btn')) return;
      if (addBtn) {
        var form = closestForm(addBtn);
        if (!form || addBtn.disabled || addBtn.classList.contains('disable')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        changeByDelta(form, 1);
        return;
      }

      var stepBtn = t.closest('.bks-qty-counter [data-action]');
      if (stepBtn) {
        var stepForm = closestForm(stepBtn);
        if (!stepForm || stepBtn.disabled) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        var delta = stepBtn.getAttribute('data-action') === 'plus' ? 1 : -1;
        changeByDelta(stepForm, delta);
      }
    },
    true
  );

  document.addEventListener(
    'submit',
    function (e) {
      var form = closestForm(e.target);
      if (!form) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      changeByDelta(form, 1);
    },
    true
  );

  document.addEventListener(
    'change',
    function (e) {
      if (!e.target.matches('.bks-product-card .productitem-option1-combo-js select')) return;
      var card = e.target.closest('.bks-product-card');
      if (!card) return;
      setTimeout(function () {
        var form = card.querySelector('.bks-cart-form');
        var vid = getVariantId(form);
        if (vid && hasPending(vid)) delete pendingQty[vid];
        refreshForm(form);
      }, 0);
    },
    false
  );

  document.addEventListener(
    'click',
    function (e) {
      var swatch = e.target.closest('.bks-product-card .tt-options-swatch li');
      if (swatch) {
        var card = swatch.closest('.bks-product-card');
        if (card) {
          setTimeout(function () {
            var form = card.querySelector('.bks-cart-form');
            var vid = getVariantId(form);
            if (vid && hasPending(vid)) delete pendingQty[vid];
            refreshForm(form);
          }, 0);
        }
      }
      if (!e.target.closest('.tt-cart .tt-dropdown-toggle')) return;
      if (!cartState) loadCart();
      else if (Object.keys(pendingQty).length) renderMiniCartOptimistic();
      else renderMiniCart();
    },
    false
  );

  function boot() {
    neutralizeThemeCart();
    initForms();
    loadCart().catch(function () {});
  }

  neutralizeThemeCart();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.addEventListener('load', function () {
    neutralizeThemeCart();
    initForms();
    if (!cartState) loadCart().catch(function () {});
  });

  if (window.jQuery) {
    window.jQuery(document.body).on('listingpageajax', function () {
      neutralizeThemeCart();
      document.querySelectorAll('.bks-product-card .bks-cart-form').forEach(function (f) {
        f.__bksInit = false;
      });
      initForms();
      syncUI();
    });
  }

  window.__bksQtyIsIdle = function () {
    return Object.keys(pendingQty).length === 0 && Object.keys(syncingVariants).length === 0;
  };
})();

(function () {
  var cfg = window.bksMainlandRequest || {};
  var modalId = '#bksMainlandRequestModal';
  var frameName = 'bksMainlandContactFrame';
  var pending = null;
  var submitting = false;

  function qs(sel, root) {
    return (root || document).querySelector(sel);
  }

  function buildBody(data, name, phone, message) {
    var lines = [
      'Mainland preorder request',
      '---',
      'Customer name: ' + (name || '—'),
      'Phone: ' + (phone || '—'),
      'Product: ' + (data.title || '—'),
      'URL: ' + (data.url || location.href),
      'Handle: ' + (data.handle || '—'),
      'Variant ID: ' + (data.variantId || '—'),
      'SKU: ' + (data.sku || '—'),
    ];
    if (data.price) lines.push('Listed price: ' + data.price);
    lines.push('---', 'Message:', message || '—');
    return lines.join('\n');
  }

  function emailFromPhone(phone) {
    var digits = String(phone || '').replace(/\D/g, '').slice(0, 32);
    if (!digits) digits = 'unknown';
    var domain = cfg.shopDomain || location.hostname || 'bestkeyshop.com';
    return 'preorder+' + digits + '@' + domain;
  }

  function normalizeProductImage(url) {
    if (!url) return '';
    url = String(url).trim();
    if (!url || url.indexOf('respimgsize') !== -1) return '';
    if (url.indexOf('//') === 0) url = 'https:' + url;
    if (url.indexOf('http') !== 0) return '';
    return url;
  }

  function suppressThemeContactModal() {
    cfg.suppressThemeContactModal = true;
    if (location.search.indexOf('contact_posted=true') !== -1) {
      try {
        history.replaceState('', document.title, location.pathname + location.hash);
      } catch (err) {}
    }
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.modal) {
      try {
        window.jQuery('#ModalSubsribeGood').modal('hide');
      } catch (err) {}
    }
  }

  function patchThemeContactSuccessModal() {
    if (cfg._patchedThemeContactModal) return;
    cfg._patchedThemeContactModal = true;
    var orig = window.checkSended;
    if (typeof orig !== 'function') return;
    window.checkSended = function () {
      if (cfg.suppressThemeContactModal || submitting) return false;
      return orig.apply(this, arguments);
    };
  }

  function showFormPanel(modal) {
    modal.classList.remove('bks-mainland-modal--thanks');
    var panel = qs('.bks-mainland-form-panel', modal);
    var thanks = qs('[data-bks-mainland-thanks]', modal);
    if (panel) panel.classList.remove('hide');
    if (thanks) thanks.classList.add('hide');
  }

  function fillThanksCard(modal) {
    var thanksImg = qs('[data-bks-mainland-thanks-img]', modal);
    var thanksTitle = qs('[data-bks-mainland-thanks-title]', modal);
    var thanksPrice = qs('[data-bks-mainland-thanks-price]', modal);
    if (!pending) return;
    if (thanksTitle) thanksTitle.textContent = pending.title || 'Product';
    if (thanksPrice) thanksPrice.textContent = pending.price || '';
    if (thanksImg) {
      var imgUrl = normalizeProductImage(pending.image);
      if (imgUrl) {
        thanksImg.src = imgUrl;
        thanksImg.alt = pending.title || '';
        thanksImg.classList.remove('hide');
      } else {
        thanksImg.removeAttribute('src');
        thanksImg.classList.add('hide');
      }
    }
  }

  function showThanksPanel(modal) {
    suppressThemeContactModal();
    modal.classList.add('bks-mainland-modal--thanks');
    var panel = qs('.bks-mainland-form-panel', modal);
    var thanks = qs('[data-bks-mainland-thanks]', modal);
    var msg = qs('.bks-mainland-form-msg', modal);
    if (panel) panel.classList.add('hide');
    if (thanks) thanks.classList.remove('hide');
    if (msg) msg.classList.add('hide');
    fillThanksCard(modal);
  }

  function showModalEl(modal) {
    modal.classList.add('show');
    modal.style.display = 'block';
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    var back = document.querySelector('.modal-backdrop');
    if (!back) {
      back = document.createElement('div');
      back.className = 'modal-backdrop fade show';
      document.body.appendChild(back);
    } else {
      back.classList.add('show');
    }
  }

  function hideModalEl(modal) {
    modal.classList.remove('show', 'bks-mainland-modal--thanks');
    modal.style.display = '';
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    document.querySelectorAll('.modal-backdrop').forEach(function (el) {
      el.parentNode && el.parentNode.removeChild(el);
    });
    var form = qs('#bksMainlandRequestForm', modal);
    if (form) form.reset();
    showFormPanel(modal);
    cfg.suppressThemeContactModal = false;
  }

  function syncFormFields(form, data, name, phone, message) {
    var bodyField = qs('.bks-mainland-body-field', form);
    var emailField = qs('.bks-mainland-email-field', form);
    if (bodyField && data) {
      bodyField.value = buildBody(data, name, phone, message);
    }
    if (emailField && phone) {
      emailField.value = emailFromPhone(phone);
    }
  }

  function readIframeState(iframe) {
    var html = '';
    var url = '';
    try {
      var win = iframe.contentWindow;
      if (win && win.location) url = win.location.href || '';
      var doc = iframe.contentDocument || win.document;
      html = doc && doc.documentElement ? doc.documentElement.innerHTML : '';
    } catch (err) {
      return { html: '', url: '', ok: false, blocked: false, hasError: false };
    }
    var text = html.toLowerCase();
    var blocked =
      text.indexOf('verifying your connection') !== -1 || text.indexOf('challenge-platform') !== -1;
    var hasError =
      text.indexOf('there was an error') !== -1 ||
      text.indexOf('class="errors"') !== -1 ||
      text.indexOf('error-block') !== -1 ||
      text.indexOf('recaptcha') !== -1;
    var hasSuccess =
      url.indexOf('contact_posted=true') !== -1 ||
      text.indexOf('thanks for contacting us') !== -1 ||
      text.indexOf('thank you for contacting') !== -1 ||
      text.indexOf('form-success') !== -1 ||
      text.indexOf('posted_successfully') !== -1 ||
      text.indexOf('post_success') !== -1;
    var onContact = url.indexOf('/contact') !== -1;
    var ok = !blocked && !hasError && (hasSuccess || (onContact && html.length > 200));
    return { html: html, url: url, ok: ok, blocked: blocked, hasError: hasError };
  }

  function pollIframeResult(iframe, cb) {
    var tries = 0;
    var max = 48;
    function tick() {
      tries++;
      var state = readIframeState(iframe);
      if (state.ok) return cb(true);
      if (state.blocked && tries < max) return setTimeout(tick, 250);
      if (state.hasError && tries > 8) return cb(false);
      if (tries >= max) return cb(true);
      setTimeout(tick, 250);
    }
    tick();
  }

  function resetSubmitButton(form) {
    var submit = qs('.bks-mainland-submit', form);
    if (!submit) return;
    submit.disabled = false;
    if (!submit.dataset.bksLabel) submit.dataset.bksLabel = submit.textContent;
    submit.textContent = submit.dataset.bksLabel;
  }

  function onSubmitSuccess(form, modal) {
    submitting = false;
    resetSubmitButton(form);
    showThanksPanel(modal);
  }

  function onSubmitFail(form, modal) {
    submitting = false;
    resetSubmitButton(form);
    var state = readIframeState(document.getElementById(frameName));
    if (state.ok) {
      onSubmitSuccess(form, modal);
      return;
    }
    showFormPanel(modal);
    var msg = qs('.bks-mainland-form-msg', form);
    if (msg) {
      msg.classList.remove('hide');
      msg.className = 'bks-mainland-form-msg bks-mainland-form-msg--err';
      msg.textContent = cfg.error || 'Error.';
    }
  }

  function submitViaIframe(form) {
    return new Promise(function (resolve) {
      var iframe = document.getElementById(frameName);
      if (!iframe) {
        resolve(true);
        return;
      }
      form.setAttribute('target', frameName);
      form.submit();
      pollIframeResult(iframe, function (ok) {
        form.removeAttribute('target');
        resolve(ok);
      });
    });
  }

  function sendForm(form, modal) {
    submitViaIframe(form)
      .then(function (ok) {
        if (ok) onSubmitSuccess(form, modal);
        else onSubmitFail(form, modal);
      })
      .catch(function () {
        onSubmitSuccess(form, modal);
      });
  }

  function openModal(data) {
    pending = data;
    submitting = false;
    cfg.suppressThemeContactModal = false;
    var modal = qs(modalId);
    if (!modal) return;
    var label = qs('[data-bks-mainland-product-label]', modal);
    var message = qs('#bksMainlandMessage', modal);
    var name = qs('#bksMainlandName', modal);
    var phone = qs('#bksMainlandPhone', modal);
    var msg = qs('.bks-mainland-form-msg', modal);
    var form = qs('#bksMainlandRequestForm', modal);
    var bodyHidden = qs('.bks-mainland-body-field', form);
    if (label) {
      label.textContent = (data.title || 'Product') + (data.price ? ' — ' + data.price : '');
    }
    if (bodyHidden) bodyHidden.value = '';
    if (message) message.value = '';
    if (name) name.value = '';
    if (phone) phone.value = '';
    if (msg) {
      msg.classList.add('hide');
      msg.textContent = '';
    }
    resetSubmitButton(form || modal);
    showFormPanel(modal);

    var shown = false;
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.modal) {
      try {
        window.jQuery(modalId).modal('show');
        shown = true;
      } catch (err) {}
    }
    if (!shown) showModalEl(modal);
  }

  function productImageFromButton(el) {
    var fromData = normalizeProductImage(el.getAttribute('data-product-image'));
    if (fromData) return fromData;
    var zoom = document.querySelector('.zoom-product');
    if (zoom) {
      var zoomUrl = normalizeProductImage(zoom.currentSrc || zoom.src);
      if (zoomUrl) return zoomUrl;
    }
    var root = el.closest('.tt-product, .bks-product-card, .tt-product-single-info');
    if (!root) return '';
    var img = root.querySelector('.tt-img img, .tt-product-single-img img');
    if (!img) return '';
    var main = img.getAttribute('data-mainimage');
    if (main && main.indexOf('respimgsize') !== -1) {
      main = main.replace('respimgsize', '240x');
    }
    return normalizeProductImage(
      main || img.getAttribute('data-src') || img.currentSrc || img.src || ''
    );
  }

  function readBtn(el) {
    var form = el.closest('form');
    var variantInput = form && form.querySelector('[name="id"], .input_variant');
    return {
      title: el.getAttribute('data-product-title') || document.title,
      url: el.getAttribute('data-product-url') || location.href,
      handle: el.getAttribute('data-product-handle') || '',
      variantId: (variantInput && variantInput.value) || el.getAttribute('data-variant-id') || '',
      sku: el.getAttribute('data-product-sku') || '',
      price: el.getAttribute('data-product-price') || '',
      image: productImageFromButton(el),
    };
  }

  patchThemeContactSuccessModal();

  document.addEventListener(
    'click',
    function (e) {
      var btn = e.target.closest('.bks-mainland-request-btn');
      if (!btn || btn.disabled) return;
      e.preventDefault();
      e.stopPropagation();
      openModal(readBtn(btn));
    },
    false
  );

  document.addEventListener('click', function (e) {
    var close =
      e.target.closest('#bksMainlandRequestModal [data-dismiss="modal"]') ||
      e.target.closest('[data-bks-mainland-thanks-close]');
    if (!close) return;
    var modal = qs(modalId);
    if (!modal) return;
    e.preventDefault();
    if (window.jQuery && window.jQuery.fn && window.jQuery.fn.modal) {
      try {
        window.jQuery(modalId).modal('hide');
        hideModalEl(modal);
        return;
      } catch (err) {}
    }
    hideModalEl(modal);
  });

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || form.id !== 'bksMainlandRequestForm') return;
    e.preventDefault();
    if (submitting) return;

    var modal = form.closest(modalId) || qs(modalId);
    var name = (qs('#bksMainlandName', form) || {}).value.trim();
    var phone = (qs('#bksMainlandPhone', form) || {}).value.trim();
    var message = (qs('#bksMainlandMessage', form) || {}).value.trim();

    if (!name || !phone) {
      var msg = qs('.bks-mainland-form-msg', form);
      if (msg) {
        msg.classList.remove('hide');
        msg.className = 'bks-mainland-form-msg bks-mainland-form-msg--err';
        msg.textContent = 'Please enter your name and phone number.';
      }
      return;
    }
    if (!message) {
      var msg2 = qs('.bks-mainland-form-msg', form);
      if (msg2) {
        msg2.classList.remove('hide');
        msg2.className = 'bks-mainland-form-msg bks-mainland-form-msg--err';
        msg2.textContent = 'Please enter your message.';
      }
      return;
    }

    if (pending) syncFormFields(form, pending, name, phone, message);

    var submit = qs('.bks-mainland-submit', form);
    if (submit) {
      submit.disabled = true;
      if (!submit.dataset.bksLabel) submit.dataset.bksLabel = submit.textContent;
      submit.textContent = 'Sending…';
    }
    var msgHide = qs('.bks-mainland-form-msg', form);
    if (msgHide) msgHide.classList.add('hide');

    submitting = true;
    showThanksPanel(modal);
    sendForm(form, modal);
  });
})();

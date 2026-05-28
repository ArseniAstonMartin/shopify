/**
 * Add-to-cart modal: "Continue shopping" must close the modal reliably.
 * Theme uses href="#" + jQuery trigger on .close — fragile with capture handlers / Bootstrap timing.
 */
(function () {
  function hideCartModal() {
    var el = document.getElementById('modalAddToCartProduct');
    if (!el) return;
    if (typeof jQuery !== 'undefined' && jQuery.fn && jQuery.fn.modal) {
      try {
        jQuery(el).modal('hide');
        return;
      } catch (e) {}
    }
    if (window.bootstrap && window.bootstrap.Modal) {
      try {
        var inst = window.bootstrap.Modal.getInstance(el);
        if (inst) inst.hide();
      } catch (e2) {}
    }
    el.classList.remove('show');
    el.setAttribute('aria-hidden', 'true');
    el.style.display = 'none';
    document.body.classList.remove('modal-open');
    var back = document.querySelector('.modal-backdrop');
    if (back && back.parentNode) back.parentNode.removeChild(back);
  }

  document.addEventListener(
    'click',
    function (e) {
      var a = e.target.closest('#modalAddToCartProduct a.btn-close-popup');
      if (!a) return;
      e.preventDefault();
      hideCartModal();
    },
    true
  );
})();

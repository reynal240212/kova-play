(function () {
  'use strict';

  var topbar = document.querySelector('.xuper-topbar');
  var nav = document.querySelector('.xuper-topbar .xuper-sidebar');
  var moreWrap = document.getElementById('desktop-more-wrap');
  var moreBtn = document.getElementById('desktop-more-btn');
  var moreMenu = document.getElementById('desktop-more-menu');
  var searchWrap = document.getElementById('desktop-search-wrap');
  var searchToggle = document.getElementById('desktop-search-toggle');
  var searchInput = document.getElementById('search-input');
  var contentScroll = document.getElementById('content-scroll');

  /* 1. Transparent over hero -> dark glass on scroll */
  function updateScrolled() {
    if (!topbar) return;
    var scrollY = window.scrollY || document.documentElement.scrollTop || 0;
    var innerY = contentScroll ? contentScroll.scrollTop : 0;
    topbar.classList.toggle('is-scrolled', scrollY > 18 || innerY > 18);
  }

  window.addEventListener('scroll', updateScrolled, { passive: true });
  if (contentScroll) {
    contentScroll.addEventListener('scroll', updateScrolled, { passive: true });
  }
  updateScrolled();

  /* 2. "Más ▾" dropdown menu */
  function closeMoreMenu() {
    if (!moreBtn || !moreMenu) return;
    moreMenu.classList.add('hidden');
    moreBtn.setAttribute('aria-expanded', 'false');
  }

  function syncMoreActive() {
    if (!nav || !moreBtn || !moreMenu) return;
    var anyActive = false;
    moreMenu.querySelectorAll('[data-desktop-section]').forEach(function (item) {
      var sec = item.getAttribute('data-desktop-section');
      var src = nav.querySelector('.side-item[data-section="' + sec + '"]');
      var isAct = Boolean(src && src.classList.contains('active-section'));
      item.classList.toggle('active-section', isAct);
      if (isAct) anyActive = true;
    });
    moreBtn.classList.toggle('has-active', anyActive);
  }

  if (moreBtn && moreMenu) {
    moreBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var willOpen = moreMenu.classList.contains('hidden');
      moreMenu.classList.toggle('hidden', !willOpen);
      moreBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });

    moreMenu.querySelectorAll('[data-desktop-section]').forEach(function (item) {
      item.addEventListener('click', function () {
        var sec = item.getAttribute('data-desktop-section');
        var src = nav && nav.querySelector('.side-item[data-section="' + sec + '"]');
        closeMoreMenu();
        if (src) src.click();
      });
    });

    document.addEventListener('click', function (ev) {
      if (moreWrap && !moreWrap.contains(ev.target)) closeMoreMenu();
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeMoreMenu();
    });

    if (nav && typeof MutationObserver !== 'undefined') {
      var obs = new MutationObserver(syncMoreActive);
      obs.observe(nav, { attributes: true, subtree: true, attributeFilter: ['class'] });
    }
    syncMoreActive();
  }

  /* 3. Expandable minimalist search */
  if (searchWrap && searchToggle && searchInput) {
    searchToggle.addEventListener('click', function () {
      var isOpen = searchWrap.classList.contains('search-open');
      if (isOpen && !searchInput.value.trim()) {
        searchWrap.classList.remove('search-open');
        searchInput.blur();
      } else {
        searchWrap.classList.add('search-open');
        searchInput.focus();
      }
    });

    searchInput.addEventListener('focus', function () {
      searchWrap.classList.add('search-open');
    });

    searchInput.addEventListener('blur', function () {
      window.setTimeout(function () {
        if (!searchInput.value.trim() && document.activeElement !== searchInput) {
          searchWrap.classList.remove('search-open');
        }
      }, 150);
    });

    searchInput.addEventListener('input', function () {
      if (searchInput.value.trim()) {
        searchWrap.classList.add('search-open');
      }
    });
  }
})();

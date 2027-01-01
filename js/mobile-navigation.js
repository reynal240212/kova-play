(function () {
  'use strict';

  var nav = document.querySelector('.xuper-topbar .xuper-sidebar');
  var moreButton = document.getElementById('mobile-more-button');
  var topbarRight = document.querySelector('.xuper-topbar .topbar-right');
  if (!nav || !moreButton) return;

  var searchInput = document.getElementById('search-input');
  var searchLanding = document.getElementById('mobile-search-landing');
  var homeCategories = document.getElementById('mobile-home-categories');
  var sectionHeading = document.getElementById('mobile-section-heading');
  var sectionTitle = document.getElementById('mobile-section-title');

  /* 1. Topbar Search & Menu buttons (Netflix-style top controls, zero bottom dock) */
  var topSearchBtn = document.createElement('button');
  topSearchBtn.type = 'button';
  topSearchBtn.id = 'mobile-top-search-btn';
  topSearchBtn.className = 'mobile-top-icon-btn';
  topSearchBtn.setAttribute('aria-label', 'Buscar');
  topSearchBtn.title = 'Buscar';
  topSearchBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14h-.79l-.28-.27A6.5 6.5 0 1 0 14 15.5l.27.28v.79l5 5 1.49-1.49-5-5zm-6 0A4.5 4.5 0 1 1 9.5 5a4.5 4.5 0 0 1 0 9z"/></svg>';
  topSearchBtn.addEventListener('click', toggleMobileSearch);

  var topMoreBtn = document.createElement('button');
  topMoreBtn.type = 'button';
  topMoreBtn.id = 'mobile-top-more-btn';
  topMoreBtn.className = 'mobile-top-icon-btn';
  topMoreBtn.setAttribute('aria-label', 'Más secciones');
  topMoreBtn.setAttribute('aria-haspopup', 'dialog');
  topMoreBtn.setAttribute('aria-expanded', 'false');
  topMoreBtn.title = 'Más';
  topMoreBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18v2H3V6zm0 5h18v2H3v-2zm0 5h18v2H3v-2z"/></svg>';

  if (topbarRight) {
    topbarRight.insertBefore(topSearchBtn, topbarRight.firstChild);
    topbarRight.appendChild(topMoreBtn);
  }

  /* 2. Back button for Search mode */
  var searchBack = document.createElement('button');
  searchBack.type = 'button';
  searchBack.className = 'mobile-search-back';
  searchBack.setAttribute('aria-label', 'Cerrar búsqueda');
  searchBack.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>';
  searchBack.addEventListener('click', function () { closeMobileSearch(true); });
  var brandGroup = document.querySelector('.topbar-left.topbar-brand-group');
  if (brandGroup && brandGroup.parentNode) brandGroup.parentNode.insertBefore(searchBack, brandGroup.nextSibling);

  /* 3. Top Netflix 2026 rounded-rect translucent category chips */
  var topTabs = [
    { id: 'series', label: 'Series' },
    { id: 'movies', label: 'Películas' },
    { id: 'docs', label: 'Documentales' },
    { id: 'novels', label: 'Novelas' },
    { id: 'collections', label: 'Colecciones' },
    { id: 'tv', label: 'TV en vivo' },
    { id: 'youtube', label: 'YouTube' },
    { id: 'spotify', label: 'Spotify' },
    { id: 'anime', label: 'Anime' },
    { id: 'kids', label: 'Infantil' },
    { id: 'sports', label: 'Deportes' }
  ];

  if (homeCategories) {
    homeCategories.innerHTML = '';
    topTabs.forEach(function (tab) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.mobileSection = tab.id;
      btn.textContent = tab.label;
      btn.addEventListener('click', function () {
        closeMobileSearch(true);
        var target = nav.querySelector('[data-section="' + tab.id + '"]');
        if (target) target.click();
      });
      homeCategories.appendChild(btn);
    });
  }

  function syncTopTabs() {
    if (!homeCategories) return;
    var active = document.body.getAttribute('data-section') || 'featured';
    homeCategories.querySelectorAll('[data-mobile-section]').forEach(function (btn) {
      var isAct = btn.dataset.mobileSection === active;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-current', isAct ? 'page' : 'false');
    });
  }

  function clearSearch() {
    if (!searchInput) return;
    searchInput.value = '';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function toggleMobileSearch() {
    if (document.body.classList.contains('mobile-search-open')) {
      closeMobileSearch(true);
      return;
    }
    var homeButton = nav.querySelector('[data-section="featured"]');
    if (homeButton && !homeButton.classList.contains('active-section')) homeButton.click();
    document.body.classList.add('mobile-search-open');
    var hasQuery = Boolean(searchInput && searchInput.value.trim());
    document.body.classList.toggle('mobile-search-has-query', hasQuery);
    if (searchLanding) searchLanding.classList.toggle('hidden', hasQuery);
    var content = document.getElementById('content-scroll');
    if (content) content.scrollTop = 0;
    if (searchInput) window.setTimeout(function () { searchInput.focus({ preventScroll: true }); }, 40);
  }

  function closeMobileSearch(clearValue) {
    document.body.classList.remove('mobile-search-open');
    document.body.classList.remove('mobile-search-has-query');
    if (searchInput) searchInput.blur();
    if (clearValue) clearSearch();
  }

  if (searchInput) {
    searchInput.addEventListener('focus', function () {
      document.body.classList.add('mobile-keyboard-open');
    });
    searchInput.addEventListener('blur', function () {
      window.setTimeout(function () {
        if (document.activeElement !== searchInput) document.body.classList.remove('mobile-keyboard-open');
      }, 120);
    });
    searchInput.addEventListener('input', function () {
      var hasQuery = Boolean(searchInput.value.trim());
      document.body.classList.toggle('mobile-search-has-query', hasQuery);
      if (searchLanding) searchLanding.classList.toggle('hidden', hasQuery);
    });
  }

  if (searchLanding) {
    searchLanding.querySelectorAll('[data-mobile-section]').forEach(function (button) {
      button.addEventListener('click', function () {
        var target = nav.querySelector('[data-section="' + button.dataset.mobileSection + '"]');
        closeMobileSearch(true);
        if (target) target.click();
      });
    });
  }

  var sectionLabels = {
    featured: 'KOVA',
    tv: 'TV en vivo',
    movies: 'Películas',
    series: 'Series',
    kids: 'Infantil',
    anime: 'Anime',
    sports: 'Deportes',
    youtube: 'YouTube',
    spotify: 'Spotify',
    explore: 'Explorar',
    history: 'Historial',
    favorites: 'Mi Lista'
  };
  var headingTimer = 0;

  function syncSectionHeading() {
    syncTopTabs();
    syncFloatingDock();
    if (!sectionTitle) return;
    var sec = document.body.getAttribute('data-section') || 'featured';
    var section = document.body.classList.contains('mobile-search-open')
      ? 'Buscar'
      : (sectionLabels[sec] || 'Inicio');
    if (section === 'KOVA') section = 'Inicio';
    if (sectionTitle.textContent === section) return;
    sectionTitle.textContent = section;
  }

  /* 3b. Floating Glass Pill Dock (Netflix 2026 style: Inicio · TV en vivo · Buscar · Mi KOVA) */
  var floatingDock = document.createElement('nav');
  floatingDock.id = 'kova-floating-dock';
  floatingDock.className = 'kova-floating-dock';
  floatingDock.setAttribute('aria-label', 'Navegación rápida');
  floatingDock.innerHTML =
    '<button type="button" class="kova-dock-btn" data-dock-action="featured">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z"/></svg>' +
      '<span>Inicio</span>' +
    '</button>' +
    '<button type="button" class="kova-dock-btn" data-dock-action="tv">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z"/></svg>' +
      '<span>TV en vivo</span>' +
    '</button>' +
    '<button type="button" class="kova-dock-btn" data-dock-action="search">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.5 14h-.79l-.28-.27A6.5 6.5 0 1 0 14 15.5l.27.28v.79l5 5 1.49-1.49-5-5zm-6 0A4.5 4.5 0 1 1 9.5 5a4.5 4.5 0 0 1 0 9z"/></svg>' +
      '<span>Buscar</span>' +
    '</button>' +
    '<button type="button" class="kova-dock-btn" data-dock-action="menu">' +
      '<span class="kova-dock-avatar" id="kova-dock-avatar"><img src="ui/images/kova-logo.jpg" alt="" /></span>' +
      '<span>Mi KOVA</span>' +
    '</button>';
  document.body.appendChild(floatingDock);

  function syncDockAvatar() {
    var srcAv = document.querySelector('#btn-profile-switcher .profile-btn-avatar');
    var destAv = document.getElementById('kova-dock-avatar');
    if (srcAv && destAv && srcAv.innerHTML.trim()) {
      destAv.innerHTML = srcAv.innerHTML;
    }
  }

  function syncFloatingDock() {
    syncDockAvatar();
    var isSearch = document.body.classList.contains('mobile-search-open');
    var sec = document.body.getAttribute('data-section') || 'featured';
    floatingDock.querySelectorAll('.kova-dock-btn').forEach(function (btn) {
      var act = btn.dataset.dockAction;
      var active = (act === 'search' && isSearch) ||
                   (!isSearch && act === 'featured' && sec === 'featured') ||
                   (!isSearch && act === 'tv' && sec === 'tv') ||
                   (!isSearch && act === 'menu' && (sec === 'favorites' || sec === 'history'));
      btn.classList.toggle('is-active', active);
    });
  }

  floatingDock.querySelectorAll('.kova-dock-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var act = btn.dataset.dockAction;
      if (act === 'search') {
        toggleMobileSearch();
      } else if (act === 'menu') {
        openMenu();
      } else {
        closeMobileSearch(true);
        var target = nav.querySelector('[data-section="' + act + '"]');
        if (target) target.click();
      }
      syncFloatingDock();
    });
  });
  window.setTimeout(syncDockAvatar, 600);

  if (sectionHeading) {
    sectionHeading.addEventListener('click', function () {
      closeMobileSearch(true);
      var homeButton = nav.querySelector('[data-section="featured"]');
      if (homeButton) homeButton.click();
    });
    new MutationObserver(syncSectionHeading).observe(document.body, {
      attributes: true,
      attributeFilter: ['class', 'data-section']
    });
    syncSectionHeading();
  }

  var contentScroll = document.getElementById('content-scroll');
  if (contentScroll) {
    contentScroll.addEventListener('scroll', function () {
      document.body.classList.toggle('mobile-content-scrolled', contentScroll.scrollTop > 24);
    }, { passive: true });
    var lastSection = document.body.getAttribute('data-section');
    new MutationObserver(function () {
      var nextSection = document.body.getAttribute('data-section');
      if (nextSection && nextSection !== lastSection) {
        lastSection = nextSection;
        contentScroll.scrollTop = 0;
        document.body.classList.remove('mobile-content-scrolled');
        syncTopTabs();
      }
    }).observe(document.body, {
      attributes: true,
      attributeFilter: ['data-section']
    });
  }

  /* 4. Sleek Slide-in Hamburger Drawer (Profile Card + Account + Quick Categories + Config) */
  var overlay = document.createElement('div');
  overlay.id = 'mobile-more-overlay';
  overlay.className = 'mobile-more-overlay kova-drawer-overlay hidden';
  overlay.hidden = true;
  overlay.innerHTML =
    '<aside class="kova-drawer" role="dialog" aria-modal="true" aria-labelledby="mobile-more-title">' +
      '<header class="kova-drawer-head">' +
        '<div class="kova-drawer-brand">' +
          '<img src="ui/images/kova-logo.jpg" alt="KOVA" class="kova-drawer-logo" />' +
          '<div><h2 id="mobile-more-title">KOVA PLAY</h2><span>Streaming sin límites</span></div>' +
        '</div>' +
        '<button type="button" class="mobile-more-close kova-drawer-close" aria-label="Cerrar menú">×</button>' +
      '</header>' +
      '<div class="kova-drawer-body">' +
        '<button type="button" class="kova-drawer-profile" id="kova-drawer-profile-btn">' +
          '<span class="kova-drawer-avatar" id="kova-drawer-avatar"></span>' +
          '<span class="kova-drawer-profile-meta">' +
            '<strong id="kova-drawer-profile-name">Perfil</strong>' +
            '<small>Cambiar o gestionar perfiles</small>' +
          '</span>' +
          '<span class="kova-drawer-chevron" aria-hidden="true">›</span>' +
        '</button>' +
        '<div class="kova-drawer-section">' +
          '<span class="kova-drawer-label">Tu biblioteca</span>' +
          '<div class="kova-drawer-list" id="kova-drawer-library"></div>' +
        '</div>' +
        '<div class="kova-drawer-section">' +
          '<span class="kova-drawer-label">Explorar categorías</span>' +
          '<div class="kova-drawer-chips" id="kova-drawer-cats"></div>' +
        '</div>' +
        '<div class="kova-drawer-section">' +
          '<span class="kova-drawer-label">Ajustes</span>' +
          '<div class="kova-drawer-list" id="kova-drawer-settings"></div>' +
        '</div>' +
      '</div>' +
      '<footer class="kova-drawer-foot">' +
        '<span>KOVA PLAY</span>' +
        '<small>Tailscale · Modo Fluido HD</small>' +
      '</footer>' +
    '</aside>';
  document.body.appendChild(overlay);

  var closeButton = overlay.querySelector('.mobile-more-close');
  var libList = overlay.querySelector('#kova-drawer-library');
  var catChips = overlay.querySelector('#kova-drawer-cats');
  var settingsList = overlay.querySelector('#kova-drawer-settings');
  var drawerProfileBtn = overlay.querySelector('#kova-drawer-profile-btn');
  var drawerAvatar = overlay.querySelector('#kova-drawer-avatar');
  var drawerProfileName = overlay.querySelector('#kova-drawer-profile-name');

  function syncDrawerProfile() {
    var srcBtn = document.getElementById('btn-profile-switcher');
    if (!srcBtn) return;
    var av = srcBtn.querySelector('.profile-btn-avatar');
    var nm = srcBtn.querySelector('.profile-btn-name');
    if (drawerAvatar && av) drawerAvatar.innerHTML = av.innerHTML;
    if (drawerProfileName) drawerProfileName.textContent = (nm && nm.textContent.trim()) || 'Principal';
  }

  if (drawerProfileBtn) {
    drawerProfileBtn.addEventListener('click', function () {
      closeMenu(false);
      var srcBtn = document.getElementById('btn-profile-switcher');
      if (srcBtn) srcBtn.click();
    });
  }

  function addDrawerRow(parent, iconHtml, label, sublabel, onClick) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kova-drawer-row';
    btn.innerHTML =
      '<span class="kova-drawer-row-ico" aria-hidden="true">' + iconHtml + '</span>' +
      '<span class="kova-drawer-row-txt"><strong>' + label + '</strong>' + (sublabel ? '<small>' + sublabel + '</small>' : '') + '</span>' +
      '<span class="kova-drawer-chevron" aria-hidden="true">›</span>';
    btn.addEventListener('click', function () {
      closeMenu(false);
      onClick();
    });
    parent.appendChild(btn);
  }

  var favSrc = document.querySelector('.topbar-right [data-action="go-favorites"]');
  addDrawerRow(
    libList,
    '<svg viewBox="0 0 24 24"><path d="M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z"/></svg>',
    'Mi Lista',
    'Tus películas y series guardadas',
    function () { if (favSrc) favSrc.click(); }
  );

  var histSrc = nav.querySelector('[data-section="history"]');
  if (histSrc) {
    addDrawerRow(
      libList,
      '<svg viewBox="0 0 24 24"><path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/></svg>',
      'Historial',
      'Lo que viste recientemente',
      function () { histSrc.click(); }
    );
  }

  var expSrc = nav.querySelector('[data-section="explore"]');
  if (expSrc) {
    addDrawerRow(
      libList,
      '<svg viewBox="0 0 24 24"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm2.19 12.19L6 18l3.81-8.19L18 6l-3.81 8.19z"/></svg>',
      'Explorar todo',
      'Catálogo completo con filtros',
      function () { expSrc.click(); }
    );
  }

  [
    { id: 'movies', label: 'Películas' },
    { id: 'series', label: 'Series' },
    { id: 'tv', label: 'TV en vivo' },
    { id: 'youtube', label: 'YouTube' },
    { id: 'spotify', label: 'Spotify' },
    { id: 'anime', label: 'Anime' },
    { id: 'kids', label: 'Infantil' },
    { id: 'sports', label: 'Deportes' }
  ].forEach(function (item) {
    var src = nav.querySelector('[data-section="' + item.id + '"]');
    if (!src) return;
    var chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'kova-drawer-chip';
    chip.textContent = item.label;
    chip.addEventListener('click', function () {
      closeMenu(false);
      src.click();
    });
    catChips.appendChild(chip);
  });

  var m3uSrc = document.querySelector('.topbar-right [data-action="open-m3u-modal"]');
  if (m3uSrc) {
    addDrawerRow(
      settingsList,
      '<svg viewBox="0 0 24 24"><path d="M3 10h11v2H3v-2zm0-4h11v2H3V6zm0 8h7v2H3v-2zm13-1v8l6-4-6-4z"/></svg>',
      'Listas M3U y Servidor',
      'Agregar listas IPTV o cambiar servidor',
      function () { m3uSrc.click(); }
    );
  }

  function openMenu() {
    if (document.body.classList.contains('mobile-search-open')) closeMobileSearch(true);
    syncDrawerProfile();
    overlay.hidden = false;
    overlay.classList.remove('hidden');
    requestAnimationFrame(function () {
      overlay.classList.add('is-open');
    });
    topMoreBtn.setAttribute('aria-expanded', 'true');
    closeButton.focus({ preventScroll: true });
  }

  function closeMenu(returnFocus) {
    overlay.classList.remove('is-open');
    topMoreBtn.setAttribute('aria-expanded', 'false');
    window.setTimeout(function () {
      if (!overlay.classList.contains('is-open')) {
        overlay.classList.add('hidden');
        overlay.hidden = true;
      }
    }, 240);
    if (returnFocus) topMoreBtn.focus({ preventScroll: true });
  }

  topMoreBtn.addEventListener('click', openMenu);
  moreButton.addEventListener('click', openMenu);
  closeButton.addEventListener('click', function () { closeMenu(true); });
  overlay.addEventListener('click', function (event) {
    if (event.target === overlay) closeMenu(true);
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !overlay.hidden) closeMenu(true);
    if (event.key === 'Escape' && document.body.classList.contains('mobile-search-open')) closeMobileSearch(true);
  });

  /* Native Android Back button handler (invoked by MainActivity.java) */
  window.__kovaHandleAndroidBack = function () {
    var playerOverlay = document.getElementById('player-overlay');
    if (playerOverlay && !playerOverlay.classList.contains('hidden')) {
      if (typeof window.executePlayerAction === 'function') window.executePlayerAction('close-player');
      else {
        var closeP = document.getElementById('btn-close-player');
        if (closeP) closeP.click();
      }
      return true;
    }

    var profilesModal = document.getElementById('xuper-profiles-modal');
    if (profilesModal && !profilesModal.classList.contains('hidden')) {
      var closeProf = profilesModal.querySelector('.detail-nf-close, [data-action="close-profiles"]');
      if (closeProf) closeProf.click();
      else profilesModal.classList.add('hidden');
      return true;
    }

    var detailModal = document.getElementById('detail-modal');
    if (detailModal && !detailModal.classList.contains('hidden')) {
      var closeDet = detailModal.querySelector('[data-action="close-detail-modal"]');
      if (closeDet) closeDet.click();
      else detailModal.classList.add('hidden');
      return true;
    }

    var m3uModal = document.getElementById('m3u-modal');
    if (m3uModal && !m3uModal.classList.contains('hidden')) {
      var closeM3u = m3uModal.querySelector('[data-action="close-modal"]');
      if (closeM3u) closeM3u.click();
      else m3uModal.classList.add('hidden');
      return true;
    }

    if (overlay && !overlay.hidden) {
      closeMenu(false);
      return true;
    }

    var openDropdown = document.querySelector('#filter-bar .cat-dropdown.is-open');
    if (openDropdown) {
      openDropdown.classList.remove('is-open');
      if (window.state) window.state.openFilterDropdown = null;
      return true;
    }

    if (document.body.classList.contains('mobile-search-open')) {
      closeMobileSearch(true);
      return true;
    }

    var currentSec = document.body.getAttribute('data-section') || 'featured';
    if (currentSec !== 'featured') {
      var homeBtn = nav.querySelector('[data-section="featured"]');
      if (homeBtn) homeBtn.click();
      return true;
    }

    return false;
  };
})();

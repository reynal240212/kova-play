"use strict";

  // =========================================================================
  // 5B. PANEL DE TV EN VIVO ESTILO XUPER .EXE (REPRODUCTOR IZQUIERDA + PAÍSES Y LISTA DERECHA)
  // =========================================================================
  const LIVE_RECENTS_KEY = "xuper_live_recents_v1";
  const LIVE_FAV_META_KEY = "xuper_live_fav_meta_v1";

  function loadStoredLiveList(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveStoredLiveList(key, arr) {
    try {
      localStorage.setItem(key, JSON.stringify(arr));
    } catch (_) {}
  }

  function recordLiveRecentChannel(ch) {
    if (!ch || !ch.id) return;
    const snap = {
      id: ch.id,
      number: ch.number || "",
      name: ch.name || "Canal",
      group: ch.group || "TV en Vivo",
      logo: ch.logo || "",
      channelCode: ch.channelCode || "",
      url: ch.url || "",
      streamUrl: ch.streamUrl || "",
      isPortalLive: Boolean(ch.isPortalLive)
    };
    const list = loadStoredLiveList(LIVE_RECENTS_KEY).filter((x) => x && x.id !== snap.id);
    list.unshift(snap);
    saveStoredLiveList(LIVE_RECENTS_KEY, list.slice(0, 24));
  }

  function syncLiveFavMeta(ch, isFav) {
    if (!ch || !ch.id) return;
    let list = loadStoredLiveList(LIVE_FAV_META_KEY).filter((x) => x && x.id !== ch.id);
    if (isFav) {
      list.unshift({
        id: ch.id,
        number: ch.number || "",
        name: ch.name || "Canal",
        group: ch.group || "Favoritos",
        logo: ch.logo || "",
        channelCode: ch.channelCode || "",
        url: ch.url || "",
        streamUrl: ch.streamUrl || "",
        isPortalLive: Boolean(ch.isPortalLive)
      });
    }
    saveStoredLiveList(LIVE_FAV_META_KEY, list.slice(0, 80));
  }

  function updateLiveMuteButton() {
    if (!dom.btnLiveMute) return;
    const muted = Boolean(state.livePreviewMuted);
    dom.btnLiveMute.classList.toggle("is-muted", muted);
    dom.btnLiveMute.title = muted ? "Activar sonido" : "Silenciar";
    dom.btnLiveMute.setAttribute("aria-label", dom.btnLiveMute.title);
    dom.btnLiveMute.innerHTML = muted
      ? '<svg class="ui-svg live-stroke-icon" viewBox="0 0 24 24" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>'
      : '<svg class="ui-svg live-stroke-icon" viewBox="0 0 24 24" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
  }

  function updateLiveFavButton(ch) {
    if (!dom.btnLiveFav || !ch) return;
    const isFav = state.favorites.includes(ch.id);
    dom.btnLiveFav.classList.toggle("is-fav", isFav);
    dom.btnLiveFav.title = isFav ? "Quitar de Favoritos" : "Agregar a Favoritos";
    dom.btnLiveFav.setAttribute("aria-label", dom.btnLiveFav.title);
    dom.btnLiveFav.innerHTML = isFav
      ? '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  }

  function setLivePreviewLoader(visible, text, isError) {
    const loader = document.getElementById("live-preview-loader");
    const label = document.getElementById("live-preview-loader-text");
    const errActions = document.getElementById("live-preview-error-actions");
    if (!loader) return;
    if (visible) {
      if (label && text) label.textContent = text;
      loader.classList.toggle("is-error", Boolean(isError));
      if (errActions) errActions.classList.toggle("hidden", !isError);
      loader.classList.remove("hidden");
    } else {
      loader.classList.add("hidden");
      loader.classList.remove("is-error");
      if (errActions) errActions.classList.add("hidden");
    }
  }

  function stopLivePreviewPlayer() {
    if (state.livePreviewHls) {
      try {
        state.livePreviewHls.destroy();
      } catch (e) {}
      state.livePreviewHls = null;
    }
    if (dom.livePreviewVideo) {
      try {
        dom.livePreviewVideo.pause();
        dom.livePreviewVideo.removeAttribute("src");
      } catch (e) {}
    }
  }

  async function initAndShowLiveTvPanel() {
    if (!dom.liveTvPanel) return;

    dom.liveTvPanel.classList.remove("hidden");
    const heroEl = document.getElementById("home-hero");
    if (heroEl) heroEl.classList.add("hidden");
    const pagEl = document.querySelector(".pagination-controls");
    if (pagEl) pagEl.classList.add("hidden");
    dom.channelGrid.classList.add("hidden");
    if (dom.netflixRows) dom.netflixRows.classList.add("hidden");
    if (dom.filterBar) dom.filterBar.classList.add("hidden");
    if (dom.loadMoreBar) dom.loadMoreBar.classList.add("hidden");
    dom.emptyState.classList.add("hidden");

    const PUBLIC_LIVE_LISTS = [
      { id: "live_favorites", name: "★ Favoritos" },
      { id: "live_recents", name: "⏱ Recientes" },
      { id: "tvplus_sports", name: `Deportes En Vivo HD (${TVPLUS_SPORTS_CHANNELS.length})` },
      { id: "m3u_tdt", name: "TDTChannels España / TV Abierta (202)", m3uUrl: "https://www.tdtchannels.com/lists/tv.m3u8" },
      { id: "m3u_spa", name: "TV en Español (En Vivo)", m3uUrl: "https://iptv-org.github.io/iptv/languages/spa.m3u" },
      { id: "m3u_movies", name: "Cine 24/7 (En Vivo)", m3uUrl: "https://iptv-org.github.io/iptv/categories/movies.m3u" },
      { id: "m3u_kids", name: "Infantil y Caricaturas", m3uUrl: "https://iptv-org.github.io/iptv/categories/kids.m3u" },
      { id: "m3u_anim", name: "Animación y Anime", m3uUrl: "https://iptv-org.github.io/iptv/categories/animation.m3u" }
    ];

    // Si aún no hemos cargado las categorías de países de Xuper, inicializarlas
    if (state.liveCategories.length === 0) {
      const totalExeLive = Array.isArray(window.XUPERTV_LIVE_CHANNELS) ? window.XUPERTV_LIVE_CHANNELS.length : 1035;
      state.liveCategories = [
        ...PUBLIC_LIVE_LISTS,
        { id: 76182, name: `Todos Xuper (${totalExeLive})` },
        { id: 76206, name: "Deportes (Xuper)" },
        { id: 76205, name: "Cine y Series (Xuper)" },
        { id: 87034, name: "Vivo Gratis (Xuper)" },
        { id: 77970, name: "Más Popular (Xuper)" }
      ];
      renderLiveCategoriesBar();

      // Consultar las 38 categorías reales (Colombia, México, Argentina, Perú, España, Chile, etc.) al servicio local
      callLocalXuperService("liveCategories", {})
        .then((res) => {
          if (res && res.returnValue && Array.isArray(res.categories) && res.categories.length > 0) {
            const priorityScore = (name) => {
              const n = String(name || "").toLowerCase();
              if (/deport|sport/.test(n)) return 1;
              if (/m[eé]xico/.test(n)) return 2;
              if (/colombia/.test(n)) return 3;
              if (/argentina/.test(n)) return 4;
              if (/espa[nñ]a/.test(n)) return 5;
              if (/ee\.?uu|usa|estados unidos/.test(n)) return 6;
              if (/cine|series|pel[ií]cula/.test(n)) return 7;
              if (/infantil|kids/.test(n)) return 8;
              if (/todos/.test(n)) return 0;
              return 99;
            };
            const officialCats = res.categories
              .map((c) => ({
                id: c.id,
                name: c.name === "ChannelList" || c.id === 76182 ? `Todos Xuper (${totalExeLive})` : c.name
              }))
              .sort((a, b) => priorityScore(a.name) - priorityScore(b.name));
            state.liveCategories = [
              ...PUBLIC_LIVE_LISTS,
              ...officialCats
            ];
            if (dom.liveCatCount) {
              dom.liveCatCount.textContent = `${totalExeLive} canales en ${state.liveCategories.length} categorías`;
            }
            renderLiveCategoriesBar();
          }
        })
        .catch(() => {
          if (dom.liveCatCount) dom.liveCatCount.textContent = `${totalExeLive} canales activos`;
        });
    }

    const isRemoteHttps = location.protocol === "https:" && !/^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
    await loadLiveCategoryChannels(state.activeLiveCatId || (isRemoteHttps ? "m3u_spa" : 76182));
  }

  function renderLiveCategoriesBar() {
    if (!dom.liveCatsBar) return;
    dom.liveCatsBar.innerHTML = "";

    state.liveCategories.forEach((cat) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `filter-pill ${String(state.activeLiveCatId) === String(cat.id) ? "active-filter" : ""}`;
      btn.textContent = cat.name;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        loadLiveCategoryChannels(cat.id);
      });
      dom.liveCatsBar.appendChild(btn);
    });
  }

  async function loadLiveCategoryChannels(catId) {
    state.activeLiveCatId = catId;
    activeLiveLetter = "";
    renderLiveCategoriesBar();

    const activeCatObj = state.liveCategories.find((c) => String(c.id) === String(catId));
    const catName = activeCatObj ? activeCatObj.name : "Canales en Vivo";
    if (dom.liveListTitle) dom.liveListTitle.textContent = `${catName}`;

    // 0. Categorías rápidas de Favoritos y Recientes
    if (catId === "live_favorites") {
      const storedFavs = loadStoredLiveList(LIVE_FAV_META_KEY).filter((c) => state.favorites.includes(c.id));
      const knownIds = new Set(storedFavs.map((c) => c.id));
      const extraFromDefault = (Array.isArray(TVPLUS_SPORTS_CHANNELS) ? TVPLUS_SPORTS_CHANNELS : [])
        .concat(Array.isArray(DEFAULT_CHANNELS) ? DEFAULT_CHANNELS.filter((c) => !c.isVod) : [])
        .filter((c) => c && state.favorites.includes(c.id) && !knownIds.has(c.id));
      state.livePanelChannels = [...storedFavs, ...extraFromDefault];
      if (dom.liveListTitle) dom.liveListTitle.textContent = `★ Favoritos (${state.livePanelChannels.length})`;
      applyLiveChannelListFilter();
      if (state.filteredLivePanelChannels.length > 0) {
        playChannelInLivePreview(0, 0);
      } else {
        setLivePreviewLoader(false);
        if (dom.liveChannelsList) {
          dom.liveChannelsList.innerHTML = `<div style="padding:18px;color:#9ca3af;">Aún no tienes canales favoritos. Toca ★ en cualquier canal para guardarlo aquí.</div>`;
        }
      }
      return;
    }

    if (catId === "live_recents") {
      state.livePanelChannels = loadStoredLiveList(LIVE_RECENTS_KEY);
      if (dom.liveListTitle) dom.liveListTitle.textContent = `⏱ Recientes (${state.livePanelChannels.length})`;
      applyLiveChannelListFilter();
      if (state.filteredLivePanelChannels.length > 0) {
        playChannelInLivePreview(0, 0);
      } else {
        setLivePreviewLoader(false);
        if (dom.liveChannelsList) {
          dom.liveChannelsList.innerHTML = `<div style="padding:18px;color:#9ca3af;">Aquí aparecerán los últimos canales que veas en vivo.</div>`;
        }
      }
      return;
    }

    // 1. Si es "tvplus_sports" o lista M3U pública, manejar directamente
    if (catId === "tvplus_sports" || catId === "verified") {
      state.livePanelChannels = TVPLUS_SPORTS_CHANNELS.slice();
      applyLiveChannelListFilter();
      if (state.filteredLivePanelChannels.length > 0) {
        playChannelInLivePreview(0, 0);
      }
      return;
    }

    const liveM3uCache = state.liveM3uCache || (state.liveM3uCache = {});
    if (activeCatObj && activeCatObj.m3uUrl) {
      if (liveM3uCache[catId]) {
        state.livePanelChannels = liveM3uCache[catId];
      } else {
        if (dom.liveChannelsList) {
          dom.liveChannelsList.innerHTML = Array.from({ length: 8 }).map(() => `
            <div class="live-skeleton-row" aria-hidden="true">
              <span class="sk-box sk-num"></span>
              <span class="sk-box sk-logo"></span>
              <span class="sk-box sk-name"></span>
            </div>
          `).join("");
        }
        try {
          const res = await callLocalXuperService("fetchM3u", { url: activeCatObj.m3uUrl });
          const rawList = (res && Array.isArray(res.channels)) ? res.channels : [];
          liveM3uCache[catId] = rawList.map((ch, idx) => ({
            id: `m3u-${catId}-${idx}`,
            number: String(idx + 1).padStart(2, "0"),
            name: ch.name || `Canal ${idx + 1}`,
            group: ch.group || catName,
            logo: ch.logo || "",
            channelCode: "",
            url: ch.streamUrl || ch.url || "",
            streamUrl: ch.streamUrl || ch.url || "",
            isPortalLive: true
          }));
          state.livePanelChannels = liveM3uCache[catId];
        } catch (err) {
          if (catId === "m3u_spa") {
            return loadLiveCategoryChannels("m3u_tdt");
          }
          if (dom.liveChannelsList) {
            const detail = err && err.message ? ` (${escapeHtml(err.message)})` : "";
            dom.liveChannelsList.innerHTML = `<div style="padding:18px;color:#fca5a5;">No se pudo cargar la lista "${escapeHtml(catName)}"${detail}.</div>`;
          }
          return;
        }
      }
      if (dom.liveListTitle) {
        dom.liveListTitle.textContent = `${catName} (${state.livePanelChannels.length} canales)`;
      }
      applyLiveChannelListFilter();
      if (state.filteredLivePanelChannels.length > 0) {
        playChannelInLivePreview(0);
      }
      return;
    }

    if (dom.liveChannelsList) {
      dom.liveChannelsList.innerHTML = Array.from({ length: 8 }).map(() => `
        <div class="live-skeleton-row" aria-hidden="true">
          <span class="sk-box sk-num"></span>
          <span class="sk-box sk-logo"></span>
          <span class="sk-box sk-name"></span>
        </div>
      `).join("");
    }
    setLivePreviewLoader(true, `Cargando canales de ${catName}...`, false);

    const mapLiveList = (arr) => arr.map((ch, idx) => ({
      id: `xuper-live-${ch.channelCode || idx}`,
      number: String(idx + 1).padStart(2, "0"),
      name: ch.name || `Canal ${idx + 1}`,
      group: catName,
      logo: ch.logo || "",
      channelCode: ch.channelCode || "",
      url: ch.streamUrl || "",
      isPortalLive: Boolean(ch.channelCode && !ch.streamUrl)
    }));

    let startedPlayback = false;
    try {
      const allFetched = [];
      let pageNum = 1;
      let hasMore = true;
      const maxPages = String(catId) === "76182" ? 4 : 10;

      // Cargar la primera página rápido y arrancar reproducción al instante
      while (hasMore && pageNum <= maxPages) {
        if (String(state.activeLiveCatId) !== String(catId)) return;
        const res = await callLocalXuperService("liveChannels", {
          columnId: catId,
          pageNum: pageNum,
          pageSize: 50
        });
        if (String(state.activeLiveCatId) !== String(catId)) return;
        const pageCh = (res && Array.isArray(res.channels) && res.channels) || [];
        allFetched.push(...pageCh);
        hasMore = Boolean(res && res.hasMore && pageCh.length > 0);
        pageNum++;

        if (allFetched.length > 0) {
          state.livePanelChannels = mapLiveList(allFetched);
          if (dom.liveListTitle) {
            dom.liveListTitle.textContent = `${catName} (${state.livePanelChannels.length} canales)`;
          }
          applyLiveChannelListFilter();
          if (!startedPlayback && state.filteredLivePanelChannels.length > 0) {
            startedPlayback = true;
            playChannelInLivePreview(0, 0);
          }
        }
      }

      if (allFetched.length === 0) {
        if (String(catId) === "76182" && Array.isArray(window.XUPERTV_LIVE_CHANNELS) && window.XUPERTV_LIVE_CHANNELS.length > 0) {
          state.livePanelChannels = mapLiveList(window.XUPERTV_LIVE_CHANNELS);
        } else {
          state.livePanelChannels = DEFAULT_CHANNELS.filter((c) => !c.isVod);
        }
      }
    } catch (err) {
      if (String(catId) === "76182" && Array.isArray(window.XUPERTV_LIVE_CHANNELS) && window.XUPERTV_LIVE_CHANNELS.length > 0) {
        state.livePanelChannels = mapLiveList(window.XUPERTV_LIVE_CHANNELS);
      } else {
        state.livePanelChannels = DEFAULT_CHANNELS.filter((c) => !c.isVod);
      }
    }

    if (!startedPlayback) {
      applyLiveChannelListFilter();
      if (state.filteredLivePanelChannels.length > 0) {
        playChannelInLivePreview(0, 0);
      }
    }
  }

  let activeLiveLetter = "";
  let activeLiveCountry = "";

  const LIVE_COUNTRY_FILTERS = [
    { id: "", label: "🌎 Todos" },
    { id: "colombia", label: "🇨🇴 Colombia", re: /\b(?:colombia|caracol|rcn|win sports|teleantioquia|telecaribe|telepacifico|citytv|canal 1|canal capital|señal colombia|senal colombia|ntn24|co:)\b/i },
    { id: "mexico", label: "🇲🇽 México", re: /\b(?:m[eé]xico|las estrellas|azteca|televisa|canal 5|imagen tv|multimedios|tudn|adn 40|milenio|foro tv|mx:)\b/i },
    { id: "espana", label: "🇪🇸 España", re: /\b(?:espa[nñ]a|antena 3|telecinco|la 1|la 2|la sexta|cuatro|rtve|movistar|dazn es|gol play|es:)\b/i },
    { id: "argentina", label: "🇦🇷 Argentina", re: /\b(?:argentina|telefe|eltrece|el trece|tyc sports|tn\b|c5n|america tv|tv publica|cr[oó]nica|ar:)\b/i },
    { id: "usa", label: "🇺🇸 USA", re: /\b(?:usa|telemundo|univision|unimas|galavision|nbc|cbs|abc|fox\b|cnn|espn|hbo|us:)\b/i },
    { id: "deportes", label: "⚽ Deportes", re: /\b(?:espn|fox sports|tyc|win sports|directv sports|dsports|tnt sports|bein|dazn|gol|ufc|nba|nfl|f1|deporte|sport|liga|futbol|f[uú]tbol)\b/i }
  ];

  function renderLiveCountryBar() {
    if (!dom.liveChannelsList || !dom.liveChannelsList.parentElement) return;
    let cbar = document.getElementById("live-country-bar");
    if (!cbar) {
      cbar = document.createElement("div");
      cbar.id = "live-country-bar";
      cbar.style.cssText = "display:flex;gap:6px;overflow-x:auto;padding:4px 4px 6px;scrollbar-width:none;-webkit-overflow-scrolling:touch;align-items:center;";
      dom.liveChannelsList.parentElement.insertBefore(cbar, dom.liveChannelsList);
    }
    cbar.innerHTML = "";
    LIVE_COUNTRY_FILTERS.forEach((cf) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `live-az-pill${activeLiveCountry === cf.id ? " is-active" : ""}`;
      btn.textContent = cf.label;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        activeLiveCountry = cf.id;
        applyLiveChannelListFilter();
      });
      cbar.appendChild(btn);
    });
  }

  function renderLiveAzBar() {
    if (!dom.liveChannelsList || !dom.liveChannelsList.parentElement) return;
    let bar = document.getElementById("live-az-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "live-az-bar";
      bar.style.cssText = "display:flex;gap:4px;overflow-x:auto;padding:6px 4px 8px;scrollbar-width:none;-webkit-overflow-scrolling:touch;align-items:center;";
      dom.liveChannelsList.parentElement.insertBefore(bar, dom.liveChannelsList);
    }
    const letters = new Set();
    (state.livePanelChannels || []).forEach((c) => {
      const ch = String((c && c.name) || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
      const first = ch.charAt(0);
      if (/[A-Z]/.test(first)) letters.add(first);
      else if (/[0-9]/.test(first)) letters.add("#");
    });
    const sorted = Array.from(letters).sort((a, b) => (a === "#" ? -1 : b === "#" ? 1 : a.localeCompare(b)));
    if (sorted.length < 3) {
      bar.style.display = "none";
      return;
    }
    bar.style.display = "flex";
    const items = [""].concat(sorted);
    bar.innerHTML = "";
    items.forEach((lt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      const isAct = activeLiveLetter === lt;
      btn.className = `live-az-pill${isAct ? " is-active" : ""}`;
      btn.textContent = lt || "Todos";
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        activeLiveLetter = lt;
        applyLiveChannelListFilter();
      });
      bar.appendChild(btn);
    });
  }

  function applyLiveChannelListFilter() {
    const q = (state.liveChannelSearchQuery || "").trim().toLowerCase();
    let list = [...state.livePanelChannels];
    if (activeLiveCountry) {
      const cfObj = LIVE_COUNTRY_FILTERS.find((x) => x.id === activeLiveCountry);
      if (cfObj && cfObj.re) {
        list = list.filter((c) => cfObj.re.test(`${c.name || ""} ${c.group || ""}`));
      }
    }
    if (q) {
      list = list.filter(
        (c) =>
          (c.name && c.name.toLowerCase().includes(q)) ||
          (c.number && String(c.number).includes(q))
      );
    }
    if (activeLiveLetter) {
      list = list.filter((c) => {
        const first = String((c && c.name) || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().charAt(0);
        return activeLiveLetter === "#" ? /[0-9]/.test(first) : first === activeLiveLetter;
      });
    }
    state.filteredLivePanelChannels = list;
    renderLiveCountryBar();
    renderLiveAzBar();
    renderLiveChannelsRightList();
  }

  function renderLiveChannelsRightList(limitCount = 80) {
    if (!dom.liveChannelsList) return;
    dom.liveChannelsList.innerHTML = "";

    const total = state.filteredLivePanelChannels.length;
    if (total === 0) {
      dom.liveChannelsList.innerHTML = `<div style="padding:18px;color:#9ca3af;">No se encontraron canales con ese filtro.</div>`;
      return;
    }

    const visibleCount = Math.min(total, limitCount);
    const frag = document.createDocumentFragment();

    for (let idx = 0; idx < visibleCount; idx++) {
      const ch = state.filteredLivePanelChannels[idx];
      const row = document.createElement("button");
      row.type = "button";
      row.className = `live-row-item focusable ${idx === state.currentLivePanelIdx ? "is-current-live" : ""}`;
      row.dataset.zone = "live";
      row.dataset.index = String(idx);

      const logoHtml = ch.logo
        ? `<img class="live-row-logo" src="${escapeHtml(ch.logo)}" alt="" loading="lazy" onerror="this.style.display='none'" />`
        : `<span class="live-row-logo live-row-logo-fallback">TV</span>`;

      const isFav = state.favorites.includes(ch.id);
      row.innerHTML = `
        <span class="live-row-num">${escapeHtml(String(idx + 1).padStart(2, "0"))}</span>
        ${logoHtml}
        <span class="live-row-title">${escapeHtml(ch.name)}</span>
        <span class="live-row-fav-btn ${isFav ? "is-fav" : ""}" role="button" tabindex="-1" title="${isFav ? "Quitar de favoritos" : "Agregar a favoritos"}" aria-label="Favorito">${isFav ? "★" : "☆"}</span>
      `;

      const favIconBtn = row.querySelector(".live-row-fav-btn");
      if (favIconBtn) {
        favIconBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          toggleChannelFavorite(ch.id);
          const nowFav = state.favorites.includes(ch.id);
          syncLiveFavMeta(ch, nowFav);
          favIconBtn.classList.toggle("is-fav", nowFav);
          favIconBtn.textContent = nowFav ? "★" : "☆";
          if (idx === state.currentLivePanelIdx) updateLiveFavButton(ch);
        });
      }

      row.addEventListener("click", (e) => {
        e.stopPropagation();
        if (state.currentLivePanelIdx === idx) {
          // Si ya está sintonizado en la vista previa, segundo clic lo abre a pantalla completa
          openCurrentLivePreviewFullscreen();
        } else {
          playChannelInLivePreview(idx);
        }
      });

      frag.appendChild(row);
    }

    if (visibleCount < total) {
      const moreBtn = document.createElement("button");
      moreBtn.type = "button";
      moreBtn.className = "page-nav-btn page-nav-btn-accent";
      moreBtn.style.width = "100%";
      moreBtn.style.marginTop = "8px";
      moreBtn.textContent = `Mostrar más canales (${visibleCount} de ${total})`;
      moreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        renderLiveChannelsRightList(visibleCount + 80);
      });
      frag.appendChild(moreBtn);
    }

    dom.liveChannelsList.appendChild(frag);
  }

  let livePreviewSeq = 0;
  async function playChannelInLivePreview(idx, autoFallbackLeft = 0) {
    if (idx < 0 || idx >= state.filteredLivePanelChannels.length) return;
    const mySeq = ++livePreviewSeq;
    state.currentLivePanelIdx = idx;
    const ch = state.filteredLivePanelChannels[idx];
    if (!ch) return;

    document.querySelectorAll("#live-channels-list .live-row-item").forEach((el, i) => {
      el.classList.toggle("is-current-live", i === idx);
      if (i === idx) {
        try { el.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (_) {}
      }
    });

    if (dom.liveNowNum) dom.liveNowNum.textContent = String(idx + 1).padStart(2, "0");
    if (dom.liveNowName) dom.liveNowName.textContent = ch.name;
    updateLiveFavButton(ch);
    updateLiveMuteButton();
    recordLiveRecentChannel(ch);
    if (dom.livePreviewStatus) {
      dom.livePreviewStatus.textContent = `Conectando con ${ch.name}...`;
      dom.livePreviewStatus.classList.remove("hidden");
    }
    setLivePreviewLoader(true, `Sintonizando ${ch.name}...`, false);

    stopLivePreviewPlayer();

    let streamUrl = ch.url || "";
    let isHlsHint = false;
    let triedProxyFallback = false;
    const isDirectPublicHttpsM3u = Boolean(ch.streamUrl && /^https:\/\//i.test(ch.streamUrl) && !ch.channelCode);

    try {
      if (ch.isPortalLive && ch.channelCode) {
        const res = await callLocalXuperService("resolveLive", { channelCode: ch.channelCode });
        if (mySeq !== livePreviewSeq) return;
        if (!res || !res.returnValue || (!res.proxyPath && !res.url)) {
          throw new Error((res && res.errorText) || "Señal no disponible en este momento");
        }
        streamUrl = res.proxyPath || res.url;
        isHlsHint = Boolean(res.isHls);
        ch.resolvedUrl = streamUrl;
      } else if (isDirectPublicHttpsM3u) {
        // Para listas públicas HTTPS (IPTV/TDT), intentar directo desde la IP del usuario primero
        // para evitar bloqueos regionales del datacenter; si falla por CORS/red, se reintenta por proxy.
        streamUrl = ch.streamUrl;
        isHlsHint = !/\.(mp4|webm|mkv)(\?|$)/i.test(streamUrl);
        ch.resolvedUrl = streamUrl;
      } else if (ch.isPortalLive && ch.streamUrl) {
        const res = await callLocalXuperService("resolveLive", { streamUrl: ch.streamUrl, name: ch.name }).catch(() => null);
        if (mySeq !== livePreviewSeq) return;
        streamUrl = (res && res.returnValue && (res.proxyPath || res.url)) || ch.streamUrl;
        isHlsHint = Boolean((res && res.isHls) || !/\.(mp4|webm|mkv)(\?|$)/i.test(streamUrl));
        ch.resolvedUrl = streamUrl;
        triedProxyFallback = true;
      }

      if (mySeq !== livePreviewSeq) return;
      if (!streamUrl) throw new Error("Sin URL de transmisión");

      const hideStatus = () => {
        if (mySeq === livePreviewSeq) {
          if (dom.livePreviewStatus) dom.livePreviewStatus.classList.add("hidden");
          setLivePreviewLoader(false);
        }
      };

      const tryPlayPreview = () => {
        if (mySeq !== livePreviewSeq) return;
        dom.livePreviewVideo.muted = state.livePreviewMuted;
        const p = dom.livePreviewVideo.play();
        if (p && typeof p.catch === "function") {
          p.catch(() => {
            if (mySeq !== livePreviewSeq) return;
            state.livePreviewMuted = true;
            dom.livePreviewVideo.muted = true;
            updateLiveMuteButton();
            dom.livePreviewVideo.play().catch(() => {});
          });
        }
      };

      const startPreviewStream = (targetUrl, useHls) => {
        if (mySeq !== livePreviewSeq) return;
        stopLivePreviewPlayer();
        dom.livePreviewVideo.onplaying = hideStatus;
        dom.livePreviewVideo.oncanplay = hideStatus;
        dom.livePreviewVideo.onwaiting = () => {
          if (mySeq === livePreviewSeq) {
            setLivePreviewLoader(true, `Cargando señal de ${ch.name}...`, false);
          }
        };
        dom.livePreviewVideo.onerror = () => {
          if (mySeq !== livePreviewSeq || !dom.livePreviewStatus) return;
          const mErr = dom.livePreviewVideo.error;
          const detail = mErr && mErr.code ? `código ${mErr.code}` : "sin video";
          dom.livePreviewStatus.textContent = `La señal de ${ch.name} no entregó video (${detail})`;
          dom.livePreviewStatus.classList.remove("hidden");
        };

        const shouldUseHls = Boolean(window.Hls && window.Hls.isSupported() && (useHls || /\.m3u8(\?|$)/i.test(targetUrl) || !/\.(mp4|webm|mkv)(\?|$)/i.test(targetUrl)));
        if (shouldUseHls) {
          const hls = new window.Hls({
            enableWorker: false,
            lowLatencyMode: true,
            startFragPrefetch: true,
            liveSyncDurationCount: 1,
            liveMaxLatencyDurationCount: 4,
            maxBufferLength: 8,
            maxMaxBufferLength: 16
          });
          state.livePreviewHls = hls;
          hls.loadSource(targetUrl);
          hls.attachMedia(dom.livePreviewVideo);
          hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
            if (mySeq !== livePreviewSeq) return;
            tryPlayPreview();
          });
          let recoveryAttempts = 0;
          hls.on(window.Hls.Events.ERROR, async (_e, data) => {
            if (mySeq !== livePreviewSeq || !data || !data.fatal) return;
            if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && isDirectPublicHttpsM3u && !triedProxyFallback) {
              triedProxyFallback = true;
              if (dom.livePreviewStatus) {
                dom.livePreviewStatus.textContent = `Reintentando ${ch.name} vía proxy de servidor...`;
                dom.livePreviewStatus.classList.remove("hidden");
              }
              const pRes = await callLocalXuperService("resolveLive", { streamUrl: ch.streamUrl, name: ch.name }).catch(() => null);
              if (mySeq !== livePreviewSeq) return;
              if (pRes && pRes.returnValue && (pRes.proxyPath || pRes.url)) {
                ch.resolvedUrl = pRes.proxyPath || pRes.url;
                startPreviewStream(ch.resolvedUrl, true);
                return;
              }
            }
            const httpStatus = (data.response && Number(data.response.code)) || 0;
            const isDeadStream = httpStatus === 404 || httpStatus === 410 || httpStatus === 403;
            if (!isDeadStream && recoveryAttempts < 2) {
              recoveryAttempts++;
              if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
                return;
              }
              if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
                hls.startLoad();
                return;
              }
            }
            const errTxt = `Señal fuera de aire (${ch.name}${httpStatus ? " · HTTP " + httpStatus : ""})`;
            setLivePreviewLoader(true, errTxt, true);
            if (dom.livePreviewStatus) {
              dom.livePreviewStatus.textContent = errTxt;
              dom.livePreviewStatus.classList.remove("hidden");
            }
          });
        } else {
          dom.livePreviewVideo.src = targetUrl;
          tryPlayPreview();
        }
      };

      startPreviewStream(streamUrl, isHlsHint);
    } catch (err) {
      if (mySeq !== livePreviewSeq) return;
      const msg = (err && err.message) ? err.message : "No se pudo sintonizar";
      setLivePreviewLoader(true, `${ch.name}: ${msg}`, true);
      if (dom.livePreviewStatus) {
        dom.livePreviewStatus.textContent = `${ch.name}: ${msg}`;
        dom.livePreviewStatus.classList.remove("hidden");
      }
    }
  }

  function openCurrentLivePreviewFullscreen() {
    const ch = state.filteredLivePanelChannels[state.currentLivePanelIdx];
    if (!ch) return;
    stopLivePreviewPlayer();

    const playableChannel = {
      ...ch,
      url: ch.resolvedUrl || ch.url
    };

    state.filteredChannels = state.filteredLivePanelChannels.map((c) => ({
      ...c,
      url: c.resolvedUrl || c.url
    }));
    openPlayer(state.currentLivePanelIdx);
  }

  function setupLiveTvPanelEvents() {
    if (dom.liveChannelFilter) {
      dom.liveChannelFilter.addEventListener("input", () => {
        state.liveChannelSearchQuery = dom.liveChannelFilter.value;
        applyLiveChannelListFilter();
      });
    }
    if (dom.btnLivePrev) {
      dom.btnLivePrev.addEventListener("click", (e) => {
        e.stopPropagation();
        const total = state.filteredLivePanelChannels.length;
        if (total > 0) {
          playChannelInLivePreview((state.currentLivePanelIdx - 1 + total) % total);
        }
      });
    }
    if (dom.btnLiveNext) {
      dom.btnLiveNext.addEventListener("click", (e) => {
        e.stopPropagation();
        const total = state.filteredLivePanelChannels.length;
        if (total > 0) {
          playChannelInLivePreview((state.currentLivePanelIdx + 1) % total);
        }
      });
    }
    if (dom.btnLiveMute) {
      dom.btnLiveMute.addEventListener("click", (e) => {
        e.stopPropagation();
        state.livePreviewMuted = !state.livePreviewMuted;
        if (dom.livePreviewVideo) dom.livePreviewVideo.muted = state.livePreviewMuted;
        updateLiveMuteButton();
      });
    }
    const btnLiveReload = document.getElementById("btn-live-reload");
    if (btnLiveReload) {
      btnLiveReload.addEventListener("click", (e) => {
        e.stopPropagation();
        if (state.currentLivePanelIdx >= 0) {
          playChannelInLivePreview(state.currentLivePanelIdx, 0);
        }
      });
    }
    const btnLiveLoaderRetry = document.getElementById("btn-live-loader-retry");
    if (btnLiveLoaderRetry) {
      btnLiveLoaderRetry.addEventListener("click", (e) => {
        e.stopPropagation();
        if (state.currentLivePanelIdx >= 0) {
          playChannelInLivePreview(state.currentLivePanelIdx, 0);
        }
      });
    }
    const btnLiveLoaderNext = document.getElementById("btn-live-loader-next");
    if (btnLiveLoaderNext) {
      btnLiveLoaderNext.addEventListener("click", (e) => {
        e.stopPropagation();
        const total = state.filteredLivePanelChannels.length;
        if (total > 0) {
          playChannelInLivePreview((state.currentLivePanelIdx + 1) % total, 0);
        }
      });
    }
    if (dom.btnLiveFav) {
      dom.btnLiveFav.addEventListener("click", (e) => {
        e.stopPropagation();
        const ch = state.filteredLivePanelChannels[state.currentLivePanelIdx];
        if (ch) {
          toggleChannelFavorite(ch.id);
          const nowFav = state.favorites.includes(ch.id);
          syncLiveFavMeta(ch, nowFav);
          updateLiveFavButton(ch);
          const activeRowFav = document.querySelector("#live-channels-list .live-row-item.is-current-live .live-row-fav-btn");
          if (activeRowFav) {
            activeRowFav.classList.toggle("is-fav", nowFav);
            activeRowFav.textContent = nowFav ? "★" : "☆";
          }
        }
      });
    }
    if (dom.btnLiveFull) {
      dom.btnLiveFull.addEventListener("click", (e) => {
        e.stopPropagation();
        openCurrentLivePreviewFullscreen();
      });
    }
    if (dom.livePreviewStage) {
      dom.livePreviewStage.addEventListener("dblclick", () => {
        openCurrentLivePreviewFullscreen();
      });
    }
  }

  function selectSection(sectionId, resetSearch = true) {
    if (resetSearch && state.searchQuery && typeof clearSearchInput === "function") {
      clearSearchInput(false);
    }
    state.currentSection = sectionId;
    state.activeGenre = "ALL";
    state.activeYear = "ALL";
    state.openFilterDropdown = "";
    document.body.setAttribute("data-section", sectionId || "featured");
    dom.currentSectionTitle.textContent = SECTION_TITLES[sectionId] || "Catálogo";

    document.querySelectorAll(".xuper-sidebar .side-item").forEach((btn) => {
      btn.classList.toggle("active-section", btn.dataset.section === sectionId);
    });

    if (window.kovaYoutubeHub && typeof window.kovaYoutubeHub.hide === "function") {
      window.kovaYoutubeHub.hide();
    }
    if (window.kovaSpotifyHub && typeof window.kovaSpotifyHub.hide === "function") {
      window.kovaSpotifyHub.hide();
    }

    if (sectionId === "youtube") {
      stopLivePreviewPlayer();
      if (window.kovaYoutubeHub && typeof window.kovaYoutubeHub.show === "function") {
        window.kovaYoutubeHub.show();
      }
      return;
    }

    if (sectionId === "spotify") {
      stopLivePreviewPlayer();
      if (window.kovaSpotifyHub && typeof window.kovaSpotifyHub.show === "function") {
        window.kovaSpotifyHub.show();
      }
      return;
    }

    // Si el usuario entra a "TV en Vivo" y no está buscando texto en el buscador general, abrir el Panel de TV en Vivo estilo Xuper .exe
    if (sectionId === "tv" && !state.searchQuery) {
      initAndShowLiveTvPanel();
      return;
    }

    stopLivePreviewPlayer();
    if (dom.liveTvPanel) dom.liveTvPanel.classList.add("hidden");
    const pagEl = document.querySelector(".pagination-controls");
    if (pagEl) pagEl.classList.remove("hidden");
    if (dom.filterBar) dom.filterBar.classList.remove("hidden");

    filterAndRenderBento();
  }

  function closeAllFilterDropdowns() {
    state.openFilterDropdown = "";
    if (!dom.filterBar) return;
    dom.filterBar.querySelectorAll(".cat-dropdown").forEach((el) => el.classList.remove("is-open"));
  }

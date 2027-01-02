"use strict";

  // =========================================================================
  // 4. INICIALIZACIÓN (CARGA PROGRESIVA EN 2 FASES PARA TV / ANDROID)
  // =========================================================================
  function isAndroidOrTvDevice() {
    const ua = String((typeof navigator !== "undefined" && navigator.userAgent) || "");
    const isCapNative = Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
    return isCapNative || /Android|GoogleTV|AFT|BRAVIA|SMART-TV|Web0S|Tizen|VIDAA|Hisense/i.test(ua);
  }

  if (typeof document !== "undefined" && isAndroidOrTvDevice()) {
    document.documentElement.classList.add("is-tv-lite");
  }

  async function hydrateWorkingCatalogFromService() {
    const isLite = isAndroidOrTvDevice();
    const imgApiBase = (window.location.protocol === "file:" || (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()))
      ? "https://servidor.tail17d29a.ts.net:8444"
      : "";

    const mergeBatchResults = (results, shouldRenderNow) => {
      const newItems = [];
      const byPortalId = new Map();
      state.allChannels.forEach((c) => { if (c.portalId) byPortalId.set(c.portalId, c); });

      results.forEach(({ section, isAnimeFlv, items }) => {
        if (isAnimeFlv) {
          items.forEach((raw, idx) => {
            if (!raw || !raw.slug) return;
            if (state.allChannels.some((c) => c.id === raw.id)) return;
            newItems.push({
              id: raw.id,
              slug: raw.slug,
              portalId: raw.id,
              number: `A${idx + 1}`,
              name: raw.name,
              group: "Anime",
              genres: raw.genres || ["Anime", "Sub Español"],
              kind: "ANIME",
              section: "anime",
              isVod: true,
              isSeries: true,
              isPortalVod: true,
              isAnimeFlv: true,
              poster: raw.poster ? `${imgApiBase}/api/img?url=${encodeURIComponent(raw.poster)}` : "",
              backdrop: raw.backdrop ? `${imgApiBase}/api/img?url=${encodeURIComponent(raw.backdrop)}` : (raw.poster ? `${imgApiBase}/api/img?url=${encodeURIComponent(raw.poster)}` : CINEMA_BACKDROPS[idx % CINEMA_BACKDROPS.length])
            });
          });
          return;
        }
        items.forEach((raw, idx) => {
          if (!raw || !raw.id) return;
          const existing = byPortalId.get(raw.id);
          if (existing) {
            const freshPoster = fixImageCdnUrl(raw.poster || raw.backdrop || raw.landscape || "");
            const freshBackdrop = fixImageCdnUrl(raw.backdrop || raw.landscape || raw.poster || "");
            if (freshPoster && !existing.poster) existing.poster = freshPoster;
            if (freshBackdrop) existing.backdrop = freshBackdrop;
            return;
          }
          const mapped = mapDynamicVodItem(raw, idx, section);
          byPortalId.set(raw.id, mapped);
          newItems.push(mapped);
        });
      });

      if (newItems.length > 0) {
        const liveItems = state.allChannels.filter((c) => !c.isVod);
        const existingVod = state.allChannels.filter((c) => c.isVod);
        state.allChannels = groupSeriesAndDeduplicateVod([...newItems, ...liveItems, ...existingVod]);
        if (typeof saveCachedVodCatalog === "function") {
          const vodOnly = state.allChannels.filter((c) => c.isVod);
          saveCachedVodCatalog(isLite ? vodOnly.slice(0, 180) : vodOnly.slice(0, 450));
        }
        updateBadges();
        const modalBusy = (dom.playerOverlay && !dom.playerOverlay.classList.contains("hidden")) ||
          (dom.detailModal && !dom.detailModal.classList.contains("hidden")) ||
          Boolean(state.openFilterDropdown);
        const scrollEl = dom.contentScroll || document.scrollingElement || document.documentElement;
        const currentScrollTop = scrollEl ? scrollEl.scrollTop : 0;
        const userHasScrolled = currentScrollTop > 80;
        if (shouldRenderNow && state.currentSection !== "tv" && !modalBusy && !userHasScrolled) {
          if (typeof filterAndRenderBento === "function") {
            filterAndRenderBento();
          } else {
            selectSection(state.currentSection, false);
          }
          if (scrollEl && currentScrollTop > 0) {
            scrollEl.scrollTop = currentScrollTop;
          }
        }
      }
    };

    const fetchHomeSafe = (root, section, pageNum) =>
      callLocalXuperService("home", { root, pageNum })
        .then((res) => ({ section, items: (res && Array.isArray(res.items)) ? res.items : [] }))
        .catch(() => ({ section, items: [] }));

    // FASE 1 (rápida): página 1 de las secciones principales para arrancar en ~1-2s
    state.remoteSectionPages = isLite
      ? { movies: 6, series: 5, kids: 3, anime: 3, docs: 2, novels: 2 }
      : { movies: 35, series: 20, kids: 12, anime: 12, docs: 8, novels: 8 };

    try {
      const phase1Results = await Promise.all([
        fetchHomeSafe("movies", "movies", 1),
        fetchHomeSafe("series", "series", 1),
        fetchHomeSafe("kids", "kids", 1),
        fetchHomeSafe("anime", "anime", 1),
        fetchHomeSafe("docs", "docs", 1),
        fetchHomeSafe("novels", "novels", 1)
      ]);
      mergeBatchResults(phase1Results, true);
    } catch (e) {
      /* Silencioso si el servicio local no está levantado */
    } finally {
      state.initialHydrationDone = true;
      if (state.currentSection !== "tv" && state.filteredChannels.length === 0 && typeof renderCurrentBentoPage === "function") {
        renderCurrentBentoPage();
      }
    }

    // FASE 2 (segundo plano progresivo): carga el catálogo completo por lotes sin trabar la UI
    const delayMs = isLite ? 2400 : 800;
    setTimeout(async () => {
      // Deportes, AnimeFLV y Cine Clásico (Internet Archive) en paralelo al inicio de Fase 2
      try {
        const archiveBase = (window.location.protocol === "file:" || (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()))
          ? "https://servidor.tail17d29a.ts.net:8444"
          : "";
        const archivePromise = fetch(`${archiveBase}/api/archive/classics`)
          .then((r) => r.ok ? r.json() : null)
          .then((data) => {
            const list = (data && data.ok && Array.isArray(data.items)) ? data.items : [];
            if (list.length > 0) {
              const existingIds = new Set(state.allChannels.map((c) => c.id));
              const classics = list
                .filter((it) => it && it.id && !existingIds.has(it.id))
                .map((it, idx) => ({
                  id: it.id,
                  number: `C${idx + 1}`,
                  name: it.title,
                  alias: it.title,
                  displayBig: String(it.title || "").toUpperCase(),
                  group: "Cine Clásico",
                  genres: Array.isArray(it.genres) ? it.genres : ["Clásico"],
                  section: "movies",
                  kind: "PELÍCULA",
                  type: "movie",
                  year: it.year || "",
                  score: it.score || "7.8",
                  synopsis: it.synopsis || "",
                  featured: false,
                  isVod: true,
                  isSeries: false,
                  isPortalVod: false,
                  isArchiveClassic: true,
                  url: it.streamUrl,
                  poster: it.poster || "",
                  backdrop: it.backdrop || it.poster || ""
                }));
              if (classics.length > 0) {
                state.allChannels = [...state.allChannels, ...classics];
                updateBadges();
              }
            }
            return { section: "movies", items: [] };
          })
          .catch(() => ({ section: "movies", items: [] }));

        const extra = await Promise.all([
          archivePromise,
          callLocalXuperService("animeCatalog", { pages: isLite ? 4 : 10 })
            .then((res) => ({ section: "anime", isAnimeFlv: true, items: (res && Array.isArray(res.items)) ? res.items : [] }))
            .catch(() => ({ section: "anime", isAnimeFlv: true, items: [] })),
          callLocalXuperService("sportsAgenda", {}).then((res) => {
            if (res && Array.isArray(res.matches)) state.sportsMatches = res.matches;
            return { section: "sports", items: [] };
          }).catch(() => ({ section: "sports", items: [] }))
        ]);
        mergeBatchResults(extra, true);
        if (state.currentSection === "sports" && typeof filterAndRenderBento === "function") {
          const modalBusy = (dom.playerOverlay && !dom.playerOverlay.classList.contains("hidden")) ||
            (dom.detailModal && !dom.detailModal.classList.contains("hidden"));
          if (!modalBusy) filterAndRenderBento();
        }
      } catch (e) {}

      const targets = isLite
        ? [
            { root: "movies", section: "movies", max: 6 },
            { root: "series", section: "series", max: 5 },
            { root: "kids", section: "kids", max: 3 },
            { root: "anime", section: "anime", max: 3 },
            { root: "docs", section: "docs", max: 2 },
            { root: "novels", section: "novels", max: 2 }
          ]
        : [
            { root: "movies", section: "movies", max: 35 },
            { root: "series", section: "series", max: 20 },
            { root: "kids", section: "kids", max: 12 },
            { root: "anime", section: "anime", max: 12 },
            { root: "docs", section: "docs", max: 8 },
            { root: "novels", section: "novels", max: 8 }
          ];

      const nextPage = {};
      const exhausted = {};
      targets.forEach((t) => { nextPage[t.root] = 2; exhausted[t.root] = false; });

      const batchPerWave = isLite ? 3 : 6;
      const pauseMs = isLite ? 1400 : 450;

      while (true) {
        const jobs = [];
        // Priorizar la sección activa primero, luego películas y el resto en round-robin
        const ordered = [...targets].sort((a, b) => {
          if (a.section === state.currentSection) return -1;
          if (b.section === state.currentSection) return 1;
          if (a.root === "movies") return -1;
          if (b.root === "movies") return 1;
          return 0;
        });

        for (const t of ordered) {
          if (jobs.length >= batchPerWave) break;
          if (exhausted[t.root] || nextPage[t.root] > t.max) continue;
          const p1 = nextPage[t.root]++;
          jobs.push({ root: t.root, section: t.section, page: p1 });
          if (jobs.length < batchPerWave && nextPage[t.root] <= t.max && (t.root === "movies" || t.section === state.currentSection)) {
            const p2 = nextPage[t.root]++;
            jobs.push({ root: t.root, section: t.section, page: p2 });
          }
        }

        if (jobs.length === 0) break;

        try {
          const waveRes = await Promise.all(
            jobs.map((j) =>
              fetchHomeSafe(j.root, j.section, j.page).then((r) => {
                if (!r.items || r.items.length === 0) exhausted[j.root] = true;
                return r;
              })
            )
          );
          const needInitialFill = state.filteredChannels.length < 40;
          mergeBatchResults(waveRes, needInitialFill);
        } catch (e) {}

        await new Promise((r) => setTimeout(r, pauseMs));
      }
    }, delayMs);
  }

  let remotePageLoading = false;
  async function loadMoreRemoteCatalogForSection(sectionId) {
    const validRoots = { movies: "movies", series: "series", kids: "kids", anime: "anime", docs: "docs", novels: "novels", featured: "movies", explore: "movies" };
    const root = validRoots[sectionId];
    if (!root || remotePageLoading) return 0;
    if (!state.remoteSectionPages) state.remoteSectionPages = { movies: 35, series: 20, kids: 12, anime: 12, docs: 8, novels: 8 };
    const currentMax = state.remoteSectionPages[root] || 1;
    if (currentMax >= 80) return 0;

    remotePageLoading = true;
    const pagesToLoad = [currentMax + 1, currentMax + 2];
    try {
      const batches = await Promise.all(
        pagesToLoad.map((pageNum) =>
          callLocalXuperService("home", { root, pageNum })
            .then((res) => (res && Array.isArray(res.items)) ? res.items : [])
            .catch(() => [])
        )
      );
      state.remoteSectionPages[root] = currentMax + 2;
      const byPortalId = new Map();
      state.allChannels.forEach((c) => { if (c.portalId) byPortalId.set(c.portalId, c); });
      const added = [];
      batches.flat().forEach((raw, idx) => {
        if (!raw || !raw.id || byPortalId.has(raw.id)) return;
        const mapped = mapDynamicVodItem(raw, idx, ["movies", "series", "kids", "anime", "docs", "novels"].includes(root) ? root : undefined);
        byPortalId.set(raw.id, mapped);
        added.push(mapped);
      });
      if (added.length > 0) {
        state.allChannels = groupSeriesAndDeduplicateVod([...state.allChannels, ...added]);
        updateBadges();
        if (state.currentSection !== "tv") {
          filterAndRenderBento();
        }
      }
      return added.length;
    } catch (e) {
      return 0;
    } finally {
      remotePageLoading = false;
    }
  }
  window.loadMoreRemoteCatalogForSection = loadMoreRemoteCatalogForSection;

  function runIntroSplash() {
    const splash = document.getElementById("intro-splash");
    const video = document.getElementById("intro-video");
    if (!splash) return;

    try {
      if (sessionStorage.getItem("xuper_intro_done") === "1") {
        if (splash.parentNode) splash.parentNode.removeChild(splash);
        return;
      }
    } catch (e) {}

    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      try {
        sessionStorage.setItem("xuper_intro_done", "1");
      } catch (e) {}
      if (video) {
        try {
          video.pause();
        } catch (e) {}
      }
      splash.classList.add("is-leaving");
      setTimeout(() => {
        if (splash.parentNode) splash.parentNode.removeChild(splash);
      }, 700);
    };

    if (video) {
      video.volume = 0.9;
      video.muted = false;
      const p = video.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          video.muted = true;
          video.play().catch(() => {});
          const unlock = () => {
            if (!dismissed && video) {
              video.muted = false;
              video.volume = 0.9;
            }
          };
          window.addEventListener("pointerdown", unlock, { once: true });
          window.addEventListener("keydown", unlock, { once: true });
        });
      }
      video.addEventListener("ended", dismiss, { once: true });
    }

    setTimeout(dismiss, 6500);
  }

  function initApp() {
    loadStorageData();
    updateClock();
    setInterval(updateClock, 15000);

    selectSection("featured", false);
    setupVideoEvents();
    setupLiveTvPanelEvents();
    setupSearchAndFilterEvents();
    setupPaginationAndInfiniteScroll();
    setupKeyboardNavigation();
    setupMouseFallback();
    hydrateWorkingCatalogFromService();

    if (state.filteredChannels.length > 0) {
      setFocus("grid", 0);
    } else {
      setFocus("sidebar", 0);
    }
  }

  function loadStorageData() {
    try {
      const savedFavs = localStorage.getItem(STORAGE_KEYS.FAVORITES);
      state.favorites = savedFavs ? JSON.parse(savedFavs) : [];

      const savedHistory = localStorage.getItem(STORAGE_KEYS.HISTORY);
      state.historyIds = savedHistory ? JSON.parse(savedHistory) : [];

      const savedProg = localStorage.getItem("xuper_vidaa_progress_v1");
      state.playbackProgress = savedProg ? JSON.parse(savedProg) : {};

      const savedWatchedEps = localStorage.getItem("xuper_vidaa_watched_eps_v1");
      state.watchedEpisodes = savedWatchedEps ? JSON.parse(savedWatchedEps) : {};

      state.lastWatchedId = localStorage.getItem(STORAGE_KEYS.LAST_WATCHED) || null;
      state.corsMode = localStorage.getItem(STORAGE_KEYS.CORS_MODE) || "off";
      state.viewMode = localStorage.getItem(STORAGE_KEYS.VIEW_MODE) || "bento";

      const savedChannels = localStorage.getItem(STORAGE_KEYS.CUSTOM_CHANNELS);
      if (savedChannels) {
        const parsed = JSON.parse(savedChannels);
        state.allChannels = Array.isArray(parsed) && parsed.length > 0 ? groupSeriesAndDeduplicateVod(parsed) : buildInitialRichCatalog();
      } else {
        state.allChannels = buildInitialRichCatalog();
      }
    } catch (err) {
      state.allChannels = buildInitialRichCatalog();
    }

    updateBadges();
    updateCorsModeUI();
    updateViewModeUI();
    updateLastWatchedBanner();
  }

  function updateBadges() {
    if (dom.favCount) dom.favCount.textContent = state.favorites.length;
    const liveCount = state.allChannels.filter((c) => !c.isVod).length;
    const vodCount = state.allChannels.filter((c) => c.isVod).length;
    if (dom.catalogStatusText) {
      dom.catalogStatusText.textContent = `${liveCount} Canales TV • ${vodCount} Películas & Series`;
    }
    updateSidebarCounts();
  }

  function updateSidebarCounts() {
    const counts = {
      featured: 0,
      tv: 0,
      movies: 0,
      series: 0,
      kids: 0,
      anime: 0,
      docs: 0,
      novels: 0,
      sports: 0,
      explore: state.allChannels.length,
      history: state.historyIds.length
    };

    state.allChannels.forEach((ch) => {
      if (ch.featured) counts.featured++;
      const sec = classifyChannelSection(ch);
      if (counts[sec] !== undefined) counts[sec]++;
    });

    //En TV en Vivo contar todos los canales en directo para acceso rápido
    counts.tv = state.allChannels.filter((c) => !c.isVod).length;

    document.querySelectorAll(".side-count[data-count-for]").forEach((badge) => {
      const key = badge.dataset.countFor;
      if (counts[key] !== undefined) {
        badge.textContent = String(counts[key]);
      }
    });
  }

  function updateViewModeUI() {
    if (dom.viewModeLabel) {
      dom.viewModeLabel.textContent = state.viewMode === "grid" ? "Cuadrícula" : "Bento";
    }
  }

  function toggleViewMode() {
    state.viewMode = state.viewMode === "bento" ? "grid" : "bento";
    try {
      localStorage.setItem(STORAGE_KEYS.VIEW_MODE, state.viewMode);
    } catch (e) {}
    updateViewModeUI();
    renderCurrentBentoPage();
  }

  function updateCorsModeUI() {
    const labels = { off: "Directo", auto: "Auto", always: "ON" };
    if (dom.corsModeLabel) {
      dom.corsModeLabel.textContent = labels[state.corsMode] || "Directo";
    }
  }

  function cycleCorsMode() {
    const order = ["off", "auto", "always"];
    state.corsMode = order[(order.indexOf(state.corsMode) + 1) % order.length];
    try {
      localStorage.setItem(STORAGE_KEYS.CORS_MODE, state.corsMode);
    } catch (e) {}
    updateCorsModeUI();
  }

  function saveFavorites() {
    try {
      localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(state.favorites));
    } catch (e) {}
    updateBadges();
  }

  function recordWatchedChannel(channelId) {
    state.lastWatchedId = channelId;
    state.historyIds = [channelId, ...state.historyIds.filter((id) => id !== channelId)].slice(0, 40);
    try {
      localStorage.setItem(STORAGE_KEYS.LAST_WATCHED, channelId);
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(state.historyIds));
    } catch (e) {}
    updateLastWatchedBanner();
    updateSidebarCounts();
    const watchedItem = state.allChannels.find((item) => item.id === channelId);
    if (watchedItem && window.xuperCloud) window.xuperCloud.recordEvent(watchedItem, "started");
  }

  function updateLastWatchedBanner() {
    if (!state.lastWatchedId) {
      dom.lastWatchedBar.classList.add("hidden");
      return;
    }
    const ch = state.allChannels.find((c) => c.id === state.lastWatchedId);
    if (ch) {
      dom.lastWatchedName.textContent = ch.name;
      dom.lastWatchedBar.classList.remove("hidden");
    } else {
      dom.lastWatchedBar.classList.add("hidden");
    }
  }

  function updateClock() {
    const now = new Date();
    let hours = now.getHours();
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
    dom.clock.textContent = `${hours}:${minutes} ${ampm}`;
  }


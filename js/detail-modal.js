"use strict";

  // =========================================================================
  // 6. FICHA DE DETALLE Y RESOLUCIÓN DE PELÍCULAS/SERIES EXTRAÍDAS DE XUPER
  // =========================================================================
  function handleCardActivation(globalIndex) {
    const item = state.filteredChannels[globalIndex];
    if (!item) return;

    // Si es un elemento extraído del portal Xuper (con sinopsis, reparto, póster o episodios), abrir su Ficha
    if (item.isPortalVod) {
      openDetailModal(item, globalIndex);
    } else {
      openPlayer(globalIndex);
    }
  }

  function getConfiguredApiBase() {
    try {
      const qApi = new URLSearchParams(window.location.search).get("api");
      if (qApi && /^https?:\/\//i.test(qApi)) {
        const clean = qApi.replace(/\/+$/, "");
        localStorage.setItem("xuper_api_base", clean);
        return clean;
      }
      if (window.XUPER_API_BASE && /^https?:\/\//i.test(window.XUPER_API_BASE)) {
        return String(window.XUPER_API_BASE).replace(/\/+$/, "");
      }
      const saved = localStorage.getItem("xuper_api_base");
      if (saved && /^https?:\/\//i.test(saved)) return saved.replace(/\/+$/, "");
    } catch (e) {}
    return "";
  }

  async function callLocalXuperService(method, payload, options = {}) {
    const customBase = getConfiguredApiBase();
    const endpoints = [];
    const isHttpsOrigin = window.location.protocol === "https:";
    const isFileOrNative = window.location.protocol === "file:" || Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
    if (customBase) endpoints.push(`${customBase}/api/service`);
    if (isFileOrNative) {
      endpoints.push("https://servidor.tail17d29a.ts.net:8444/api/service");
    } else {
      endpoints.push("/api/service");
    }
    if (!isHttpsOrigin && !isFileOrNative) {
      endpoints.push(
        "http://127.0.0.1:8080/api/service",
        "http://localhost:8080/api/service"
      );
    }
    endpoints.push("https://kova-play.onrender.com/api/service");

    const uniqueEndpoints = [...new Set(endpoints)];
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 14000;
    let lastError = null;

    for (const url of uniqueEndpoints) {
      let controller = null;
      let timer = null;
      try {
        if (typeof AbortController !== "undefined") {
          controller = new AbortController();
          timer = setTimeout(() => controller.abort(), timeoutMs);
        }
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ method, payload }),
          signal: controller ? controller.signal : undefined
        });
        const text = await res.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) {}
        if (!res.ok) {
          const msg = (data && (data.errorText || data.error || data.message)) || `HTTP ${res.status} (${url})`;
          lastError = new Error(msg);
          continue;
        }
        if (data && typeof data === "object") {
          if (typeof data.proxyPath === "string" && data.proxyPath.startsWith("/") && /^https?:\/\//i.test(url)) {
            const origin = url.replace(/\/api\/service.*$/i, "");
            data.proxyPath = `${origin}${data.proxyPath}`;
          }
          return data;
        }
        lastError = new Error(`Respuesta inválida del servidor (${url})`);
      } catch (err) {
        lastError = err && err.name === "AbortError"
          ? new Error(`Tiempo de espera agotado al contactar el servicio (${method})`)
          : err;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    throw lastError || new Error("No se pudo conectar con el servidor de streaming (/api/service).");
  }

  let detailPreviewSeq = 0;

  function stopDetailHeroPreview() {
    detailPreviewSeq++;
    const vid = document.getElementById("detail-preview-video");
    const ytFrame = document.getElementById("detail-preview-frame");
    const muteBtn = document.getElementById("btn-detail-preview-mute");
    if (muteBtn) {
      muteBtn.classList.add("hidden");
      muteBtn.onclick = null;
    }
    if (ytFrame) {
      try { ytFrame.src = "about:blank"; } catch (e) {}
      ytFrame.classList.add("hidden");
    }
    if (vid) {
      try {
        vid.ontimeupdate = null;
        vid.onended = null;
        vid.onplaying = null;
        vid.pause();
        vid.removeAttribute("src");
        vid.load();
      } catch (e) {}
      vid.classList.add("hidden");
    }
  }

  function setDetailPreviewMuteIcon(isMuted) {
    const muteBtn = document.getElementById("btn-detail-preview-mute");
    if (!muteBtn) return;
    muteBtn.innerHTML = isMuted
      ? '<svg class="ui-svg" viewBox="0 0 24 24"><path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>'
      : '<svg class="ui-svg" viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>';
  }

  async function startDetailHeroPreview(item, overrideSeason = null) {
    stopDetailHeroPreview();
    if (!item || !item.isVod) return;
    if (typeof window.getXuperAppSettings === "function" && window.getXuperAppSettings().autoplayPreview === false) return;
    const seq = detailPreviewSeq;
    const vid = document.getElementById("detail-preview-video");
    const ytFrame = document.getElementById("detail-preview-frame");
    const muteBtn = document.getElementById("btn-detail-preview-mute");
    if (!vid && !ytFrame) return;

    await new Promise((r) => setTimeout(r, 550));
    if (seq !== detailPreviewSeq || dom.detailModal.classList.contains("hidden")) return;

    const startYoutubeTrailerFallback = async () => {
      if (!ytFrame) return false;
      try {
        const tRes = await callLocalXuperService("trailer", {
          title: item.name || item.title || "",
          year: item.year || "",
          trailer: item.trailer || ""
        }, { timeoutMs: 6500 }).catch(() => null);
        if (seq !== detailPreviewSeq || dom.detailModal.classList.contains("hidden")) return false;
        if (!tRes || !tRes.returnValue || !tRes.embedUrl) return false;

        let ytMuted = true;
        ytFrame.src = tRes.embedUrl;
        ytFrame.classList.remove("hidden");
        if (muteBtn) {
          setDetailPreviewMuteIcon(true);
          muteBtn.classList.remove("hidden");
          muteBtn.onclick = (e) => {
            e.stopPropagation();
            ytMuted = !ytMuted;
            setDetailPreviewMuteIcon(ytMuted);
            try {
              ytFrame.contentWindow.postMessage(
                JSON.stringify({ event: "command", func: ytMuted ? "mute" : "unMute", args: "" }),
                "*"
              );
            } catch (err) {}
          };
        }
        return true;
      } catch (e) {
        return false;
      }
    };

    // Para títulos Embed (mz_) o AnimeFLV, cargar directamente el tráiler oficial de YouTube como preview estilo Netflix
    const isMzOnly = /^mz_/i.test(String(item.portalId || "")) && !item.magisPortalId;
    if (item.isAnimeFlv || isMzOnly) {
      await startYoutubeTrailerFallback();
      return;
    }

    try {
      let targetId = item.magisPortalId || item.portalId;
      let seriesId;
      if (item.isSeries) {
        if (overrideSeason && Array.isArray(overrideSeason.episodes) && overrideSeason.episodes.length > 0) {
          const ep1 = overrideSeason.episodes[0];
          targetId = ep1.id || ep1.contentId;
          seriesId = overrideSeason.id || item.portalId;
        } else {
          const det = await callLocalXuperService("detail", { contentId: targetId, title: item.name }).catch(() => null);
          if (seq !== detailPreviewSeq) return;
          const ep1 = det && Array.isArray(det.episodes) && det.episodes[0];
          if (ep1) {
            targetId = ep1.id || ep1.contentId;
            seriesId = (det.seasons && det.seasons[0] && det.seasons[0].id) || targetId;
          }
        }
      }
      if (!targetId || /^mz_/i.test(String(targetId))) {
        await startYoutubeTrailerFallback();
        return;
      }

      const res = await callLocalXuperService("resolveSmooth", {
        contentId: targetId,
        seriesContentId: seriesId
      }).catch(() => null);
      if (seq !== detailPreviewSeq || dom.detailModal.classList.contains("hidden")) return;
      if (!res || !res.returnValue || (!res.proxyPath && !res.url)) {
        await startYoutubeTrailerFallback();
        return;
      }

      let previewUrl = res.proxyPath || res.url;
      if (previewUrl.includes("/s/")) {
        const jumpSec = item.isSeries ? 240 : 300;
        previewUrl += (previewUrl.includes("?") ? "&" : "?") + "start=" + jumpSec;
      }

      // Intentar el preview con sonido; si el navegador bloquea autoplay,
      // se silencia como respaldo y el botón permite activarlo manualmente.
      vid.muted = false;
      vid.volume = 0.85;
      vid.src = previewUrl;
      vid.onplaying = () => {
        if (seq !== detailPreviewSeq) return;
        vid.classList.remove("hidden");
        if (muteBtn) {
          setDetailPreviewMuteIcon(vid.muted);
          muteBtn.classList.remove("hidden");
          muteBtn.onclick = (e) => {
            e.stopPropagation();
            vid.muted = !vid.muted;
            setDetailPreviewMuteIcon(vid.muted);
          };
        }
      };
      vid.ontimeupdate = () => {
        if (seq !== detailPreviewSeq) return;
        if (vid.currentTime >= 40) {
          stopDetailHeroPreview();
        }
      };
      vid.onended = () => {
        if (seq === detailPreviewSeq) stopDetailHeroPreview();
      };
      vid.ontimeupdate = () => {
        if (seq !== detailPreviewSeq) return;
        if (vid.currentTime >= 40) {
          stopDetailHeroPreview();
        }
      };
      vid.onended = () => {
        if (seq === detailPreviewSeq) stopDetailHeroPreview();
      };
      vid.load();
      const p = vid.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          vid.muted = true;
          vid.volume = 0;
          setDetailPreviewMuteIcon(true);
          vid.play().catch(() => {});
        });
      }
    } catch (e) {}
  }

  async function openDetailModal(item, globalIndex) {
    state.detailItem = item;
    state.detailGlobalIndex = globalIndex;
    state.detailSeasons = [];

    dom.detailPoster.src = item.backdrop || item.poster || "";
    dom.detailKindBadge.textContent = (item.kind || "PELÍCULA").toUpperCase();
    dom.detailScoreBadge.textContent = `${item.score || "8.0"}`;
    const srcInfo = typeof getPlaybackSourceBadgeInfo === "function" ? getPlaybackSourceBadgeInfo(item) : null;
    const baseDur = item.duration || (item.isSeries ? "SERIE HD" : "FULL HD");
    dom.detailDurationBadge.textContent = srcInfo && srcInfo.source ? `${baseDur} • ${srcInfo.source}` : baseDur;
    dom.detailTitle.textContent = item.name;
    dom.detailGenres.innerHTML = `<strong>Géneros:</strong> ${escapeHtml(Array.isArray(item.genres) ? item.genres.join(", ") : item.group || "Estreno")}`;
    const renderMetaLine = (el, label, rawVal) => {
      if (!el) return;
      const val = Array.isArray(rawVal) ? rawVal.filter(Boolean).join(", ") : String(rawVal || "").trim();
      if (val && !/^no especificado$/i.test(val)) {
        el.innerHTML = `<strong>${label}:</strong> ${escapeHtml(val)}`;
        el.classList.remove("hidden");
      } else {
        el.innerHTML = "";
        el.classList.add("hidden");
      }
    };
    renderMetaLine(dom.detailCast, "Elenco", item.actors || item.cast);
    renderMetaLine(dom.detailDirector, "Director", item.director);

    if ((!item.actors && !item.cast && !item.director) && item.portalId && !item.isAnimeFlv) {
      callLocalXuperService("detail", { contentId: item.magisPortalId || item.portalId, title: item.name }, { timeoutMs: 6500 })
        .then((det) => {
          if (!det || !det.returnValue || state.detailItem !== item) return;
          const castVal = det.actors || det.cast || (det.detail && (det.detail.actors || det.detail.cast)) || "";
          const dirVal = det.director || (det.detail && det.detail.director) || "";
          if (castVal) {
            item.actors = Array.isArray(castVal) ? castVal.join(", ") : String(castVal);
            renderMetaLine(dom.detailCast, "Elenco", item.actors);
          }
          if (dirVal) {
            item.director = Array.isArray(dirVal) ? dirVal.join(", ") : String(dirVal);
            renderMetaLine(dom.detailDirector, "Director", item.director);
          }
          const synVal = det.synopsis || det.description || det.introduction || "";
          if (synVal && (!item.synopsis || item.synopsis.length < 30)) {
            item.synopsis = synVal;
            if (dom.detailSynopsis) dom.detailSynopsis.textContent = synVal;
          }
        })
        .catch(() => {});
    }
    dom.detailSynopsis.textContent = item.synopsis || "Sin descripción disponible.";

    const isFav = state.favorites.includes(item.id);
    dom.btnDetailFav.textContent = isFav ? "✓" : "+";
    dom.btnDetailFav.classList.toggle("is-fav", isFav);
    const savedProg = state.playbackProgress && state.playbackProgress[item.id];
    if (savedProg && savedProg.timeSec > 10 && (!savedProg.durationSec || savedProg.timeSec < savedProg.durationSec - 20)) {
      const titleSeasonMatch = String(item.name || "").match(/(?:\b[TS]|Temporada\s*|Season\s*)(\d{1,2})(?:\b|_)/i);
      const inferredSNum = titleSeasonMatch ? Number(titleSeasonMatch[1]) : 0;
      let resumeEpLabel = savedProg.episodeLabel || "";
      if (inferredSNum > 1 && /^T1(\s*[•·])/i.test(resumeEpLabel)) {
        resumeEpLabel = resumeEpLabel.replace(/^T1(\s*[•·])/i, `T${inferredSNum}$1`);
        savedProg.episodeLabel = resumeEpLabel;
      }
      item._resumeSaved = savedProg;
      dom.btnDetailPlay.textContent = resumeEpLabel
        ? `▶ Reanudar ${resumeEpLabel} (${formatMediaTime(savedProg.timeSec)})`
        : `▶ Reanudar (${formatMediaTime(savedProg.timeSec)})`;
    } else {
      item._resumeSaved = null;
      dom.btnDetailPlay.textContent = item.isSeries ? "▶ Reproducir Ep. 1" : "▶ Reproducir";
    }

    renderDetailSourceButtons(item);
    renderDetailRelatedTitles(item);
    startDetailHeroPreview(item);
    enrichAnimeMetadataFromPublicApis(item);
    enrichMissingSynopsisWithKovaAi(item);

    dom.detailEpisodesSection.classList.add("hidden");
    dom.detailSeasonsBar.innerHTML = "";
    dom.detailEpisodesGrid.innerHTML = "";

    dom.detailModal.classList.remove("hidden");
    dom.detailModal.setAttribute("aria-hidden", "false");
    setFocus("detail", 0);
    loadDetailWatchProviders(item);

    // Si es una serie o anime, consultar sus temporadas y episodios al servicio local
    if (item.isAnimeFlv && item.slug) {
      dom.detailEpisodesSection.classList.remove("hidden");
      dom.detailEpisodesGrid.innerHTML = `<span style="color:#ec4899;font-weight:700;">Cargando episodios de AnimeFLV...</span>`;
      try {
        const res = await callLocalXuperService("animeDetail", { slug: item.slug });
        if (res && res.returnValue && Array.isArray(res.episodes) && res.episodes.length > 0) {
          if (res.synopsis) dom.detailSynopsis.textContent = res.synopsis;
          if (Array.isArray(res.genres) && res.genres.length > 0) {
            dom.detailGenres.textContent = res.genres.join(" • ");
          }
          state.detailSeasons = [{
            id: item.slug,
            seasonNumber: 1,
            episodes: res.episodes.map((ep) => ({
              id: ep.episodeUrl,
              number: ep.episodeNum,
              title: ep.title,
              episodeUrl: ep.episodeUrl
            }))
          }];
          renderDetailSeasons(0);
        } else {
          dom.detailEpisodesGrid.innerHTML = `<span style="color:#9ca3af;">Haz clic en "Reproducir" arriba para iniciar el anime.</span>`;
        }
      } catch (e) {
        dom.detailEpisodesGrid.innerHTML = `<span style="color:#9ca3af;">Inicia el servidor local para listar los episodios.</span>`;
      }
    } else if ((item.isSeries || item.type === "series" || item.type === "teleplay") && (item.portalId || item.mzPortalId)) {
      dom.detailEpisodesSection.classList.remove("hidden");
      dom.detailEpisodesGrid.innerHTML = `<span style="color:#ff8533;font-weight:700;">⏳ Cargando temporadas y episodios...</span>`;
      try {
        let detailContentId = item.portalId || item.mzPortalId;
        let res = await callLocalXuperService("detail", { contentId: detailContentId, season: 1, title: item.name }).catch(() => null);
        // Si la fuente principal no devolvió episodios (ej. Xuper/Magis caído), intentar con el ID de Embed o buscar por título
        if (!res || !res.returnValue || !Array.isArray(res.episodes) || res.episodes.length === 0) {
          let fallbackId = item.mzPortalId && item.mzPortalId !== detailContentId ? item.mzPortalId : null;
          if (!fallbackId && typeof findSourcePortalIdByTitle === "function") {
            fallbackId = await findSourcePortalIdByTitle(item, "embed");
          }
          if (fallbackId) {
            const fbRes = await callLocalXuperService("detail", { contentId: fallbackId, season: 1, title: item.name }).catch(() => null);
            if (fbRes && fbRes.returnValue && Array.isArray(fbRes.episodes) && fbRes.episodes.length > 0) {
              res = fbRes;
              detailContentId = fallbackId;
            }
          }
        }
        if (state.detailItem !== item) return;
        if (res && res.returnValue && Array.isArray(res.episodes) && res.episodes.length > 0) {
          const apiSeasons = Array.isArray(res.seasons) && res.seasons.length > 0
            ? res.seasons
            : [{ id: detailContentId, number: 1 }];
          const mergedMap = new Map();
          const seenSeasonNums = new Set();
          apiSeasons.forEach((s, idx) => {
            const isNumeric = typeof s === "number" || typeof s === "string";
            const sid = isNumeric ? String(detailContentId) : String(s.id || detailContentId);
            const sNum = isNumeric ? (Number(s) || idx + 1) : Number(s.number || s.seasonNumber || idx + 1);
            const mapKey = `${sid}::S${sNum}`;
            const isFirstSeasonLoaded = isNumeric
              ? (sNum === Number(res.seasonNumber || 1))
              : (String(sid) === String(detailContentId));
            if (!mergedMap.has(mapKey) && !seenSeasonNums.has(sNum)) {
              seenSeasonNums.add(sNum);
              mergedMap.set(mapKey, {
                id: sid,
                seasonNumber: sNum,
                title: (!isNumeric && s.title) ? s.title : `Temporada ${sNum}`,
                episodes: isFirstSeasonLoaded ? res.episodes : ((!isNumeric && Array.isArray(s.episodes)) ? s.episodes : [])
              });
            } else if (mergedMap.has(mapKey) && isFirstSeasonLoaded) {
              mergedMap.get(mapKey).episodes = res.episodes;
            }
          });
          if (Array.isArray(item.groupedSeasons)) {
            item.groupedSeasons.forEach((gs) => {
              const sNum = Number(gs.seasonNumber || 1);
              if (!seenSeasonNums.has(sNum)) {
                seenSeasonNums.add(sNum);
                mergedMap.set(`${gs.id}::S${sNum}`, {
                  id: gs.id,
                  seasonNumber: sNum,
                  title: gs.title || `Temporada ${sNum}`,
                  episodes: String(gs.id) === String(detailContentId) ? res.episodes : []
                });
              }
            });
          }
          state.detailSeasons = Array.from(mergedMap.values()).sort((a, b) => (a.seasonNumber || 0) - (b.seasonNumber || 0));
          if (state.detailSeasons.length === 1 && Number(state.detailSeasons[0].seasonNumber || 1) === 1) {
            const titleSeasonMatch = String(item.name || "").match(/(?:\b[TS]|Temporada\s*|Season\s*)(\d{1,2})(?:\b|_)/i);
            if (titleSeasonMatch && Number(titleSeasonMatch[1]) > 1) {
              const realSNum = Number(titleSeasonMatch[1]);
              state.detailSeasons[0].seasonNumber = realSNum;
              state.detailSeasons[0].title = `Temporada ${realSNum}`;
            }
          }
          renderDetailSeasons(0);

          // Auto-descubrir temporadas adicionales en el servidor (ej. T4..T8 separadas en el portal)
          if (item.name && (item.isSeries || state.detailSeasons.length >= 1)) {
            const seasonRe = /(?:\s*[-–:|]?\s*|\s+)(?:Season|Temporada|Temp\.?|T|S)\s*0*(\d{1,2})\s*$/i;
            const baseTitle = String(item.name).replace(seasonRe, "").replace(/\s*\((?:19|20)\d{2}\)\s*$/g, "").trim();
            const normBase = baseTitle.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
            if (normBase.length >= 3) {
              callLocalXuperService("search", { value: baseTitle, pageNum: 1 }, { timeoutMs: 7000 })
                .then((sRes) => {
                  if (state.detailItem !== item || !sRes || !sRes.returnValue || !Array.isArray(sRes.items)) return;
                  const existingNums = new Set(state.detailSeasons.map((x) => Number(x.seasonNumber)));
                  let addedAny = false;
                  sRes.items.forEach((cand) => {
                    if (!cand || !cand.id || String(cand.id) === String(detailContentId)) return;
                    const cName = String(cand.title || cand.name || "").trim();
                    const m = cName.match(seasonRe);
                    if (!m) return;
                    const cBase = cName.slice(0, m.index).replace(/[-–:|,\s]+$/, "").trim()
                      .replace(/\s*-\s*espa[nñ]ol\s*latino\s*$/i, "").trim()
                      .toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
                    const sNum = parseInt(m[1], 10);
                    if (cBase === normBase && sNum > 0 && !existingNums.has(sNum)) {
                      existingNums.add(sNum);
                      state.detailSeasons.push({
                        id: String(cand.id),
                        seasonNumber: sNum,
                        title: `Temporada ${sNum}`,
                        episodes: []
                      });
                      addedAny = true;
                    }
                  });
                  if (addedAny) {
                    const currentActiveId = state.detailSeasons[state.detailSelectedSeasonIdx] && state.detailSeasons[state.detailSelectedSeasonIdx].id;
                    state.detailSeasons.sort((a, b) => (a.seasonNumber || 0) - (b.seasonNumber || 0));
                    const newIdx = Math.max(0, state.detailSeasons.findIndex((s) => s.id === currentActiveId));
                    renderDetailSeasons(newIdx);
                  }
                })
                .catch(() => {});
            }
          }
        } else {
          dom.detailEpisodesGrid.innerHTML = `<span style="color:#9ca3af;">Haz clic en "Reproducir" arriba para iniciar la serie.</span>`;
        }
      } catch (e) {
        dom.detailEpisodesGrid.innerHTML = `<span style="color:#9ca3af;">Inicia el servidor local para listar todos los episodios.</span>`;
      }
    }
  }

  async function loadDetailWatchProviders(item) {
    const section = document.getElementById("detail-watch-section");
    const providerList = document.getElementById("detail-watch-providers");
    const link = document.getElementById("detail-watch-link");
    if (!section || !providerList || !link) return;

    section.classList.remove("hidden");
    providerList.textContent = "Consultando disponibilidad…";
    link.hidden = true;
    link.removeAttribute("href");

    try {
      const result = await callLocalXuperService("watchProviders", {
        title: item.name || item.title,
        year: item.year || "",
        tmdbId: item.tmdbId || "",
        mediaType: item.isSeries ? "tv" : "movie",
        region: "CO"
      }, { timeoutMs: 6500 });
      if (state.detailItem !== item || !providerList.isConnected) return;

      const providers = result && result.returnValue && Array.isArray(result.providers)
        ? result.providers : [];
      providerList.replaceChildren();
      if (!providers.length) {
        providerList.textContent = "No encontramos opciones oficiales para este título en Colombia.";
        return;
      }

      providers.forEach((provider) => {
        const chip = document.createElement("span");
        chip.className = "detail-watch-provider";
        if (provider.logo) {
          const image = document.createElement("img");
          image.src = provider.logo;
          image.alt = "";
          image.loading = "lazy";
          image.onerror = function () { this.remove(); };
          chip.appendChild(image);
        }
        const name = document.createElement("span");
        name.textContent = provider.name || "Servicio de streaming";
        chip.appendChild(name);
        if (provider.offer) {
          const offer = document.createElement("small");
          offer.textContent = provider.offer;
          chip.appendChild(offer);
        }
        providerList.appendChild(chip);
      });

      const pageUrl = String(result.pageUrl || "");
      try {
        const parsed = new URL(pageUrl);
        if (parsed.protocol === "https:" && parsed.hostname === "www.themoviedb.org") {
          link.href = parsed.href;
          link.hidden = false;
        }
      } catch (e) {}
    } catch (e) {
      if (state.detailItem !== item || !providerList.isConnected) return;
      providerList.textContent = "No se pudo consultar la disponibilidad ahora. Inténtalo más tarde.";
    }
  }

  function renderDetailRelatedTitles(item) {
    const sec = document.getElementById("detail-related-section");
    const grid = document.getElementById("detail-related-grid");
    if (!sec || !grid) return;
    grid.innerHTML = "";

    const itemGenres = new Set(Array.isArray(item.genres) ? item.genres : []);
    const candidates = state.allChannels
      .filter((c) => c && c.id !== item.id && c.isVod && (c.poster || c.backdrop))
      .map((c) => {
        const gs = Array.isArray(c.genres) ? c.genres : [];
        let overlap = gs.filter((g) => itemGenres.has(g)).length;
        if (c.section === item.section) overlap += 1;
        return { ch: c, score: overlap };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    if (candidates.length === 0) {
      sec.classList.add("hidden");
      return;
    }

    candidates.forEach(({ ch }) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "detail-related-card focusable";
      card.dataset.zone = "detail";
      const thumb = ch.backdrop || ch.poster || "ui/images/apk/bg_vod_default_stage.webp";
      const fallbackThumb = ch.poster || "ui/images/apk/bg_vod_default_stage.webp";
      card.innerHTML = `
        <div class="detail-related-thumb">
          <img src="${escapeHtml(thumb)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" onerror="this.onerror=null;this.src='${escapeHtml(fallbackThumb)}';" />
          <span class="detail-related-badge">${escapeHtml(ch.year || (ch.isSeries ? "SERIE" : "HD"))}</span>
        </div>
        <div class="detail-related-meta">
          <strong>${escapeHtml(ch.name)}</strong>
          <p>${escapeHtml((ch.synopsis || ch.group || "").slice(0, 88))}</p>
        </div>
      `;
      card.addEventListener("click", () => {
        const gIdx = state.filteredChannels.indexOf(ch);
        openDetailModal(ch, gIdx >= 0 ? gIdx : state.detailGlobalIndex);
      });
      grid.appendChild(card);
    });
    sec.classList.remove("hidden");
  }

  const ANIME_META_MEM_CACHE = new Map();
  const ANIME_GENRE_ES = {
    Action: "Acción",
    Adventure: "Aventura",
    Comedy: "Comedia",
    Drama: "Drama",
    Ecchi: "Ecchi",
    Fantasy: "Fantasía",
    Horror: "Terror",
    "Mahou Shoujo": "Chicas Mágicas",
    Mecha: "Mecha",
    Music: "Música",
    Mystery: "Misterio",
    Psychological: "Psicológico",
    Romance: "Romance",
    "Sci-Fi": "Ciencia Ficción",
    "Slice of Life": "Recuentos de la vida",
    Sports: "Deportes",
    Supernatural: "Sobrenatural",
    Thriller: "Suspenso",
    Award: "Premiado",
    "Award Winning": "Premiado",
    Gourmet: "Gastronomía",
    Suspense: "Suspenso",
    Shounen: "Shonen",
    Seinen: "Seinen",
    Shoujo: "Shojo"
  };

  function translateAnimeGenreEs(g) {
    const clean = String(g || "").trim();
    if (!clean) return "";
    if (ANIME_GENRE_ES[clean]) return ANIME_GENRE_ES[clean];
    if (typeof translateGenre === "function") return translateGenre(clean);
    return clean;
  }

  function cleanAnimeQueryTitle(rawName) {
    return String(rawName || "")
      .replace(/(?:\s*[-–:|]?\s*|\s+)(?:Season|Temporada|Temp\.?|T|S)\s*0*\d{1,2}\s*$/i, "")
      .replace(/\s*-\s*espa[nñ]ol\s*latino\s*$/i, "")
      .replace(/\s*\((?:19|20)\d{2}\)\s*$/g, "")
      .replace(/\s*\((?:latino|sub|castellano|hd|4k)\)\s*/gi, "")
      .trim();
  }

  async function fetchAnimeMetaAniList(cleanTitle) {
    const query = `query ($search: String) {
      Media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
        title { romaji english native }
        description(asHtml: false)
        genres
        averageScore
        seasonYear
        episodes
        status
        bannerImage
        coverImage { extraLarge large }
        studios(isMain: true) { nodes { name } }
      }
    }`;
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query, variables: { search: cleanTitle } })
    });
    if (!res.ok) return null;
    const json = await res.json();
    const m = json && json.data && json.data.Media;
    if (!m) return null;
    const cleanDesc = String(m.description || "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, "")
      .replace(/\(Source:[^)]+\)/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    const studioNames = (m.studios && Array.isArray(m.studios.nodes))
      ? m.studios.nodes.map((n) => n && n.name).filter(Boolean)
      : [];
    return {
      source: "AniList",
      banner: m.bannerImage || "",
      poster: (m.coverImage && (m.coverImage.extraLarge || m.coverImage.large)) || "",
      genres: Array.isArray(m.genres) ? m.genres.map(translateAnimeGenreEs).filter(Boolean) : [],
      score: m.averageScore ? (m.averageScore / 10).toFixed(1) : "",
      year: m.seasonYear ? String(m.seasonYear) : "",
      episodes: Number(m.episodes) || 0,
      studio: studioNames.join(", "),
      synopsis: cleanDesc
    };
  }

  async function fetchAnimeMetaJikan(cleanTitle) {
    const res = await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(cleanTitle)}&limit=1&sfw=true`);
    if (!res.ok) return null;
    const json = await res.json();
    const m = json && Array.isArray(json.data) && json.data[0];
    if (!m) return null;
    const jpg = (m.images && (m.images.webp || m.images.jpg)) || {};
    const genres = [
      ...(Array.isArray(m.genres) ? m.genres : []),
      ...(Array.isArray(m.themes) ? m.themes : [])
    ].map((g) => translateAnimeGenreEs(g && g.name)).filter(Boolean);
    const studios = Array.isArray(m.studios) ? m.studios.map((s) => s && s.name).filter(Boolean) : [];
    return {
      source: "MyAnimeList",
      banner: (m.trailer && m.trailer.images && (m.trailer.images.maximum_image_url || m.trailer.images.large_image_url)) || "",
      poster: jpg.large_image_url || jpg.image_url || "",
      genres: [...new Set(genres)],
      score: m.score ? Number(m.score).toFixed(1) : "",
      year: m.year ? String(m.year) : "",
      episodes: Number(m.episodes) || 0,
      studio: studios.join(", "),
      synopsis: String(m.synopsis || "").replace(/\[Written by MAL Rewrite\]/gi, "").trim()
    };
  }

  async function translateTextEnToEs(enText) {
    const clean = String(enText || "").trim();
    if (!clean) return "";
    // Truncate cleanly at sentence boundary under 480 chars for fast free translation
    let snippet = clean;
    if (snippet.length > 480) {
      const cut = snippet.slice(0, 480);
      const lastDot = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
      snippet = (lastDot > 180 ? cut.slice(0, lastDot + 1) : cut.trim() + "...");
    }
    try {
      const res = await fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(snippet)}&langpair=en|es`);
      if (!res.ok) return "";
      const data = await res.json();
      const translated = data && data.responseData && String(data.responseData.translatedText || "").trim();
      if (translated && !/MYMEMORY WARNING|INVALID/i.test(translated)) {
        return translated;
      }
    } catch (_) {}
    return "";
  }

  async function enrichAnimeMetadataFromPublicApis(item) {
    if (!item || !item.name) return;
    const isAnime = Boolean(
      item.section === "anime" ||
      item.isAnimeFlv ||
      (Array.isArray(item.genres) && item.genres.some((g) => /anime/i.test(String(g))))
    );
    if (!isAnime) return;

    const cleanTitle = cleanAnimeQueryTitle(item.name);
    if (cleanTitle.length < 2) return;
    const cacheKey = cleanTitle.toLowerCase();

    const applyMeta = (meta) => {
      if (!meta || state.detailItem !== item) return;
      const hdImage = meta.banner || meta.poster;
      if (hdImage) {
        if (meta.banner) item.backdrop = meta.banner;
        if (meta.poster) item.poster = meta.poster;
        if (dom.detailPoster && (!item.backdrop || /lamovie\.org/i.test(String(dom.detailPoster.src || "")) || meta.banner)) {
          dom.detailPoster.src = hdImage;
        }
      }
      if (Array.isArray(meta.genres) && meta.genres.length > 0) {
        const mergedGenres = [...new Set(["Anime", ...meta.genres])];
        item.genres = mergedGenres;
        if (dom.detailGenres) {
          dom.detailGenres.innerHTML = `<strong>Géneros:</strong> ${escapeHtml(mergedGenres.join(", "))}`;
        }
      }
      if (meta.score && (!item.score || item.score === "8.0" || item.score === "8.2" || item.score === "—")) {
        item.score = meta.score;
        if (dom.detailScoreBadge) dom.detailScoreBadge.textContent = meta.score;
      }
      if (meta.studio && dom.detailDirector && (!item.director || /^no especificado$/i.test(item.director))) {
        item.director = meta.studio;
        dom.detailDirector.innerHTML = `<strong>Estudio:</strong> ${escapeHtml(meta.studio)}`;
        dom.detailDirector.classList.remove("hidden");
      }
      if (dom.detailDurationBadge && (meta.episodes > 0 || meta.year)) {
        const parts = [];
        if (meta.episodes > 0) parts.push(`${meta.episodes} eps`);
        if (meta.year) parts.push(meta.year);
        parts.push(meta.source);
        dom.detailDurationBadge.textContent = parts.join(" • ");
      }
      const isGenericSyn = !item.synopsis ||
        item.synopsis.length < 35 ||
        /disponible en reproducci[oó]n hd|contenido oficial del cat[aá]logo|sin descripci[oó]n/i.test(item.synopsis);
      if (isGenericSyn && meta.synopsisEs && dom.detailSynopsis) {
        item.synopsis = meta.synopsisEs;
        dom.detailSynopsis.textContent = meta.synopsisEs;
      }
    };

    if (ANIME_META_MEM_CACHE.has(cacheKey)) {
      applyMeta(ANIME_META_MEM_CACHE.get(cacheKey));
      return;
    }
    try {
      const stored = sessionStorage.getItem(`kova_anime_meta_v2::${cacheKey}`);
      if (stored) {
        const parsed = JSON.parse(stored);
        ANIME_META_MEM_CACHE.set(cacheKey, parsed);
        applyMeta(parsed);
        return;
      }
    } catch (_) {}

    try {
      let meta = await fetchAnimeMetaAniList(cleanTitle).catch(() => null);
      if (!meta || (!meta.poster && !meta.banner)) {
        meta = await fetchAnimeMetaJikan(cleanTitle).catch(() => null);
      }
      if (meta) {
        if (meta.synopsis) {
          const esSyn = await translateTextEnToEs(meta.synopsis);
          meta.synopsisEs = esSyn || "";
        }
        ANIME_META_MEM_CACHE.set(cacheKey, meta);
        try { sessionStorage.setItem(`kova_anime_meta_v2::${cacheKey}`, JSON.stringify(meta)); } catch (_) {}
        applyMeta(meta);
      }
    } catch (_) {}
  }

  async function enrichMissingSynopsisWithKovaAi(item) {
    if (!item || !item.name || !item.isVod) return;
    const rawSyn = String(item.synopsis || "").trim();
    const isMissing = !rawSyn ||
      rawSyn.length < 35 ||
      /a[uú]n no hemos a[nñ]adido un resumen|disponible en reproducci[oó]n hd|contenido oficial del cat[aá]logo|sin descripci[oó]n/i.test(rawSyn);
    if (!isMissing) return;

    const apiBase = (window.location.protocol === "file:" || (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()))
      ? "https://servidor.tail17d29a.ts.net:8444"
      : "";
    try {
      const res = await fetch(`${apiBase}/api/ai/synopsis`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: item.name,
          year: item.year || "",
          kind: item.isSeries ? "serie" : "película",
          genres: Array.isArray(item.genres) ? item.genres : []
        })
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok && data.synopsis && state.detailItem === item) {
        item.synopsis = data.synopsis;
        if (dom.detailSynopsis) dom.detailSynopsis.textContent = data.synopsis;
      }
    } catch (_) {}
  }

  async function renderDetailSeasons(seasonIdx) {
    state.detailSelectedSeasonIdx = seasonIdx;
    dom.detailSeasonsBar.innerHTML = "";
    dom.detailEpisodesGrid.innerHTML = "";

    state.detailSeasons.forEach((season, idx) => {
      const sBtn = document.createElement("button");
      sBtn.type = "button";
      sBtn.className = `filter-pill focusable ${idx === seasonIdx ? "active-filter" : ""}`;
      sBtn.dataset.zone = "detail";
      sBtn.textContent = season.title || `Temporada ${season.seasonNumber || idx + 1}`;
      sBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        renderDetailSeasons(idx, true);
      });
      dom.detailSeasonsBar.appendChild(sBtn);
    });

    const activeSeason = state.detailSeasons[seasonIdx];
    if (!activeSeason) return;

    // Si el usuario cambió a otra temporada cuyos episodios aún no se han descargado, consultarlos
    if ((!activeSeason.episodes || activeSeason.episodes.length === 0) && activeSeason.id) {
      dom.detailEpisodesGrid.innerHTML = `<span style="color:#007aff;font-weight:700;">Cargando episodios de Temporada ${activeSeason.seasonNumber}...</span>`;
      try {
        const res = await callLocalXuperService("detail", {
          contentId: activeSeason.id,
          season: activeSeason.seasonNumber || 1,
          title: state.detailItem ? state.detailItem.name : ""
        });
        if (res && res.returnValue && Array.isArray(res.episodes)) {
          activeSeason.episodes = res.episodes;
        }
      } catch (e) {}
      dom.detailEpisodesGrid.innerHTML = "";
    }

    if (arguments[1] === true && state.detailItem) {
      startDetailHeroPreview(state.detailItem, activeSeason);
    }

    const episodes = activeSeason.episodes || [];
    const fallbackThumb = (state.detailItem && (state.detailItem.backdrop || state.detailItem.poster)) || "ui/images/apk/bg_vod_default_stage.webp";

    episodes.forEach((ep, epIdx) => {
      const epBtn = document.createElement("button");
      epBtn.type = "button";
      const epId = ep.id || ep.contentId || ep.episodeUrl;
      const isWatched = Boolean(state.watchedEpisodes && epId && state.watchedEpisodes[epId]);
      epBtn.className = `ep-nf-row focusable ${isWatched ? "is-watched" : ""}`;
      epBtn.dataset.zone = "detail";
      const epNum = ep.number || ep.episodeNumber || epIdx + 1;
      const rawTitle = String(ep.title || ep.name || "").trim();
      const isGenericSeasonTitle = /_\d+$/.test(rawTitle) || /Season\s+\d+\s*[-–]\s*\d+\s*$/i.test(rawTitle);
      const cleanTitle = rawTitle && !isGenericSeasonTitle ? rawTitle : `Episodio ${epNum}`;
      const epThumb = ep.poster || ep.backdrop || ep.picture || fallbackThumb;
      epBtn.innerHTML = `
        <span class="ep-nf-num">${epNum}</span>
        <div class="ep-nf-thumb">
          <img src="${escapeHtml(epThumb)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${escapeHtml(fallbackThumb)}';" />
          <span class="ep-nf-play">▶</span>
        </div>
        <div class="ep-nf-meta">
          <strong>${escapeHtml(cleanTitle)} ${isWatched ? '<span class="ep-watched-badge">✓ Visto</span>' : ""}</strong>
          <span>Temporada ${activeSeason.seasonNumber || 1} • Episodio ${epNum} • HD</span>
        </div>
      `;
      epBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        playPortalVodItem(state.detailItem, epId, `T${activeSeason.seasonNumber} • Ep. ${epNum}`, activeSeason.id);
      });
      dom.detailEpisodesGrid.appendChild(epBtn);
    });
  }

  function closeDetailModal() {
    stopDetailHeroPreview();
    dom.detailModal.classList.add("hidden");
    dom.detailModal.setAttribute("aria-hidden", "true");
    if (state.detailGlobalIndex >= 0) {
      goToGlobalGridIndex(state.detailGlobalIndex);
    } else {
      setFocus("grid", 0);
    }
  }

  function pickSpanishAudioIndex(audioString) {
    if (!audioString) return 0;
    const parts = String(audioString).split(/[,/]/).map((s) => s.trim().toLowerCase());
    const idx = parts.findIndex((c) => /^(spa|es|esp|lat|cas)/.test(c));
    return idx >= 0 ? idx : 0;
  }

  function renderDetailSourceButtons(item) {
    const bar = document.getElementById("detail-sources-bar");
    if (!bar) return;
    bar.innerHTML = "";
    if (!item || !item.isVod) {
      bar.classList.add("hidden");
      return;
    }

    const info = typeof getPlaybackSourceBadgeInfo === "function"
      ? getPlaybackSourceBadgeInfo(item)
      : { hasXuper: false, hasEmbed: false };

    const makeBtn = (cls, titleText, subText, tooltip, onClick) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `detail-source-btn ${cls}`;
      btn.title = tooltip;
      btn.innerHTML = `<span>${escapeHtml(titleText)}</span><span class="detail-source-sub">${escapeHtml(subText)}</span>`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick();
      });
      return btn;
    };

    if (item.isAnimeFlv) {
      bar.appendChild(makeBtn(
        "is-xuper",
        "▶ AnimeFLV (Tu reproductor)",
        "0 anuncios",
        "Reproducir en tu reproductor nativo sin anuncios",
        () => playPortalVodItem(item, null, "", null, { preferredSource: "xuper" })
      ));
      bar.appendChild(makeBtn(
        "is-embed",
        "▶ Embed (Respaldo)",
        "Con anuncios",
        "Buscar y reproducir en servidor externo Embed si falla el directo",
        () => playPortalVodItem(item, null, "", null, { preferredSource: "embed" })
      ));
    } else {
      bar.appendChild(makeBtn(
        "is-xuper",
        "▶ KOVA (Tu reproductor)",
        info.hasXuper ? "0 anuncios · Disponible" : "0 anuncios · Buscar",
        "Reproducir en tu reproductor propio sin anuncios (KOVA)",
        () => playPortalVodItem(item, null, "", null, { preferredSource: "xuper" })
      ));
      bar.appendChild(makeBtn(
        "is-embed",
        "▶ Embed (Respaldo)",
        info.hasEmbed ? "Con anuncios · Disponible" : "Con anuncios · Buscar",
        "Reproducir en servidor externo Embed (respaldo si KOVA falla)",
        () => playPortalVodItem(item, null, "", null, { preferredSource: "embed" })
      ));
    }

    bar.classList.remove("hidden");
  }

  async function findSourcePortalIdByTitle(item, targetSource) {
    const queries = [item && item.name, item && item.alias]
      .filter(Boolean)
      .map((q) => String(q).replace(/\s*\((?:19|20)\d{2}\)\s*$/i, "").replace(/\s+[TS]\d+\s*$/i, "").trim());
    for (const q of [...new Set(queries)]) {
      if (!q) continue;
      const searchRes = await callLocalXuperService("search", { value: q, pageNum: 1 }).catch(() => null);
      const list = searchRes && Array.isArray(searchRes.items) ? searchRes.items : [];
      const hit = list.find((x) => {
        if (!x || !x.id) return false;
        const isMz = /^mz_/i.test(String(x.id));
        return targetSource === "embed" ? isMz : !isMz;
      });
      if (hit && hit.id) {
        if (targetSource === "embed") item.mzPortalId = hit.id;
        else item.magisPortalId = hit.id;
        return hit.id;
      }
    }
    return null;
  }

  async function playPortalVodItem(item, episodeContentId = null, episodeLabel = "", customSeriesId = null, options = {}) {
    if (!item) return;
    stopDetailHeroPreview();
    const preferredSource = (options && options.preferredSource) || "auto";
    const switchSourceBtn = document.getElementById("btn-error-switch-source");
    if (switchSourceBtn) {
      switchSourceBtn.classList.add("hidden");
      switchSourceBtn.onclick = null;
    }

    if (!episodeContentId && item._resumeSaved && item._resumeSaved.episodeId) {
      episodeContentId = item._resumeSaved.episodeId;
      episodeLabel = item._resumeSaved.episodeLabel || "";
      customSeriesId = item._resumeSaved.seriesId || customSeriesId;
      if (Number.isFinite(item._resumeSaved.seasonIdx) && state.detailSeasons[item._resumeSaved.seasonIdx]) {
        state.detailSelectedSeasonIdx = item._resumeSaved.seasonIdx;
      }
    }

    // Si ya tiene una URL directa reproducible, abrir reproductor directamente
    if (item.url && /^https?:\/\//i.test(item.url) && !episodeContentId) {
      dom.detailModal.classList.add("hidden");
      openPlayer(state.detailGlobalIndex);
      return;
    }

    const wasDetailOpen = dom.detailModal && !dom.detailModal.classList.contains("hidden");
    if (!state.catalogReturnState) {
      state.catalogReturnState = {
        currentSection: state.currentSection,
        currentPage: state.currentPage,
        viewMode: state.viewMode,
        searchQuery: state.searchQuery,
        activeGenre: state.activeGenre,
        activeYear: state.activeYear,
        sortBy: state.sortBy,
        scrollTop: dom.contentScroll ? dom.contentScroll.scrollTop : 0,
        fromDetailModal: wasDetailOpen,
        detailItem: item,
        detailGlobalIndex: state.detailGlobalIndex
      };
    }

    dom.detailModal.classList.add("hidden");
    dom.detailModal.setAttribute("aria-hidden", "true");
    dom.playerOverlay.classList.remove("hidden");
    dom.playerOverlay.setAttribute("aria-hidden", "false");
    dom.playerError.classList.add("hidden");
    if (typeof window.enterMobileLandscapePlayer === "function") {
      window.enterMobileLandscapePlayer();
    }

    const cleanBaseTitle = String(item.name || "")
      .replace(/(?:\s*[-–:|]?\s*|\s+)(?:Season|Temporada|Temp\.?|T|S)\s*0*\d{1,2}\s*$/i, "")
      .trim() || item.name;
    let displayTitle = episodeLabel ? `${cleanBaseTitle} (${episodeLabel})` : item.name;
    dom.osdChannelNumber.textContent = item.number || "VOD";
    dom.osdChannelTitle.textContent = displayTitle;
    dom.osdChannelGroup.innerHTML = `${escapeHtml(item.group || "Película")} • <span>XUPER VOD HD</span>`;
    if (dom.osdLiveBadge) dom.osdLiveBadge.textContent = "● VOD HD";
    updateOsdFavoriteButton(item.id);
    recordWatchedChannel(item.id);

    showLoading(`Preparando reproducción HD de "${displayTitle}"...`);
    showOsdTemporarily();
    setFocus("player", 0);

    try {
      if (item.isAnimeFlv && preferredSource !== "embed") {
        let epUrl = typeof episodeContentId === "string" && /^https?:\/\//i.test(episodeContentId) ? episodeContentId : "";
        if (!epUrl) {
          const activeSeason = state.detailSeasons[state.detailSelectedSeasonIdx] || state.detailSeasons[0];
          const firstEp = activeSeason && Array.isArray(activeSeason.episodes) && activeSeason.episodes[0];
          if (firstEp && firstEp.episodeUrl) {
            epUrl = firstEp.episodeUrl;
            displayTitle = `${item.name} (Ep. ${firstEp.number || 1})`;
            dom.osdChannelTitle.textContent = displayTitle;
          } else {
            const det = await callLocalXuperService("animeDetail", { slug: item.slug });
            const ep1 = det && Array.isArray(det.episodes) && det.episodes[0];
            if (ep1 && ep1.episodeUrl) {
              epUrl = ep1.episodeUrl;
              displayTitle = `${item.name} (Ep. ${ep1.episodeNum || 1})`;
              dom.osdChannelTitle.textContent = displayTitle;
            }
          }
        }
        if (!epUrl) throw new Error("No se encontró episodio reproducible.");
        const aRes = await callLocalXuperService("animeResolve", { episodeUrl: epUrl });
        if (!aRes || !aRes.returnValue || !aRes.proxyPath) {
          throw new Error((aRes && aRes.errorText) || "No se pudo resolver el video de AnimeFLV.");
        }
        state.vodBaseUrl = aRes.proxyPath;
        state.vodStartOffsetSec = 0;
        state.vodDurationSec = 0;
        destroyHlsInstance();
        dom.video.pause();
        dom.video.removeAttribute("src");
        startHlsPlayback(aRes.proxyPath, aRes.proxyPath);
        return;
      }

      let targetContentId = episodeContentId || item.portalId;
      let seriesContentId = customSeriesId || (episodeContentId ? item.portalId : undefined);

      // Si es una serie (o en caso de que startPlayVOD indique portal100008), obtener su primer episodio
      if ((item.isSeries || item.type === "series" || item.type === "teleplay") && !episodeContentId) {
        const activeSeason = state.detailSeasons[state.detailSelectedSeasonIdx] || state.detailSeasons[0];
        if (activeSeason && Array.isArray(activeSeason.episodes) && activeSeason.episodes.length > 0) {
          const firstEp = activeSeason.episodes[0];
          targetContentId = firstEp.id || firstEp.contentId;
          seriesContentId = activeSeason.id || item.portalId;
          episodeLabel = `T${activeSeason.seasonNumber || 1} • Ep. ${firstEp.number || 1}`;
          displayTitle = `${cleanBaseTitle} (${episodeLabel})`;
          dom.osdChannelTitle.textContent = displayTitle;
        } else {
          const detailRes = await callLocalXuperService("detail", { contentId: item.portalId, title: item.name });
          const firstEp = detailRes && Array.isArray(detailRes.episodes) && detailRes.episodes[0];
          if (firstEp) {
            targetContentId = firstEp.id || firstEp.contentId;
            seriesContentId = item.portalId;
            episodeLabel = `T1 • Ep. ${firstEp.number || 1}`;
            displayTitle = `${cleanBaseTitle} (${episodeLabel})`;
            dom.osdChannelTitle.textContent = displayTitle;
          }
        }
      }

      const activeSeasonCtx = state.detailSeasons[state.detailSelectedSeasonIdx] || state.detailSeasons[0];
      const epListCtx = (activeSeasonCtx && Array.isArray(activeSeasonCtx.episodes)) ? activeSeasonCtx.episodes : [];
      const foundEpIdx = epListCtx.findIndex((e) => String(e.id || e.contentId || e.episodeUrl) === String(targetContentId));
      state.currentPlaybackContext = {
        item,
        contentId: targetContentId,
        seriesId: seriesContentId,
        seasonIdx: state.detailSelectedSeasonIdx || 0,
        epIdx: foundEpIdx >= 0 ? foundEpIdx : 0,
        episodeLabel: episodeLabel || "",
        isSeries: Boolean(item.isSeries),
        preferredSource
      };
      const savedProg = (state.playbackProgress && (state.playbackProgress[targetContentId] || (!item.isSeries && state.playbackProgress[item.id]))) || null;
      state.pendingResumeSec = (savedProg && savedProg.timeSec > 10 && (!savedProg.durationSec || savedProg.timeSec < savedProg.durationSec - 20))
        ? savedProg.timeSec
        : 0;

      // Selección explícita o automática entre Xuper TV (reproductor propio, 0 anuncios) y Embed (respaldo externo)
      const isLocalOrigin = location.protocol === "http:" || /^(localhost|127\.0\.0\.1)$/i.test(location.hostname);
      const portalIdStr = String(item.portalId || "");
      const knownXuperId = item.magisPortalId || (portalIdStr && !/^mz_/i.test(portalIdStr) ? portalIdStr : "");
      const knownEmbedId = item.mzPortalId || (/^mz_/i.test(portalIdStr) ? portalIdStr : "");

      let res = null;
      let activeSourceUsed = preferredSource === "embed" ? "embed" : "xuper";

      if (preferredSource === "xuper") {
        let xuperId = (!episodeContentId && knownXuperId) ? knownXuperId : (!/^mz_/i.test(String(targetContentId || "")) ? targetContentId : "");
        if (!xuperId) {
          showLoading(`Buscando "${displayTitle}" en KOVA (0 anuncios)...`);
          xuperId = await findSourcePortalIdByTitle(item, "xuper");
        }
        if (!xuperId) {
          throw new Error("Este título no se encontró en KOVA (0 anuncios). Puedes usar el respaldo Embed.");
        }
        targetContentId = xuperId;
        seriesContentId = customSeriesId && !/^mz_/i.test(String(customSeriesId)) ? customSeriesId : undefined;
        showLoading(`Conectando con KOVA (Tu reproductor · 0 anuncios)...`);
        res = await callLocalXuperService("resolve", {
          contentId: targetContentId,
          seriesContentId: seriesContentId
        });
        if ((!res || !res.returnValue) && res && /portal100008/i.test(res.errorText || "")) {
          const detailRes = await callLocalXuperService("detail", { contentId: targetContentId, title: item.name });
          const firstEp = detailRes && Array.isArray(detailRes.episodes) && detailRes.episodes[0];
          if (firstEp) {
            item.isSeries = true;
            targetContentId = firstEp.id || firstEp.contentId;
            seriesContentId = xuperId;
            displayTitle = `${item.name} (Ep. ${firstEp.number || 1})`;
            dom.osdChannelTitle.textContent = displayTitle;
            res = await callLocalXuperService("resolve", {
              contentId: targetContentId,
              seriesContentId: seriesContentId
            });
          }
        }
        if (!res || !res.returnValue || res.isEmbed || (!res.proxyPath && !res.url)) {
          throw new Error((res && res.errorText) || "KOVA no devolvió un stream directo en este momento.");
        }
        activeSourceUsed = "xuper";
      } else if (preferredSource === "embed") {
        let embedId = (/^mz_/i.test(String(targetContentId || "")) ? targetContentId : "") || knownEmbedId;
        if (!embedId) {
          showLoading(`Buscando respaldo Embed para "${displayTitle}"...`);
          embedId = await findSourcePortalIdByTitle(item, "embed");
        }
        if (!embedId) {
          throw new Error("No se encontró respaldo Embed para este título.");
        }
        targetContentId = embedId;
        seriesContentId = undefined;
        showLoading(`Cargando respaldo Embed para "${displayTitle}"...`);
        res = await callLocalXuperService("resolve", { contentId: targetContentId });
        activeSourceUsed = "embed";
      } else {
        // Modo automático: probar Xuper TV (0 anuncios) primero si está disponible; si falla, caer a Embed
        if (isLocalOrigin && !episodeContentId && knownXuperId && !item.isSeries) {
          const mgRes = await callLocalXuperService("resolve", { contentId: knownXuperId }).catch(() => null);
          if (mgRes && mgRes.returnValue && (mgRes.proxyPath || mgRes.url) && !mgRes.isEmbed) {
            res = mgRes;
            activeSourceUsed = "xuper";
          }
        }
        if (!res) {
          res = await callLocalXuperService("resolve", {
            contentId: targetContentId,
            seriesContentId: seriesContentId
          });
        }

        // Si el portal responde portal100008 (es un contenedor de serie cuyos episodios no se habían pedido aún)
        if ((!res || !res.returnValue) && res && /portal100008/i.test(res.errorText || "")) {
          const detailRes = await callLocalXuperService("detail", { contentId: item.portalId, title: item.name });
          const firstEp = detailRes && Array.isArray(detailRes.episodes) && detailRes.episodes[0];
          if (firstEp) {
            item.isSeries = true;
            targetContentId = firstEp.id || firstEp.contentId;
            seriesContentId = item.portalId;
            displayTitle = `${item.name} (Ep. ${firstEp.number || 1})`;
            dom.osdChannelTitle.textContent = displayTitle;
            res = await callLocalXuperService("resolve", {
              contentId: targetContentId,
              seriesContentId: seriesContentId
            });
          }
        }

        // Respaldo automático: si Xuper/Magis falla, probar con Embed (MovieZone)
        if ((!res || !res.returnValue) && !/^mz_/i.test(String(targetContentId || ""))) {
          showLoading(`KOVA no respondió. Buscando respaldo Embed para "${displayTitle}"...`);
          const mzId = knownEmbedId || await findSourcePortalIdByTitle(item, "embed");
          if (mzId) {
            targetContentId = mzId;
            seriesContentId = undefined;
            res = await callLocalXuperService("resolve", { contentId: targetContentId });
            activeSourceUsed = "embed";
          }
        }
      }

      if (!res || !res.returnValue || (!res.proxyPath && !res.url && !res.embedUrl)) {
        throw new Error((res && res.errorText) || "El servidor VOD no devolvió un enlace válido.");
      }

      if (res.isEmbed && res.embedUrl && typeof openVodEmbedPlayer === "function") {
        state.currentChannelGlobalIndex = state.detailGlobalIndex;
        openVodEmbedPlayer(res.embedUrl, Array.isArray(res.embeds) ? res.embeds : [], displayTitle);
        return;
      }

      if (dom.osdLiveBadge) {
        dom.osdLiveBadge.textContent = activeSourceUsed === "xuper" ? "● KOVA · 0 ADS" : "● VOD HD";
      }

      let streamUrl = res.proxyPath || res.url;
      const spanishAudioIdx = pickSpanishAudioIndex(res.audio);
      const isRawTsOrHevc =
        /\/stream\.ts(?:\?|$)/i.test(streamUrl) ||
        /hevc|h\.?265/i.test(res.codec || "") ||
        res.mime === "video/mp2t";

      // 2. Si el stream es MPEG-TS o H.265/HEVC, usar resolveSmooth (FFmpeg Relay MP4 H.264/AAC compatible con cualquier navegador y Smart TV)
      if (isRawTsOrHevc) {
        showLoading(`Optimizando video y audio en Español para "${displayTitle}"...`);
        const smoothRes = await callLocalXuperService("resolveSmooth", {
          contentId: targetContentId,
          seriesContentId: seriesContentId,
          audioTrack: spanishAudioIdx
        });
        if (smoothRes && smoothRes.returnValue && smoothRes.isRelay && (smoothRes.proxyPath || smoothRes.url)) {
          res = smoothRes;
          streamUrl = smoothRes.proxyPath || smoothRes.url;
          if (spanishAudioIdx > 0 && streamUrl.includes("/s/")) {
            streamUrl += (streamUrl.includes("?") ? "&" : "?") + "a=" + spanishAudioIdx;
          }
        }
        // Si no hay FFmpeg relay y el proxy entregó MPEG-TS crudo (/media/<tok>/stream.ts),
        // usar el manifiesto HLS virtual (.m3u8) del proxy para que hls.js lo reproduzca en Chrome/WebView.
        if (/\/media\/[a-f0-9]+\/stream\.ts(?:\?|$)/i.test(streamUrl)) {
          streamUrl = streamUrl.replace(/\/stream\.ts(?=\?|$)/i, "/stream.m3u8");
          if (spanishAudioIdx > 0) {
            streamUrl += (streamUrl.includes("?") ? "&" : "?") + "a=" + spanishAudioIdx;
          }
        }
      }

      state.currentChannelGlobalIndex = state.detailGlobalIndex;
      state.vodBaseUrl = streamUrl;
      state.vodStartOffsetSec = 0;
      const ctxSeason = state.detailSeasons && state.detailSeasons[state.detailSelectedSeasonIdx || 0];
      const ctxEp = ctxSeason && Array.isArray(ctxSeason.episodes)
        ? ctxSeason.episodes.find((ep) => String(ep.id || ep.contentId || ep.episodeUrl) === String(targetContentId))
        : null;
      state.vodDurationSec = parseDurationToSeconds(
        res.duration ||
        (ctxEp && (ctxEp.duration || ctxEp.runtime)) ||
        (state.detailItem && (state.detailItem.duration || state.detailItem.runtime)) ||
        (item && (item.duration || item.runtime)) ||
        0
      );
      if (typeof window.probeRealVodDuration === "function") {
        window.probeRealVodDuration(streamUrl);
      }

      destroyHlsInstance();
      dom.video.pause();
      dom.video.removeAttribute("src");

      if (res.isHls || /\.m3u8(\?|$)/i.test(streamUrl)) {
        startHlsPlayback(streamUrl, streamUrl);
      } else {
        startNativePlayback(streamUrl);
      }
    } catch (err) {
      const errMsg = (err && err.message) ? String(err.message) : "Error de conexión con /api/service";
      const sourceName = preferredSource === "xuper"
        ? "KOVA (Reproductor propio)"
        : preferredSource === "embed"
          ? "Embed (Respaldo externo)"
          : item && item.isAnimeFlv
            ? "AnimeFLV"
            : /^mz_/i.test(String(item && item.portalId || ""))
              ? "MovieZone VOD"
              : "Portal VOD";
      if (preferredSource === "xuper") {
        showPlayerError(
          "KOVA no está disponible en este momento",
          "No se pudo conectar con la fuente directa sin anuncios. Puedes abrir este título ahora mismo en el respaldo Embed con un clic.",
          `[${sourceName}] ${errMsg}`,
          { badge: "KOVA NO DISPONIBLE", category: "source_down", hideProxyRetry: true, hideNextSignal: true }
        );
      } else if (preferredSource === "embed") {
        showPlayerError(
          "El respaldo Embed no respondió",
          "El servidor externo no está disponible ahora. Puedes probar en KOVA (0 anuncios) o reintentar.",
          `[${sourceName}] ${errMsg}`,
          { badge: "EMBED NO DISPONIBLE", category: "source_down", hideProxyRetry: true, hideNextSignal: true }
        );
      } else if (typeof showClassifiedPlayerError === "function") {
        showClassifiedPlayerError(err, {
          source: sourceName,
          isVod: true,
          isLive: false
        });
      } else {
        showPlayerError(
          "No se pudo abrir este título VOD",
          "La fuente seleccionada no está disponible en este momento. Puedes probar con la fuente alternativa.",
          `[${sourceName}] ${errMsg}`,
          { hideProxyRetry: true, hideNextSignal: true }
        );
      }
      if (switchSourceBtn && item && item.isVod) {
        const altSource = preferredSource === "embed" ? "xuper" : "embed";
        switchSourceBtn.textContent = altSource === "embed"
          ? "▶ Probar en Embed (Respaldo)"
          : "▶ Probar en KOVA (0 anuncios)";
        switchSourceBtn.classList.toggle("is-embed-fallback", altSource === "embed");
        switchSourceBtn.classList.remove("hidden");
        switchSourceBtn.onclick = (ev) => {
          if (ev) ev.stopPropagation();
          playPortalVodItem(item, episodeContentId, episodeLabel, customSeriesId, { preferredSource: altSource });
        };
      }
    }
  }


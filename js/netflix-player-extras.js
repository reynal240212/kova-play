(function () {
  "use strict";

  const overlay = document.getElementById("player-overlay");
  const osd = document.getElementById("player-osd");
  const video = document.getElementById("video-element");
  const osdBottom = osd && osd.querySelector(".osd-bottom");

  if (!overlay || !osd || !video || !osdBottom) return;

  const extrasState = {
    activeDrawer: null, // "episodes" | "tracks" | "live" | null
    drawerSeasonIdx: 0,
    lastContentKey: "",
    introSegment: null, // { startSec, endSec } real desde IntroDB
    introLookupFor: "",
    skipIntroDismissedFor: "",
    upNextDismissedFor: "",
    upNextCountdown: 0,
    upNextInterval: null,
    upNextTriggeredFor: "",
    liveFilterMode: "all", // "all" | "favs"
    liveSearchQuery: "",
    wasPausedBeforeDrawer: false
  };

  function getCtx() {
    return (typeof state !== "undefined" && state.currentPlaybackContext) || null;
  }

  function getSeasons() {
    return (typeof state !== "undefined" && Array.isArray(state.detailSeasons)) ? state.detailSeasons : [];
  }

  function isSeriesActive() {
    const ctx = getCtx();
    return Boolean(ctx && ctx.isSeries && getSeasons().length > 0);
  }

  function isLiveActive() {
    return overlay.classList.contains("is-live-mode");
  }

  function getContentKey() {
    const ctx = getCtx();
    if (!ctx) return "";
    return `${(ctx.item && ctx.item.id) || ""}::${ctx.contentId || ""}::${ctx.seasonIdx || 0}::${ctx.epIdx || 0}`;
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatLangLabel(track, idx, fallbackPrefix) {
    const rawName = String((track && (track.name || track.label)) || "").trim();
    const rawLang = String((track && (track.lang || track.language)) || "").trim().toLowerCase();
    const map = {
      "es-419": "Español (Latinoamérica)",
      "es-mx": "Español (México)",
      "es-la": "Español (Latino)",
      "lat": "Español (Latino)",
      "es": "Español",
      "spa": "Español",
      "es-es": "Español (España)",
      "en": "Inglés",
      "eng": "Inglés",
      "en-us": "Inglés (EE. UU.)",
      "pt": "Portugués",
      "por": "Portugués",
      "pt-br": "Portugués (Brasil)",
      "fr": "Francés",
      "fra": "Francés",
      "ja": "Japonés",
      "jpn": "Japonés",
      "ko": "Coreano",
      "kor": "Coreano",
      "it": "Italiano",
      "de": "Alemán"
    };
    if (rawName && !/^(track|audio|sub|und|unknown)\s*\d*$/i.test(rawName)) {
      if (rawLang && map[rawLang] && !rawName.toLowerCase().includes(map[rawLang].toLowerCase().slice(0, 4))) {
        return `${rawName} (${map[rawLang]})`;
      }
      return rawName;
    }
    if (rawLang && map[rawLang]) return map[rawLang];
    if (rawLang) return rawLang.toUpperCase();
    return `${fallbackPrefix} ${idx + 1}`;
  }

  /* =========================================================================
     1. NETFLIX ACTION BAR INSIDE OSD BOTTOM
     ========================================================================= */
  const actionBar = document.createElement("div");
  actionBar.id = "nf-player-action-bar";
  actionBar.className = "nf-player-action-bar";
  actionBar.setAttribute("role", "toolbar");
  actionBar.setAttribute("aria-label", "Opciones de reproducción");
  actionBar.innerHTML = `
    <button type="button" id="btn-nf-episodes" class="nf-player-action-btn hidden" aria-label="Episodios">
      <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v2H4zm0 5h16v2H4zm0 5h10v2H4zm13-1v6l5-3z"/></svg>
      <span>Episodios</span>
    </button>
    <button type="button" id="btn-nf-next-ep" class="nf-player-action-btn hidden" aria-label="Siguiente episodio">
      <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
      <span>Siguiente ep.</span>
    </button>
    <button type="button" id="btn-nf-tracks" class="nf-player-action-btn" aria-label="Audio y subtítulos">
      <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 14H4V6h16v12zM6 10h2v2H6zm0 4h8v2H6zm10 0h2v2h-2zm-6-4h8v2h-8z"/></svg>
      <span>Audio y subtítulos</span>
    </button>
    <button type="button" id="btn-nf-speed" class="nf-player-action-btn hidden" aria-label="Velocidad de reproducción">
      <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z"/></svg>
      <span id="nf-speed-label">1x</span>
    </button>
    <button type="button" id="btn-nf-pip" class="nf-player-action-btn hidden" aria-label="Ventana flotante PiP">
      <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 7h-8v6h8V7zm2-4H3c-1.1 0-2 .9-2 2v14c0 1.1.9 1.98 2 1.98h18c1.1 0 2-.88 2-1.98V5c0-1.1-.9-2-2-2zm0 16.01H3V4.98h18v14.03z"/></svg>
      <span>PiP</span>
    </button>
    <button type="button" id="btn-nf-live-prev" class="nf-player-action-btn nf-live-only hidden" aria-label="Canal anterior">
      <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
      <span>Anterior</span>
    </button>
    <button type="button" id="btn-nf-live-channels" class="nf-player-action-btn nf-live-only hidden" aria-label="Lista de canales">
      <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z"/></svg>
      <span>Canales</span>
    </button>
    <button type="button" id="btn-nf-live-next" class="nf-player-action-btn nf-live-only hidden" aria-label="Siguiente canal">
      <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
      <span>Siguiente</span>
    </button>
  `;

  const osdHelp = osdBottom.querySelector(".osd-help");
  if (osdHelp) osdBottom.insertBefore(actionBar, osdHelp);
  else osdBottom.appendChild(actionBar);

  const btnEpisodes = document.getElementById("btn-nf-episodes");
  const btnNextEp = document.getElementById("btn-nf-next-ep");
  const btnTracks = document.getElementById("btn-nf-tracks");
  const btnSpeed = document.getElementById("btn-nf-speed");
  const speedLabel = document.getElementById("nf-speed-label");
  const btnPip = document.getElementById("btn-nf-pip");
  const btnLivePrev = document.getElementById("btn-nf-live-prev");
  const btnLiveChannels = document.getElementById("btn-nf-live-channels");
  const btnLiveNext = document.getElementById("btn-nf-live-next");

  const SPEED_STEPS = [0.75, 1, 1.25, 1.5, 2];
  function canUsePip() {
    return Boolean(
      (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === "function") ||
      (typeof video.webkitSupportsPresentationMode === "function" && video.webkitSupportsPresentationMode("picture-in-picture"))
    );
  }
  function syncSpeedLabel() {
    if (!speedLabel) return;
    const rate = Number(video.playbackRate) || 1;
    speedLabel.textContent = `${rate}x`;
  }

  /* =========================================================================
     2. FLOATING SKIP INTRO BUTTON & UP-NEXT COUNTDOWN CARD
     ========================================================================= */
  const skipIntroBtn = document.createElement("button");
  skipIntroBtn.type = "button";
  skipIntroBtn.id = "nf-skip-intro-btn";
  skipIntroBtn.className = "nf-skip-intro-btn hidden";
  skipIntroBtn.innerHTML = `<span>Saltar intro</span><svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>`;
  overlay.appendChild(skipIntroBtn);

  const upNextCard = document.createElement("div");
  upNextCard.id = "nf-upnext-card";
  upNextCard.className = "nf-upnext-card hidden";
  upNextCard.setAttribute("role", "dialog");
  upNextCard.setAttribute("aria-label", "Siguiente episodio");
  upNextCard.innerHTML = `
    <div class="nf-upnext-media">
      <img id="nf-upnext-thumb" class="nf-upnext-thumb" src="" alt="" />
      <span id="nf-upnext-countdown-badge" class="nf-upnext-badge">10s</span>
    </div>
    <div class="nf-upnext-body">
      <span class="nf-upnext-eyebrow">SIGUIENTE EPISODIO</span>
      <strong id="nf-upnext-label" class="nf-upnext-label">T1 • Ep. 2</strong>
      <p id="nf-upnext-title" class="nf-upnext-title"></p>
      <div class="nf-upnext-actions">
        <button type="button" id="btn-nf-upnext-play" class="nf-upnext-play-btn">
          <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>
          <span>Reproducir ahora</span>
        </button>
        <button type="button" id="btn-nf-upnext-cancel" class="nf-upnext-cancel-btn">Seguir viendo</button>
      </div>
    </div>
  `;
  overlay.appendChild(upNextCard);

  /* =========================================================================
     3. DRAWER CONTAINER (EPISODES / AUDIO & SUBTITLES / LIVE CHANNELS)
     ========================================================================= */
  const drawerBackdrop = document.createElement("div");
  drawerBackdrop.id = "nf-drawer-backdrop";
  drawerBackdrop.className = "nf-drawer-backdrop hidden";
  drawerBackdrop.innerHTML = `
    <div id="nf-drawer-panel" class="nf-drawer-panel" role="dialog" aria-modal="true">
      <div class="nf-drawer-header">
        <div class="nf-drawer-heading-wrap">
          <h3 id="nf-drawer-title" class="nf-drawer-title">Episodios</h3>
          <span id="nf-drawer-subtitle" class="nf-drawer-subtitle"></span>
        </div>
        <button type="button" id="btn-nf-drawer-close" class="nf-drawer-close-btn" aria-label="Cerrar panel">
          <svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
        </button>
      </div>
      <div id="nf-drawer-body" class="nf-drawer-body"></div>
    </div>
  `;
  overlay.appendChild(drawerBackdrop);

  const drawerPanel = document.getElementById("nf-drawer-panel");
  const drawerTitle = document.getElementById("nf-drawer-title");
  const drawerSubtitle = document.getElementById("nf-drawer-subtitle");
  const drawerBody = document.getElementById("nf-drawer-body");
  const drawerCloseBtn = document.getElementById("btn-nf-drawer-close");

  /* =========================================================================
     4. SYNC ACTION BUTTONS VISIBILITY
     ========================================================================= */
  function syncActionButtons() {
    const isEmbed = Boolean(document.getElementById("vod-embed-bar"));
    if (isEmbed) {
      actionBar.classList.add("hidden");
      return;
    }
    actionBar.classList.remove("hidden");

    const live = isLiveActive();
    const series = !live && isSeriesActive();
    const hasNext = series && typeof window.hasNextSeriesEpisode === "function" && window.hasNextSeriesEpisode();

    if (btnEpisodes) btnEpisodes.classList.toggle("hidden", !series);
    if (btnNextEp) btnNextEp.classList.toggle("hidden", !hasNext);
    if (btnTracks) btnTracks.classList.toggle("hidden", false);
    if (btnSpeed) {
      btnSpeed.classList.toggle("hidden", live);
      if (live && video.playbackRate !== 1) {
        try { video.playbackRate = 1; } catch (_) {}
      }
      syncSpeedLabel();
    }
    if (btnPip) btnPip.classList.toggle("hidden", !canUsePip());

    if (btnLivePrev) btnLivePrev.classList.toggle("hidden", !live);
    if (btnLiveChannels) btnLiveChannels.classList.toggle("hidden", !live);
    if (btnLiveNext) btnLiveNext.classList.toggle("hidden", !live);
  }

  /* =========================================================================
     5. DRAWER LIFECYCLE
     ========================================================================= */
  function openDrawer(kind) {
    extrasState.activeDrawer = kind;
    extrasState.wasPausedBeforeDrawer = video.paused;
    overlay.classList.add("has-nf-drawer-open");
    drawerBackdrop.classList.remove("hidden");
    drawerPanel.classList.toggle("is-wide", kind === "tracks");

    if (kind === "episodes") {
      const ctx = getCtx();
      extrasState.drawerSeasonIdx = (ctx && typeof ctx.seasonIdx === "number") ? ctx.seasonIdx : 0;
      renderEpisodesDrawer();
    } else if (kind === "tracks") {
      renderTracksDrawer();
    } else if (kind === "live") {
      renderLiveChannelsDrawer();
    }
  }

  function closeDrawer() {
    if (!extrasState.activeDrawer) return;
    extrasState.activeDrawer = null;
    overlay.classList.remove("has-nf-drawer-open");
    drawerBackdrop.classList.add("hidden");
    if (typeof window.showOsdTemporarily === "function") window.showOsdTemporarily();
  }

  /* =========================================================================
     6. EPISODES DRAWER RENDERER
     ========================================================================= */
  function resolveSeasonNumber(season, sIdx, item, epTitle) {
    const rawNum = Number(season && season.seasonNumber);
    const seasons = getSeasons();
    if (seasons.length > 1 && rawNum > 0) return rawNum;
    const textHint = `${(item && item.name) || ""} ${(season && season.name) || ""} ${epTitle || ""}`;
    const m = textHint.match(/(?:\b[TS]|Temporada\s*|Season\s*)(\d{1,2})(?:\b|_)/i);
    if (m && Number(m[1]) > 0) return Number(m[1]);
    return rawNum > 0 ? rawNum : (sIdx + 1);
  }

  function renderEpisodesDrawer() {
    const ctx = getCtx();
    const seasons = getSeasons();
    if (!ctx || !seasons.length) {
      closeDrawer();
      return;
    }
    const item = ctx.item || {};
    const cleanSeriesTitle = String(item.name || "Episodios")
      .replace(/(?:\s*[-–:|]?\s*|\s+)(?:Season|Temporada|Temp\.?|T|S)\s*0*\d{1,2}\s*$/i, "")
      .trim() || "Episodios";
    drawerTitle.textContent = cleanSeriesTitle;
    drawerSubtitle.textContent = ctx.episodeLabel ? `Viendo: ${ctx.episodeLabel}` : `${seasons.length} temporada${seasons.length > 1 ? "s" : ""}`;

    const sIdx = Math.max(0, Math.min(extrasState.drawerSeasonIdx, seasons.length - 1));
    const activeSeason = seasons[sIdx];
    const episodes = (activeSeason && Array.isArray(activeSeason.episodes)) ? activeSeason.episodes : [];
    const watchedMap = (typeof state !== "undefined" && state.watchedEpisodes) || {};
    const progressMap = (typeof state !== "undefined" && state.playbackProgress) || {};
    const detectedSeasonNum = resolveSeasonNumber(activeSeason, sIdx, item, episodes[0] && (episodes[0].title || episodes[0].name));
    const fixedHeaderEpLabel = ctx.episodeLabel
      ? ctx.episodeLabel.replace(/^T1(\s*[•·])/i, `T${detectedSeasonNum}$1`)
      : "";
    drawerSubtitle.textContent = fixedHeaderEpLabel ? `Viendo: ${fixedHeaderEpLabel}` : `${seasons.length} temporada${seasons.length > 1 ? "s" : ""}`;

    let seasonsHtml = "";
    if (seasons.length > 1) {
      seasonsHtml = `<div class="nf-drawer-seasons">` + seasons.map((s, idx) => {
        const sNum = s.seasonNumber || idx + 1;
        const activeCls = idx === sIdx ? "is-active" : "";
        return `<button type="button" class="nf-season-pill ${activeCls}" data-season-idx="${idx}">Temporada ${esc(sNum)}</button>`;
      }).join("") + `</div>`;
    }

    const epsHtml = episodes.length === 0
      ? `<div class="nf-drawer-empty">No hay episodios disponibles en esta temporada.</div>`
      : `<div class="nf-drawer-ep-list">` + episodes.map((ep, idx) => {
          const epNum = ep.number || ep.episodeNumber || idx + 1;
          const epId = ep.id || ep.contentId || ep.episodeUrl;
          const epTitle = ep.title || ep.name || `Episodio ${epNum}`;
          const isCurrent = sIdx === (ctx.seasonIdx || 0) && (String(epId) === String(ctx.contentId) || idx === (ctx.epIdx || 0));
          const isWatched = Boolean(epId && watchedMap[epId]);
          const prog = epId && progressMap[epId];
          const pct = (prog && prog.durationSec > 0 && prog.timeSec > 0)
            ? Math.min(100, Math.round((prog.timeSec / prog.durationSec) * 100))
            : 0;
          const thumb = ep.poster || ep.still || ep.image || item.backdrop || item.poster || "";
          const seasonNum = resolveSeasonNumber(activeSeason, sIdx, item, epTitle);

          return `
            <button type="button" class="nf-ep-card ${isCurrent ? "is-current" : ""} ${isWatched ? "is-watched" : ""}" data-ep-idx="${idx}">
              <div class="nf-ep-thumb-wrap">
                ${thumb ? `<img class="nf-ep-thumb" src="${esc(thumb)}" alt="" loading="lazy" />` : `<div class="nf-ep-thumb nf-ep-thumb-fallback">EP ${esc(epNum)}</div>`}
                <span class="nf-ep-play-overlay" aria-hidden="true">${isCurrent ? "●" : "▶"}</span>
                ${pct > 0 ? `<span class="nf-ep-prog-bar"><span style="width:${pct}%"></span></span>` : ""}
              </div>
              <div class="nf-ep-info">
                <div class="nf-ep-meta-row">
                  <span class="nf-ep-num">T${esc(seasonNum)} · Ep. ${esc(epNum)}</span>
                  ${isCurrent ? `<span class="nf-ep-badge is-playing">Reproduciendo</span>` : (isWatched ? `<span class="nf-ep-badge is-done">✓ Visto</span>` : "")}
                </div>
                <strong class="nf-ep-title">${esc(epTitle)}</strong>
                ${ep.synopsis || ep.overview ? `<p class="nf-ep-desc">${esc(ep.synopsis || ep.overview)}</p>` : ""}
              </div>
            </button>
          `;
        }).join("") + `</div>`;

    drawerBody.innerHTML = seasonsHtml + epsHtml;

    drawerBody.querySelectorAll(".nf-season-pill").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        extrasState.drawerSeasonIdx = Number(btn.dataset.seasonIdx) || 0;
        renderEpisodesDrawer();
      });
    });

    drawerBody.querySelectorAll(".nf-ep-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        e.stopPropagation();
        const epIdx = Number(card.dataset.epIdx);
        const ep = episodes[epIdx];
        if (!ep || typeof playPortalVodItem !== "function") return;
        const epNum = ep.number || ep.episodeNumber || epIdx + 1;
        const epId = ep.id || ep.contentId || ep.episodeUrl;
        const seasonNum = resolveSeasonNumber(activeSeason, sIdx, ctx.item, ep.title || ep.name);
        if (typeof state !== "undefined") state.detailSelectedSeasonIdx = sIdx;
        closeDrawer();
        hideUpNextCard();
        playPortalVodItem(ctx.item, epId, `T${seasonNum} • Ep. ${epNum}`, activeSeason.id);
      });
    });

    const currentCard = drawerBody.querySelector(".nf-ep-card.is-current");
    if (currentCard) {
      try { currentCard.scrollIntoView({ block: "center", behavior: "instant" }); } catch (_) {}
    }
  }

  /* =========================================================================
     7. AUDIO & SUBTITLES DRAWER RENDERER
     ========================================================================= */
  function getAvailableTracks() {
    const hls = (typeof state !== "undefined" && state.hlsInstance) || null;
    const audioList = [];
    let activeAudio = -1;

    if (hls && Array.isArray(hls.audioTracks) && hls.audioTracks.length > 0) {
      hls.audioTracks.forEach((tr, i) => {
        audioList.push({ idx: i, label: formatLangLabel(tr, i, "Audio"), source: "hls" });
      });
      activeAudio = typeof hls.audioTrack === "number" ? hls.audioTrack : 0;
    } else if (video.audioTracks && video.audioTracks.length > 0) {
      for (let i = 0; i < video.audioTracks.length; i++) {
        const tr = video.audioTracks[i];
        audioList.push({ idx: i, label: formatLangLabel(tr, i, "Audio"), source: "native" });
        if (tr.enabled) activeAudio = i;
      }
    }

    const subList = [];
    let activeSub = -1;

    if (hls && Array.isArray(hls.subtitleTracks) && hls.subtitleTracks.length > 0) {
      hls.subtitleTracks.forEach((tr, i) => {
        subList.push({ idx: i, label: formatLangLabel(tr, i, "Subtítulo"), source: "hls" });
      });
      activeSub = (hls.subtitleDisplay !== false && typeof hls.subtitleTrack === "number") ? hls.subtitleTrack : -1;
    } else if (video.textTracks && video.textTracks.length > 0) {
      for (let i = 0; i < video.textTracks.length; i++) {
        const tr = video.textTracks[i];
        if (tr.kind === "metadata") continue;
        subList.push({ idx: i, label: formatLangLabel(tr, i, "Subtítulo"), source: "native" });
        if (tr.mode === "showing") activeSub = i;
      }
    }

    return { audioList, activeAudio, subList, activeSub };
  }

  function renderTracksDrawer() {
    drawerTitle.textContent = "Audio y subtítulos";
    drawerSubtitle.textContent = "Selecciona idioma y subtítulos de esta reproducción";

    const { audioList, activeAudio, subList, activeSub } = getAvailableTracks();

    const audioHtml = audioList.length > 0
      ? audioList.map((tr) => `
          <button type="button" class="nf-track-option ${tr.idx === activeAudio ? "is-active" : ""}" data-track-kind="audio" data-track-idx="${tr.idx}" data-track-src="${tr.source}">
            <span class="nf-track-check">${tr.idx === activeAudio ? "✓" : ""}</span>
            <span>${esc(tr.label)}</span>
          </button>
        `).join("")
      : `<div class="nf-track-note">
          <span class="nf-track-check">✓</span>
          <span>Audio principal de la señal (pista única)</span>
        </div>`;

    const subItemsHtml = subList.map((tr) => `
      <button type="button" class="nf-track-option ${tr.idx === activeSub ? "is-active" : ""}" data-track-kind="sub" data-track-idx="${tr.idx}" data-track-src="${tr.source}">
        <span class="nf-track-check">${tr.idx === activeSub ? "✓" : ""}</span>
        <span>${esc(tr.label)}</span>
      </button>
    `).join("");

    const subHtml = `
      <button type="button" class="nf-track-option ${activeSub === -1 ? "is-active" : ""}" data-track-kind="sub" data-track-idx="-1" data-track-src="${subList[0] ? subList[0].source : "hls"}">
        <span class="nf-track-check">${activeSub === -1 ? "✓" : ""}</span>
        <span>Desactivados</span>
      </button>
      ${subItemsHtml || `<p class="nf-track-hint">Esta señal no incluye pistas de subtítulos integradas.</p>`}
    `;

    drawerBody.innerHTML = `
      <div class="nf-tracks-grid">
        <div class="nf-tracks-col">
          <h4 class="nf-tracks-col-title">Audio</h4>
          <div class="nf-tracks-list">${audioHtml}</div>
        </div>
        <div class="nf-tracks-col">
          <h4 class="nf-tracks-col-title">Subtítulos</h4>
          <div class="nf-tracks-list">${subHtml}</div>
        </div>
      </div>
    `;

    drawerBody.querySelectorAll(".nf-track-option").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const kind = btn.dataset.trackKind;
        const idx = Number(btn.dataset.trackIdx);
        const src = btn.dataset.trackSrc;
        const hls = (typeof state !== "undefined" && state.hlsInstance) || null;

        if (kind === "audio") {
          if (src === "hls" && hls) {
            hls.audioTrack = idx;
          } else if (src === "native" && video.audioTracks) {
            for (let i = 0; i < video.audioTracks.length; i++) {
              video.audioTracks[i].enabled = i === idx;
            }
          }
        } else if (kind === "sub") {
          if (src === "hls" && hls) {
            hls.subtitleTrack = idx;
            hls.subtitleDisplay = idx >= 0;
          }
          if (video.textTracks) {
            for (let i = 0; i < video.textTracks.length; i++) {
              video.textTracks[i].mode = (src === "native" && i === idx) ? "showing" : "disabled";
            }
          }
        }
        renderTracksDrawer();
      });
    });
  }

  /* =========================================================================
     8. FULLSCREEN LIVE TV CHANNELS ZAPPER DRAWER
     ========================================================================= */
  function renderLiveChannelsDrawer() {
    const channels = (typeof state !== "undefined" && Array.isArray(state.filteredChannels)) ? state.filteredChannels : [];
    const currentIdx = (typeof state !== "undefined" && typeof state.currentChannelGlobalIndex === "number") ? state.currentChannelGlobalIndex : -1;
    const favs = (typeof state !== "undefined" && Array.isArray(state.favorites)) ? state.favorites : [];

    drawerTitle.textContent = "Canales en Vivo";
    drawerSubtitle.textContent = `${channels.length} canales disponibles`;

    drawerBody.innerHTML = `
      <div class="nf-live-drawer-controls">
        <input type="search" id="nf-live-drawer-search" class="nf-live-drawer-search" placeholder="Buscar canal..." value="${esc(extrasState.liveSearchQuery)}" />
        <div class="nf-live-drawer-tabs">
          <button type="button" class="nf-season-pill ${extrasState.liveFilterMode === "all" ? "is-active" : ""}" data-live-tab="all">Todos</button>
          <button type="button" class="nf-season-pill ${extrasState.liveFilterMode === "favs" ? "is-active" : ""}" data-live-tab="favs">★ Favoritos</button>
        </div>
      </div>
      <div id="nf-live-drawer-list" class="nf-live-drawer-list"></div>
    `;

    const listEl = document.getElementById("nf-live-drawer-list");
    const searchEl = document.getElementById("nf-live-drawer-search");

    function renderRows() {
      const q = (extrasState.liveSearchQuery || "").trim().toLowerCase();
      const filtered = [];
      for (let i = 0; i < channels.length; i++) {
        const ch = channels[i];
        if (!ch || ch.isVod) continue;
        if (extrasState.liveFilterMode === "favs" && !favs.includes(ch.id)) continue;
        if (q && !(String(ch.name || "").toLowerCase().includes(q) || String(ch.number || "").includes(q))) continue;
        filtered.push({ ch, globalIdx: i });
        if (filtered.length >= 120) break;
      }

      if (filtered.length === 0) {
        listEl.innerHTML = `<div class="nf-drawer-empty">${extrasState.liveFilterMode === "favs" ? "Aún no tienes canales favoritos en esta lista." : "No se encontraron canales con ese nombre."}</div>`;
        return;
      }

      listEl.innerHTML = filtered.map(({ ch, globalIdx }) => {
        const isCurrent = globalIdx === currentIdx;
        const isFav = favs.includes(ch.id);
        const logoHtml = ch.logo
          ? `<img class="nf-live-row-logo" src="${esc(ch.logo)}" alt="" loading="lazy" onerror="this.style.display='none'" />`
          : `<span class="nf-live-row-logo nf-live-row-logo-fallback">TV</span>`;
        return `
          <button type="button" class="nf-live-row ${isCurrent ? "is-current" : ""}" data-ch-idx="${globalIdx}">
            <span class="nf-live-row-num">${esc(ch.number || String(globalIdx + 1).padStart(2, "0"))}</span>
            ${logoHtml}
            <span class="nf-live-row-name">${esc(ch.name)}</span>
            ${isFav ? `<span class="nf-live-row-fav" aria-label="Favorito">★</span>` : ""}
            ${isCurrent ? `<span class="nf-ep-badge is-playing">En vivo</span>` : ""}
          </button>
        `;
      }).join("");

      listEl.querySelectorAll(".nf-live-row").forEach((row) => {
        row.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = Number(row.dataset.chIdx);
          closeDrawer();
          if (typeof window.playChannelAtGlobalIndex === "function") {
            window.playChannelAtGlobalIndex(idx, typeof state !== "undefined" && state.corsMode === "always");
          }
        });
      });

      const activeRow = listEl.querySelector(".nf-live-row.is-current");
      if (activeRow && !q) {
        try { activeRow.scrollIntoView({ block: "center", behavior: "instant" }); } catch (_) {}
      }
    }

    renderRows();

    if (searchEl) {
      searchEl.addEventListener("input", () => {
        extrasState.liveSearchQuery = searchEl.value;
        renderRows();
      });
      searchEl.addEventListener("click", (e) => e.stopPropagation());
    }

    drawerBody.querySelectorAll("[data-live-tab]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        extrasState.liveFilterMode = btn.dataset.liveTab;
        drawerBody.querySelectorAll("[data-live-tab]").forEach((b) => b.classList.toggle("is-active", b === btn));
        renderRows();
      });
    });
  }

  /* =========================================================================
     9. SKIP INTRO & UP-NEXT COUNTDOWN LOGIC
     ========================================================================= */
  function stopUpNextTimer() {
    if (extrasState.upNextInterval) {
      clearInterval(extrasState.upNextInterval);
      extrasState.upNextInterval = null;
    }
  }

  function hideUpNextCard() {
    stopUpNextTimer();
    upNextCard.classList.add("hidden");
  }

  function showUpNextCard(nextInfo, contentKey, initialSeconds) {
    if (!upNextCard.classList.contains("hidden")) return;
    const thumbEl = document.getElementById("nf-upnext-thumb");
    const labelEl = document.getElementById("nf-upnext-label");
    const titleEl = document.getElementById("nf-upnext-title");
    const badgeEl = document.getElementById("nf-upnext-countdown-badge");

    if (thumbEl) {
      if (nextInfo.thumb) {
        thumbEl.src = nextInfo.thumb;
        thumbEl.classList.remove("hidden");
      } else {
        thumbEl.classList.add("hidden");
      }
    }
    if (labelEl) labelEl.textContent = nextInfo.label;
    if (titleEl) titleEl.textContent = nextInfo.title;

    extrasState.upNextCountdown = Math.max(3, Math.round(initialSeconds || 12));
    if (badgeEl) badgeEl.textContent = `${extrasState.upNextCountdown}s`;
    upNextCard.classList.remove("hidden");

    stopUpNextTimer();
    extrasState.upNextInterval = setInterval(() => {
      if (overlay.classList.contains("hidden") || video.paused || extrasState.activeDrawer) return;
      const curNow = typeof window.getEffectiveVodCurrentTime === "function" ? window.getEffectiveVodCurrentTime() : (video.currentTime || 0);
      const durNow = typeof window.getEffectiveVodDuration === "function" ? window.getEffectiveVodDuration() : (video.duration || 0);
      const remNow = (durNow > 0 && curNow > 0) ? Math.max(0, Math.ceil(durNow - curNow)) : Math.max(0, extrasState.upNextCountdown - 1);
      // Si el usuario retrocedió el video o la duración creció, ocultar sin saltar
      if (durNow > 0 && remNow > 22) {
        hideUpNextCard();
        return;
      }
      extrasState.upNextCountdown = remNow;
      if (badgeEl) badgeEl.textContent = `${remNow}s`;
      if (remNow <= 1) {
        stopUpNextTimer();
        if (extrasState.upNextTriggeredFor !== contentKey) {
          extrasState.upNextTriggeredFor = contentKey;
          hideUpNextCard();
          if (typeof window.tryAutoPlayNextEpisode === "function") {
            window.tryAutoPlayNextEpisode();
          }
        }
      }
    }, 1000);
  }

  function fetchRealIntroForCurrent(contentKey) {
    extrasState.introSegment = null;
    extrasState.introLookupFor = contentKey;
    if (!isSeriesActive() || typeof callLocalXuperService !== "function") return;
    const ctx = getCtx();
    const seasons = getSeasons();
    if (!ctx || !ctx.item) return;
    const sIdx = Math.max(0, Math.min(ctx.seasonIdx || 0, seasons.length - 1));
    const seasonObj = seasons[sIdx];
    const eps = (seasonObj && Array.isArray(seasonObj.episodes)) ? seasonObj.episodes : [];
    const epObj = eps[ctx.epIdx || 0] || null;
    const seasonNum = Number((seasonObj && seasonObj.seasonNumber) || sIdx + 1) || 1;
    const epNum = Number((epObj && (epObj.number || epObj.episodeNumber)) || ((ctx.epIdx || 0) + 1)) || 1;
    const title = String(ctx.item.alias || ctx.item.name || ctx.item.title || "").trim();
    if (!title) return;

    callLocalXuperService("skipIntro", {
      title,
      year: ctx.item.year || "",
      season: seasonNum,
      episode: epNum
    }, { timeoutMs: 6000 })
      .then((res) => {
        if (extrasState.lastContentKey !== contentKey) return;
        if (res && res.returnValue && res.hasIntro && typeof res.startSec === "number" && typeof res.endSec === "number") {
          extrasState.introSegment = { startSec: res.startSec, endSec: res.endSec };
        } else {
          extrasState.introSegment = null;
        }
      })
      .catch(() => {});
  }

  function onTimeUpdate(cur, dur, isLive) {
    syncActionButtons();
    if (overlay.classList.contains("hidden") || isLive || document.getElementById("vod-embed-bar")) {
      skipIntroBtn.classList.add("hidden");
      hideUpNextCard();
      return;
    }

    const contentKey = getContentKey();
    if (contentKey !== extrasState.lastContentKey) {
      extrasState.lastContentKey = contentKey;
      extrasState.introSegment = null;
      hideUpNextCard();
      if (contentKey && isSeriesActive()) {
        fetchRealIntroForCurrent(contentKey);
      }
    }

    const series = isSeriesActive();
    const intro = extrasState.introSegment;
    // Skip Intro: SOLO visible en series con intro real verificado por IntroDB
    const showSkip = Boolean(
      series &&
      intro &&
      cur >= intro.startSec &&
      cur < intro.endSec - 1 &&
      extrasState.skipIntroDismissedFor !== contentKey &&
      !extrasState.activeDrawer
    );
    skipIntroBtn.classList.toggle("hidden", !showSkip);

    // Up-Next Card: solo en los últimos 15s reales del episodio (>= 92% visto y >= 5 min)
    const nextInfo = series && typeof window.getNextSeriesEpisodeInfo === "function"
      ? window.getNextSeriesEpisodeInfo()
      : null;
    const remaining = (dur > 0 && cur > 0) ? (dur - cur) : 9999;
    const progressRatio = (dur > 0 && cur > 0) ? (cur / dur) : 0;
    if (
      nextInfo &&
      !video.seeking &&
      dur >= 300 &&
      progressRatio >= 0.92 &&
      remaining <= 15 &&
      remaining > 1 &&
      extrasState.upNextDismissedFor !== contentKey &&
      extrasState.upNextTriggeredFor !== contentKey &&
      !extrasState.activeDrawer
    ) {
      showUpNextCard(nextInfo, contentKey, remaining);
    } else if (remaining > 20) {
      hideUpNextCard();
    }
  }

  function onClose() {
    closeDrawer();
    hideUpNextCard();
    skipIntroBtn.classList.add("hidden");
    extrasState.lastContentKey = "";
    try { video.playbackRate = 1; } catch (_) {}
    syncSpeedLabel();
  }

  function onTracksUpdated() {
    if (extrasState.activeDrawer === "tracks") {
      renderTracksDrawer();
    }
  }

  /* =========================================================================
     10. EVENT BINDINGS
     ========================================================================= */
  if (btnEpisodes) {
    btnEpisodes.addEventListener("click", (e) => {
      e.stopPropagation();
      openDrawer("episodes");
    });
  }

  if (btnNextEp) {
    btnNextEp.addEventListener("click", (e) => {
      e.stopPropagation();
      closeDrawer();
      hideUpNextCard();
      if (typeof window.tryAutoPlayNextEpisode === "function") {
        window.tryAutoPlayNextEpisode();
      }
    });
  }

  if (btnTracks) {
    btnTracks.addEventListener("click", (e) => {
      e.stopPropagation();
      openDrawer("tracks");
    });
  }

  if (btnLiveChannels) {
    btnLiveChannels.addEventListener("click", (e) => {
      e.stopPropagation();
      openDrawer("live");
    });
  }

  if (btnLivePrev) {
    btnLivePrev.addEventListener("click", (e) => {
      e.stopPropagation();
      if (typeof window.executePlayerAction === "function") window.executePlayerAction("prev-channel");
    });
  }

  if (btnLiveNext) {
    btnLiveNext.addEventListener("click", (e) => {
      e.stopPropagation();
      if (typeof window.executePlayerAction === "function") window.executePlayerAction("next-channel");
    });
  }

  if (btnSpeed) {
    btnSpeed.addEventListener("click", (e) => {
      e.stopPropagation();
      const curRate = Number(video.playbackRate) || 1;
      const idx = SPEED_STEPS.indexOf(curRate);
      const nextRate = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
      try { video.playbackRate = nextRate; } catch (_) {}
      syncSpeedLabel();
      if (typeof window.showOsdTemporarily === "function") window.showOsdTemporarily();
    });
  }

  if (btnPip) {
    btnPip.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === "function") {
          await video.requestPictureInPicture();
        } else if (typeof video.webkitSetPresentationMode === "function") {
          const nextMode = video.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture";
          video.webkitSetPresentationMode(nextMode);
        }
      } catch (_) {}
    });
  }

  skipIntroBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const intro = extrasState.introSegment;
    extrasState.skipIntroDismissedFor = getContentKey();
    skipIntroBtn.classList.add("hidden");
    if (!intro || typeof intro.endSec !== "number") return;
    if (typeof window.seekToVodSecond === "function") {
      window.seekToVodSecond(intro.endSec);
    } else {
      try { video.currentTime = intro.endSec; } catch (_) {}
    }
  });

  const btnUpNextPlay = document.getElementById("btn-nf-upnext-play");
  const btnUpNextCancel = document.getElementById("btn-nf-upnext-cancel");
  if (btnUpNextPlay) {
    btnUpNextPlay.addEventListener("click", (e) => {
      e.stopPropagation();
      extrasState.upNextTriggeredFor = getContentKey();
      hideUpNextCard();
      if (typeof window.tryAutoPlayNextEpisode === "function") window.tryAutoPlayNextEpisode();
    });
  }
  if (btnUpNextCancel) {
    btnUpNextCancel.addEventListener("click", (e) => {
      e.stopPropagation();
      extrasState.upNextDismissedFor = getContentKey();
      hideUpNextCard();
    });
  }

  if (drawerCloseBtn) {
    drawerCloseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      closeDrawer();
    });
  }

  drawerBackdrop.addEventListener("click", (e) => {
    e.stopPropagation();
    if (e.target === drawerBackdrop) {
      closeDrawer();
    }
  });
  drawerPanel.addEventListener("click", (e) => e.stopPropagation());
  drawerPanel.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  upNextCard.addEventListener("click", (e) => e.stopPropagation());
  upNextCard.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && extrasState.activeDrawer) {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeDrawer();
    }
  }, true);

  if (typeof MutationObserver !== "undefined") {
    new MutationObserver(() => {
      if (overlay.classList.contains("hidden")) {
        onClose();
      } else {
        syncActionButtons();
      }
    }).observe(overlay, { attributes: true, attributeFilter: ["class"] });
  }

  window.nfPlayerExtras = {
    onTimeUpdate,
    onClose,
    onTracksUpdated,
    syncActionButtons,
    openDrawer,
    closeDrawer
  };
})();

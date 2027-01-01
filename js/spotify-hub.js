(function () {
  "use strict";

  const CURATED_PLAYLISTS = [
    { id: "37i9dQZF1DX10zKzsJ2jva", name: "Viva Latino", subtitle: "Éxitos latinos del momento", tag: "Latino" },
    { id: "37i9dQZF1DXcBWIGoYBM5M", name: "Today's Top Hits", subtitle: "Lo más escuchado en el mundo", tag: "Global" },
    { id: "37i9dQZF1DXbTxeAdrVG2l", name: "All Out 90s", subtitle: "Clásicos inolvidables de los 90", tag: "Clásicos" },
    { id: "37i9dQZF1DWWQRwui0ExPn", name: "Lofi Beats", subtitle: "Música chill para relajarse o estudiar", tag: "Chill" },
    { id: "37i9dQZF1DX76Wlfdnj7AP", name: "Beast Mode", subtitle: "Energía al máximo para entrenar", tag: "Gym" },
    { id: "37i9dQZF1DWXRqgorJj26U", name: "Rock Classics", subtitle: "Himnos del rock de todos los tiempos", tag: "Rock" }
  ];

  const spState = {
    initialized: false,
    configured: false,
    connected: false,
    isPremium: false,
    user: null,
    redirectUri: "",
    activeTab: "discover", // discover | playlists | liked | recent | search
    tracks: [],
    playlists: [],
    searchQuery: "",
    sdkPlayer: null,
    sdkDeviceId: "",
    sdkReady: false,
    currentTrack: null,
    isPaused: true
  };

  function getApiBase() {
    if (typeof window.getBackendBaseUrl === "function") {
      return String(window.getBackendBaseUrl() || "").replace(/\/$/, "");
    }
    return "";
  }

  async function spFetch(path, options) {
    const url = `${getApiBase()}${path}`;
    const res = await fetch(url, { credentials: "include", ...(options || {}) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data && data.error) || `HTTP ${res.status}`);
    }
    return data;
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function ensurePanelDom() {
    let panel = document.getElementById("spotify-hub-panel");
    if (panel) return panel;

    const mainEl = document.getElementById("content-scroll") || document.querySelector(".xuper-main");
    if (!mainEl) return null;

    panel = document.createElement("section");
    panel.id = "spotify-hub-panel";
    panel.className = "sp-hub-panel hidden";
    panel.setAttribute("aria-label", "Spotify en KOVA PLAY");
    panel.innerHTML = `
      <div class="sp-hub-header">
        <div class="sp-hub-brand">
          <span class="sp-hub-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.58 14.42a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.56-1.15a.75.75 0 0 1-.34-1.46c4.58-1.05 8.51-.6 11.68 1.33a.75.75 0 0 1 .25 1.03zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.23-1.99-8.15-2.56-11.97-1.4a.94.94 0 0 1-.55-1.8c4.37-1.33 9.79-.68 13.5 1.6a.94.94 0 0 1 .31 1.29zm.13-3.41c-3.87-2.3-10.26-2.51-13.95-1.39a1.12 1.12 0 1 1-.65-2.15c4.24-1.29 11.3-1.04 15.75 1.6a1.12 1.12 0 0 1-1.15 1.94z"/></svg>
          </span>
          <div>
            <h2 class="sp-hub-title">Spotify</h2>
            <span id="sp-hub-status-sub" class="sp-hub-sub">Escucha playlists y conecta tu cuenta</span>
          </div>
        </div>

        <form id="sp-search-form" class="sp-search-form" role="search">
          <input type="search" id="sp-search-input" class="sp-search-input" placeholder="Buscar canciones, artistas o playlists..." autocomplete="off" />
          <button type="submit" class="sp-search-btn">Buscar</button>
        </form>

        <div id="sp-account-area" class="sp-account-area"></div>
      </div>

      <div id="sp-tabs-bar" class="sp-tabs-bar" role="tablist">
        <button type="button" class="sp-tab-pill is-active" data-sp-tab="discover">Explorar</button>
        <button type="button" class="sp-tab-pill" data-sp-tab="playlists">Mis Playlists</button>
        <button type="button" class="sp-tab-pill" data-sp-tab="liked">Me gusta</button>
        <button type="button" class="sp-tab-pill" data-sp-tab="recent">Recientes</button>
      </div>

      <div id="sp-hub-content" class="sp-hub-content"></div>
    `;

    const ytPanel = document.getElementById("youtube-hub-panel");
    const livePanel = document.getElementById("live-tv-panel");
    const anchor = ytPanel || livePanel;
    if (anchor && anchor.parentNode === mainEl) {
      mainEl.insertBefore(panel, anchor.nextSibling);
    } else {
      mainEl.appendChild(panel);
    }

    // Persistent Bottom Mini-Player Dock (works for both Premium SDK & Spotify Embed)
    if (!document.getElementById("sp-mini-dock")) {
      const dock = document.createElement("div");
      dock.id = "sp-mini-dock";
      dock.className = "sp-mini-dock hidden";
      dock.innerHTML = `
        <div id="sp-sdk-bar" class="sp-sdk-bar hidden">
          <img id="sp-sdk-art" class="sp-sdk-art" src="" alt="" />
          <div class="sp-sdk-meta">
            <strong id="sp-sdk-title">Spotify</strong>
            <span id="sp-sdk-artist"></span>
          </div>
          <div class="sp-sdk-controls">
            <button type="button" id="btn-sp-prev" class="sp-ctrl-btn" aria-label="Anterior">◀</button>
            <button type="button" id="btn-sp-playpause" class="sp-ctrl-btn is-primary" aria-label="Reproducir o pausar">▶</button>
            <button type="button" id="btn-sp-next" class="sp-ctrl-btn" aria-label="Siguiente">▶▶</button>
          </div>
          <button type="button" id="btn-sp-dock-close-sdk" class="sp-dock-close" aria-label="Cerrar reproductor">✕</button>
        </div>
        <div id="sp-embed-wrap" class="sp-embed-wrap hidden">
          <iframe id="sp-embed-iframe" class="sp-embed-iframe" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>
          <button type="button" id="btn-sp-dock-close-embed" class="sp-dock-close" aria-label="Cerrar reproductor">✕</button>
        </div>
      `;
      document.body.appendChild(dock);

      document.getElementById("btn-sp-dock-close-sdk").addEventListener("click", closeSpDock);
      document.getElementById("btn-sp-dock-close-embed").addEventListener("click", closeSpDock);
      document.getElementById("btn-sp-playpause").addEventListener("click", () => {
        if (spState.sdkPlayer) spState.sdkPlayer.togglePlay().catch(() => {});
      });
      document.getElementById("btn-sp-prev").addEventListener("click", () => {
        if (spState.sdkPlayer) spState.sdkPlayer.previousTrack().catch(() => {});
      });
      document.getElementById("btn-sp-next").addEventListener("click", () => {
        if (spState.sdkPlayer) spState.sdkPlayer.nextTrack().catch(() => {});
      });
    }

    // Sleek OLED Spotify Connect Sheet
    if (!document.getElementById("sp-oauth-modal")) {
      const modal = document.createElement("div");
      modal.id = "sp-oauth-modal";
      modal.className = "yt-connect-backdrop hidden";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.innerHTML = `
        <div class="yt-connect-sheet">
          <button type="button" id="btn-sp-close-oauth-x" class="yt-connect-close" aria-label="Cerrar">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>

          <div class="yt-connect-hero">
            <div class="yt-connect-icons" aria-hidden="true">
              <span class="yt-connect-badge is-sp">
                <svg viewBox="0 0 24 24" width="24" height="24"><path fill="#0b0d13" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.58 14.42a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.56-1.15a.75.75 0 0 1-.34-1.46c4.58-1.05 8.51-.6 11.68 1.33a.75.75 0 0 1 .25 1.03zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.23-1.99-8.15-2.56-11.97-1.4a.94.94 0 0 1-.55-1.8c4.37-1.33 9.79-.68 13.5 1.6a.94.94 0 0 1 .31 1.29zm.13-3.41c-3.87-2.3-10.26-2.51-13.95-1.39a1.12 1.12 0 1 1-.65-2.15c4.24-1.29 11.3-1.04 15.75 1.6a1.12 1.12 0 0 1-1.15 1.94z"/></svg>
              </span>
            </div>
            <h2 class="yt-connect-title">Conecta tu cuenta de Spotify</h2>
            <p class="yt-connect-subtitle">Accede a tus playlists, canciones favoritas y reproductor integrado en KOVA PLAY.</p>
          </div>

          <div class="yt-connect-perks">
            <span class="yt-perk-chip">✓ Mis Playlists</span>
            <span class="yt-perk-chip">✓ Me gusta</span>
            <span class="yt-perk-chip">✓ Buscador</span>
            <span class="yt-perk-chip">✓ SDK Premium</span>
          </div>

          <div class="yt-connect-setup-card">
            <div class="yt-connect-setup-head">
              <span>Credenciales de Spotify (configuración única)</span>
              <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener noreferrer" class="yt-connect-ext-link">Spotify Dashboard ↗</a>
            </div>

            <div class="yt-connect-uri-row">
              <div class="yt-connect-uri-text">
                <span class="yt-connect-field-hint">Redirect URI autorizada</span>
                <code id="sp-oauth-redirect-uri">http://localhost:8090/api/spotify/auth/callback</code>
              </div>
              <button type="button" id="btn-sp-copy-uri" class="yt-connect-copy-btn">Copiar</button>
            </div>

            <div class="yt-connect-fields">
              <div class="yt-connect-field">
                <label for="sp-client-id-input">Client ID</label>
                <input type="text" id="sp-client-id-input" class="yt-connect-input" placeholder="32 caracteres hexadecimales" autocomplete="off" />
              </div>
              <div class="yt-connect-field">
                <label for="sp-client-secret-input">Client Secret</label>
                <div class="yt-secret-wrap">
                  <input type="password" id="sp-client-secret-input" class="yt-connect-input" placeholder="Client Secret de tu app Spotify" autocomplete="off" />
                  <button type="button" id="btn-sp-toggle-secret" class="yt-secret-toggle">Mostrar</button>
                </div>
              </div>
            </div>
          </div>

          <div id="sp-oauth-feedback" class="yt-connect-feedback hidden" role="status"></div>

          <div class="yt-connect-footer">
            <button type="button" id="btn-sp-save-oauth" class="sp-connect-primary-btn">Continuar con Spotify</button>
            <button type="button" id="btn-sp-close-oauth" class="yt-connect-ghost-btn">Ahora no</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const closeModal = () => modal.classList.add("hidden");
      document.getElementById("btn-sp-close-oauth").addEventListener("click", closeModal);
      document.getElementById("btn-sp-close-oauth-x").addEventListener("click", closeModal);
      modal.addEventListener("click", (e) => { if (e.target === modal) closeModal(); });

      const copyBtn = document.getElementById("btn-sp-copy-uri");
      copyBtn.addEventListener("click", () => {
        const uri = (document.getElementById("sp-oauth-redirect-uri") || {}).textContent || "";
        if (navigator.clipboard && uri) navigator.clipboard.writeText(uri).catch(() => {});
        copyBtn.textContent = "✓ Copiado";
        copyBtn.classList.add("is-copied");
        setTimeout(() => { copyBtn.textContent = "Copiar"; copyBtn.classList.remove("is-copied"); }, 1800);
      });

      const toggleSec = document.getElementById("btn-sp-toggle-secret");
      const secInput = document.getElementById("sp-client-secret-input");
      toggleSec.addEventListener("click", () => {
        const isP = secInput.type === "password";
        secInput.type = isP ? "text" : "password";
        toggleSec.textContent = isP ? "Ocultar" : "Mostrar";
      });

      document.getElementById("btn-sp-save-oauth").addEventListener("click", async () => {
        const clientId = document.getElementById("sp-client-id-input").value.trim();
        const clientSecret = document.getElementById("sp-client-secret-input").value.trim();
        const fb = document.getElementById("sp-oauth-feedback");
        const setFb = (m, err) => {
          fb.textContent = m;
          fb.classList.toggle("is-error", Boolean(err));
          fb.classList.remove("hidden");
        };
        if (!clientId || !clientSecret) {
          setFb("Pega tu Client ID y Client Secret de Spotify Dashboard.", true);
          return;
        }
        setFb("Guardando credenciales...", false);
        try {
          await spFetch("/api/spotify/config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ clientId, clientSecret })
          });
          spState.configured = true;
          modal.classList.add("hidden");
          startSpotifyLogin();
        } catch (err) {
          setFb(err.message || "Error guardando configuración.", true);
        }
      });
    }

    // Bind hub events
    const form = document.getElementById("sp-search-form");
    const input = document.getElementById("sp-search-input");
    if (form && input) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const q = input.value.trim();
        if (!q) return;
        spState.searchQuery = q;
        selectSpTab("search");
      });
    }

    panel.querySelectorAll("[data-sp-tab]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        selectSpTab(btn.dataset.spTab);
      });
    });

    window.addEventListener("message", (ev) => {
      if (ev && ev.data && ev.data.type === "kova-sp-auth" && ev.data.ok) {
        refreshSpotifyStatus().then(() => selectSpTab("playlists"));
      }
    });

    return panel;
  }

  function renderAccountArea() {
    const area = document.getElementById("sp-account-area");
    const sub = document.getElementById("sp-hub-status-sub");
    if (!area) return;

    if (spState.connected && spState.user) {
      const plan = spState.isPremium ? "Premium" : "Free";
      if (sub) sub.textContent = `${spState.user.name} · Spotify ${plan}`;
      area.innerHTML = `
        <div class="yt-user-chip">
          ${spState.user.picture ? `<img class="yt-user-avatar" src="${esc(spState.user.picture)}" alt="" />` : `<span class="yt-user-avatar" style="background:#1db954;color:#090b10;">S</span>`}
          <span class="yt-user-name">${esc(spState.user.name)}</span>
          <span class="sp-plan-badge ${spState.isPremium ? "is-premium" : ""}">${plan}</span>
        </div>
        <button type="button" id="btn-sp-logout" class="yt-account-btn is-ghost">Salir</button>
      `;
      document.getElementById("btn-sp-logout").addEventListener("click", async () => {
        await spFetch("/api/spotify/auth/logout", { method: "POST" }).catch(() => {});
        spState.connected = false;
        spState.user = null;
        spState.isPremium = false;
        closeSpDock();
        renderAccountArea();
        selectSpTab("discover");
      });
      return;
    }

    if (sub) sub.textContent = "Reproduce playlists al instante o conecta tu cuenta";
    area.innerHTML = `
      <button type="button" id="btn-sp-login" class="sp-account-btn">
        <span>${spState.configured ? "Iniciar sesión con Spotify" : "Conectar Spotify"}</span>
      </button>
    `;
    document.getElementById("btn-sp-login").addEventListener("click", () => {
      if (spState.configured) startSpotifyLogin();
      else openSpOAuthModal();
    });
  }

  function openSpOAuthModal() {
    const modal = document.getElementById("sp-oauth-modal");
    const uriEl = document.getElementById("sp-oauth-redirect-uri");
    if (uriEl && spState.redirectUri) uriEl.textContent = spState.redirectUri;
    if (modal) modal.classList.remove("hidden");
  }

  function startSpotifyLogin() {
    const url = `${getApiBase()}/api/spotify/auth/start`;
    const isMobile = window.matchMedia && window.matchMedia("(max-width: 900px)").matches;
    if (isMobile) {
      window.location.href = url;
    } else {
      const w = 520;
      const h = 680;
      const left = Math.max(0, (window.screen.width - w) / 2);
      const top = Math.max(0, (window.screen.height - h) / 2);
      window.open(url, "kova_sp_auth", `width=${w},height=${h},left=${left},top=${top}`);
    }
  }

  async function initSpotifyWebPlaybackSdk() {
    if (!spState.connected || !spState.isPremium || spState.sdkReady) return;
    if (!window.Spotify && !document.getElementById("spotify-sdk-script")) {
      window.onSpotifyWebPlaybackSDKReady = () => createSdkPlayer();
      const s = document.createElement("script");
      s.id = "spotify-sdk-script";
      s.src = "https://sdk.scdn.co/spotify-player.js";
      document.head.appendChild(s);
    } else if (window.Spotify) {
      createSdkPlayer();
    }
  }

  function createSdkPlayer() {
    if (!window.Spotify || spState.sdkPlayer) return;
    const player = new window.Spotify.Player({
      name: "KOVA PLAY Web",
      getOAuthToken: (cb) => {
        spFetch("/api/spotify/token")
          .then((r) => cb(r.accessToken || ""))
          .catch(() => cb(""));
      },
      volume: 0.8
    });
    player.addListener("ready", ({ device_id }) => {
      spState.sdkDeviceId = device_id;
      spState.sdkReady = true;
    });
    player.addListener("player_state_changed", (st) => {
      if (!st || !st.track_window || !st.track_window.current_track) return;
      const tr = st.track_window.current_track;
      spState.isPaused = Boolean(st.paused);
      const art = (tr.album && tr.album.images && tr.album.images[0] && tr.album.images[0].url) || "";
      const artists = (tr.artists || []).map((a) => a.name).join(", ");
      const artEl = document.getElementById("sp-sdk-art");
      const titleEl = document.getElementById("sp-sdk-title");
      const artistEl = document.getElementById("sp-sdk-artist");
      const ppBtn = document.getElementById("btn-sp-playpause");
      if (artEl && art) artEl.src = art;
      if (titleEl) titleEl.textContent = tr.name || "Spotify";
      if (artistEl) artistEl.textContent = artists;
      if (ppBtn) ppBtn.textContent = spState.isPaused ? "▶" : "❚❚";
    });
    player.connect();
    spState.sdkPlayer = player;
  }

  async function playSpotifyUri(kind, id, uri) {
    const dock = document.getElementById("sp-mini-dock");
    const sdkBar = document.getElementById("sp-sdk-bar");
    const embedWrap = document.getElementById("sp-embed-wrap");
    const iframe = document.getElementById("sp-embed-iframe");
    if (!dock) return;

    // Premium full playback via SDK
    if (spState.isPremium && spState.sdkReady && spState.sdkDeviceId && uri) {
      try {
        const tok = await spFetch("/api/spotify/token");
        const body = kind === "track" ? { uris: [uri] } : { context_uri: uri };
        const pRes = await fetch(`https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(spState.sdkDeviceId)}`, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${tok.accessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(body)
        });
        if (pRes.ok || pRes.status === 204) {
          dock.classList.remove("hidden");
          sdkBar.classList.remove("hidden");
          embedWrap.classList.add("hidden");
          return;
        }
      } catch { /* fall back to embed */ }
    }

    // Universal Spotify Embed Player (works for Free & Guest!)
    if (iframe) {
      iframe.src = `https://open.spotify.com/embed/${encodeURIComponent(kind)}/${encodeURIComponent(id)}?utm_source=generator&theme=0`;
    }
    dock.classList.remove("hidden");
    sdkBar.classList.add("hidden");
    embedWrap.classList.remove("hidden");
  }

  function closeSpDock() {
    const dock = document.getElementById("sp-mini-dock");
    const iframe = document.getElementById("sp-embed-iframe");
    if (spState.sdkPlayer) {
      try { spState.sdkPlayer.pause(); } catch (_) {}
    }
    if (iframe) iframe.src = "about:blank";
    if (dock) dock.classList.add("hidden");
  }

  async function refreshSpotifyStatus() {
    try {
      const st = await spFetch("/api/spotify/status");
      spState.configured = Boolean(st.configured);
      spState.connected = Boolean(st.connected);
      spState.isPremium = Boolean(st.isPremium);
      spState.user = st.user || null;
      spState.redirectUri = st.redirectUri || `${location.origin}/api/spotify/auth/callback`;
    } catch {
      spState.configured = false;
      spState.connected = false;
      spState.isPremium = false;
      spState.user = null;
    }
    renderAccountArea();
    if (spState.connected && spState.isPremium) initSpotifyWebPlaybackSdk();
  }

  function renderLoading(msg) {
    const content = document.getElementById("sp-hub-content");
    if (content) content.innerHTML = `<div class="yt-hub-state"><div class="spinner" style="margin:0 auto 12px;"></div><p>${esc(msg || "Cargando Spotify...")}</p></div>`;
  }

  function renderLoginPrompt(label) {
    const content = document.getElementById("sp-hub-content");
    if (!content) return;
    content.innerHTML = `
      <div class="yt-hub-state yt-login-cta">
        <h3>Conecta tu cuenta de Spotify para ver ${esc(label)}</h3>
        <p>Inicia sesión con Spotify para explorar tus playlists, canciones favoritas y escuchar música directamente en KOVA PLAY.</p>
        <button type="button" id="btn-sp-cta-login" class="sp-account-btn">${spState.configured ? "Iniciar sesión con Spotify" : "Conectar Spotify"}</button>
      </div>
    `;
    document.getElementById("btn-sp-cta-login").addEventListener("click", () => {
      if (spState.configured) startSpotifyLogin();
      else openSpOAuthModal();
    });
  }

  function renderDiscoverCurated() {
    const content = document.getElementById("sp-hub-content");
    if (!content) return;
    content.innerHTML = `
      <div class="yt-section-heading">Playlists destacadas — reproduce al instante</div>
      <div class="sp-curated-grid">
        ${CURATED_PLAYLISTS.map((pl, i) => `
          <button type="button" class="sp-curated-card" data-curated-idx="${i}">
            <span class="sp-curated-tag">${esc(pl.tag)}</span>
            <strong class="sp-curated-title">${esc(pl.name)}</strong>
            <span class="sp-curated-sub">${esc(pl.subtitle)}</span>
            <span class="sp-curated-play">▶ Reproducir</span>
          </button>
        `).join("")}
      </div>
    `;
    content.querySelectorAll(".sp-curated-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pl = CURATED_PLAYLISTS[Number(btn.dataset.curatedIdx)];
        if (pl) playSpotifyUri("playlist", pl.id, `spotify:playlist:${pl.id}`);
      });
    });
  }

  function renderTracksList(tracks, heading) {
    const content = document.getElementById("sp-hub-content");
    if (!content) return;
    spState.tracks = tracks || [];
    if (!spState.tracks.length) {
      content.innerHTML = `<div class="yt-hub-state"><p>No se encontraron canciones.</p></div>`;
      return;
    }
    content.innerHTML = (heading ? `<div class="yt-section-heading">${esc(heading)}</div>` : "") +
      `<div class="sp-track-list">` +
      spState.tracks.map((tr, i) => `
        <button type="button" class="sp-track-row" data-tr-idx="${i}">
          <span class="sp-track-num">${i + 1}</span>
          ${tr.image ? `<img class="sp-track-art" src="${esc(tr.image)}" alt="" loading="lazy" />` : `<span class="sp-track-art sp-art-fb">♫</span>`}
          <div class="sp-track-info">
            <strong>${esc(tr.name)}</strong>
            <span>${esc(tr.artists)}${tr.album ? ` · ${esc(tr.album)}` : ""}</span>
          </div>
          <span class="sp-track-dur">${esc(tr.durationText)}</span>
        </button>
      `).join("") + `</div>`;

    content.querySelectorAll(".sp-track-row").forEach((row) => {
      row.addEventListener("click", () => {
        const tr = spState.tracks[Number(row.dataset.trIdx)];
        if (tr) playSpotifyUri("track", tr.id, tr.uri);
      });
    });
  }

  function renderPlaylistsGrid(playlists) {
    const content = document.getElementById("sp-hub-content");
    if (!content) return;
    if (!playlists.length) {
      content.innerHTML = `<div class="yt-hub-state"><p>No tienes playlists en esta cuenta.</p></div>`;
      return;
    }
    content.innerHTML = `<div class="sp-playlists-grid">` + playlists.map((pl, i) => `
      <button type="button" class="sp-playlist-card" data-pl-idx="${i}">
        <div class="sp-pl-art-wrap">
          ${pl.image ? `<img src="${esc(pl.image)}" alt="" loading="lazy" />` : `<div class="sp-pl-art-fb">♫</div>`}
          <span class="sp-pl-play-fab" aria-hidden="true">▶</span>
        </div>
        <strong class="sp-pl-name">${esc(pl.name)}</strong>
        <span class="sp-pl-meta">${esc(pl.totalTracks)} canciones</span>
      </button>
    `).join("") + `</div>`;

    content.querySelectorAll(".sp-playlist-card").forEach((card) => {
      card.addEventListener("click", async () => {
        const pl = playlists[Number(card.dataset.plIdx)];
        if (!pl) return;
        renderLoading(`Cargando "${pl.name}"...`);
        try {
          const res = await spFetch(`/api/spotify/playlist-tracks?playlistId=${encodeURIComponent(pl.id)}`);
          renderTracksList(res.tracks || [], pl.name);
        } catch (err) {
          content.innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
        }
      });
    });
  }

  async function selectSpTab(tab) {
    spState.activeTab = tab;
    const panel = ensurePanelDom();
    if (!panel) return;
    panel.querySelectorAll("[data-sp-tab]").forEach((b) => b.classList.toggle("is-active", b.dataset.spTab === tab));

    if (tab === "discover") {
      renderDiscoverCurated();
      return;
    }
    if (!spState.connected) {
      const labels = { playlists: "tus Playlists", liked: "tus Canciones favoritas", recent: "tu Historial", search: "resultados de Spotify" };
      renderLoginPrompt(labels[tab] || "tu cuenta");
      return;
    }

    if (tab === "playlists") {
      renderLoading("Cargando tus playlists...");
      try {
        const res = await spFetch("/api/spotify/playlists");
        renderPlaylistsGrid(res.playlists || []);
      } catch (err) {
        document.getElementById("sp-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
      }
      return;
    }

    if (tab === "liked") {
      renderLoading("Cargando tus canciones favoritas...");
      try {
        const res = await spFetch("/api/spotify/liked");
        renderTracksList(res.tracks || [], "Tus Me gusta");
      } catch (err) {
        document.getElementById("sp-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
      }
      return;
    }

    if (tab === "recent") {
      renderLoading("Cargando escuchados recientemente...");
      try {
        const res = await spFetch("/api/spotify/recent");
        renderTracksList(res.tracks || [], "Escuchado recientemente");
      } catch (err) {
        document.getElementById("sp-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
      }
      return;
    }

    if (tab === "search") {
      renderLoading(`Buscando "${spState.searchQuery}" en Spotify...`);
      try {
        const res = await spFetch(`/api/spotify/search?q=${encodeURIComponent(spState.searchQuery)}`);
        renderTracksList(res.tracks || [], `Resultados para "${spState.searchQuery}"`);
      } catch (err) {
        document.getElementById("sp-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
      }
    }
  }

  async function showSpotifyHub() {
    const panel = ensurePanelDom();
    if (!panel) return;
    if (typeof stopLivePreviewPlayer === "function") stopLivePreviewPlayer();
    if (window.kovaYoutubeHub && typeof window.kovaYoutubeHub.hide === "function") window.kovaYoutubeHub.hide();

    [
      document.getElementById("live-tv-panel"),
      document.getElementById("home-hero"),
      document.querySelector(".pagination-controls"),
      document.getElementById("channel-grid"),
      document.getElementById("netflix-rows"),
      document.getElementById("filter-bar"),
      document.getElementById("load-more-bar"),
      document.getElementById("empty-state")
    ].forEach((el) => { if (el) el.classList.add("hidden"); });

    panel.classList.remove("hidden");
    if (!spState.initialized) {
      spState.initialized = true;
      await refreshSpotifyStatus();
      await selectSpTab(spState.connected ? "playlists" : "discover");
    } else {
      refreshSpotifyStatus();
    }
  }

  function hideSpotifyHub() {
    const panel = document.getElementById("spotify-hub-panel");
    if (panel) panel.classList.add("hidden");
  }

  window.kovaSpotifyHub = {
    show: showSpotifyHub,
    hide: hideSpotifyHub,
    closeDock: closeSpDock
  };
})();

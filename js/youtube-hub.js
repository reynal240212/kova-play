(function () {
  "use strict";

  const ytState = {
    initialized: false,
    configured: false,
    connected: false,
    user: null,
    redirectUri: "",
    activeTab: "all", // all | music | gaming | sports | podcasts | subscriptions | playlists | liked | search
    items: [],
    channels: [],
    playlists: [],
    selectedSubChannel: null,
    selectedPlaylist: null,
    searchQuery: "",
    currentQueue: [],
    currentQueueIdx: -1
  };

  function getApiBase() {
    if (typeof window.getBackendBaseUrl === "function") {
      return String(window.getBackendBaseUrl() || "").replace(/\/$/, "");
    }
    return "";
  }

  async function ytFetch(path, options) {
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
    let panel = document.getElementById("youtube-hub-panel");
    if (panel) return panel;

    const mainEl = document.getElementById("content-scroll") || document.querySelector(".xuper-main");
    if (!mainEl) return null;

    panel = document.createElement("section");
    panel.id = "youtube-hub-panel";
    panel.className = "yt-hub-panel hidden";
    panel.setAttribute("aria-label", "YouTube en KOVA PLAY");
    panel.innerHTML = `
      <div class="yt-hub-header">
        <div class="yt-hub-brand">
          <span class="yt-hub-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>
          </span>
          <div>
            <h2 class="yt-hub-title">YouTube</h2>
            <span id="yt-hub-status-sub" class="yt-hub-sub">Busca y reproduce videos dentro de KOVA PLAY</span>
          </div>
        </div>

        <form id="yt-search-form" class="yt-search-form" role="search">
          <input type="search" id="yt-search-input" class="yt-search-input" placeholder="Buscar en YouTube (música, canales, podcasts)..." autocomplete="off" />
          <button type="submit" class="yt-search-btn" aria-label="Buscar en YouTube">Buscar</button>
        </form>

        <div id="yt-account-area" class="yt-account-area"></div>
      </div>

      <div id="yt-tabs-bar" class="yt-tabs-bar" role="tablist">
        <button type="button" class="yt-tab-pill is-active" data-yt-tab="all">Inicio</button>
        <button type="button" class="yt-tab-pill" data-yt-tab="music">Música</button>
        <button type="button" class="yt-tab-pill" data-yt-tab="gaming">Gaming</button>
        <button type="button" class="yt-tab-pill" data-yt-tab="sports">Deportes</button>
        <button type="button" class="yt-tab-pill" data-yt-tab="podcasts">Podcasts</button>
        <button type="button" class="yt-tab-pill" data-yt-tab="subscriptions">Suscripciones</button>
        <button type="button" class="yt-tab-pill" data-yt-tab="playlists">Mis Playlists</button>
        <button type="button" class="yt-tab-pill" data-yt-tab="liked">Me gusta</button>
      </div>

      <div id="yt-subnav-bar" class="yt-subnav-bar hidden"></div>
      <div id="yt-hub-content" class="yt-hub-content"></div>
    `;

    const livePanel = document.getElementById("live-tv-panel");
    if (livePanel && livePanel.parentNode === mainEl) {
      mainEl.insertBefore(panel, livePanel.nextSibling);
    } else {
      mainEl.appendChild(panel);
    }

    // Cinema player overlay
    if (!document.getElementById("yt-cinema-overlay")) {
      const cinema = document.createElement("div");
      cinema.id = "yt-cinema-overlay";
      cinema.className = "yt-cinema-overlay hidden";
      cinema.setAttribute("role", "dialog");
      cinema.setAttribute("aria-modal", "true");
      cinema.innerHTML = `
        <div class="yt-cinema-shell">
          <div class="yt-cinema-topbar">
            <button type="button" id="btn-yt-cinema-close" class="yt-cinema-btn">← Volver a YouTube</button>
            <div class="yt-cinema-now">
              <strong id="yt-cinema-title">Video de YouTube</strong>
              <span id="yt-cinema-channel"></span>
            </div>
            <div class="yt-cinema-actions">
              <button type="button" id="btn-yt-prev" class="yt-cinema-btn">◀ Anterior</button>
              <button type="button" id="btn-yt-next" class="yt-cinema-btn">Siguiente ▶</button>
              <a id="btn-yt-open-ext" class="yt-cinema-btn" href="#" target="_blank" rel="noopener noreferrer">Abrir en YouTube ↗</a>
            </div>
          </div>
          <div class="yt-cinema-layout">
            <div class="yt-cinema-stage">
              <iframe id="yt-cinema-iframe" class="yt-cinema-iframe" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
            </div>
            <aside class="yt-cinema-queue">
              <h3 class="yt-cinema-queue-title">A continuación</h3>
              <div id="yt-cinema-queue-list" class="yt-cinema-queue-list"></div>
            </aside>
          </div>
        </div>
      `;
      document.body.appendChild(cinema);

      document.getElementById("btn-yt-cinema-close").addEventListener("click", closeYtCinema);
      document.getElementById("btn-yt-prev").addEventListener("click", () => {
        if (ytState.currentQueueIdx > 0) playYtVideoAtIndex(ytState.currentQueueIdx - 1);
      });
      document.getElementById("btn-yt-next").addEventListener("click", () => {
        if (ytState.currentQueueIdx >= 0 && ytState.currentQueueIdx + 1 < ytState.currentQueue.length) {
          playYtVideoAtIndex(ytState.currentQueueIdx + 1);
        }
      });
      cinema.addEventListener("click", (e) => {
        if (e.target === cinema) closeYtCinema();
      });
    }

    // OAuth Config Modal — Sleek OLED Glass Sheet
    if (!document.getElementById("yt-oauth-modal")) {
      const modal = document.createElement("div");
      modal.id = "yt-oauth-modal";
      modal.className = "yt-connect-backdrop hidden";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-labelledby", "yt-connect-title");
      modal.innerHTML = `
        <div class="yt-connect-sheet">
          <button type="button" id="btn-yt-close-oauth-x" class="yt-connect-close" aria-label="Cerrar">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
          </button>

          <div class="yt-connect-hero">
            <div class="yt-connect-icons" aria-hidden="true">
              <span class="yt-connect-badge is-google">
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/>
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/>
                </svg>
              </span>
              <span class="yt-connect-link-dots">•••</span>
              <span class="yt-connect-badge is-yt">
                <svg viewBox="0 0 24 24" width="22" height="22"><path fill="#FFFFFF" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>
              </span>
            </div>
            <h2 id="yt-connect-title" class="yt-connect-title">Conecta tu cuenta de YouTube</h2>
            <p class="yt-connect-subtitle">Accede a tus suscripciones, playlists y videos favoritos sin salir de KOVA PLAY.</p>
          </div>

          <div class="yt-connect-perks">
            <span class="yt-perk-chip">✓ Suscripciones</span>
            <span class="yt-perk-chip">✓ Mis Playlists</span>
            <span class="yt-perk-chip">✓ Me gusta</span>
            <span class="yt-perk-chip">✓ Solo lectura</span>
          </div>

          <div class="yt-connect-setup-card">
            <div class="yt-connect-setup-head">
              <span>Credenciales OAuth del servidor (configuración única)</span>
              <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer" class="yt-connect-ext-link">Google Cloud ↗</a>
            </div>

            <div class="yt-connect-uri-row">
              <div class="yt-connect-uri-text">
                <span class="yt-connect-field-hint">URI de redirección autorizada</span>
                <code id="yt-oauth-redirect-uri">http://localhost:8090/api/youtube/auth/callback</code>
              </div>
              <button type="button" id="btn-yt-copy-uri" class="yt-connect-copy-btn">Copiar</button>
            </div>

            <div class="yt-connect-fields">
              <div class="yt-connect-field">
                <label for="yt-client-id-input">Client ID</label>
                <input type="text" id="yt-client-id-input" class="yt-connect-input" placeholder="1234567890-xxxx.apps.googleusercontent.com" autocomplete="off" />
              </div>
              <div class="yt-connect-field">
                <label for="yt-client-secret-input">Client Secret</label>
                <div class="yt-secret-wrap">
                  <input type="password" id="yt-client-secret-input" class="yt-connect-input" placeholder="GOCSPX-..." autocomplete="off" />
                  <button type="button" id="btn-yt-toggle-secret" class="yt-secret-toggle" aria-label="Mostrar u ocultar secreto">Mostrar</button>
                </div>
              </div>
            </div>
          </div>

          <div id="yt-oauth-feedback" class="yt-connect-feedback hidden" role="status"></div>

          <div class="yt-connect-footer">
            <button type="button" id="btn-yt-save-oauth" class="yt-connect-primary-btn">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"/>
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/>
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/>
              </svg>
              <span>Continuar con Google</span>
            </button>
            <button type="button" id="btn-yt-close-oauth" class="yt-connect-ghost-btn">Ahora no</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const closeOAuthModal = () => modal.classList.add("hidden");
      document.getElementById("btn-yt-close-oauth").addEventListener("click", closeOAuthModal);
      document.getElementById("btn-yt-close-oauth-x").addEventListener("click", closeOAuthModal);
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeOAuthModal();
      });

      const copyBtn = document.getElementById("btn-yt-copy-uri");
      if (copyBtn) {
        copyBtn.addEventListener("click", () => {
          const uriText = (document.getElementById("yt-oauth-redirect-uri") || {}).textContent || "";
          if (navigator.clipboard && uriText) {
            navigator.clipboard.writeText(uriText).catch(() => {});
          }
          copyBtn.textContent = "✓ Copiado";
          copyBtn.classList.add("is-copied");
          setTimeout(() => {
            copyBtn.textContent = "Copiar";
            copyBtn.classList.remove("is-copied");
          }, 1800);
        });
      }

      const toggleSecretBtn = document.getElementById("btn-yt-toggle-secret");
      const secretInput = document.getElementById("yt-client-secret-input");
      if (toggleSecretBtn && secretInput) {
        toggleSecretBtn.addEventListener("click", () => {
          const isPass = secretInput.type === "password";
          secretInput.type = isPass ? "text" : "password";
          toggleSecretBtn.textContent = isPass ? "Ocultar" : "Mostrar";
        });
      }

      document.getElementById("btn-yt-save-oauth").addEventListener("click", async () => {
        const clientId = document.getElementById("yt-client-id-input").value.trim();
        const clientSecret = document.getElementById("yt-client-secret-input").value.trim();
        const fb = document.getElementById("yt-oauth-feedback");
        const setFb = (msg, isError) => {
          if (!fb) return;
          fb.textContent = msg;
          fb.classList.toggle("is-error", Boolean(isError));
          fb.classList.remove("hidden");
        };
        if (!clientId || !clientSecret) {
          setFb("Pega tu Client ID y Client Secret de Google Cloud para continuar.", true);
          return;
        }
        setFb("Guardando configuración...", false);
        try {
          await ytFetch("/api/youtube/config", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ clientId, clientSecret })
          });
          ytState.configured = true;
          setFb("Listo. Abriendo Google...", false);
          modal.classList.add("hidden");
          startGoogleLogin();
        } catch (err) {
          setFb(err.message || "No se pudo guardar la configuración.", true);
        }
      });
    }

    // Bind hub controls
    const searchForm = document.getElementById("yt-search-form");
    const searchInput = document.getElementById("yt-search-input");
    if (searchForm && searchInput) {
      searchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        const q = searchInput.value.trim();
        if (!q) return;
        ytState.searchQuery = q;
        selectYtTab("search");
      });
    }

    panel.querySelectorAll("[data-yt-tab]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        selectYtTab(btn.dataset.ytTab);
      });
    });

    window.addEventListener("message", (ev) => {
      if (ev && ev.data && ev.data.type === "kova-yt-auth" && ev.data.ok) {
        refreshYoutubeStatus().then(() => {
          selectYtTab(ytState.activeTab === "all" ? "subscriptions" : ytState.activeTab);
        });
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const cinema = document.getElementById("yt-cinema-overlay");
        if (cinema && !cinema.classList.contains("hidden")) {
          e.preventDefault();
          closeYtCinema();
        }
      }
    });

    return panel;
  }

  function renderAccountArea() {
    const area = document.getElementById("yt-account-area");
    const subEl = document.getElementById("yt-hub-status-sub");
    if (!area) return;

    if (ytState.connected && ytState.user) {
      if (subEl) subEl.textContent = `Conectado como ${ytState.user.name || ytState.user.email}`;
      area.innerHTML = `
        <div class="yt-user-chip">
          ${ytState.user.picture ? `<img class="yt-user-avatar" src="${esc(ytState.user.picture)}" alt="" />` : `<span class="yt-user-avatar yt-user-avatar-fb">G</span>`}
          <span class="yt-user-name">${esc(ytState.user.name || "Google")}</span>
        </div>
        <button type="button" id="btn-yt-logout" class="yt-account-btn is-ghost">Salir</button>
      `;
      document.getElementById("btn-yt-logout").addEventListener("click", async () => {
        await ytFetch("/api/youtube/auth/logout", { method: "POST" }).catch(() => {});
        ytState.connected = false;
        ytState.user = null;
        renderAccountArea();
        selectYtTab("all");
      });
      return;
    }

    if (subEl) subEl.textContent = "Busca y reproduce videos gratis · Conecta Google para ver tu cuenta";
    area.innerHTML = `
      <button type="button" id="btn-yt-google-login" class="yt-account-btn is-google">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.48-1.74 4.35-5.27 4.35-3.17 0-5.76-2.62-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.68 3.2 12.17 3.2 7.1 3.2 3 7.3 3 12.5s4.1 9.3 9.17 9.3c5.3 0 8.81-3.72 8.81-8.96 0-.6-.06-1.06-.15-1.74z"/></svg>
        <span>${ytState.configured ? "Iniciar sesión con Google" : "Conectar cuenta Google"}</span>
      </button>
    `;
    document.getElementById("btn-yt-google-login").addEventListener("click", () => {
      if (ytState.configured) {
        startGoogleLogin();
      } else {
        openOAuthConfigModal();
      }
    });
  }

  function openOAuthConfigModal() {
    const modal = document.getElementById("yt-oauth-modal");
    const uriEl = document.getElementById("yt-oauth-redirect-uri");
    if (uriEl && ytState.redirectUri) uriEl.textContent = ytState.redirectUri;
    if (modal) modal.classList.remove("hidden");
  }

  function startGoogleLogin() {
    if (window.kovaSupabaseGoogleEnabled && typeof window.kovaStartSupabaseGoogleLogin === "function") {
      window.kovaStartSupabaseGoogleLogin("youtube");
      return;
    }
    const url = `${getApiBase()}/api/youtube/auth/start?popup=1`;
    const isMobile = window.matchMedia && window.matchMedia("(max-width: 900px)").matches;
    if (isMobile) {
      window.location.href = `${getApiBase()}/api/youtube/auth/start`;
    } else {
      const w = 520;
      const h = 660;
      const left = Math.max(0, (window.screen.width - w) / 2);
      const top = Math.max(0, (window.screen.height - h) / 2);
      window.open(url, "kova_yt_google_auth", `width=${w},height=${h},left=${left},top=${top}`);
    }
  }

  async function refreshYoutubeStatus() {
    try {
      const st = await ytFetch("/api/youtube/status");
      ytState.configured = Boolean(st.configured);
      ytState.connected = Boolean(st.connected);
      ytState.user = st.user || null;
      ytState.redirectUri = st.redirectUri || `${location.origin}/api/youtube/auth/callback`;
    } catch {
      ytState.configured = false;
      ytState.connected = false;
      ytState.user = null;
    }
    renderAccountArea();
  }

  function renderLoading(msg) {
    const content = document.getElementById("yt-hub-content");
    if (!content) return;
    content.innerHTML = `<div class="yt-hub-state"><div class="spinner" style="margin:0 auto 12px;"></div><p>${esc(msg || "Cargando YouTube...")}</p></div>`;
  }

  function renderLoginRequired(sectionName) {
    const content = document.getElementById("yt-hub-content");
    if (!content) return;
    content.innerHTML = `
      <div class="yt-hub-state yt-login-cta">
        <h3>Conecta tu cuenta de Google para ver ${esc(sectionName)}</h3>
        <p>Inicia sesión con tu cuenta de YouTube para acceder a tus suscripciones, playlists y videos que te gustan directamente dentro de KOVA PLAY.</p>
        <button type="button" id="btn-yt-cta-connect" class="yt-account-btn is-google">
          <span>${ytState.configured ? "Iniciar sesión con Google" : "Configurar y conectar Google"}</span>
        </button>
      </div>
    `;
    const btn = document.getElementById("btn-yt-cta-connect");
    if (btn) {
      btn.addEventListener("click", () => {
        if (ytState.configured) startGoogleLogin();
        else openOAuthConfigModal();
      });
    }
  }

  function renderVideosGrid(items, headingText) {
    const content = document.getElementById("yt-hub-content");
    if (!content) return;
    ytState.items = Array.isArray(items) ? items : [];

    if (!ytState.items.length) {
      content.innerHTML = `<div class="yt-hub-state"><p>No se encontraron videos para mostrar.</p></div>`;
      return;
    }

    const headHtml = headingText ? `<div class="yt-section-heading">${esc(headingText)}</div>` : "";
    content.innerHTML = headHtml + `<div class="yt-videos-grid">` + ytState.items.map((v, idx) => `
      <button type="button" class="yt-video-card" data-yt-idx="${idx}">
        <div class="yt-thumb-wrap">
          <img class="yt-thumb" src="${esc(v.thumbnail || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`)}" alt="" loading="lazy" />
          ${v.durationText ? `<span class="yt-duration-badge">${esc(v.durationText)}</span>` : ""}
          <span class="yt-play-badge" aria-hidden="true">▶</span>
        </div>
        <div class="yt-video-meta">
          <strong class="yt-video-title">${esc(v.title)}</strong>
          <span class="yt-video-channel">${esc(v.channelTitle || "YouTube")}</span>
          ${(v.viewsText || v.publishedText) ? `<span class="yt-video-stats">${esc([v.viewsText, v.publishedText].filter(Boolean).join(" • "))}</span>` : ""}
        </div>
      </button>
    `).join("") + `</div>`;

    content.querySelectorAll(".yt-video-card").forEach((card) => {
      card.addEventListener("click", () => {
        const idx = Number(card.dataset.ytIdx);
        openYtCinema(ytState.items, idx);
      });
    });
  }

  function renderPlaylistsGrid(playlists) {
    const content = document.getElementById("yt-hub-content");
    if (!content) return;
    if (!playlists.length) {
      content.innerHTML = `<div class="yt-hub-state"><p>No tienes playlists públicas o privadas en esta cuenta.</p></div>`;
      return;
    }
    content.innerHTML = `<div class="yt-videos-grid">` + playlists.map((pl, idx) => `
      <button type="button" class="yt-video-card yt-playlist-card" data-pl-idx="${idx}">
        <div class="yt-thumb-wrap">
          <img class="yt-thumb" src="${esc(pl.thumbnail)}" alt="" loading="lazy" />
          <span class="yt-duration-badge">${esc(pl.itemCount)} videos</span>
        </div>
        <div class="yt-video-meta">
          <strong class="yt-video-title">${esc(pl.title)}</strong>
          <span class="yt-video-channel">Playlist de tu cuenta</span>
        </div>
      </button>
    `).join("") + `</div>`;

    content.querySelectorAll(".yt-playlist-card").forEach((card) => {
      card.addEventListener("click", async () => {
        const pl = playlists[Number(card.dataset.plIdx)];
        if (!pl) return;
        renderLoading(`Cargando playlist "${pl.title}"...`);
        try {
          const res = await ytFetch(`/api/youtube/playlist-items?playlistId=${encodeURIComponent(pl.playlistId)}`);
          renderVideosGrid(res.items || [], `Playlist: ${pl.title}`);
        } catch (err) {
          content.innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
        }
      });
    });
  }

  async function selectYtTab(tab) {
    ytState.activeTab = tab;
    const panel = ensurePanelDom();
    if (!panel) return;

    panel.querySelectorAll("[data-yt-tab]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.ytTab === tab);
    });

    const subnav = document.getElementById("yt-subnav-bar");
    if (subnav) {
      subnav.innerHTML = "";
      subnav.classList.add("hidden");
    }

    if (tab === "search") {
      renderLoading(`Buscando "${ytState.searchQuery}" en YouTube...`);
      try {
        const res = await ytFetch(`/api/youtube/search?q=${encodeURIComponent(ytState.searchQuery)}`);
        renderVideosGrid(res.items || [], `Resultados para "${ytState.searchQuery}"`);
      } catch (err) {
        document.getElementById("yt-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
      }
      return;
    }

    if (tab === "subscriptions") {
      if (!ytState.connected) {
        renderLoginRequired("tus Suscripciones");
        return;
      }
      renderLoading("Cargando tus canales suscritos...");
      try {
        const res = await ytFetch("/api/youtube/subscriptions");
        ytState.channels = res.channels || [];
        if (!ytState.channels.length) {
          document.getElementById("yt-hub-content").innerHTML = `<div class="yt-hub-state"><p>No se encontraron suscripciones en tu cuenta.</p></div>`;
          return;
        }
        if (subnav) {
          subnav.classList.remove("hidden");
          subnav.innerHTML = ytState.channels.map((ch, idx) => `
            <button type="button" class="yt-channel-chip ${idx === 0 ? "is-active" : ""}" data-ch-idx="${idx}">
              ${ch.thumbnail ? `<img src="${esc(ch.thumbnail)}" alt="" />` : ""}
              <span>${esc(ch.title)}</span>
            </button>
          `).join("");
          subnav.querySelectorAll(".yt-channel-chip").forEach((chip) => {
            chip.addEventListener("click", async () => {
              subnav.querySelectorAll(".yt-channel-chip").forEach((c) => c.classList.toggle("is-active", c === chip));
              const ch = ytState.channels[Number(chip.dataset.chIdx)];
              if (!ch) return;
              renderLoading(`Cargando videos de ${ch.title}...`);
              const vRes = await ytFetch(`/api/youtube/channel-videos?channelId=${encodeURIComponent(ch.channelId)}`);
              renderVideosGrid(vRes.items || [], ch.title);
            });
          });
        }
        const firstCh = ytState.channels[0];
        const vRes = await ytFetch(`/api/youtube/channel-videos?channelId=${encodeURIComponent(firstCh.channelId)}`);
        renderVideosGrid(vRes.items || [], firstCh.title);
      } catch (err) {
        document.getElementById("yt-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
      }
      return;
    }

    if (tab === "playlists") {
      if (!ytState.connected) {
        renderLoginRequired("tus Playlists");
        return;
      }
      renderLoading("Cargando tus playlists...");
      try {
        const res = await ytFetch("/api/youtube/playlists");
        ytState.playlists = res.playlists || [];
        renderPlaylistsGrid(ytState.playlists);
      } catch (err) {
        document.getElementById("yt-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
      }
      return;
    }

    if (tab === "liked") {
      if (!ytState.connected) {
        renderLoginRequired("tus Videos que te gustan");
        return;
      }
      renderLoading("Cargando tus videos favoritos de YouTube...");
      try {
        const res = await ytFetch("/api/youtube/liked");
        renderVideosGrid(res.items || [], "Videos que te gustan");
      } catch (err) {
        document.getElementById("yt-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
      }
      return;
    }

    // Public / Trending topics: all, music, gaming, sports, podcasts
    renderLoading("Cargando videos de YouTube...");
    try {
      const res = await ytFetch(`/api/youtube/trending?topic=${encodeURIComponent(tab)}`);
      renderVideosGrid(res.items || [], "");
    } catch (err) {
      document.getElementById("yt-hub-content").innerHTML = `<div class="yt-hub-state"><p>${esc(err.message)}</p></div>`;
    }
  }

  /* =========================================================================
     KOVA YOUTUBE CINEMA PLAYER
     ========================================================================= */
  function openYtCinema(queue, idx) {
    ytState.currentQueue = Array.isArray(queue) ? queue : [];
    const cinema = document.getElementById("yt-cinema-overlay");
    if (!cinema) return;
    cinema.classList.remove("hidden");
    playYtVideoAtIndex(idx);
  }

  function playYtVideoAtIndex(idx) {
    const v = ytState.currentQueue[idx];
    if (!v || !v.videoId) return;
    ytState.currentQueueIdx = idx;

    const iframe = document.getElementById("yt-cinema-iframe");
    const titleEl = document.getElementById("yt-cinema-title");
    const chEl = document.getElementById("yt-cinema-channel");
    const extEl = document.getElementById("btn-yt-open-ext");
    const queueList = document.getElementById("yt-cinema-queue-list");

    if (titleEl) titleEl.textContent = v.title || "Video de YouTube";
    if (chEl) chEl.textContent = v.channelTitle || "YouTube";
    if (extEl) extEl.href = `https://www.youtube.com/watch?v=${encodeURIComponent(v.videoId)}`;
    if (iframe) {
      iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(v.videoId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1&enablejsapi=1`;
    }

    if (queueList) {
      queueList.innerHTML = ytState.currentQueue.map((item, i) => `
        <button type="button" class="yt-queue-item ${i === idx ? "is-active" : ""}" data-q-idx="${i}">
          <img src="${esc(item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`)}" alt="" loading="lazy" />
          <div class="yt-queue-meta">
            <strong>${esc(item.title)}</strong>
            <span>${esc(item.channelTitle || "YouTube")}</span>
          </div>
        </button>
      `).join("");
      queueList.querySelectorAll(".yt-queue-item").forEach((btn) => {
        btn.addEventListener("click", () => playYtVideoAtIndex(Number(btn.dataset.qIdx)));
      });
    }
  }

  function closeYtCinema() {
    const cinema = document.getElementById("yt-cinema-overlay");
    const iframe = document.getElementById("yt-cinema-iframe");
    if (iframe) iframe.src = "about:blank";
    if (cinema) cinema.classList.add("hidden");
  }

  /* =========================================================================
     SHOW / HIDE HUB
     ========================================================================= */
  async function showYoutubeHub() {
    const panel = ensurePanelDom();
    if (!panel) return;

    if (typeof stopLivePreviewPlayer === "function") stopLivePreviewPlayer();
    const toHide = [
      document.getElementById("live-tv-panel"),
      document.getElementById("home-hero"),
      document.querySelector(".pagination-controls"),
      document.getElementById("channel-grid"),
      document.getElementById("netflix-rows"),
      document.getElementById("filter-bar"),
      document.getElementById("load-more-bar"),
      document.getElementById("empty-state")
    ];
    toHide.forEach((el) => { if (el) el.classList.add("hidden"); });

    panel.classList.remove("hidden");

    if (!ytState.initialized) {
      ytState.initialized = true;
      await refreshYoutubeStatus();
      await selectYtTab("all");
    } else {
      refreshYoutubeStatus();
    }
  }

  function hideYoutubeHub() {
    const panel = document.getElementById("youtube-hub-panel");
    if (panel) panel.classList.add("hidden");
  }

  window.kovaYoutubeHub = {
    show: showYoutubeHub,
    hide: hideYoutubeHub,
    openVideo: openYtCinema,
    closePlayer: closeYtCinema
  };
})();

"use strict";

// ============================================================================
// XUPER TV PRO - Perfiles tipo Netflix y Sincronización en la Nube (Supabase)
// ============================================================================
(function () {
  const SUPABASE_URL = "https://rjdipuwequtdwfslqsea.supabase.co";
  const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJqZGlwdXdlcXV0ZHdmc2xxc2VhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxODIzNTAsImV4cCI6MjExMTc1ODM1MH0.gXIBHCQbLhKHKQbgVy_WcGthxOmwJoZEuIZdk84EITA";

  const STORAGE_SYNC_CODE = "xuper_sync_code_v1";
  const STORAGE_PROFILE_ID = "xuper_active_profile_id_v1";
  const STORAGE_AUTH_EMAIL = "xuper_auth_email_v1";
  const STORAGE_AUTH_TOKEN = "xuper_auth_access_token_v1";

  let currentAccount = null;
  let profilesList = [];
  let activeProfile = null;
  let syncTimer = null;
  let authAccessToken = "";
  try { authAccessToken = localStorage.getItem(STORAGE_AUTH_TOKEN) || ""; } catch (e) {}
  window.xuperIsKidsProfileActive = () => Boolean(activeProfile && activeProfile.is_kids);

  async function sbAuthFetch(endpoint, body) {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/${endpoint}`, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_KEY,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.msg || data.error_description || data.message || `Auth HTTP ${res.status}`);
    }
    return data;
  }

  async function sbFetch(path, opts = {}) {
    const headers = Object.assign({
      "apikey": SUPABASE_KEY,
      "Authorization": `Bearer ${authAccessToken || SUPABASE_KEY}`,
      "Content-Type": "application/json",
      "Prefer": "return=representation"
    }, opts.headers || {});
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method: opts.method || "GET",
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    const txt = await res.text();
    if (!res.ok) {
      let detail = txt;
      try {
        const payload = JSON.parse(txt);
        detail = payload.message || payload.details || payload.hint || payload.error || txt;
      } catch (e) {}
      const error = new Error(`Supabase HTTP ${res.status}: ${detail || res.statusText}`);
      error.status = res.status;
      error.path = path;
      console.error("Supabase request failed", { status: res.status, path, detail });
      throw error;
    }
    return txt ? JSON.parse(txt) : null;
  }

  function genSyncCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    return code;
  }

  function applyProfileToAppState(prof) {
    if (!prof || typeof state === "undefined") return;
    activeProfile = prof;
    try { localStorage.setItem(STORAGE_PROFILE_ID, prof.id); } catch (e) {}

    if (Array.isArray(prof.favorites)) {
      state.favorites = prof.favorites;
      try { localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(state.favorites)); } catch (e) {}
    }
    if (Array.isArray(prof.history_ids)) {
      state.historyIds = prof.history_ids;
      try { localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(state.historyIds)); } catch (e) {}
    }
    if (prof.playback_progress && typeof prof.playback_progress === "object") {
      state.playbackProgress = prof.playback_progress;
      try { localStorage.setItem("xuper_vidaa_progress_v1", JSON.stringify(state.playbackProgress)); } catch (e) {}
    }
    if (prof.watched_episodes && typeof prof.watched_episodes === "object") {
      state.watchedEpisodes = prof.watched_episodes;
      try { localStorage.setItem("xuper_vidaa_watched_eps_v1", JSON.stringify(state.watchedEpisodes)); } catch (e) {}
    }

    if (typeof updateBadges === "function") updateBadges();
    updateProfileButtonUI();
    if (typeof filterAndRenderBento === "function" && state.currentSection !== "tv") {
      filterAndRenderBento();
    }
  }

  function updateProfileButtonUI() {
    const btn = document.getElementById("btn-profile-switcher");
    if (!btn) return;
    const nameEl = btn.querySelector(".profile-btn-name");
    const avatarEl = btn.querySelector(".profile-btn-avatar");
    const dotEl = btn.querySelector(".profile-btn-dot");
    if (activeProfile) {
      if (nameEl) nameEl.textContent = activeProfile.name;
      if (avatarEl) avatarEl.innerHTML = profileAvatarGraphic(activeProfile.avatar_url);
      if (dotEl) dotEl.style.background = activeProfile.avatar_color || "#007aff";
      btn.title = activeProfile.name + " · Perfiles";
    } else {
      if (nameEl) nameEl.textContent = "Perfiles";
      if (avatarEl) avatarEl.innerHTML = profileAvatarGraphic("avatar-0");
    }
  }

  async function loadOrCreateAccount(forcedCode = null) {
    let code = forcedCode || "";
    if (!code) {
      try { code = localStorage.getItem(STORAGE_SYNC_CODE) || ""; } catch (e) {}
    }
    code = String(code || "").trim().toUpperCase();

    if (code) {
      const found = await sbFetch(`xuper_accounts?sync_code=eq.${encodeURIComponent(code)}&select=*`);
      if (Array.isArray(found) && found[0]) {
        currentAccount = found[0];
        try { localStorage.setItem(STORAGE_SYNC_CODE, currentAccount.sync_code); } catch (e) {}
        profilesList = await sbFetch(`xuper_profiles?account_id=eq.${currentAccount.id}&order=updated_at.asc&select=*`) || [];
        return true;
      }
      if (authAccessToken) {
        sbFetch(`xuper_profile_preferences?profile_id=eq.${prof.id}&select=preferences`)
          .then((rows) => { if (rows && rows[0] && rows[0].preferences) prof.recommendation_preferences = rows[0].preferences; })
          .catch((err) => console.warn("No se pudieron cargar preferencias", err));
      }
      if (forcedCode) return false;
    }

    // Crear cuenta nueva con código de 6 dígitos + 2 perfiles iniciales
    const newCode = genSyncCode();
    const createdAcc = await sbFetch("xuper_accounts", {
      method: "POST",
      body: { sync_code: newCode, label: "Mi Hogar" }
    });
    currentAccount = Array.isArray(createdAcc) ? createdAcc[0] : createdAcc;
    try { localStorage.setItem(STORAGE_SYNC_CODE, currentAccount.sync_code); } catch (e) {}

    const initialProfiles = await sbFetch("xuper_profiles", {
      method: "POST",
      body: [
        {
          account_id: currentAccount.id,
          name: "Principal",
          avatar_color: "#007aff",
          is_kids: false,
          favorites: (typeof state !== "undefined" && state.favorites) || [],
          history_ids: (typeof state !== "undefined" && state.historyIds) || [],
          playback_progress: (typeof state !== "undefined" && state.playbackProgress) || {},
          watched_episodes: (typeof state !== "undefined" && state.watchedEpisodes) || {}
        },
        {
          account_id: currentAccount.id,
          name: "Niños",
          avatar_color: "#edb709",
          is_kids: true,
          favorites: [],
          history_ids: [],
          playback_progress: {},
          watched_episodes: {}
        }
      ]
    });
    profilesList = Array.isArray(initialProfiles) ? initialProfiles : [];
    return true;
  }

  window.syncProfileToCloud = function () {
    if (!activeProfile || typeof state === "undefined") return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      try {
        await sbFetch(`xuper_profiles?id=eq.${activeProfile.id}`, {
          method: "PATCH",
          body: {
            favorites: state.favorites || [],
            history_ids: state.historyIds || [],
            playback_progress: state.playbackProgress || {},
            watched_episodes: state.watchedEpisodes || {},
            updated_at: new Date().toISOString()
          }
        });
      } catch (e) {}
    }, 1500);
  };

  window.xuperCloud = {
    async recordEvent(item, eventType, progressSeconds = 0, durationSeconds = 0) {
      if (!activeProfile || !authAccessToken || !item) return;
      try {
        await sbFetch("xuper_watch_events", { method: "POST", headers: { Prefer: "return=minimal" }, body: {
          profile_id: activeProfile.id, content_id: String(item.id || item.portalId || item.name),
          content_title: item.name || "", content_type: item.isAnimeFlv ? "anime" : item.isSeries ? "series" : item.isVod ? "movie" : "live",
          event_type: eventType, progress_seconds: Math.max(0, Math.floor(progressSeconds)), duration_seconds: Math.max(0, Math.floor(durationSeconds)),
          device_type: /Android/i.test(navigator.userAgent) ? "android_tv" : /Mobile/i.test(navigator.userAgent) ? "mobile" : "web"
        } });
      } catch (err) { console.warn("No se pudo sincronizar el evento de reproducción", err); }
    },
    async syncPreferences(preferences) {
      if (!activeProfile || !authAccessToken) return;
      try { await sbFetch(`xuper_profile_preferences?profile_id=eq.${activeProfile.id}`, { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: { profile_id: activeProfile.id, preferences, updated_at: new Date().toISOString() } }); } catch (err) { console.warn("No se pudieron sincronizar preferencias", err); }
    },
    async toggleWatchlist(item, listName = "Ver después") {
      if (!activeProfile || !authAccessToken || !item) return false;
      const contentId = String(item.id || item.portalId || item.name);
      try {
        const existing = await sbFetch(`xuper_watchlist?profile_id=eq.${activeProfile.id}&content_id=eq.${encodeURIComponent(contentId)}&list_name=eq.${encodeURIComponent(listName)}&select=id`);
        if (existing && existing.length) await sbFetch(`xuper_watchlist?id=eq.${existing[0].id}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
        else await sbFetch("xuper_watchlist", { method: "POST", headers: { Prefer: "return=minimal" }, body: { profile_id: activeProfile.id, content_id: contentId, content_title: item.name || "", list_name: listName } });
        return true;
      } catch (err) { console.warn("No se pudo actualizar la lista", err); return false; }
    }
  };

  const profileAvatarCollections = {
    "Héroes Xúper": ["Xúper 1", "Xúper 2", "Xúper 3", "Xúper 4", "Xúper 5", "Xúper 6", "Xúper 7", "Xúper 8"],
    "Aventura": ["Órbita", "Cometa", "Nebulosa", "Aurora", "Explorador", "Viajero", "Pionero", "Nómada"],
    "Naturaleza": ["Océano", "Bosque", "Sol", "Nube"],
  };
  const profileAvatarNames = Object.values(profileAvatarCollections).flat();
  const profileAvatarFiles = ["xuper-1", "xuper-2", "xuper-3", "xuper-4", "xuper-5", "xuper-6", "xuper-7", "xuper-8", "orbita", "cometa", "nebulosa", "aurora", "explorador", "viajero", "pionero", "nomada", "oceano", "bosque", "sol", "nube"];
  function profileAvatarGraphic(value) {
    const index = /^avatar-(?:[0-9]|1[0-9])$/.test(value || "") ? Number(value.slice(7)) : 0;
    return `<img src="profile-avatars/${profileAvatarFiles[index]}.webp" alt="" loading="lazy" />`;
  }

  const SETTINGS_KEY = "xuper_app_settings_v1";
  const DEFAULT_APP_SETTINGS = {
    cellularData: "Automático",
    autoplayPreview: true,
    notifications: true,
    wifiOnly: true,
    quality: "Estándar"
  };

  function getAppSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      return Object.assign({}, DEFAULT_APP_SETTINGS, saved && typeof saved === "object" ? saved : {});
    } catch (e) {
      return Object.assign({}, DEFAULT_APP_SETTINGS);
    }
  }

  function saveAppSettings(patch) {
    const next = Object.assign(getAppSettings(), patch || {});
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch (e) {}
    return next;
  }
  window.getXuperAppSettings = getAppSettings;

  function estimateLocalStorageKB() {
    let total = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k) || "";
        total += (k.length + v.length) * 2;
      }
    } catch (e) {}
    return Math.max(1, Math.round(total / 1024));
  }

  function openProfilesModal() {
    let modal = document.getElementById("xuper-profiles-modal");
    if (!modal) {
      let selectedAvatar = "avatar-0";
      let editingProfileId = null;
      let manageMode = false;

      modal = document.createElement("div");
      modal.id = "xuper-profiles-modal";
      modal.className = "nf-profile-overlay hidden";
      modal.innerHTML = `
        <div class="nf-profile-sheet" role="dialog" aria-modal="true" aria-label="Perfil y configuración">
          <div class="nf-sheet-handle"></div>
          <div class="nf-sheet-header" id="nf-sheet-header">
            <button type="button" id="nf-sheet-back" class="nf-back-btn hidden" aria-label="Volver">←</button>
            <h2 class="nf-sheet-title" id="nf-sheet-title">Perfil</h2>
            <button type="button" id="profiles-close-btn" class="nf-circle-icon-btn" aria-label="Cerrar">✕</button>
          </div>

          <div class="nf-sheet-body">
            <!-- VISTA 1: PERFIL -->
            <div class="nf-sheet-view" id="nf-view-profile">
              <div class="nf-active-profile-card">
                <div class="nf-active-avatar" id="nf-active-avatar"></div>
                <div class="nf-active-name" id="nf-active-name">Principal</div>
                <button type="button" id="nf-edit-active-btn" class="nf-edit-pencil-btn" title="Editar perfil" aria-label="Editar perfil">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                </button>
              </div>

              <div class="nf-other-profiles-row" id="profiles-grid"></div>

              <div class="nf-manage-btn-wrap">
                <button type="button" id="nf-manage-profiles-btn" class="nf-manage-pill">Administrar perfiles</button>
              </div>

              <div class="nf-menu-list">
                <button type="button" class="nf-menu-row" data-nf-nav="settings">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.03 7.03 0 0 0-1.63-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.48.41l-.36 2.54c-.59.24-1.13.56-1.63.94l-2.39-.96a.5.5 0 0 0-.61.22L2.71 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32a.5.5 0 0 0 .61.22l2.39-.96c.5.38 1.04.7 1.63.94l.36 2.54c.04.24.24.41.48.41h3.84c.24 0 .44-.17.48-.41l.36-2.54c.59-.24 1.13-.56 1.63-.94l2.39.96a.5.5 0 0 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7z"/></svg></span>
                    <span class="nf-menu-label">Configuración de la app</span>
                  </span>
                  <span class="nf-menu-chevron">›</span>
                </button>
                <button type="button" class="nf-menu-row" data-nf-nav="account">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-4.33 0-8 2.17-8 5v1h16v-1c0-2.83-3.67-5-8-5z"/></svg></span>
                    <span class="nf-menu-label">Cuenta</span>
                  </span>
                  <span class="nf-menu-chevron">›</span>
                </button>
                <button type="button" class="nf-menu-row" data-nf-nav="help">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 17h-2v-2h2zm2.07-7.75-.9.92A3.4 3.4 0 0 0 13 15h-2v-.5a4 4 0 0 1 1.17-2.83l1.24-1.26A2 2 0 0 0 14 9a2 2 0 1 0-4 0H8a4 4 0 1 1 8 0 3.18 3.18 0 0 1-.93 2.25z"/></svg></span>
                    <span class="nf-menu-label">Ayuda</span>
                  </span>
                  <span class="nf-menu-chevron">›</span>
                </button>
                <button type="button" class="nf-menu-row" id="nf-quick-logout-row">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4z"/></svg></span>
                    <span class="nf-menu-label" id="nf-quick-logout-label">Cerrar sesión</span>
                  </span>
                  <span class="nf-menu-chevron">›</span>
                </button>
              </div>
            </div>

            <!-- VISTA 2: CONFIGURACIÓN DE LA APP -->
            <div class="nf-sheet-view hidden" id="nf-view-settings">
              <div class="nf-settings-section">
                <h3 class="nf-settings-heading">Reproducción del video</h3>
                <button type="button" class="nf-menu-row" id="nf-set-cellular">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M2 22h20V2L2 22zm18-2h-3V9.83l3-3V20z"/></svg></span>
                    <span class="nf-menu-texts">
                      <span class="nf-menu-label">Uso de datos celulares</span>
                      <span class="nf-menu-sub" id="nf-set-cellular-val">Automático</span>
                    </span>
                  </span>
                </button>
                <div class="nf-menu-row">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
                    <span class="nf-menu-texts">
                      <span class="nf-menu-label">Preview automático de tráilers</span>
                      <span class="nf-menu-sub">Reproducir avance al abrir ficha</span>
                    </span>
                  </span>
                  <button type="button" class="nf-switch is-on" id="nf-sw-preview" aria-pressed="true"><span class="nf-switch-knob">✓</span></button>
                </div>
              </div>

              <div class="nf-settings-section">
                <h3 class="nf-settings-heading">Notificaciones</h3>
                <div class="nf-menu-row">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5a6 6 0 0 0-5-5.91V4a1 1 0 0 0-2 0v1.09A6 6 0 0 0 6 11v5l-2 2v1h16v-1z"/></svg></span>
                    <span class="nf-menu-label">Permitir notificaciones</span>
                  </span>
                  <button type="button" class="nf-switch is-on" id="nf-sw-notif" aria-pressed="true"><span class="nf-switch-knob">✓</span></button>
                </div>
              </div>

              <div class="nf-settings-section">
                <h3 class="nf-settings-heading">Descargas y caché</h3>
                <div class="nf-menu-row">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M1 9l2 2c4.97-4.97 13.03-4.97 18 0l2-2C16.93 2.93 7.08 2.93 1 9zm8 8l3 3 3-3a4.237 4.237 0 0 0-6 0zm-4-4l2 2a7.074 7.074 0 0 1 10 0l2-2C15.14 9.14 8.87 9.14 5 13z"/></svg></span>
                    <span class="nf-menu-label">Solo wifi</span>
                  </span>
                  <button type="button" class="nf-switch is-on" id="nf-sw-wifi" aria-pressed="true"><span class="nf-switch-knob">✓</span></button>
                </div>
                <button type="button" class="nf-menu-row" id="nf-set-quality">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M19 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-8 11H9.5v-2h-2v2H6V9h1.5v2.5h2V9H11v6zm7-1c0 .55-.45 1-1 1h-4V9h4c.55 0 1 .45 1 1v4z"/></svg></span>
                    <span class="nf-menu-texts">
                      <span class="nf-menu-label">Calidad preferida</span>
                      <span class="nf-menu-sub" id="nf-set-quality-val">Estándar</span>
                    </span>
                  </span>
                </button>
                <button type="button" class="nf-menu-row" id="nf-clear-cache-btn">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z"/></svg></span>
                    <span class="nf-menu-texts">
                      <span class="nf-menu-label">Limpiar caché local</span>
                      <span class="nf-menu-sub">Almacenamiento interno</span>
                    </span>
                  </span>
                </button>
                <div class="nf-storage-card">
                  <div class="nf-storage-head">
                    <span>Almacenamiento local</span>
                    <span>Predeterminado</span>
                  </div>
                  <div class="nf-storage-bar">
                    <div class="nf-storage-used" style="width: 18%;"></div>
                    <div class="nf-storage-app" id="nf-storage-app-bar" style="width: 6%;"></div>
                  </div>
                  <div class="nf-storage-legend">
                    <span><i class="nf-dot-sq" style="background:#71717a;"></i>Navegador</span>
                    <span><i class="nf-dot-sq" style="background:#4f6ef7;"></i>Xuper TV • <strong id="nf-storage-kb">0 KB</strong></span>
                    <span><i class="nf-dot-sq" style="background:#3f3f46;"></i>Disponible</span>
                  </div>
                </div>
              </div>

              <div class="nf-settings-section">
                <h3 class="nf-settings-heading">Acerca de</h3>
                <div class="nf-device-card">
                  <span class="nf-menu-icon" style="margin-top:2px;"><svg viewBox="0 0 24 24"><path d="M17 1.01L7 1a2 2 0 0 0-2 2v18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3a2 2 0 0 0-2-1.99zM17 19H7V5h10v14z"/></svg></span>
                  <div class="nf-device-info" id="nf-device-info">
                    <strong>Dispositivo</strong>
                    Cargando información...
                  </div>
                </div>
                <button type="button" class="nf-menu-row" data-nf-nav="account">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-4.33 0-8 2.17-8 5v1h16v-1c0-2.83-3.67-5-8-5z"/></svg></span>
                    <span class="nf-menu-label">Cuenta</span>
                  </span>
                  <span class="nf-menu-chevron">↗</span>
                </button>
              </div>

              <div class="nf-settings-section">
                <h3 class="nf-settings-heading">Diagnósticos</h3>
                <button type="button" class="nf-menu-row" id="nf-diag-net-btn">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M1 9l2 2c4.97-4.97 13.03-4.97 18 0l2-2C16.93 2.93 7.08 2.93 1 9zm8 8l3 3 3-3a4.237 4.237 0 0 0-6 0zm-4-4l2 2a7.074 7.074 0 0 1 10 0l2-2C15.14 9.14 8.87 9.14 5 13z"/></svg></span>
                    <span class="nf-menu-label">Comprobar red</span>
                  </span>
                </button>
                <button type="button" class="nf-menu-row" id="nf-diag-play-btn">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 15h-2v-6h2zm0-8h-2V7h2z"/></svg></span>
                    <span class="nf-menu-label">Especificación de reproducción</span>
                  </span>
                  <span class="nf-menu-chevron">›</span>
                </button>
                <button type="button" class="nf-menu-row" id="nf-diag-speed-btn">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M20.38 8.57l-1.23 1.85a8 8 0 0 1-.22 7.58H5.07A8 8 0 0 1 15.58 6.85l1.85-1.23A10 10 0 0 0 3.35 19a2 2 0 0 0 1.72 1h13.85a2 2 0 0 0 1.74-1 10 10 0 0 0-.27-10.44zm-9.79 6.84a2 2 0 0 0 2.83 0l5.66-8.49-8.49 5.66a2 2 0 0 0 0 2.83z"/></svg></span>
                    <span class="nf-menu-label">Prueba de velocidad de Internet</span>
                  </span>
                  <span class="nf-menu-chevron">↗</span>
                </button>
                <div class="nf-diag-result hidden" id="nf-diag-output"></div>
              </div>

              <div class="nf-settings-section">
                <h3 class="nf-settings-heading">Legal</h3>
                <button type="button" class="nf-menu-row" data-nf-legal="Licencias de código abierto: HLS.js (Apache-2.0), Capacitor (MIT).">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm2 16H8v-2h8zm0-4H8v-2h8zm-3-5V3.5L18.5 9z"/></svg></span>
                    <span class="nf-menu-label">Licencias de código abierto</span>
                  </span>
                </button>
                <button type="button" class="nf-menu-row" data-nf-legal="Privacidad: tus preferencias, historial y perfiles se guardan localmente y solo se sincronizan si inicias sesión.">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm2 16H8v-2h8zm0-4H8v-2h8zm-3-5V3.5L18.5 9z"/></svg></span>
                    <span class="nf-menu-label">Privacidad</span>
                  </span>
                  <span class="nf-menu-chevron">↗</span>
                </button>
                <button type="button" class="nf-menu-row" data-nf-legal="Preferencias de cookies: Xuper TV Pro no usa cookies publicitarias propias; solo almacenamiento local para sesión y progreso.">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm2 16H8v-2h8zm0-4H8v-2h8zm-3-5V3.5L18.5 9z"/></svg></span>
                    <span class="nf-menu-label">Preferencias de cookies</span>
                  </span>
                </button>
                <button type="button" class="nf-menu-row" data-nf-legal="Términos de uso: aplicación personal de interfaz y reproducción de listas y fuentes configuradas por el usuario.">
                  <span class="nf-menu-row-left">
                    <span class="nf-menu-icon"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm2 16H8v-2h8zm0-4H8v-2h8zm-3-5V3.5L18.5 9z"/></svg></span>
                    <span class="nf-menu-label">Términos de uso</span>
                  </span>
                  <span class="nf-menu-chevron">↗</span>
                </button>
              </div>
            </div>

            <!-- VISTA 3: CUENTA Y SINCRONIZACIÓN -->
            <div class="nf-sheet-view hidden" id="nf-view-account">
              <div class="nf-settings-section">
                <h3 class="nf-settings-heading">Sesión y nube</h3>
                <div id="profiles-auth-status" class="nf-device-card hidden" style="flex-direction:column;gap:10px;">
                  <div class="nf-device-info">
                    <strong>Cuenta conectada</strong>
                    <span id="profiles-auth-email-label"></span>
                  </div>
                  <button type="button" id="profiles-logout-btn" class="nf-danger-btn">Cerrar sesión</button>
                </div>
                <div id="profiles-auth-form" class="nf-settings-section">
                  <button type="button" id="profiles-google-btn" class="yt-connect-primary-btn" style="margin-bottom:6px;">
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"/>
                      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/>
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/>
                    </svg>
                    <span>Continuar con Google</span>
                  </button>
                  <input type="email" id="profiles-auth-email" class="nf-input-dark" placeholder="Correo electrónico" autocomplete="email" />
                  <input type="password" id="profiles-auth-pass" class="nf-input-dark" placeholder="Contraseña (mín. 6 caracteres)" autocomplete="current-password" />
                  <button type="button" id="profiles-login-btn" class="nf-primary-btn">Iniciar sesión</button>
                  <div id="profiles-auth-msg" class="profiles-auth-msg"></div>
                </div>
              </div>

              <div class="nf-settings-section">
                <h3 class="nf-settings-heading">Vincular otro dispositivo</h3>
                <div class="nf-device-card" style="justify-content:space-between;align-items:center;">
                  <div class="nf-device-info">
                    <strong>Código de este dispositivo</strong>
                    Úsalo en tu TV o celular para sincronizar perfiles
                  </div>
                  <strong id="profiles-sync-code-val" style="font-size:1.1rem;letter-spacing:0.12em;color:#60a5fa;">------</strong>
                </div>
                <input type="text" id="profiles-link-input" class="nf-input-dark" maxlength="6" placeholder="Código de otro dispositivo (ej. XUP482)" />
                <button type="button" id="profiles-link-btn" class="nf-primary-btn">Vincular cuenta</button>
              </div>
            </div>

            <!-- VISTA 4: CREAR / EDITAR PERFIL -->
            <div class="nf-sheet-view hidden" id="nf-view-editor">
              <div class="nf-settings-section">
                <h3 class="nf-settings-heading" id="nf-editor-heading">Nombre del perfil</h3>
                <input type="text" id="profiles-new-name" class="nf-input-dark" maxlength="18" placeholder="Ej. Reinaldo, Kids, Invitado" />
              </div>
              <section class="profile-avatar-picker" id="profile-avatar-picker" aria-label="Elegir avatar" style="display:block;">
                ${Object.entries(profileAvatarCollections).map(([collection, names], groupIndex) => `<section class="profile-avatar-collection"><h4>${collection}</h4><div class="profile-avatar-options">${names.map((name, localIndex) => {
                  const i = Object.keys(profileAvatarCollections).slice(0, groupIndex).reduce((n, key) => n + profileAvatarCollections[key].length, 0) + localIndex;
                  return `<button type="button" class="profile-avatar-option ${i === 0 ? "is-selected" : ""}" data-avatar="avatar-${i}" aria-label="${name}" title="${name}" aria-pressed="${i === 0}">${profileAvatarGraphic(`avatar-${i}`)}</button>`;
                }).join("")}</div></section>`).join("")}
              </section>
              <button type="button" id="profile-avatar-confirm" class="nf-primary-btn">Guardar perfil</button>
            </div>

            <!-- VISTA 5: AYUDA -->
            <div class="nf-sheet-view hidden" id="nf-view-help">
              <div class="nf-device-card" style="flex-direction:column;gap:8px;">
                <div class="nf-device-info">
                  <strong>Fuentes de reproducción (Xuper TV y Embed)</strong>
                  En cada película o serie puedes elegir entre Xuper TV (tu reproductor sin anuncios) o Embed (respaldo externo). Si una fuente falla, puedes cambiar a la otra en 1 clic.
                </div>
              </div>
              <div class="nf-device-card" style="flex-direction:column;gap:8px;">
                <div class="nf-device-info">
                  <strong>Listas M3U y enlaces de Vimeo</strong>
                  Abre el botón Listas en la barra superior para cargar tus propias listas .m3u o pegar un enlace de Vimeo directamente.
                </div>
              </div>
              <div class="nf-device-card" style="flex-direction:column;gap:8px;">
                <div class="nf-device-info">
                  <strong>Sincronizar TV y celular</strong>
                  Ve a Cuenta para iniciar sesión o ingresar el código de 6 caracteres de otro dispositivo.
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const headerEl = modal.querySelector("#nf-sheet-header");
      const titleEl = modal.querySelector("#nf-sheet-title");
      const backBtn = modal.querySelector("#nf-sheet-back");
      const closeBtn = modal.querySelector("#profiles-close-btn");
      const viewTitles = {
        profile: "Perfil",
        settings: "Configuración de la app",
        account: "Cuenta",
        editor: "Editar perfil",
        help: "Ayuda"
      };

      const switchView = (viewName, customTitle) => {
        ["profile", "settings", "account", "editor", "help"].forEach((v) => {
          const el = modal.querySelector(`#nf-view-${v}`);
          if (el) el.classList.toggle("hidden", v !== viewName);
        });
        const isSub = viewName !== "profile";
        headerEl.classList.toggle("is-subview", isSub);
        backBtn.classList.toggle("hidden", !isSub);
        closeBtn.classList.toggle("hidden", isSub);
        titleEl.textContent = customTitle || viewTitles[viewName] || "Perfil";
        const body = modal.querySelector(".nf-sheet-body");
        if (body) body.scrollTop = 0;
        if (viewName === "settings") refreshSettingsUI();
      };

      modal._switchView = switchView;

      const openProfileEditor = (prof) => {
        editingProfileId = prof ? prof.id : null;
        const inp = modal.querySelector("#profiles-new-name");
        const heading = modal.querySelector("#nf-editor-heading");
        const confirmBtn = modal.querySelector("#profile-avatar-confirm");
        selectedAvatar = (prof && prof.avatar_url) || "avatar-0";
        if (inp) inp.value = prof ? (prof.name || "") : "";
        if (heading) heading.textContent = prof ? "Editar nombre y avatar" : "Nuevo perfil";
        if (confirmBtn) confirmBtn.textContent = prof ? "Guardar cambios" : "Crear perfil";
        modal.querySelectorAll(".profile-avatar-option").forEach((option) => {
          const active = option.dataset.avatar === selectedAvatar;
          option.classList.toggle("is-selected", active);
          option.setAttribute("aria-pressed", String(active));
        });
        switchView("editor", prof ? "Editar perfil" : "Agregar perfil");
      };
      modal._openProfileEditor = openProfileEditor;

      const setSwitchUI = (btn, on) => {
        if (!btn) return;
        btn.classList.toggle("is-on", Boolean(on));
        btn.setAttribute("aria-pressed", String(Boolean(on)));
        const knob = btn.querySelector(".nf-switch-knob");
        if (knob) knob.textContent = on ? "✓" : "";
      };

      const refreshSettingsUI = () => {
        const s = getAppSettings();
        const cellVal = modal.querySelector("#nf-set-cellular-val");
        const qualVal = modal.querySelector("#nf-set-quality-val");
        if (cellVal) cellVal.textContent = s.cellularData;
        if (qualVal) qualVal.textContent = s.quality;
        setSwitchUI(modal.querySelector("#nf-sw-preview"), s.autoplayPreview);
        setSwitchUI(modal.querySelector("#nf-sw-notif"), s.notifications);
        setSwitchUI(modal.querySelector("#nf-sw-wifi"), s.wifiOnly);

        const kb = estimateLocalStorageKB();
        const kbEl = modal.querySelector("#nf-storage-kb");
        const barEl = modal.querySelector("#nf-storage-app-bar");
        if (kbEl) kbEl.textContent = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
        if (barEl) barEl.style.width = `${Math.max(4, Math.min(60, Math.round((kb / 5120) * 100)))}%`;

        const devEl = modal.querySelector("#nf-device-info");
        if (devEl) {
          const isNative = Boolean(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
          const plat = isNative ? "Android (App nativa)" : (navigator.platform || "Navegador Web");
          const resStr = `${window.screen.width}×${window.screen.height}`;
          const hlsOk = typeof Hls !== "undefined" && Hls.isSupported() ? "HLS.js activo" : "HTML5 nativo";
          devEl.innerHTML = `
            <strong>Dispositivo</strong>
            Versión: Xuper TV Pro 0.1.6<br/>
            Plataforma: ${plat}<br/>
            Pantalla: ${resStr}<br/>
            Reproductor: ${hlsOk}<br/>
            Origen: ${location.host || "Local"}
          `;
        }
      };

      modal.addEventListener("click", (e) => {
        if (e.target === modal) modal.classList.add("hidden");
      });
      closeBtn.addEventListener("click", () => modal.classList.add("hidden"));
      backBtn.addEventListener("click", () => switchView("profile"));

      modal.querySelectorAll("[data-nf-nav]").forEach((btn) => {
        btn.addEventListener("click", () => switchView(btn.dataset.nfNav));
      });

      modal.querySelector("#nf-edit-active-btn").addEventListener("click", () => {
        openProfileEditor(activeProfile || profilesList[0] || { id: "local-1", name: "Principal", avatar_url: "avatar-0" });
      });

      modal.querySelector("#nf-manage-profiles-btn").addEventListener("click", (e) => {
        manageMode = !manageMode;
        e.currentTarget.classList.toggle("is-active", manageMode);
        e.currentTarget.textContent = manageMode ? "Listo" : "Administrar perfiles";
        modal._manageMode = manageMode;
        renderProfilesGrid(modal);
      });

      const CELLULAR_MODES = ["Automático", "Solo Wi-Fi", "Ahorro de datos", "Máxima calidad"];
      modal.querySelector("#nf-set-cellular").addEventListener("click", () => {
        const cur = getAppSettings().cellularData;
        const next = CELLULAR_MODES[(CELLULAR_MODES.indexOf(cur) + 1) % CELLULAR_MODES.length];
        saveAppSettings({ cellularData: next });
        refreshSettingsUI();
      });

      const QUALITY_MODES = ["Estándar", "Alta (Full HD)", "Ahorro"];
      modal.querySelector("#nf-set-quality").addEventListener("click", () => {
        const cur = getAppSettings().quality;
        const next = QUALITY_MODES[(QUALITY_MODES.indexOf(cur) + 1) % QUALITY_MODES.length];
        saveAppSettings({ quality: next });
        refreshSettingsUI();
      });

      modal.querySelector("#nf-sw-preview").addEventListener("click", () => {
        saveAppSettings({ autoplayPreview: !getAppSettings().autoplayPreview });
        refreshSettingsUI();
      });
      modal.querySelector("#nf-sw-notif").addEventListener("click", () => {
        saveAppSettings({ notifications: !getAppSettings().notifications });
        refreshSettingsUI();
      });
      modal.querySelector("#nf-sw-wifi").addEventListener("click", () => {
        saveAppSettings({ wifiOnly: !getAppSettings().wifiOnly });
        refreshSettingsUI();
      });

      modal.querySelector("#nf-clear-cache-btn").addEventListener("click", () => {
        try { localStorage.removeItem("xuper_vod_cache_v1"); } catch (e) {}
        const out = modal.querySelector("#nf-diag-output");
        if (out) {
          out.textContent = "✓ Caché de catálogo VOD limpiada correctamente.";
          out.classList.remove("hidden");
        }
        refreshSettingsUI();
      });

      const showDiag = (txt) => {
        const out = modal.querySelector("#nf-diag-output");
        if (!out) return;
        out.textContent = txt;
        out.classList.remove("hidden");
      };

      modal.querySelector("#nf-diag-net-btn").addEventListener("click", async () => {
        showDiag("Comprobando conexión con el servidor local...");
        const t0 = performance.now();
        try {
          const res = await fetch("/api/service", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ method: "ping", payload: {} })
          });
          const data = await res.json();
          const ms = Math.round(performance.now() - t0);
          showDiag(`✓ Red y servidor activos (${ms} ms) • Servicio v${data.version || "2.2"} • Relay FFmpeg: ${data.relayAvailable ? "OK" : "No instalado"}`);
        } catch (err) {
          showDiag("✕ No se pudo contactar con el servidor local (/api/service).");
        }
      });

      modal.querySelector("#nf-diag-play-btn").addEventListener("click", () => {
        const vid = document.createElement("video");
        const h264 = vid.canPlayType('video/mp4; codecs="avc1.42E01E"') ? "Sí" : "No";
        const hevc = vid.canPlayType('video/mp4; codecs="hvc1"') ? "Sí" : "No";
        const hls = typeof Hls !== "undefined" && Hls.isSupported() ? "HLS.js + MSE" : (vid.canPlayType("application/vnd.apple.mpegurl") ? "Nativo" : "No");
        showDiag(`HLS: ${hls} • H.264: ${h264} • HEVC/H.265: ${hevc} • Pantalla completa: ${document.fullscreenEnabled ? "Sí" : "Limitada"}`);
      });

      modal.querySelector("#nf-diag-speed-btn").addEventListener("click", () => {
        window.open("https://fast.com/es/", "_blank", "noopener,noreferrer");
      });

      modal.querySelectorAll("[data-nf-legal]").forEach((btn) => {
        btn.addEventListener("click", () => showDiag(btn.dataset.nfLegal));
      });

      const setAuthMsg = (txt, isErr = false) => {
        const msgEl = modal.querySelector("#profiles-auth-msg");
        if (!msgEl) return;
        msgEl.textContent = txt || "";
        msgEl.style.color = isErr ? "#f87171" : "#34d399";
      };

      const refreshAuthUI = () => {
        const email = (currentAccount && currentAccount.email) || localStorage.getItem(STORAGE_AUTH_EMAIL) || "";
        const stEl = modal.querySelector("#profiles-auth-status");
        const fmEl = modal.querySelector("#profiles-auth-form");
        const lbl = modal.querySelector("#profiles-auth-email-label");
        const quickLogoutLbl = modal.querySelector("#nf-quick-logout-label");
        if (email) {
          if (stEl) stEl.classList.remove("hidden");
          if (fmEl) fmEl.classList.add("hidden");
          if (lbl) lbl.textContent = email;
          if (quickLogoutLbl) quickLogoutLbl.textContent = "Cerrar sesión";
        } else {
          if (stEl) stEl.classList.add("hidden");
          if (fmEl) fmEl.classList.remove("hidden");
          if (quickLogoutLbl) quickLogoutLbl.textContent = "Iniciar sesión";
        }
      };

      const doLogout = () => {
        try { localStorage.removeItem(STORAGE_AUTH_EMAIL); } catch (e) {}
        try { localStorage.removeItem(STORAGE_AUTH_TOKEN); } catch (e) {}
        authAccessToken = "";
        if (currentAccount) currentAccount.email = "";
        setAuthMsg("");
        refreshAuthUI();
      };

      modal.querySelector("#nf-quick-logout-row").addEventListener("click", () => {
        const email = (currentAccount && currentAccount.email) || localStorage.getItem(STORAGE_AUTH_EMAIL) || "";
        if (email) {
          doLogout();
          switchView("account");
        } else {
          switchView("account");
        }
      });

      modal.querySelector("#profiles-login-btn").addEventListener("click", async () => {
        const email = (modal.querySelector("#profiles-auth-email").value || "").trim().toLowerCase();
        const password = modal.querySelector("#profiles-auth-pass").value || "";
        if (!email || password.length < 6) return setAuthMsg("Ingresa correo y contraseña (mín. 6 caracteres).", true);
        setAuthMsg("Iniciando sesión...");
        try {
          const authRes = await sbAuthFetch("token?grant_type=password", { email, password });
          const uid = authRes && authRes.user && authRes.user.id;
          if (!uid) throw new Error("No se pudo verificar el usuario.");
          authAccessToken = authRes.access_token || "";
          try { if (authAccessToken) localStorage.setItem(STORAGE_AUTH_TOKEN, authAccessToken); } catch (e) {}
          const accs = await sbFetch(`xuper_accounts?auth_user_id=eq.${uid}&select=*`);
          if (Array.isArray(accs) && accs[0]) {
            currentAccount = accs[0];
            try {
              localStorage.setItem(STORAGE_SYNC_CODE, currentAccount.sync_code);
              localStorage.setItem(STORAGE_AUTH_EMAIL, email);
            } catch (e) {}
            profilesList = await sbFetch(`xuper_profiles?account_id=eq.${currentAccount.id}&order=updated_at.asc&select=*`) || [];
            if (profilesList[0]) applyProfileToAppState(profilesList[0]);
          } else if (currentAccount) {
            await sbFetch(`xuper_accounts?id=eq.${currentAccount.id}`, {
              method: "PATCH",
              body: { auth_user_id: uid, email }
            });
            currentAccount.auth_user_id = uid;
            currentAccount.email = email;
            try { localStorage.setItem(STORAGE_AUTH_EMAIL, email); } catch (e) {}
          }
          setAuthMsg("Sesión iniciada correctamente.");
          refreshAuthUI();
          renderProfilesGrid(modal);
        } catch (err) {
          setAuthMsg(err.message || "Error al iniciar sesión.", true);
        }
      });

      const googleBtn = modal.querySelector("#profiles-google-btn");
      if (googleBtn) {
        googleBtn.addEventListener("click", () => {
          if (typeof window.kovaStartSupabaseGoogleLogin === "function") {
            window.kovaStartSupabaseGoogleLogin("");
          }
        });
      }

      modal.querySelector("#profiles-logout-btn").addEventListener("click", doLogout);
      refreshAuthUI();

      modal.querySelector("#profiles-link-btn").addEventListener("click", async () => {
        const inp = modal.querySelector("#profiles-link-input");
        const code = (inp && inp.value || "").trim().toUpperCase();
        if (code.length < 4) return;
        const ok = await loadOrCreateAccount(code);
        if (ok && profilesList[0]) {
          applyProfileToAppState(profilesList[0]);
          renderProfilesGrid(modal);
          if (inp) inp.value = "";
          switchView("profile");
        } else {
          alert("No se encontró ninguna cuenta con ese código.");
        }
      });

      modal.querySelector("#profile-avatar-confirm").addEventListener("click", async () => {
        const inp = modal.querySelector("#profiles-new-name");
        const name = (inp && inp.value || "").trim();
        if (!name) return;
        if (editingProfileId) {
          const target = profilesList.find((p) => p.id === editingProfileId);
          if (target) {
            target.name = name;
            target.avatar_url = selectedAvatar;
            target.is_kids = /niñ|kid/i.test(name);
            if (currentAccount && !String(target.id).startsWith("local-")) {
              sbFetch(`xuper_profiles?id=eq.${target.id}`, {
                method: "PATCH",
                body: { name, avatar_url: selectedAvatar, is_kids: target.is_kids }
              }).catch(() => {});
            }
            if (activeProfile && activeProfile.id === target.id) {
              applyProfileToAppState(target);
            }
          }
        } else {
          let createdProf = null;
          if (currentAccount) {
            try {
              const created = await sbFetch("xuper_profiles", {
                method: "POST",
                body: {
                  account_id: currentAccount.id,
                  name,
                  avatar_color: "#22c55e",
                  avatar_url: selectedAvatar,
                  is_kids: /niñ|kid/i.test(name)
                }
              });
              if (Array.isArray(created) && created[0]) createdProf = created[0];
            } catch (e) {}
          }
          if (!createdProf) {
            createdProf = {
              id: `local-${Date.now()}`,
              name,
              avatar_color: "#22c55e",
              avatar_url: selectedAvatar,
              is_kids: /niñ|kid/i.test(name),
              favorites: [],
              history: [],
              progress: {}
            };
          }
          profilesList.push(createdProf);
        }
        if (inp) inp.value = "";
        renderProfilesGrid(modal);
        switchView("profile");
      });

      modal.querySelectorAll(".profile-avatar-option").forEach((btn) => {
        btn.addEventListener("click", () => {
          selectedAvatar = btn.dataset.avatar || "avatar-0";
          modal.querySelectorAll(".profile-avatar-option").forEach((option) => {
            option.setAttribute("aria-pressed", String(option === btn));
            option.classList.toggle("is-selected", option === btn);
          });
        });
      });
    }

    if (typeof modal._switchView === "function") modal._switchView("profile");
    renderProfilesGrid(modal);
    modal.classList.remove("hidden");
  }

  function renderProfilesGrid(modal) {
    const grid = modal.querySelector("#profiles-grid");
    const codeEl = modal.querySelector("#profiles-sync-code-val");
    const activeAvatarEl = modal.querySelector("#nf-active-avatar");
    const activeNameEl = modal.querySelector("#nf-active-name");
    if (codeEl) codeEl.textContent = (currentAccount && currentAccount.sync_code) || "------";

    if (!profilesList || profilesList.length === 0) {
      profilesList = [{
        id: "local-principal",
        name: "Principal",
        avatar_color: "#3b82f6",
        avatar_url: "avatar-0",
        is_kids: false
      }];
    }
    const current = activeProfile || profilesList[0];
    if (activeAvatarEl && current) activeAvatarEl.innerHTML = profileAvatarGraphic(current.avatar_url);
    if (activeNameEl && current) activeNameEl.textContent = current.name || "Principal";

    if (!grid) return;
    grid.innerHTML = "";

    const others = profilesList.filter((p) => !current || p.id !== current.id);
    others.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nf-mini-profile-btn";
      btn.innerHTML = `
        <div class="nf-mini-avatar">${profileAvatarGraphic(p.avatar_url)}</div>
        ${modal._manageMode ? '<span class="nf-manage-badge">✎</span>' : ""}
        <span class="nf-mini-name">${p.name}</span>
      `;
      btn.addEventListener("click", () => {
        if (modal._manageMode && typeof modal._openProfileEditor === "function") {
          modal._openProfileEditor(p);
          return;
        }
        applyProfileToAppState(p);
        renderProfilesGrid(modal);
        modal.classList.add("hidden");
        if (p.is_kids && typeof selectSection === "function") {
          selectSection("kids");
        }
      });
      grid.appendChild(btn);
    });

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "nf-mini-profile-btn is-add";
    addBtn.innerHTML = `
      <div class="nf-mini-avatar">+</div>
      <span class="nf-mini-name">Agregar</span>
    `;
    addBtn.addEventListener("click", () => {
      if (typeof modal._openProfileEditor === "function") {
        modal._openProfileEditor(null);
      }
    });
    grid.appendChild(addBtn);
  }

  function injectProfileButton() {
    const topRight = document.querySelector(".topbar-right");
    if (!topRight || document.getElementById("btn-profile-switcher")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btn-profile-switcher";
    btn.className = "pill-btn profile-switcher-btn focusable";
    btn.title = "Perfiles y Sincronización";
    btn.innerHTML = `<span class="profile-btn-avatar">${profileAvatarGraphic("avatar-0")}</span><span class="profile-btn-name">Perfiles</span><svg class="profile-btn-caret" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5z"/></svg>`;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openProfilesModal();
    });
    const clock = topRight.querySelector(".topbar-clock");
    if (clock) topRight.insertBefore(btn, clock);
    else topRight.appendChild(btn);
    updateProfileButtonUI();
  }

  window.kovaSupabaseGoogleEnabled = false;
  (async function checkSupabaseGoogleProvider() {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
        headers: { "apikey": SUPABASE_KEY }
      });
      if (res.ok) {
        const cfg = await res.json();
        window.kovaSupabaseGoogleEnabled = Boolean(cfg && cfg.external && cfg.external.google);
      }
    } catch (e) {}
  })();

  window.kovaStartSupabaseGoogleLogin = function (returnSection) {
    if (!window.kovaSupabaseGoogleEnabled) {
      const base = typeof window.getBackendBaseUrl === "function"
        ? String(window.getBackendBaseUrl() || "").replace(/\/$/, "")
        : "";
      window.location.href = `${base}/api/youtube/auth/start`;
      return;
    }
    const targetUrl = new URL(window.location.href);
    targetUrl.hash = "";
    targetUrl.searchParams.set("screen", "home");
    if (returnSection) targetUrl.searchParams.set("section", returnSection);
    const authUrl = new URL(`${SUPABASE_URL}/auth/v1/authorize`);
    authUrl.searchParams.set("provider", "google");
    authUrl.searchParams.set("redirect_to", targetUrl.toString());
    authUrl.searchParams.set("scopes", "https://www.googleapis.com/auth/youtube.readonly");
    authUrl.searchParams.set("access_type", "offline");
    authUrl.searchParams.set("prompt", "consent");
    window.location.href = authUrl.toString();
  };

  async function handleSupabaseOAuthHashCallback() {
    const rawHash = String(window.location.hash || "").replace(/^#/, "");
    if (!rawHash || !rawHash.includes("access_token=")) return false;
    const params = new URLSearchParams(rawHash);
    const accessToken = params.get("access_token") || "";
    const providerToken = params.get("provider_token") || "";
    const providerRefreshToken = params.get("provider_refresh_token") || "";
    const expiresIn = Number(params.get("expires_in")) || 3500;
    if (!accessToken) return false;

    authAccessToken = accessToken;
    try { localStorage.setItem(STORAGE_AUTH_TOKEN, accessToken); } catch (e) {}

    // Limpiar el hash sensible de la barra de direcciones
    try {
      const cleanUrl = window.location.pathname + window.location.search;
      window.history.replaceState(null, "", cleanUrl);
    } catch (e) {}

    try {
      const uRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
        headers: {
          "apikey": SUPABASE_KEY,
          "Authorization": `Bearer ${accessToken}`
        }
      });
      if (uRes.ok) {
        const sbUser = await uRes.json();
        const uid = sbUser && sbUser.id;
        const email = (sbUser && sbUser.email) || "";
        if (email) {
          try { localStorage.setItem(STORAGE_AUTH_EMAIL, email); } catch (e) {}
        }
        if (uid) {
          const accs = await sbFetch(`xuper_accounts?auth_user_id=eq.${uid}&select=*`).catch(() => []);
          if (Array.isArray(accs) && accs[0]) {
            currentAccount = accs[0];
            try { localStorage.setItem(STORAGE_SYNC_CODE, currentAccount.sync_code); } catch (e) {}
            profilesList = await sbFetch(`xuper_profiles?account_id=eq.${currentAccount.id}&order=updated_at.asc&select=*`).catch(() => []) || [];
          } else {
            await loadOrCreateAccount();
            if (currentAccount && currentAccount.id) {
              await sbFetch(`xuper_accounts?id=eq.${currentAccount.id}`, {
                method: "PATCH",
                body: { auth_user_id: uid, email }
              }).catch(() => {});
              currentAccount.email = email;
            }
          }
        }
      }
    } catch (e) {}

    if (providerToken) {
      const base = typeof window.getBackendBaseUrl === "function"
        ? String(window.getBackendBaseUrl() || "").replace(/\/$/, "")
        : "";
      await fetch(`${base}/api/youtube/auth/supabase-session`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accessToken,
          providerToken,
          providerRefreshToken,
          expiresIn
        })
      }).catch(() => {});
    }

    return true;
  }

  async function initProfilesSync() {
    injectProfileButton();
    try {
      const cameFromOAuth = await handleSupabaseOAuthHashCallback();
      if (!currentAccount) {
        await loadOrCreateAccount();
      }
      let savedProfId = "";
      try { savedProfId = localStorage.getItem(STORAGE_PROFILE_ID) || ""; } catch (e) {}
      const picked = profilesList.find((p) => p.id === savedProfId) || profilesList[0];
      if (picked) applyProfileToAppState(picked);

      const urlParams = new URLSearchParams(window.location.search);
      if ((cameFromOAuth || urlParams.get("section") === "youtube") && typeof selectSection === "function") {
        setTimeout(() => selectSection("youtube"), 250);
      }
    } catch (e) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => setTimeout(initProfilesSync, 400));
  } else {
    setTimeout(initProfilesSync, 400);
  }
})();

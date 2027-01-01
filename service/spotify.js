'use strict';

/**
 * KOVA PLAY — Spotify OAuth 2.0 (Multi-User Cookie Sessions) + Spotify Web API
 * Zero external dependencies (Node 18+ built-in fetch & crypto).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_FILE = path.join(ROOT_DIR, '.spotify-oauth.json');
const TOKENS_FILE = path.join(ROOT_DIR, '.spotify-tokens.json');

const SPOTIFY_AUTH_URL = 'https://accounts.spotify.com/authorize';
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SPOTIFY_API_BASE = 'https://api.spotify.com/v1';

const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-read-email',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
  'user-read-recently-played',
  'streaming',
  'user-read-playback-state',
  'user-modify-playback-state'
].join(' ');

const COOKIE_NAME = 'kova_sp_sid';
const pendingStates = new Map();
const responseCache = new Map();

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonSafe(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

function parseCookies(req) {
  const out = {};
  const raw = String((req && req.headers && req.headers.cookie) || '');
  if (!raw) return out;
  raw.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx <= 0) return;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}

function getSessionId(req) {
  const cookies = parseCookies(req);
  const sid = String(cookies[COOKIE_NAME] || '').trim();
  if (/^[a-f0-9]{32,64}$/i.test(sid)) return sid;
  return '';
}

function buildSessionCookie(sid, req, maxAgeSec = 60 * 60 * 24 * 30) {
  const fwdProto = String((req && req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim().toLowerCase();
  const isHttps = fwdProto === 'https';
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(sid)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function getOAuthConfig() {
  const saved = readJsonSafe(CONFIG_FILE) || {};
  const clientId = String(process.env.SPOTIFY_CLIENT_ID || saved.clientId || '').trim();
  const clientSecret = String(process.env.SPOTIFY_CLIENT_SECRET || saved.clientSecret || '').trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret)
  };
}

function saveOAuthConfig(clientId, clientSecret) {
  return writeJsonSafe(CONFIG_FILE, {
    clientId: String(clientId || '').trim(),
    clientSecret: String(clientSecret || '').trim(),
    updatedAt: new Date().toISOString()
  });
}

function readTokenStore() {
  const data = readJsonSafe(TOKENS_FILE);
  if (data && data.sessions && typeof data.sessions === 'object') return data;
  return { sessions: {} };
}

function getSavedTokens(sid) {
  if (!sid) return null;
  const store = readTokenStore();
  return store.sessions[sid] || null;
}

function saveTokens(sid, tokens) {
  if (!sid) return false;
  const store = readTokenStore();
  store.sessions[sid] = { ...tokens, updatedAt: Date.now() };
  return writeJsonSafe(TOKENS_FILE, store);
}

function clearTokens(sid) {
  if (!sid) return;
  const store = readTokenStore();
  if (store.sessions[sid]) {
    delete store.sessions[sid];
    writeJsonSafe(TOKENS_FILE, store);
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(`sp:${sid}:`)) responseCache.delete(key);
  }
}

function getCached(key) {
  const entry = responseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached(key, value, ttlMs = 120000) {
  if (responseCache.size > 120) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function getValidAccessToken(sid) {
  const tokens = getSavedTokens(sid);
  if (!tokens || !tokens.access_token) return null;
  if (tokens.expires_at && Date.now() < tokens.expires_at - 60000) {
    return tokens.access_token;
  }
  if (!tokens.refresh_token) return tokens.access_token;

  const cfg = getOAuthConfig();
  if (!cfg.configured) return tokens.access_token;

  try {
    const basicAuth = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token
    });
    const res = await fetch(SPOTIFY_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: body.toString()
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.access_token) return null;
    const updated = {
      ...tokens,
      access_token: data.access_token,
      refresh_token: data.refresh_token || tokens.refresh_token,
      expires_at: Date.now() + (Number(data.expires_in) || 3500) * 1000
    };
    saveTokens(sid, updated);
    return updated.access_token;
  } catch {
    return null;
  }
}

async function spApiFetch(sid, endpointPath, params = {}) {
  const token = await getValidAccessToken(sid);
  if (!token) {
    const err = new Error('No hay sesión de Spotify activa');
    err.statusCode = 401;
    throw err;
  }
  const url = new URL(`${SPOTIFY_API_BASE}${endpointPath}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json'
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (data && data.error && data.error.message) || `Spotify API HTTP ${res.status}`;
    const err = new Error(msg);
    err.statusCode = res.status;
    throw err;
  }
  return data;
}

function formatDurationMs(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function normalizeTrack(tr) {
  if (!tr || !tr.id) return null;
  const album = tr.album || {};
  const imgs = Array.isArray(album.images) ? album.images : [];
  const art = (imgs[1] && imgs[1].url) || (imgs[0] && imgs[0].url) || '';
  const artists = Array.isArray(tr.artists) ? tr.artists.map((a) => a.name).filter(Boolean).join(', ') : '';
  return {
    id: tr.id,
    uri: tr.uri || `spotify:track:${tr.id}`,
    name: tr.name || 'Canción',
    artists,
    album: album.name || '',
    image: art,
    durationMs: tr.duration_ms || 0,
    durationText: formatDurationMs(tr.duration_ms),
    previewUrl: tr.preview_url || '',
    externalUrl: (tr.external_urls && tr.external_urls.spotify) || `https://open.spotify.com/track/${tr.id}`
  };
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(payload));
}

function readBodyJson(req, limitBytes = 32768) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > limitBytes) {
        reject(new Error('Body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function handleSpotifyRoute(req, res, parsedUrl, helpers) {
  const pathname = parsedUrl.pathname;
  const origin = helpers.publicOrigin(req);
  const redirectUri = `${origin}/api/spotify/auth/callback`;
  const sid = getSessionId(req);

  // 1. Status
  if (pathname === '/api/spotify/status' && req.method === 'GET') {
    const cfg = getOAuthConfig();
    const tokens = getSavedTokens(sid);
    const connected = Boolean(tokens && tokens.access_token);
    sendJson(res, 200, {
      ok: true,
      configured: cfg.configured,
      connected,
      redirectUri,
      user: connected ? (tokens.user || null) : null,
      isPremium: Boolean(connected && tokens.user && tokens.user.product === 'premium')
    });
    return true;
  }

  // 2. Save Spotify Client ID & Secret (localhost or token-authorized)
  if (pathname === '/api/spotify/config' && req.method === 'POST') {
    if (!helpers.isPrivilegedAuthorized(req)) {
      sendJson(res, 403, { ok: false, error: 'Solo disponible desde localhost o con XUPER_API_TOKEN.' });
      return true;
    }
    try {
      const body = await readBodyJson(req);
      if (!body.clientId || !body.clientSecret) {
        sendJson(res, 400, { ok: false, error: 'Faltan Client ID y Client Secret de Spotify.' });
        return true;
      }
      saveOAuthConfig(body.clientId, body.clientSecret);
      sendJson(res, 200, { ok: true, configured: true, redirectUri });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message || 'Error guardando configuración' });
    }
    return true;
  }

  // 3. Start OAuth
  if (pathname === '/api/spotify/auth/start' && req.method === 'GET') {
    const cfg = getOAuthConfig();
    if (!cfg.configured) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>Spotify OAuth no configurado</h2><p>Configura SPOTIFY_CLIENT_ID y SPOTIFY_CLIENT_SECRET primero.</p>');
      return true;
    }
    const stateToken = crypto.randomBytes(18).toString('hex');
    const sessionSid = sid || crypto.randomBytes(24).toString('hex');
    pendingStates.set(stateToken, { createdAt: Date.now(), redirectUri, sid: sessionSid });
    for (const [k, v] of pendingStates.entries()) {
      if (Date.now() - v.createdAt > 15 * 60 * 1000) pendingStates.delete(k);
    }

    const authUrl = new URL(SPOTIFY_AUTH_URL);
    authUrl.searchParams.set('client_id', cfg.clientId);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('scope', SPOTIFY_SCOPES);
    authUrl.searchParams.set('state', stateToken);
    authUrl.searchParams.set('show_dialog', 'true');

    res.writeHead(302, {
      Location: authUrl.toString(),
      'Set-Cookie': buildSessionCookie(sessionSid, req)
    });
    res.end();
    return true;
  }

  // 4. OAuth Callback
  if (pathname === '/api/spotify/auth/callback' && req.method === 'GET') {
    const code = parsedUrl.searchParams.get('code');
    const stateToken = parsedUrl.searchParams.get('state');
    const oauthErr = parsedUrl.searchParams.get('error');
    const stateEntry = stateToken ? pendingStates.get(stateToken) : null;
    if (stateToken) pendingStates.delete(stateToken);

    if (oauthErr || !code || !stateEntry) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="background:#090b10;color:#fff;font-family:sans-serif;padding:32px;"><h2>No se completó el inicio de sesión en Spotify</h2><p>${oauthErr || 'Estado inválido o cancelado.'}</p><script>if(window.opener){window.opener.postMessage({type:'kova-sp-auth',ok:false},'*');setTimeout(()=>window.close(),1200);}</script></body></html>`);
      return true;
    }

    const cfg = getOAuthConfig();
    try {
      const basicAuth = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
      const tokenBody = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: stateEntry.redirectUri || redirectUri
      });
      const tokenRes = await fetch(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: tokenBody.toString()
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Error obteniendo token de Spotify');
      }

      let user = null;
      try {
        const uRes = await fetch(`${SPOTIFY_API_BASE}/me`, {
          headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });
        if (uRes.ok) {
          const u = await uRes.json();
          const imgs = Array.isArray(u.images) ? u.images : [];
          user = {
            id: u.id || '',
            name: u.display_name || u.email || 'Usuario Spotify',
            email: u.email || '',
            product: u.product || 'free',
            picture: (imgs[0] && imgs[0].url) || ''
          };
        }
      } catch { /* optional */ }

      const sessionSid = stateEntry.sid || sid || crypto.randomBytes(24).toString('hex');
      const prev = getSavedTokens(sessionSid) || {};
      saveTokens(sessionSid, {
        access_token: tokenData.access_token,
        refresh_token: tokenData.refresh_token || prev.refresh_token || '',
        expires_at: Date.now() + (Number(tokenData.expires_in) || 3500) * 1000,
        user
      });

      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': buildSessionCookie(sessionSid, req)
      });
      res.end(`<!doctype html><html><body style="background:#090b10;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;">
        <div>
          <h2 style="color:#1db954;">✓ Cuenta de Spotify conectada</h2>
          <p>Volviendo a KOVA PLAY...</p>
        </div>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'kova-sp-auth', ok: true }, '*');
            setTimeout(() => window.close(), 600);
          } else {
            window.location.replace('/?screen=home&section=spotify');
          }
        </script>
      </body></html>`);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="background:#090b10;color:#fff;font-family:sans-serif;padding:32px;"><h2>Error conectando con Spotify</h2><p>${String(err.message || err)}</p></body></html>`);
    }
    return true;
  }

  // 5. Logout
  if (pathname === '/api/spotify/auth/logout' && req.method === 'POST') {
    clearTokens(sid);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': buildSessionCookie('', req, 0)
    });
    res.end(JSON.stringify({ ok: true, connected: false }));
    return true;
  }

  // 6. Access Token for Spotify Web Playback SDK (Premium)
  if (pathname === '/api/spotify/token' && req.method === 'GET') {
    const token = await getValidAccessToken(sid);
    if (!token) {
      sendJson(res, 401, { ok: false, error: 'Sin sesión de Spotify' });
      return true;
    }
    sendJson(res, 200, { ok: true, accessToken: token });
    return true;
  }

  // 7. My Playlists
  if (pathname === '/api/spotify/playlists' && req.method === 'GET') {
    try {
      const cacheKey = `sp:${sid}:playlists`;
      const cached = getCached(cacheKey);
      if (cached) {
        sendJson(res, 200, { ok: true, playlists: cached });
        return true;
      }
      const data = await spApiFetch(sid, '/me/playlists', { limit: 30 });
      const playlists = (data.items || []).filter(Boolean).map((pl) => {
        const imgs = Array.isArray(pl.images) ? pl.images : [];
        return {
          id: pl.id,
          uri: pl.uri || `spotify:playlist:${pl.id}`,
          name: pl.name || 'Playlist',
          owner: (pl.owner && pl.owner.display_name) || '',
          totalTracks: (pl.tracks && pl.tracks.total) || 0,
          image: (imgs[0] && imgs[0].url) || ''
        };
      });
      setCached(cacheKey, playlists, 180000);
      sendJson(res, 200, { ok: true, playlists });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  // 8. Playlist Tracks
  if (pathname === '/api/spotify/playlist-tracks' && req.method === 'GET') {
    const playlistId = String(parsedUrl.searchParams.get('playlistId') || '').trim();
    if (!playlistId) {
      sendJson(res, 400, { ok: false, error: 'Falta playlistId' });
      return true;
    }
    try {
      const cacheKey = `sp:${sid}:pl:${playlistId}`;
      const cached = getCached(cacheKey);
      if (cached) {
        sendJson(res, 200, { ok: true, tracks: cached });
        return true;
      }
      const data = await spApiFetch(sid, `/playlists/${encodeURIComponent(playlistId)}/tracks`, { limit: 50 });
      const tracks = (data.items || []).map((it) => normalizeTrack(it && it.track)).filter(Boolean);
      setCached(cacheKey, tracks, 120000);
      sendJson(res, 200, { ok: true, tracks });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  // 9. Liked Tracks
  if (pathname === '/api/spotify/liked' && req.method === 'GET') {
    try {
      const cacheKey = `sp:${sid}:liked`;
      const cached = getCached(cacheKey);
      if (cached) {
        sendJson(res, 200, { ok: true, tracks: cached });
        return true;
      }
      const data = await spApiFetch(sid, '/me/tracks', { limit: 40 });
      const tracks = (data.items || []).map((it) => normalizeTrack(it && it.track)).filter(Boolean);
      setCached(cacheKey, tracks, 120000);
      sendJson(res, 200, { ok: true, tracks });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  // 10. Recently Played
  if (pathname === '/api/spotify/recent' && req.method === 'GET') {
    try {
      const data = await spApiFetch(sid, '/me/player/recently-played', { limit: 30 });
      const seen = new Set();
      const tracks = (data.items || [])
        .map((it) => normalizeTrack(it && it.track))
        .filter((t) => {
          if (!t || seen.has(t.id)) return false;
          seen.add(t.id);
          return true;
        });
      sendJson(res, 200, { ok: true, tracks });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  // 11. Search
  if (pathname === '/api/spotify/search' && req.method === 'GET') {
    const q = String(parsedUrl.searchParams.get('q') || '').trim();
    if (!q) {
      sendJson(res, 200, { ok: true, tracks: [], playlists: [] });
      return true;
    }
    try {
      const data = await spApiFetch(sid, '/search', { q, type: 'track,playlist', limit: 20 });
      const tracks = ((data.tracks && data.tracks.items) || []).map(normalizeTrack).filter(Boolean);
      const playlists = ((data.playlists && data.playlists.items) || []).filter(Boolean).map((pl) => {
        const imgs = Array.isArray(pl.images) ? pl.images : [];
        return {
          id: pl.id,
          uri: pl.uri || `spotify:playlist:${pl.id}`,
          name: pl.name || 'Playlist',
          owner: (pl.owner && pl.owner.display_name) || '',
          totalTracks: (pl.tracks && pl.tracks.total) || 0,
          image: (imgs[0] && imgs[0].url) || ''
        };
      });
      sendJson(res, 200, { ok: true, tracks, playlists });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  return false;
}

module.exports = { handleSpotifyRoute };

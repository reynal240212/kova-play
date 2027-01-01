'use strict';

/**
 * KOVA PLAY — YouTube OAuth 2.0 + YouTube Data API v3 + Public Search Fallback
 * Zero external dependencies (uses Node 18+ built-in fetch & crypto).
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_FILE = path.join(ROOT_DIR, '.youtube-oauth.json');
const TOKENS_FILE = path.join(ROOT_DIR, '.youtube-tokens.json');

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';
const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'openid',
  'profile',
  'email'
].join(' ');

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

function getOAuthConfig() {
  const saved = readJsonSafe(CONFIG_FILE) || {};
  const clientId = String(process.env.GOOGLE_CLIENT_ID || saved.clientId || '').trim();
  const clientSecret = String(process.env.GOOGLE_CLIENT_SECRET || saved.clientSecret || '').trim();
  return {
    clientId,
    clientSecret,
    configured: Boolean(clientId && clientSecret)
  };
}

function saveOAuthConfig(clientId, clientSecret) {
  const cleanId = String(clientId || '').trim();
  const cleanSecret = String(clientSecret || '').trim();
  return writeJsonSafe(CONFIG_FILE, {
    clientId: cleanId,
    clientSecret: cleanSecret,
    updatedAt: new Date().toISOString()
  });
}

const COOKIE_NAME = 'kova_yt_sid';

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

function readTokenStore() {
  const data = readJsonSafe(TOKENS_FILE);
  if (data && data.sessions && typeof data.sessions === 'object') {
    return data;
  }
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
    if (key.startsWith(`yt:${sid}:`)) responseCache.delete(key);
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

function setCached(key, value, ttlMs = 180000) {
  if (responseCache.size > 120) {
    const firstKey = responseCache.keys().next().value;
    if (firstKey) responseCache.delete(firstKey);
  }
  responseCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function getValidAccessToken(sid) {
  const tokens = getSavedTokens(sid);
  if (!tokens || !tokens.access_token) return null;
  const now = Date.now();
  if (tokens.expires_at && now < tokens.expires_at - 60000) {
    return tokens.access_token;
  }
  if (!tokens.refresh_token) return tokens.access_token;

  const cfg = getOAuthConfig();
  if (!cfg.configured) return tokens.access_token;

  try {
    const body = new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token'
    });
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data.access_token) return null;
    const updated = {
      ...tokens,
      access_token: data.access_token,
      expires_at: Date.now() + (Number(data.expires_in) || 3500) * 1000
    };
    saveTokens(sid, updated);
    return updated.access_token;
  } catch {
    return null;
  }
}

async function ytApiFetch(sid, endpointPath, params = {}) {
  const token = await getValidAccessToken(sid);
  if (!token) {
    const err = new Error('No hay sesión de Google activa');
    err.statusCode = 401;
    throw err;
  }
  const url = new URL(`${YT_API_BASE}${endpointPath}`);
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
    const msg = (data && data.error && data.error.message) || `YouTube API HTTP ${res.status}`;
    const err = new Error(msg);
    err.statusCode = res.status;
    throw err;
  }
  return data;
}

function normalizeApiVideo(item) {
  const sn = (item && item.snippet) || {};
  const idObj = item && item.id;
  const videoId =
    (typeof idObj === 'string' && idObj) ||
    (idObj && idObj.videoId) ||
    (sn.resourceId && sn.resourceId.videoId) ||
    (item && item.contentDetails && item.contentDetails.videoId) ||
    '';
  const thumbs = sn.thumbnails || {};
  const thumb =
    (thumbs.high && thumbs.high.url) ||
    (thumbs.medium && thumbs.medium.url) ||
    (thumbs.default && thumbs.default.url) ||
    (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '');
  return {
    videoId,
    title: sn.title || 'Video de YouTube',
    channelTitle: sn.channelTitle || sn.videoOwnerChannelTitle || '',
    channelId: sn.channelId || sn.videoOwnerChannelId || '',
    thumbnail: thumb,
    publishedAt: sn.publishedAt || '',
    description: sn.description || '',
    duration: (item && item.contentDetails && item.contentDetails.duration) || '',
    viewCount: (item && item.statistics && item.statistics.viewCount) || ''
  };
}

/* ---------------------------------------------------------------------------
 * Public YouTube Search Fallback (works without API key / before OAuth login)
 * Parses ytInitialData JSON from YouTube search HTML on the server.
 * ------------------------------------------------------------------------- */
function extractTextRuns(obj) {
  if (!obj) return '';
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) return obj.runs.map((r) => r.text || '').join('');
  return '';
}

function collectVideoRenderers(node, out = []) {
  if (!node || typeof node !== 'object' || out.length >= 28) return out;
  if (node.videoRenderer && node.videoRenderer.videoId) {
    const v = node.videoRenderer;
    const thumbs = (v.thumbnail && Array.isArray(v.thumbnail.thumbnails)) ? v.thumbnail.thumbnails : [];
    const bestThumb = thumbs[thumbs.length - 1] || thumbs[0];
    out.push({
      videoId: v.videoId,
      title: extractTextRuns(v.title) || 'Video',
      channelTitle: extractTextRuns(v.ownerText) || extractTextRuns(v.longBylineText) || '',
      channelId: (v.ownerText && v.ownerText.runs && v.ownerText.runs[0] && v.ownerText.runs[0].navigationEndpoint && v.ownerText.runs[0].navigationEndpoint.browseEndpoint && v.ownerText.runs[0].navigationEndpoint.browseEndpoint.browseId) || '',
      thumbnail: (bestThumb && bestThumb.url) || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
      durationText: extractTextRuns(v.lengthText) || '',
      viewsText: extractTextRuns(v.shortViewCountText) || extractTextRuns(v.viewCountText) || '',
      publishedText: extractTextRuns(v.publishedTimeText) || ''
    });
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectVideoRenderers(child, out);
  } else {
    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') collectVideoRenderers(val, out);
    }
  }
  return out;
}

async function publicYoutubeSearch(query) {
  const cleanQ = String(query || '').trim();
  if (!cleanQ) return [];
  const cacheKey = `pubsearch:${cleanQ.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(cleanQ)}&hl=es&gl=CO`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'es-419,es;q=0.9'
    }
  });
  if (!res.ok) throw new Error(`YouTube HTTP ${res.status}`);
  const html = await res.text();
  const match = html.match(/var\s+ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) ||
                html.match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/);
  if (!match) return [];
  let data;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return [];
  }
  const items = collectVideoRenderers(data, []);
  const seen = new Set();
  const deduped = items.filter((v) => {
    if (!v.videoId || seen.has(v.videoId)) return false;
    seen.add(v.videoId);
    return true;
  });
  setCached(cacheKey, deduped, 180000);
  return deduped;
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

async function handleYoutubeRoute(req, res, parsedUrl, helpers) {
  const pathname = parsedUrl.pathname;
  const origin = helpers.publicOrigin(req);
  const redirectUri = `${origin}/api/youtube/auth/callback`;
  const sid = getSessionId(req);

  // 1. Status (scoped to this browser/device session)
  if (pathname === '/api/youtube/status' && req.method === 'GET') {
    const cfg = getOAuthConfig();
    const tokens = getSavedTokens(sid);
    const connected = Boolean(tokens && tokens.access_token);
    sendJson(res, 200, {
      ok: true,
      configured: cfg.configured,
      connected,
      redirectUri,
      user: connected ? (tokens.user || null) : null
    });
    return true;
  }

  // 2. Save Google OAuth Client ID & Secret (localhost or token-authorized)
  if (pathname === '/api/youtube/config' && req.method === 'POST') {
    if (!helpers.isPrivilegedAuthorized(req)) {
      sendJson(res, 403, { ok: false, error: 'Solo disponible desde localhost o con XUPER_API_TOKEN.' });
      return true;
    }
    try {
      const body = await readBodyJson(req);
      if (!body.clientId || !body.clientSecret) {
        sendJson(res, 400, { ok: false, error: 'Faltan Client ID y Client Secret de Google OAuth.' });
        return true;
      }
      saveOAuthConfig(body.clientId, body.clientSecret);
      sendJson(res, 200, { ok: true, configured: true, redirectUri });
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e.message || 'Error guardando configuración' });
    }
    return true;
  }

  // 3. Start Google OAuth flow
  if (pathname === '/api/youtube/auth/start' && req.method === 'GET') {
    const cfg = getOAuthConfig();
    if (!cfg.configured) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h2>Google OAuth no configurado</h2><p>Configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en KOVA PLAY primero.</p>');
      return true;
    }
    const stateToken = crypto.randomBytes(18).toString('hex');
    const sessionSid = sid || crypto.randomBytes(24).toString('hex');
    const isPopup = parsedUrl.searchParams.get('popup') === '1';
    pendingStates.set(stateToken, { createdAt: Date.now(), isPopup, redirectUri, sid: sessionSid });
    // Prune stale states
    for (const [k, v] of pendingStates.entries()) {
      if (Date.now() - v.createdAt > 15 * 60 * 1000) pendingStates.delete(k);
    }

    const authUrl = new URL(GOOGLE_AUTH_URL);
    authUrl.searchParams.set('client_id', cfg.clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', OAUTH_SCOPES);
    authUrl.searchParams.set('access_type', 'offline');
    authUrl.searchParams.set('prompt', 'consent');
    authUrl.searchParams.set('state', stateToken);

    res.writeHead(302, {
      Location: authUrl.toString(),
      'Set-Cookie': buildSessionCookie(sessionSid, req)
    });
    res.end();
    return true;
  }

  // 4. OAuth Callback
  if (pathname === '/api/youtube/auth/callback' && req.method === 'GET') {
    const code = parsedUrl.searchParams.get('code');
    const stateToken = parsedUrl.searchParams.get('state');
    const oauthErr = parsedUrl.searchParams.get('error');
    const stateEntry = stateToken ? pendingStates.get(stateToken) : null;
    if (stateToken) pendingStates.delete(stateToken);

    if (oauthErr || !code || !stateEntry) {
      res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="background:#090b10;color:#fff;font-family:sans-serif;padding:32px;"><h2>No se completó el inicio de sesión</h2><p>${oauthErr || 'Estado inválido o cancelado.'}</p><script>if(window.opener){window.opener.postMessage({type:'kova-yt-auth',ok:false},'*');setTimeout(()=>window.close(),1200);}</script></body></html>`);
      return true;
    }

    const cfg = getOAuthConfig();
    try {
      const tokenBody = new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: stateEntry.redirectUri || redirectUri,
        grant_type: 'authorization_code'
      });
      const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString()
      });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Error obteniendo token de Google');
      }

      let user = null;
      try {
        const uRes = await fetch(GOOGLE_USERINFO_URL, {
          headers: { Authorization: `Bearer ${tokenData.access_token}` }
        });
        if (uRes.ok) {
          const u = await uRes.json();
          user = { name: u.name || u.email || 'Cuenta Google', email: u.email || '', picture: u.picture || '' };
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
          <h2 style="color:#22c55e;">✓ Cuenta de YouTube conectada</h2>
          <p>Volviendo a KOVA PLAY...</p>
        </div>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'kova-yt-auth', ok: true }, '*');
            setTimeout(() => window.close(), 600);
          } else {
            window.location.replace('/?screen=home&section=youtube');
          }
        </script>
      </body></html>`);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><html><body style="background:#090b10;color:#fff;font-family:sans-serif;padding:32px;"><h2>Error conectando con Google</h2><p>${String(err.message || err)}</p></body></html>`);
    }
    return true;
  }

  // 5. Logout (only clears this user's session)
  if (pathname === '/api/youtube/auth/logout' && req.method === 'POST') {
    clearTokens(sid);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': buildSessionCookie('', req, 0)
    });
    res.end(JSON.stringify({ ok: true, connected: false }));
    return true;
  }

  // 5b. Bind Supabase Google OAuth session (verifies Supabase JWT and stores Google YouTube tokens)
  if (pathname === '/api/youtube/auth/supabase-session' && req.method === 'POST') {
    try {
      const body = await readBodyJson(req);
      const sbAccessToken = String(body.accessToken || '').trim();
      const providerToken = String(body.providerToken || '').trim();
      const providerRefreshToken = String(body.providerRefreshToken || '').trim();
      if (!sbAccessToken || !providerToken) {
        sendJson(res, 400, { ok: false, error: 'Faltan tokens de sesión de Supabase/Google.' });
        return true;
      }
      const sbUrl = String(process.env.SUPABASE_URL || 'https://rjdipuwequtdwfslqsea.supabase.co').replace(/\/$/, '');
      const sbAnon = String(process.env.SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJqZGlwdXdlcXV0ZHdmc2xxc2VhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYxODIzNTAsImV4cCI6MjExMTc1ODM1MH0.gXIBHCQbLhKHKQbgVy_WcGthxOmwJoZEuIZdk84EITA');
      const uRes = await fetch(`${sbUrl}/auth/v1/user`, {
        headers: {
          apikey: sbAnon,
          Authorization: `Bearer ${sbAccessToken}`
        }
      });
      if (!uRes.ok) {
        sendJson(res, 401, { ok: false, error: 'Sesión de Supabase inválida o expirada.' });
        return true;
      }
      const sbUser = await uRes.json();
      const meta = (sbUser && sbUser.user_metadata) || {};
      const user = {
        id: sbUser.id || '',
        name: meta.full_name || meta.name || sbUser.email || 'Usuario Google',
        email: sbUser.email || meta.email || '',
        picture: meta.avatar_url || meta.picture || ''
      };
      const sessionSid = sid || crypto.randomBytes(24).toString('hex');
      const prev = getSavedTokens(sessionSid) || {};
      saveTokens(sessionSid, {
        access_token: providerToken,
        refresh_token: providerRefreshToken || prev.refresh_token || '',
        expires_at: Date.now() + (Number(body.expiresIn) || 3500) * 1000,
        user,
        via: 'supabase'
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'Set-Cookie': buildSessionCookie(sessionSid, req)
      });
      res.end(JSON.stringify({ ok: true, connected: true, user }));
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message || 'Error vinculando sesión Supabase' });
    }
    return true;
  }

  // 6. Search (YouTube Data API when signed in, public YouTube fallback otherwise)
  if (pathname === '/api/youtube/search' && req.method === 'GET') {
    const q = String(parsedUrl.searchParams.get('q') || '').trim();
    if (!q) {
      sendJson(res, 200, { ok: true, items: [], source: 'empty' });
      return true;
    }
    try {
      const token = await getValidAccessToken(sid);
      if (token) {
        const cacheKey = `apisearch:${q.toLowerCase()}`;
        const cached = getCached(cacheKey);
        if (cached) {
          sendJson(res, 200, { ok: true, items: cached, source: 'oauth' });
          return true;
        }
        const data = await ytApiFetch(sid, '/search', {
          part: 'snippet',
          type: 'video',
          maxResults: 24,
          q
        });
        const items = (data.items || []).map(normalizeApiVideo).filter((v) => v.videoId);
        setCached(cacheKey, items, 180000);
        sendJson(res, 200, { ok: true, items, source: 'oauth' });
        return true;
      }
      const items = await publicYoutubeSearch(q);
      sendJson(res, 200, { ok: true, items, source: 'public' });
    } catch (err) {
      try {
        const fallbackItems = await publicYoutubeSearch(q);
        sendJson(res, 200, { ok: true, items: fallbackItems, source: 'public-fallback' });
      } catch (e2) {
        sendJson(res, 502, { ok: false, error: err.message || e2.message || 'Error buscando en YouTube' });
      }
    }
    return true;
  }

  // 7. Trending / Home Feed
  if (pathname === '/api/youtube/trending' && req.method === 'GET') {
    const topic = String(parsedUrl.searchParams.get('topic') || 'all').trim().toLowerCase();
    try {
      const token = await getValidAccessToken(sid);
      if (token && topic === 'all') {
        const cacheKey = 'apitrending:CO';
        const cached = getCached(cacheKey);
        if (cached) {
          sendJson(res, 200, { ok: true, items: cached, source: 'oauth' });
          return true;
        }
        const data = await ytApiFetch(sid, '/videos', {
          part: 'snippet,contentDetails,statistics',
          chart: 'mostPopular',
          regionCode: 'CO',
          maxResults: 24
        });
        const items = (data.items || []).map(normalizeApiVideo).filter((v) => v.videoId);
        setCached(cacheKey, items, 300000);
        sendJson(res, 200, { ok: true, items, source: 'oauth' });
        return true;
      }
      const topicQueries = {
        all: 'tendencias colombia musica entretenimiento 2026',
        music: 'musica latina exitos oficial 2026',
        gaming: 'gaming gameplay español 2026',
        sports: 'resumen futbol goles hoy',
        tech: 'tecnologia gadgets reseña español',
        podcasts: 'podcast español entrevista completo'
      };
      const items = await publicYoutubeSearch(topicQueries[topic] || topicQueries.all);
      sendJson(res, 200, { ok: true, items, source: 'public' });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err.message || 'No se pudo cargar inicio de YouTube' });
    }
    return true;
  }

  // 8. My Subscriptions (requires Google login)
  if (pathname === '/api/youtube/subscriptions' && req.method === 'GET') {
    try {
      const cacheKey = `yt:${sid}:subs`;
      const cached = getCached(cacheKey);
      if (cached) {
        sendJson(res, 200, { ok: true, channels: cached });
        return true;
      }
      const data = await ytApiFetch(sid, '/subscriptions', {
        part: 'snippet',
        mine: 'true',
        maxResults: 30,
        order: 'relevance'
      });
      const channels = (data.items || []).map((it) => {
        const sn = it.snippet || {};
        const thumbs = sn.thumbnails || {};
        return {
          channelId: (sn.resourceId && sn.resourceId.channelId) || '',
          title: sn.title || 'Canal',
          description: sn.description || '',
          thumbnail: (thumbs.medium && thumbs.medium.url) || (thumbs.default && thumbs.default.url) || ''
        };
      }).filter((c) => c.channelId);
      setCached(cacheKey, channels, 300000);
      sendJson(res, 200, { ok: true, channels });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  // 9. Channel latest videos
  if (pathname === '/api/youtube/channel-videos' && req.method === 'GET') {
    const channelId = String(parsedUrl.searchParams.get('channelId') || '').trim();
    if (!channelId) {
      sendJson(res, 400, { ok: false, error: 'Falta channelId' });
      return true;
    }
    try {
      const cacheKey = `yt:${sid}:ch:${channelId}`;
      const cached = getCached(cacheKey);
      if (cached) {
        sendJson(res, 200, { ok: true, items: cached });
        return true;
      }
      const data = await ytApiFetch(sid, '/search', {
        part: 'snippet',
        channelId,
        type: 'video',
        order: 'date',
        maxResults: 20
      });
      const items = (data.items || []).map(normalizeApiVideo).filter((v) => v.videoId);
      setCached(cacheKey, items, 240000);
      sendJson(res, 200, { ok: true, items });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  // 10. My Playlists
  if (pathname === '/api/youtube/playlists' && req.method === 'GET') {
    try {
      const cacheKey = `yt:${sid}:playlists`;
      const cached = getCached(cacheKey);
      if (cached) {
        sendJson(res, 200, { ok: true, playlists: cached });
        return true;
      }
      const data = await ytApiFetch(sid, '/playlists', {
        part: 'snippet,contentDetails',
        mine: 'true',
        maxResults: 25
      });
      const playlists = (data.items || []).map((pl) => {
        const sn = pl.snippet || {};
        const thumbs = sn.thumbnails || {};
        return {
          playlistId: pl.id,
          title: sn.title || 'Playlist',
          itemCount: (pl.contentDetails && pl.contentDetails.itemCount) || 0,
          thumbnail: (thumbs.high && thumbs.high.url) || (thumbs.medium && thumbs.medium.url) || (thumbs.default && thumbs.default.url) || ''
        };
      });
      setCached(cacheKey, playlists, 240000);
      sendJson(res, 200, { ok: true, playlists });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  // 11. Playlist Items
  if (pathname === '/api/youtube/playlist-items' && req.method === 'GET') {
    const playlistId = String(parsedUrl.searchParams.get('playlistId') || '').trim();
    if (!playlistId) {
      sendJson(res, 400, { ok: false, error: 'Falta playlistId' });
      return true;
    }
    try {
      const cacheKey = `yt:${sid}:pl:${playlistId}`;
      const cached = getCached(cacheKey);
      if (cached) {
        sendJson(res, 200, { ok: true, items: cached });
        return true;
      }
      const data = await ytApiFetch(sid, '/playlistItems', {
        part: 'snippet,contentDetails',
        playlistId,
        maxResults: 30
      });
      const items = (data.items || []).map(normalizeApiVideo).filter((v) => v.videoId);
      setCached(cacheKey, items, 180000);
      sendJson(res, 200, { ok: true, items });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  // 12. Liked Videos
  if (pathname === '/api/youtube/liked' && req.method === 'GET') {
    try {
      const cacheKey = `yt:${sid}:liked`;
      const cached = getCached(cacheKey);
      if (cached) {
        sendJson(res, 200, { ok: true, items: cached });
        return true;
      }
      const data = await ytApiFetch(sid, '/videos', {
        part: 'snippet,contentDetails,statistics',
        myRating: 'like',
        maxResults: 30
      });
      const items = (data.items || []).map(normalizeApiVideo).filter((v) => v.videoId);
      setCached(cacheKey, items, 180000);
      sendJson(res, 200, { ok: true, items });
    } catch (err) {
      sendJson(res, err.statusCode || 500, { ok: false, error: err.message });
    }
    return true;
  }

  return false;
}

module.exports = { handleYoutubeRoute };

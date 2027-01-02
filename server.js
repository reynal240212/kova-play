'use strict';

/**
 * XUPER TV WEB & SMART TV SERVER (Hisense VIDAA / PC Browser Edition)
 * Sirve la interfaz exacta de Xuper Desktop (carpeta ui/) y el motor de
 * resolución de películas VOD, series y canales en vivo (carpeta service/)
 * a través de HTTP en el puerto 8080 (accesible en PC y en el TV por Wi-Fi).
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const dns = require('node:dns').promises;

process.on('uncaughtException', (err) => {
  console.error('[server] uncaughtException (kept alive):', err && err.message ? err.message : err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[server] unhandledRejection (kept alive):', reason && reason.message ? reason.message : reason);
});

const winFfmpeg = path.join(__dirname, 'bin', 'ffmpeg.exe');
if (fs.existsSync(winFfmpeg)) {
  process.env.XUPER_FFMPEG_PATH = winFfmpeg;
}
process.env.XUPER_DESKTOP_TRANSCODE = '1';
process.env.XUPER_RELAY_PORT = process.env.XUPER_RELAY_PORT || '8788';

const { createService } = require('./desktop/service.cjs');
const service = createService();

/* Módulos internos que abren servidores locales. Se usan para permitir en
 * /p/<puerto> únicamente los puertos de streaming, no cualquier servicio de
 * la máquina. */
let proxyModule = null;
let relayModule = null;
let youtubeModule = null;
let spotifyModule = null;
try { proxyModule = require('./service/proxy'); } catch { /* opcional */ }
try { relayModule = require('./service/ffmpeg-relay'); } catch { /* opcional */ }
try { youtubeModule = require('./service/youtube'); } catch { /* opcional */ }
try { spotifyModule = require('./service/spotify'); } catch { /* opcional */ }

const UI_ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;
const EXTRA_PROXY_PORTS = new Set(
  String(process.env.XUPER_PROXY_PORTS || '')
    .split(',')
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0 && value < 65536)
);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.apk': 'application/vnd.android.package-archive'
};

/* ---------------------------------------------------------------------------
 * Configuración de seguridad
 *
 * XUPER_API_TOKEN       Token opcional para usar métodos privilegiados desde
 *                       fuera de localhost: Authorization: Bearer <token>
 *                       o X-Xuper-Token: <token>. Sin token, esos métodos solo
 *                       funcionan desde 127.0.0.1 / ::1.
 * XUPER_ALLOWED_ORIGINS Orígenes extra permitidos por CORS, separados por
 *                       comas (el propio origen siempre está permitido).
 * XUPER_RATE_LIMIT      Peticiones por minuto y por IP a /api/service (300).
 * ------------------------------------------------------------------------- */
const API_TOKEN = String(process.env.XUPER_API_TOKEN || '').trim();
const ALLOWED_ORIGINS = new Set(
  String(process.env.XUPER_ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim().replace(/\/$/, ''))
    .filter(Boolean)
);
const RATE_LIMIT_MAX = Math.max(10, Number(process.env.XUPER_RATE_LIMIT) || 300);
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const SERVICE_BODY_LIMIT = 131072;
const rateBuckets = new Map();

/* Métodos que cambian configuración global, descargan binarios o exponen
 * credenciales de sesión. No deben quedar abiertos a Internet. */
const PRIVILEGED_METHODS = new Set([
  'setProxy',
  'setBearer',
  'setSession',
  'applyUpdate',
  'checkUpdate',
  'devModeRenew',
  'netdiag'
]);

/* Solo se sirven los assets que la interfaz necesita. Nada de .git, del
 * código del servidor, de node_modules ni del APK. */
const STATIC_ALLOWLIST = [
  /^\/index\.html$/i,
  /^\/manifest\.json$/i,
  /^\/profile-avatars-sheet\.png$/i,
  /^\/profile-avatars\/[A-Za-z0-9._-]+\.webp$/i,
  /^\/tv-ui\.html$/i,
  /^\/styles-tv\.css$/i,
  /^\/(?:js|css)\/[A-Za-z0-9._-]+\.(?:js|css)$/i,
  /^\/ui\/(?!.*\.\.)[A-Za-z0-9._/-]+\.(?:html|css|js|json|png|jpe?g|webp|gif|svg|ico|mp3|wav|otf|ttf|woff2?|mp4|m3u8|webm|vtt)$/i
];

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        candidates.push({ name, address: net.address });
      }
    }
  }
  const lan = candidates.find((c) => /^192\.168\./.test(c.address)) ||
              candidates.find((c) => /^10\./.test(c.address)) ||
              candidates[0];
  return (lan && lan.address) || '127.0.0.1';
}

function publicOrigin(req) {
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = fwdProto || 'http';
  const fwdHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return fwdHost ? `${proto}://${fwdHost}` : `http://127.0.0.1:${PORT}`;
}

/* Devuelve el origen que se puede reflejar en CORS, null si la petición no
 * trae Origin (navegación normal, curl, `<img>`), o false si está prohibido.
 * No se confía en X-Forwarded-Host para esta decisión: se compara con el
 * Host real de la petición. */
function corsOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return null;
  if (origin === 'null') return 'null'; // páginas abiertas con file://
  const normalized = origin.replace(/\/$/, '');
  if (ALLOWED_ORIGINS.has(normalized)) return normalized;

  const host = String(req.headers.host || '').toLowerCase();
  if (host) {
    if (normalized === `http://${host}` || normalized === `https://${host}`) return normalized;
  }
  if (/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(normalized)) return normalized;
  if (/^(?:capacitor|ionic):\/\/localhost$/i.test(normalized)) return normalized;
  return false;
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket.remoteAddress || 'unknown';
}

function rateLimited(req) {
  const key = clientIp(req);
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start >= RATE_LIMIT_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(key, bucket);
    if (rateBuckets.size > 5000) {
      for (const [bucketKey, value] of rateBuckets) {
        if (now - value.start >= RATE_LIMIT_WINDOW_MS) rateBuckets.delete(bucketKey);
      }
    }
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT_MAX;
}

function isLoopback(req) {
  const address = String(req.socket.remoteAddress || '');
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function isAllowedProxyPort(port) {
  if (EXTRA_PROXY_PORTS.has(port)) return true;
  for (const moduleRef of [proxyModule, relayModule]) {
    if (moduleRef && typeof moduleRef.port === 'function') {
      try {
        if (Number(moduleRef.port()) === port) return true;
      } catch { /* módulo sin puerto activo */ }
    }
  }
  return false;
}

function tokenMatches(req) {
  if (!API_TOKEN) return false;
  const headerToken = String(req.headers['x-xuper-token'] || '').trim();
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  const provided = headerToken || bearer;
  if (!provided) return false;
  const expected = Buffer.from(API_TOKEN);
  const actual = Buffer.from(provided);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function isPrivateIp(rawAddress) {
  const address = String(rawAddress || '').toLowerCase();
  if (net.isIP(address) === 4) {
    const parts = address.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIP(address) === 6) {
    if (address === '::1' || address === '::') return true;
    if (/^f[cd][0-9a-f]{2}:/.test(address)) return true; // fc00::/7
    if (/^fe[89ab][0-9a-f]:/.test(address)) return true; // fe80::/10
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address);
    if (mapped) return isPrivateIp(mapped[1]);
    return false;
  }
  return true;
}

/* Validación anti-SSRF para fetchM3u: solo http/https públicos. Se resuelve
 * el DNS antes de llamar al servicio para no dejar que un usuario use el
 * servidor como escáner de la red interna. */
async function assertPublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || ''));
  } catch {
    throw new Error('URL inválida');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Solo se permiten URLs http o https');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) throw new Error('URL inválida');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Destino no permitido');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error('Destino no permitido');
    return;
  }
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  if (!results.length) throw new Error('No se pudo resolver el host');
  for (const result of results) {
    if (isPrivateIp(result.address)) throw new Error('Destino no permitido');
  }
}

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');

  // CORS restringido al propio origen (más XUPER_ALLOWED_ORIGINS). Antes se
  // respondía '*' a todo, lo que permitía a cualquier web usar este servidor.
  const effectiveOrigin = corsOrigin(req);
  if (effectiveOrigin !== null) {
    res.setHeader('Vary', 'Origin');
    if (effectiveOrigin === false) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Origin not allowed');
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', effectiveOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Xuper-Token, Range',
      'Access-Control-Max-Age': '600'
    });
    res.end();
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }

  // 0. YouTube OAuth 2.0 + Data API + Búsqueda pública: /api/youtube/*
  if (parsedUrl.pathname.startsWith('/api/youtube/') && youtubeModule && typeof youtubeModule.handleYoutubeRoute === 'function') {
    const handled = await youtubeModule.handleYoutubeRoute(req, res, parsedUrl, {
      publicOrigin,
      isPrivilegedAuthorized: (r) => isLoopback(r) || tokenMatches(r)
    });
    if (handled) return;
  }

  // 0b. Spotify OAuth 2.0 + Web API: /api/spotify/*
  if (parsedUrl.pathname.startsWith('/api/spotify/') && spotifyModule && typeof spotifyModule.handleSpotifyRoute === 'function') {
    const handled = await spotifyModule.handleSpotifyRoute(req, res, parsedUrl, {
      publicOrigin,
      isPrivilegedAuthorized: (r) => isLoopback(r) || tokenMatches(r)
    });
    if (handled) return;
  }

  // 1. Endpoint RPC del servicio Xuper/Magis: POST /api/service
  if (parsedUrl.pathname === '/api/service' && req.method === 'POST') {
    if (rateLimited(req)) {
      res.writeHead(429, {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': '60'
      });
      res.end(JSON.stringify({ returnValue: false, errorText: 'Demasiadas peticiones. Inténtalo de nuevo en un minuto.' }));
      return;
    }

    let body = '';
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      if (body.length + chunk.length > SERVICE_BODY_LIMIT) {
        tooLarge = true;
        return;
      }
      body += chunk;
    });
    req.on('end', async () => {
      if (tooLarge) {
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ returnValue: false, errorText: 'Petición demasiado grande' }));
        return;
      }
      let data;
      try {
        data = JSON.parse(body || '{}');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ returnValue: false, errorText: 'JSON inválido' }));
        return;
      }
      try {
        const method = String(data.method || '');
        const payload = data.payload && typeof data.payload === 'object' ? data.payload : {};
        if (!service.methods.includes(method)) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ returnValue: false, errorText: 'Método no permitido: ' + method }));
          return;
        }
        // Métodos de administración: solo localhost o con token explícito.
        if (PRIVILEGED_METHODS.has(method) && !isLoopback(req) && !tokenMatches(req)) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            returnValue: false,
            errorText: 'Método restringido al equipo local. Configura XUPER_API_TOKEN para autorizarlo.'
          }));
          return;
        }
        // fetchM3u descarga una URL elegida por el cliente: validar anti-SSRF.
        if (method === 'fetchM3u') {
          try {
            await assertPublicUrl(payload.url);
          } catch (urlError) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ returnValue: false, errorText: urlError.message || 'URL no permitida' }));
            return;
          }
        }
        const result = await service.call(method, payload);
        const rewrittenOrigin = publicOrigin(req);
        let jsonOut = JSON.stringify(result);
        jsonOut = jsonOut.replace(/http:\/\/127\.0\.0\.1:(\d+)\//g, `${rewrittenOrigin}/p/$1/`);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(jsonOut);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ returnValue: false, errorText: err.message || 'Error interno' }));
      }
    });
    return;
  }

  // 1a-bis. KOVA AI — Asistente local conectado a Ollama (gemma4:12b por defecto)
  const OLLAMA_BASE = String(process.env.KOVA_OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '');
  const OLLAMA_DEFAULT_MODEL = String(process.env.KOVA_OLLAMA_MODEL || 'gemma4:12b').trim();

  if (parsedUrl.pathname === '/api/ai/status' && req.method === 'GET') {
    try {
      const r = await fetch(`${OLLAMA_BASE}/api/tags`, { signal: AbortSignal.timeout(4000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      const models = Array.isArray(data.models) ? data.models.map((m) => m.name).filter(Boolean) : [];
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, defaultModel: OLLAMA_DEFAULT_MODEL, models }));
    } catch (err) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, errorText: 'Ollama no disponible localmente', detail: err.message }));
    }
    return;
  }

  if (parsedUrl.pathname === '/api/ai/chat' && req.method === 'POST') {
    if (rateLimited(req)) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, errorText: 'Demasiadas peticiones. Espera un momento.' }));
      return;
    }
    let body = '';
    let bodyTooLarge = false;
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 131072) {
        bodyTooLarge = true;
        req.destroy();
      }
    });
    req.on('end', async () => {
      if (bodyTooLarge) return;
      try {
        const parsed = body ? JSON.parse(body) : {};
        const requestedModel = String(parsed.model || OLLAMA_DEFAULT_MODEL).trim() || OLLAMA_DEFAULT_MODEL;
        const userMessages = Array.isArray(parsed.messages) ? parsed.messages.slice(-8) : [];
        const catalogSample = Array.isArray(parsed.catalogSample)
          ? parsed.catalogSample.slice(0, 60).map((s) => String(s || '').trim()).filter(Boolean)
          : [];

        if (userMessages.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, errorText: 'Mensaje vacío' }));
          return;
        }

        const systemPrompt =
          'Eres KOVA AI, el asistente integrado de KOVA PLAY (app de películas, series, anime y TV en vivo). ' +
          'Responde siempre en español, de forma breve, clara y útil (máximo 5-6 líneas o una lista corta de 3 a 5 títulos). ' +
          'Cuando recomiendes títulos, escribe el nombre exacto entre comillas o en negrita (ej. **My Hero Academia**) ' +
          'y da prioridad a títulos del catálogo disponible si encajan con lo que pide el usuario.' +
          (catalogSample.length > 0 ? `\n\nMuestra del catálogo disponible en KOVA PLAY:\n- ${catalogSample.join('\n- ')}` : '');

        const ollamaMessages = [
          { role: 'system', content: systemPrompt },
          ...userMessages.map((m) => ({
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: String(m.content || '').slice(0, 1200)
          }))
        ];

        const callOllama = async (modelName) => {
          const r = await fetch(`${OLLAMA_BASE}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: modelName,
              messages: ollamaMessages,
              stream: false,
              keep_alive: '10m',
              options: {
                num_ctx: 2048,
                temperature: 0.65
              }
            }),
            signal: AbortSignal.timeout(120000)
          });
          const txt = await r.text();
          let data = null;
          try { data = txt ? JSON.parse(txt) : null; } catch (_) {}
          if (!r.ok || (data && data.error)) {
            throw new Error((data && data.error) || `Ollama HTTP ${r.status}`);
          }
          const reply = (data && data.message && data.message.content) ? String(data.message.content).trim() : '';
          return { model: modelName, reply };
        };

        let out = null;
        let usedFallback = false;
        try {
          out = await callOllama(requestedModel);
        } catch (primaryErr) {
          const msg = String(primaryErr.message || '');
          if (requestedModel !== 'llama3.2:3b' && /memory|oom|ram|alloc|exit status/i.test(msg)) {
            out = await callOllama('llama3.2:3b');
            usedFallback = true;
          } else {
            throw primaryErr;
          }
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
          ok: true,
          model: out.model,
          usedFallback,
          reply: out.reply || 'No recibí respuesta del modelo.'
        }));
      } catch (err) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, errorText: err.message || 'Error al consultar Ollama' }));
      }
    });
    return;
  }

  // 1a-ter. KOVA AI — Generador/Traductor de sinopsis en español con caché en disco
  if (parsedUrl.pathname === '/api/ai/synopsis' && req.method === 'POST') {
    if (rateLimited(req)) {
      res.writeHead(429, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, errorText: 'Demasiadas peticiones.' }));
      return;
    }
    let body = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 32768) { tooBig = true; req.destroy(); }
    });
    req.on('end', async () => {
      if (tooBig) return;
      try {
        const parsed = body ? JSON.parse(body) : {};
        const title = String(parsed.title || '').trim();
        const year = String(parsed.year || '').trim();
        const kind = String(parsed.kind || 'película').trim();
        const genres = Array.isArray(parsed.genres) ? parsed.genres.join(', ') : String(parsed.genres || '');
        if (title.length < 2) {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, errorText: 'Título inválido' }));
          return;
        }

        const cachePath = path.join(__dirname, '.cache', 'ai-synopses.json');
        const cacheKey = `${title.toLowerCase()}|${year}|${kind.toLowerCase()}`;
        let cacheObj = {};
        try {
          if (fs.existsSync(cachePath)) {
            cacheObj = JSON.parse(fs.readFileSync(cachePath, 'utf8') || '{}') || {};
          }
        } catch (_) { cacheObj = {}; }

        if (cacheObj[cacheKey] && typeof cacheObj[cacheKey] === 'string') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true, cached: true, synopsis: cacheObj[cacheKey] }));
          return;
        }

        const prompt =
          `Escribe una sinopsis breve y atrapante en español latino (2 a 3 oraciones, máximo 320 caracteres, sin spoilers ni prefijos como "Sinopsis:") ` +
          `para la ${kind} "${title}"${year ? ` (${year})` : ''}${genres ? ` de géneros ${genres}` : ''}. ` +
          `Si no estás seguro de detalles exactos, haz una descripción concisa acorde al título y género sin inventar nombres de actores.`;

        const askModel = async (modelName) => {
          const r = await fetch(`${OLLAMA_BASE}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: modelName,
              messages: [{ role: 'user', content: prompt }],
              stream: false,
              keep_alive: '10m',
              options: { num_ctx: 1024, temperature: 0.45 }
            }),
            signal: AbortSignal.timeout(60000)
          });
          const data = await r.json();
          if (!r.ok || data.error) throw new Error(data.error || `HTTP ${r.status}`);
          return String((data.message && data.message.content) || '').replace(/^["'\s]+|["'\s]+$/g, '').trim();
        };

        let synopsis = '';
        let usedModel = OLLAMA_DEFAULT_MODEL;
        try {
          synopsis = await askModel(OLLAMA_DEFAULT_MODEL);
        } catch (err) {
          if (OLLAMA_DEFAULT_MODEL !== 'llama3.2:3b') {
            synopsis = await askModel('llama3.2:3b');
            usedModel = 'llama3.2:3b';
          } else {
            throw err;
          }
        }

        if (synopsis) {
          cacheObj[cacheKey] = synopsis;
          fs.promises.mkdir(path.dirname(cachePath), { recursive: true })
            .then(() => fs.promises.writeFile(cachePath, JSON.stringify(cacheObj, null, 2), 'utf8'))
            .catch(() => {});
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, cached: false, model: usedModel, synopsis }));
      } catch (err) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, errorText: err.message || 'No se pudo generar sinopsis' }));
      }
    });
    return;
  }

  // 1a-quater. Catálogo abierto de Dominio Público (Internet Archive — 0 anuncios, MP4 directo)
  if (parsedUrl.pathname === '/api/archive/classics' && req.method === 'GET') {
    const classics = [
      {
        id: 'archive-night-of-the-living-dead',
        title: 'La Noche de los Muertos Vivientes (1968)',
        year: '1968',
        genres: ['Terror', 'Clásico'],
        score: '7.9',
        synopsis: 'Un grupo de desconocidos se refugia en una granja aislada mientras una inexplicable plaga devuelve a los muertos a la vida. Clásico absoluto del cine de terror en dominio público.',
        poster: 'https://archive.org/services/img/night_of_the_living_dead',
        backdrop: 'https://archive.org/services/img/night_of_the_living_dead',
        streamUrl: 'https://archive.org/download/night_of_the_living_dead/night_of_the_living_dead_512kb.mp4'
      },
      {
        id: 'archive-house-on-haunted-hill',
        title: 'La Mansión de los Horrores (1959)',
        year: '1959',
        genres: ['Terror', 'Misterio', 'Clásico'],
        score: '7.0',
        synopsis: 'Un excéntrico millonario ofrece diez mil dólares a cinco invitados si logran pasar una noche entera encerrados en una casa presuntamente embrujada.',
        poster: 'https://archive.org/services/img/HouseOnHauntedHill1959',
        backdrop: 'https://archive.org/services/img/HouseOnHauntedHill1959',
        streamUrl: 'https://archive.org/download/HouseOnHauntedHill1959/HouseOnHauntedHill1959_512kb.mp4'
      },
      {
        id: 'archive-his-girl-friday',
        title: 'Luna Nueva / His Girl Friday (1940)',
        year: '1940',
        genres: ['Comedia', 'Romance', 'Clásico'],
        score: '7.8',
        synopsis: 'Un astuto editor de periódico intenta impedir que su exesposa y mejor reportera se case con otro hombre asignándole una última gran historia criminal.',
        poster: 'https://archive.org/services/img/his_girl_friday',
        backdrop: 'https://archive.org/services/img/his_girl_friday',
        streamUrl: 'https://archive.org/download/his_girl_friday/his_girl_friday_512kb.mp4'
      },
      {
        id: 'archive-charade-1963',
        title: 'Charada (1963)',
        year: '1963',
        genres: ['Suspenso', 'Romance', 'Misterio'],
        score: '7.9',
        synopsis: 'En París, una mujer descubre que su difunto esposo escondía una fortuna robada y ahora varios desconocidos la persiguen mientras un misterioso hombre ofrece ayudarla.',
        poster: 'https://archive.org/services/img/Charade1963',
        backdrop: 'https://archive.org/services/img/Charade1963',
        streamUrl: 'https://archive.org/download/Charade1963/Charade1963_512kb.mp4'
      },
      {
        id: 'archive-carnival-of-souls',
        title: 'El Carnaval de las Almas (1962)',
        year: '1962',
        genres: ['Terror', 'Suspenso', 'Clásico'],
        score: '7.2',
        synopsis: 'Tras sobrevivir milagrosamente a un accidente automovilístico, una joven organista comienza a sentirse atraída hacia un misterioso pabellón abandonado.',
        poster: 'https://archive.org/services/img/CarnivalofSouls',
        backdrop: 'https://archive.org/services/img/CarnivalofSouls',
        streamUrl: 'https://archive.org/download/CarnivalofSouls/CarnivalofSouls_512kb.mp4'
      },
      {
        id: 'archive-the-general-1926',
        title: 'El Maquinista de La General (1926)',
        year: '1926',
        genres: ['Acción', 'Comedia', 'Aventura'],
        score: '8.1',
        synopsis: 'Obra maestra de Buster Keaton sobre un maquinista ferroviario que persigue en solitario a los espías que robaron su querida locomotora y a su prometida.',
        poster: 'https://archive.org/services/img/TheGeneral1926',
        backdrop: 'https://archive.org/services/img/TheGeneral1926',
        streamUrl: 'https://archive.org/download/TheGeneral1926/TheGeneral1926_512kb.mp4'
      },
      {
        id: 'archive-plan-9-outer-space',
        title: 'Plan 9 del Espacio Exterior (1959)',
        year: '1959',
        genres: ['Ciencia Ficción', 'Terror', 'Clásico'],
        score: '6.5',
        synopsis: 'Extraterrestres intentan frenar a la humanidad resucitando a los muertos en el clásico de culto más famoso de la ciencia ficción retro.',
        poster: 'https://archive.org/services/img/Plan_9_from_Outer_Space_1959',
        backdrop: 'https://archive.org/services/img/Plan_9_from_Outer_Space_1959',
        streamUrl: 'https://archive.org/download/Plan_9_from_Outer_Space_1959/Plan_9_from_Outer_Space_1959_512kb.mp4'
      },
      {
        id: 'archive-nosferatu-1922',
        title: 'Nosferatu (1922)',
        year: '1922',
        genres: ['Terror', 'Fantasía', 'Clásico'],
        score: '7.9',
        synopsis: 'Un joven agente inmobiliario viaja a los Cárpatos para cerrar un trato con el enigmático Conde Orlok, desatando una sombra de terror sobre su ciudad.',
        poster: 'https://archive.org/services/img/nosferatu_1922',
        backdrop: 'https://archive.org/services/img/nosferatu_1922',
        streamUrl: 'https://archive.org/download/nosferatu_1922/nosferatu_1922_512kb.mp4'
      }
    ];
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(JSON.stringify({ ok: true, items: classics }));
    return;
  }

  // 1b. Proxy ligero de imágenes con caché en disco (AnimeFLV, TMDB y CDNs de portadas)
  if (parsedUrl.pathname === '/api/img' && req.method === 'GET') {
    const targetUrl = String(parsedUrl.searchParams.get('url') || '');
    const allowedImgHost = /^https?:\/\/(?:animeflv\.or\.at|image\.tmdb\.org|m\.media-amazon\.com|[^/]*\.(?:cloudfront\.net|cachefly\.net|kyalbhxgw\.com|swzablvpm\.com|m3x8o50te\.com|qnrgmzpcw\.com|faolmbghu\.com))\//i.test(targetUrl);
    if (!allowedImgHost) {
      res.writeHead(400);
      res.end('Bad image url');
      return;
    }
    try {
      const cacheDir = path.join(__dirname, '.cache', 'img-cache');
      const key = crypto.createHash('sha1').update(targetUrl).digest('hex');
      const dataPath = path.join(cacheDir, `${key}.bin`);
      const metaPath = path.join(cacheDir, `${key}.ct`);
      const maxAgeMs = 7 * 24 * 60 * 60 * 1000;

      if (fs.existsSync(dataPath) && fs.existsSync(metaPath)) {
        const st = fs.statSync(dataPath);
        if (Date.now() - st.mtimeMs < maxAgeMs && st.size > 0) {
          const ct = fs.readFileSync(metaPath, 'utf8').trim() || 'image/jpeg';
          res.writeHead(200, {
            'Content-Type': ct,
            'Cache-Control': 'public, max-age=604800, immutable',
            'X-Img-Cache': 'HIT'
          });
          fs.createReadStream(dataPath).pipe(res);
          return;
        }
      }

      const fetchHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36'
      };
      if (/animeflv\.or\.at/i.test(targetUrl)) fetchHeaders.Referer = 'https://animeflv.or.at/';
      const imgRes = await fetch(targetUrl, {
        headers: fetchHeaders,
        signal: AbortSignal.timeout(8000)
      });
      if (!imgRes.ok) {
        res.writeHead(imgRes.status);
        res.end();
        return;
      }
      const ct = imgRes.headers.get('content-type') || 'image/jpeg';
      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.length > 0 && buf.length <= 6 * 1024 * 1024) {
        fs.promises.mkdir(cacheDir, { recursive: true })
          .then(() => Promise.all([
            fs.promises.writeFile(dataPath, buf),
            fs.promises.writeFile(metaPath, ct)
          ]))
          .catch(() => {});
      }
      res.writeHead(200, {
        'Content-Type': ct,
        'Cache-Control': 'public, max-age=604800, immutable',
        'X-Img-Cache': 'MISS'
      });
      res.end(buf);
    } catch (e) {
      res.writeHead(502);
      res.end();
    }
    return;
  }

  // 1c. Reverse-proxy unificado /p/<puerto>/... para que todo (HLS + FFmpeg relay) salga por un solo puerto
  const proxyMatch = parsedUrl.pathname.match(/^\/p\/(\d{4,5})(\/.*)$/);
  if (proxyMatch) {
    const targetPort = Number(proxyMatch[1]);
    const targetPath = proxyMatch[2] + (parsedUrl.search || '');
    if (targetPort < 1024 || targetPort > 65535) {
      res.writeHead(400);
      res.end('Bad port');
      return;
    }
    // Solo los servidores de streaming del propio servicio, no cualquier
    // puerto local (Redis, paneles de administración, etc.).
    if (!isAllowedProxyPort(targetPort)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Port not allowed');
      return;
    }
    const proxyOrigin = publicOrigin(req);

    const upHeaders = {
      host: `127.0.0.1:${targetPort}`,
    };
    if (req.headers.range) upHeaders.range = req.headers.range;
    if (req.headers['user-agent']) upHeaders['user-agent'] = req.headers['user-agent'];

    const upReq = http.request(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        path: targetPath,
        method: req.method,
        headers: upHeaders,
      },
      (upRes) => {
        const ct = String(upRes.headers['content-type'] || '').toLowerCase();
        const isM3u8 = ct.includes('mpegurl') || /\.m3u8(\?|$)/i.test(targetPath);
        const outHeaders = { ...upRes.headers };
        delete outHeaders['access-control-allow-origin'];
        if (effectiveOrigin) outHeaders['access-control-allow-origin'] = effectiveOrigin;
        if (isM3u8 && req.method !== 'HEAD') {
          const chunks = [];
          upRes.on('data', (c) => chunks.push(c));
          upRes.on('end', () => {
            let text = Buffer.concat(chunks).toString('utf8');
            text = text.replace(/http:\/\/127\.0\.0\.1:(\d+)\//g, `${proxyOrigin}/p/$1/`);
            delete outHeaders['content-length'];
            outHeaders['content-length'] = Buffer.byteLength(text);
            res.writeHead(upRes.statusCode || 200, outHeaders);
            res.end(text);
          });
          return;
        }
        if (res.socket) res.socket.setNoDelay(true);
        res.writeHead(upRes.statusCode || 200, outHeaders);
        res.flushHeaders();
        upRes.pipe(res);
      }
    );
    upReq.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Upstream proxy error');
      }
    });
    req.on('close', () => {
      try { upReq.destroy(); } catch (e) {}
    });
    upReq.end();
    return;
  }

  // 2. Servir únicamente los assets públicos de la aplicación (allowlist).
  //    El resto del repositorio (.git, service/, desktop/, node_modules, APK…)
  //    queda fuera del servidor HTTP.
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
    res.end('Method not allowed');
    return;
  }

  let relPath;
  try {
    relPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }
  if (relPath === '/') relPath = '/index.html';

  const allowedPath = STATIC_ALLOWLIST.some((pattern) => pattern.test(relPath));
  const hasHiddenSegment = relPath.split('/').some((segment) => segment.startsWith('.'));
  if (!allowedPath || hasHiddenSegment) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const safePath = path.resolve(UI_ROOT, '.' + relPath);
  const rootPrefix = UI_ROOT.endsWith(path.sep) ? UI_ROOT : UI_ROOT + path.sep;
  if (safePath !== UI_ROOT && !safePath.startsWith(rootPrefix)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(safePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isAppCode = ext === '.html' || ext === '.js' || ext === '.css' || ext === '.json';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': isAppCode ? 'no-store, no-cache, must-revalidate, max-age=0' : 'public, max-age=3600',
      ...(isAppCode ? { Pragma: 'no-cache', Expires: '0' } : {})
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(safePath).pipe(res);
  });
});

server.on('error', (err) => {
  console.error('[server] error HTTP:', err && err.message ? err.message : err);
  if (err && err.code === 'EADDRINUSE') {
    process.exit(1);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLocalLanIp();
  console.log('============================================================');
  console.log(' XUPER TV WEB & HISENSE VIDAA SERVER ACTIVO');
  console.log(' -> En tu PC:               http://localhost:' + PORT + '/?screen=home');
  console.log(' -> En tu TV Hisense VIDAA: http://' + lanIp + ':' + PORT + '/?screen=home');
  console.log(' Seguridad: CORS restringido al propio origen.');
  console.log(' Métodos de administración: ' + (API_TOKEN ? 'token configurado' : 'solo desde localhost'));
  console.log('============================================================');
});

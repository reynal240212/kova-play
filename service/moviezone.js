"use strict";

var https = require("https"),
  http = require("http"),
  url = require("url");

var dnsx;
try {
  dnsx = require("./dnsx");
} catch (e) {
  dnsx = null;
}

var BASE_API = "https://lamovie.org/wp-api/v1",
  UPLOADS_BASE = "https://lamovie.org/wp-content/uploads",
  USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36";

var GENRE_ID_MAP = {
  8: "Música",
  17: "Drama",
  18: "Comedia",
  32: "Acción",
  33: "Suspenso",
  96: "Terror",
  97: "Misterio",
  115: "Romance",
  130: "Aventura",
  131: "Ciencia Ficción",
  164: "Documental",
  165: "Historia",
  180: "Crimen",
  229: "Fantasía",
  398: "Familiar",
  520: "Animación",
  674: "Western",
  703: "Infantil",
  704: "Ciencia Ficción",
  705: "Acción",
  786: "Bélico",
  3056: "Bélico",
  6787: "Película de TV",
  12485: "Reality",
  19824: "Novelas"
};

var mapPostGenres = function (rawGenres) {
  if (!Array.isArray(rawGenres) || rawGenres.length === 0) return [];
  var out = [];
  for (var i = 0; i < rawGenres.length; i++) {
    var g = rawGenres[i];
    var mapped = typeof g === "number" || /^\d+$/.test(String(g))
      ? GENRE_ID_MAP[Number(g)]
      : (typeof g === "string" ? g.trim() : (g && g.name ? String(g.name).trim() : ""));
    if (mapped && out.indexOf(mapped) === -1) out.push(mapped);
  }
  return out;
};

var cache = {},
  CACHE_TTL = 300000; // 5 min

var getCache = function (key) {
  var entry = cache[key];
  if (entry && Date.now() - entry.at < CACHE_TTL) {
    return entry.val;
  }
  return null;
};

var setCache = function (key, val) {
  cache[key] = { at: Date.now(), val: val };
};

var fetchText = function (targetUrl, headers, cb) {
  if (typeof fetch === "function") {
    var ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var tmr = ctrl ? setTimeout(function () { ctrl.abort(); }, 12000) : null;
    var fHeaders = Object.assign({
      "User-Agent": USER_AGENT,
      "Accept": "text/html,application/json,*/*",
      "Accept-Language": "es-ES,es;q=0.9,en;q=0.8"
    }, headers || {});
    fetch(targetUrl, { headers: fHeaders, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        return r.text().then(function (body) {
          if (tmr) clearTimeout(tmr);
          cb(null, r.status, body);
        });
      })
      .catch(function (err) {
        if (tmr) clearTimeout(tmr);
        cb(err);
      });
    return;
  }
  var parsed = url.parse(targetUrl);
  var isHttps = "https:" === parsed.protocol;
  var mod = isHttps ? https : http;

  var doReq = function (reqOpts) {
    var req;
    try {
      req = mod.request(reqOpts, function (res) {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          var redirectUrl = url.resolve(targetUrl, res.headers.location);
          return fetchText(redirectUrl, headers, cb);
        }
        var chunks = [];
        res.on("data", function (c) {
          chunks.push(c);
        });
        res.on("error", function (err) {
          cb(err);
        });
        res.on("end", function () {
          var body = Buffer.concat(chunks).toString("utf8");
          cb(null, res.statusCode, body);
        });
      });
    } catch (e) {
      return cb(e);
    }

    req.on("error", function (e) {
      cb(e);
    });
    req.setTimeout(12000, function () {
      try {
        req.abort();
      } catch (e) {}
      cb(new Error("timeout en " + targetUrl));
    });
    req.end();
  };

  var defaultHeaders = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/json,*/*",
    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8"
  };
  var k;
  if (headers) {
    for (k in headers) {
      if (Object.prototype.hasOwnProperty.call(headers, k)) {
        defaultHeaders[k] = headers[k];
      }
    }
  }

  var baseOpts = {
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || (isHttps ? 443 : 80),
    path: parsed.path,
    method: "GET",
    headers: defaultHeaders,
    rejectUnauthorized: false
  };

  if (dnsx && "function" == typeof dnsx.prepare) {
    dnsx.prepare(baseOpts, function (err, preparedOpts) {
      if (err || !preparedOpts) {
        doReq(baseOpts);
      } else {
        preparedOpts.rejectUnauthorized = false;
        doReq(preparedOpts);
      }
    });
  } else {
    doReq(baseOpts);
  }
};

/* v3.1.119 — vimeos.net pasó a una entrega en dos pasos: el primer GET
   devuelve una página de challenge con un formulario oculto
   (pg_challenge, pg_credential, pg_retry_ticket) y el player real solo llega
   al enviarlo por POST. fetchText no puede hacer eso, así que se añade este
   POST de formulario con la misma resolución DoH y el mismo control de
   tiempo y redirecciones. */
var fetchPost = function (targetUrl, headers, formBody, cb) {
  var parsed = url.parse(targetUrl);
  var isHttps = "https:" === parsed.protocol;
  var mod = isHttps ? https : http;
  var bodyBuf = Buffer.from(String(formBody || ""), "utf8");

  var doReq = function (reqOpts) {
    var req;
    try {
      req = mod.request(reqOpts, function (res) {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          var redirectUrl = url.resolve(targetUrl, res.headers.location);
          /* 307/308 conservan el método; 301/302/303 vuelven a GET. */
          if (307 === res.statusCode || 308 === res.statusCode) {
            return fetchPost(redirectUrl, headers, formBody, cb);
          }
          return fetchText(redirectUrl, headers, cb);
        }
        var chunks = [];
        res.on("data", function (c) {
          chunks.push(c);
        });
        res.on("error", function (err) {
          cb(err);
        });
        res.on("end", function () {
          cb(null, res.statusCode, Buffer.concat(chunks).toString("utf8"));
        });
      });
    } catch (e) {
      return cb(e);
    }

    req.on("error", function (e) {
      cb(e);
    });
    req.setTimeout(12000, function () {
      try {
        req.abort();
      } catch (e) {}
      cb(new Error("timeout en " + targetUrl));
    });
    req.write(bodyBuf);
    req.end();
  };

  var defaultHeaders = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/json,*/*",
    "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
    "Content-Type": "application/x-www-form-urlencoded",
    "Content-Length": bodyBuf.length
  };
  var k;
  if (headers) {
    for (k in headers) {
      if (Object.prototype.hasOwnProperty.call(headers, k)) {
        defaultHeaders[k] = headers[k];
      }
    }
  }
  defaultHeaders["Content-Length"] = bodyBuf.length;

  var baseOpts = {
    protocol: parsed.protocol,
    hostname: parsed.hostname,
    port: parsed.port || (isHttps ? 443 : 80),
    path: parsed.path,
    method: "POST",
    headers: defaultHeaders,
    rejectUnauthorized: false
  };

  if (dnsx && "function" == typeof dnsx.prepare) {
    dnsx.prepare(baseOpts, function (err, preparedOpts) {
      if (err || !preparedOpts) {
        doReq(baseOpts);
      } else {
        preparedOpts.rejectUnauthorized = false;
        doReq(preparedOpts);
      }
    });
  } else {
    doReq(baseOpts);
  }
};

var fetchJson = function (targetUrl, headers, cb) {
  fetchText(targetUrl, headers, function (err, code, body) {
    if (err) return cb(err);
    if (code < 200 || code >= 400) {
      return cb(new Error("HTTP " + code + " en " + targetUrl));
    }
    var parsed;
    try {
      parsed = JSON.parse(body);
    } catch (e) {
      return cb(new Error("JSON inválido de " + targetUrl));
    }
    cb(null, parsed);
  });
};

var unpackDeanEdwards = function (html) {
  if (!html) return null;
  var m = html.match(/eval\(function\(p,a,c,k,e,d\)[\s\S]+?\.split\(['"]\|['"]\)[\s\S]{0,20}?\)\)/);
  if (!m) return null;
  try {
    var fnBody = m[0].replace(/^eval/, "return ");
    return new Function(fnBody)();
  } catch (e) {
    return null;
  }
};

var extractSubtitles = function (code) {
  var subs = [];
  if (!code) return subs;
  var regex = /file:\s*["'](https?:\/\/[^"']+\.vtt[^"']*)["'][^}]*label:\s*["']([^"']+)["']/g;
  var m;
  while ((m = regex.exec(code)) !== null) {
    var label = m[2] || "Español";
    var lang = (label.toLowerCase().indexOf("span") !== -1 || label.toLowerCase().indexOf("es") !== -1) ? "es" : "en";
    subs.push({
      url: m[1],
      lang: lang,
      format: "vtt"
    });
  }
  return subs.slice(0, 10);
};

var decodeEntities = function (str) {
  return String(str || "")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
};

/* Campos ocultos del formulario de challenge de vimeos.net. */
var parseHiddenInputs = function (html) {
  var fields = [];
  if (!html) return fields;
  var re = /<input\b([^>]*)>/gi;
  var m, attrs, nameM, valM;
  while ((m = re.exec(html)) !== null) {
    attrs = m[1] || "";
    nameM = /name=["']([^"']+)["']/i.exec(attrs);
    if (!nameM) continue;
    valM = /value=["']([^"']*)["']/i.exec(attrs);
    fields.push({ name: nameM[1], value: valM ? decodeEntities(valM[1]) : "" });
  }
  return fields;
};

var encodeForm = function (fields) {
  var out = [];
  var i;
  for (i = 0; i < fields.length; i++) {
    out.push(encodeURIComponent(fields[i].name) + "=" + encodeURIComponent(fields[i].value));
  }
  return out.join("&");
};

var hasChallenge = function (fields) {
  var i;
  for (i = 0; i < fields.length; i++) {
    if ("pg_challenge" === fields[i].name) return true;
  }
  return false;
};

/* El player nuevo entrega la autorización así:
     XVSPlaybackGuard.create({"url":"https://s1.vimeos.net/.../master.m3u8?...",
                              "credential":"<64 hex>"});
   El credential viaja en el header X-XVS-Playback tanto en el manifiesto como
   en cada segmento; el proxy ya reenvía los headers del token a los hijos. */
var extractPlaybackGrant = function (html) {
  if (!html) return null;
  var start = html.indexOf("XVSPlaybackGuard.create(");
  if (start === -1) return null;
  var open = html.indexOf("{", start);
  if (open === -1) return null;
  var depth = 0;
  var i, ch, end = -1;
  for (i = open; i < html.length && i < open + 8192; i++) {
    ch = html.charAt(i);
    if ("{" === ch) {
      depth++;
    } else if ("}" === ch) {
      depth--;
      if (0 === depth) {
        end = i;
        break;
      }
    }
  }
  if (end === -1) return null;
  var obj = null;
  try {
    obj = JSON.parse(decodeEntities(html.slice(open, end + 1)));
  } catch (e) {
    return null;
  }
  if (!obj || !obj.url || !/^https?:\/\//i.test(String(obj.url))) return null;
  if (!/^[0-9a-f]{64}$/.test(String(obj.credential || ""))) return null;
  return obj;
};

var formActionOf = function (html, baseUrl) {
  if (!html) return baseUrl;
  var m = /<form\b[^>]*\baction=["']([^"']+)["']/i.exec(html);
  if (!m || !m[1]) return baseUrl;
  try {
    return url.resolve(baseUrl, decodeEntities(m[1]));
  } catch (e) {
    return baseUrl;
  }
};

var resolveImageUrl = function (img) {
  if (!img || typeof img !== "string") return "";
  var trimmed = img.trim();
  if (0 === trimmed.indexOf("http://") || 0 === trimmed.indexOf("https://")) {
    return trimmed;
  }
  if (0 === trimmed.indexOf("/")) {
    return UPLOADS_BASE + trimmed;
  }
  return UPLOADS_BASE + "/" + trimmed;
};

var toCatalogItem = function (post, fallbackCategory, fallbackRow) {
  if (!post || typeof post !== "object") return null;

  var postType = post.type || "";
  var isSeries = "tvshows" === postType || "animes" === postType || "novels" === postType || "wwe" === postType;
  var isCollection = "collections" === postType;

  var kind = (isSeries || isCollection) ? "serie" : "película";
  var type = (isSeries || isCollection) ? "teleplay" : "movie";
  var id = "mz_" + (postType || (isSeries ? "tvshows" : "movies")) + "_" + post._id;

  var year = "—";
  if (post.release_date && typeof post.release_date === "string") {
    var y = parseInt(post.release_date.slice(0, 4), 10);
    if (!isNaN(y) && y > 1900 && y < 2100) year = String(y);
  }
  if ("—" === year && post.title) {
    var ym = String(post.title).match(/\((\d{4})\)/);
    if (ym) year = ym[1];
  }

  var poster = "";
  var backdrop = "";

  if (Array.isArray(post.images) && post.images.length > 0) {
    var firstImg = post.images[0];
    if (firstImg && typeof firstImg === "object") {
      poster = resolveImageUrl(firstImg.poster);
      backdrop = resolveImageUrl(firstImg.backdrop);
    }
  } else if (post.images && typeof post.images === "object") {
    poster = resolveImageUrl(post.images.poster);
    backdrop = resolveImageUrl(post.images.backdrop);
  }

  if (!poster && Array.isArray(post.galleries) && post.galleries.length > 0) {
    var firstGallery = post.galleries[0];
    if (typeof firstGallery === "string") {
      var matchPath = firstGallery.trim().split("\n")[0];
      if (matchPath) {
        poster = matchPath.indexOf("http") === 0 ? matchPath : "https://image.tmdb.org/t/p/w500" + matchPath.trim();
      }
    }
  }

  var score = "—";
  if (post.rating) {
    score = String(post.rating);
  } else if (post.community_rating) {
    score = String(post.community_rating);
  }

  var duration = "";
  if (post.runtime) {
    var rFloat = parseFloat(post.runtime);
    if (!isNaN(rFloat) && rFloat > 0) {
      duration = Math.round(rFloat) + " min";
    }
  }

  var mappedGenres = mapPostGenres(post.genres);
  if ("animes" === postType && mappedGenres.indexOf("Anime") === -1) {
    mappedGenres.unshift("Anime");
  }

  return {
    id: id,
    title: String(post.title || post.original_title || ""),
    name: String(post.title || post.original_title || ""),
    category: fallbackCategory || ("animes" === postType ? "anime" : (isSeries ? "series" : "movies")),
    kind: kind,
    score: score,
    year: year,
    duration: duration,
    genres: mappedGenres,
    certification: String(post.certification || ""),
    director: "",
    actors: "",
    synopsis: String(post.overview || ""),
    poster: poster,
    landscape: backdrop || poster,
    backdrop: backdrop || poster,
    type: type,
    alias: String(post.original_title || ""),
    country: "",
    releaseDate: String(post.release_date || ""),
    tagline: String(post.tagline || ""),
    volumeCount: isSeries ? 1 : 0,
    updateCount: 0,
    moreAudio: 0,
    moreSubtitle: 0,
    row: fallbackRow || (isSeries ? "MovieZone · Series" : "MovieZone · Películas"),
    streamUrl: "",
    source: "moviezone",
    portal: false
  };
};

var home = function (root, pageNum, cb) {
  var cat = String(root || "movies").toLowerCase();
  var page = Math.max(1, parseInt(pageNum, 10) || 1);

  var postType = "movies";
  var rowTitle = "Películas";
  var extraQuery = "";
  if ("series" === cat) {
    postType = "tvshows";
    rowTitle = "Series de TV";
  } else if ("anime" === cat) {
    postType = "animes";
    rowTitle = "Anime";
  } else if ("kids" === cat) {
    postType = "movies";
    rowTitle = "Animación y Familia";
    extraQuery = "&genres=398,520,703";
  } else if ("novels" === cat) {
    postType = "novels";
    rowTitle = "Novelas y Doramas";
  } else if ("docs" === cat) {
    postType = "movies";
    rowTitle = "Documentales y Naturaleza";
    extraQuery = "&genres=164";
  } else if ("featured" === cat) {
    postType = "movies";
    rowTitle = "Novedades y Estrenos";
  }

  var cacheKey = "home:" + cat + ":" + page;
  var cached = getCache(cacheKey);
  if (cached) {
    return cb(null, { root: cat, pageNum: page, items: cached, cached: true });
  }

  var u = BASE_API + "/listing/movies?page=" + page + "&orderBy=ID&order=desc&postType=" + postType + "&postsPerPage=40" + extraQuery;
  fetchJson(u, {}, function (err, res) {
    if (err) return cb(err);
    var posts = (res && res.data && Array.isArray(res.data.posts)) ? res.data.posts : [];
    var items = [];
    var i;
    for (i = 0; i < posts.length; i++) {
      var item = toCatalogItem(posts[i], cat, rowTitle);
      if (item && item.id) {
        items.push(item);
      }
    }
    setCache(cacheKey, items);
    cb(null, { root: cat, pageNum: page, items: items, cached: false });
  });
};

var search = function (query, pageNum, cb, _isRetry) {
  var q = String(query || "").trim();
  if (!q) return cb(null, { items: [] });
  var page = Math.max(1, parseInt(pageNum, 10) || 1);

  var cacheKey = "search:" + q.toLowerCase() + ":" + page;
  var cached = getCache(cacheKey);
  if (cached) {
    return cb(null, { items: cached, cached: true });
  }

  var movieUrl = BASE_API + "/search?q=" + encodeURIComponent(q) + "&postType=movies&postsPerPage=40";
  var seriesUrl = BASE_API + "/search?q=" + encodeURIComponent(q) + "&postType=tvshows&postsPerPage=40";
  var animeUrl = BASE_API + "/search?q=" + encodeURIComponent(q) + "&postType=animes&postsPerPage=40";

  var results = { movies: [], tvshows: [], animes: [] };
  var pending = 3;
  var finishOne = function (key, res) {
    if (res && res.data && Array.isArray(res.data.posts)) {
      results[key] = res.data.posts;
    }
    pending -= 1;
    if (pending > 0) return;
    var allPosts = results.movies.concat(results.tvshows, results.animes);
    var items = [];
    var seen = {};
    var i;
    for (i = 0; i < allPosts.length; i++) {
      var p = allPosts[i];
      if (p && p._id && !seen[p._id]) {
        seen[p._id] = true;
        var cat = p.type === "animes" ? "anime" : (p.type === "tvshows" ? "series" : "movies");
        var item = toCatalogItem(p, cat, "Resultados de búsqueda");
        if (item) items.push(item);
      }
    }
    if (items.length === 0 && !_isRetry) {
      var stripped = q.replace(/^(?:el|la|los|las|un|una|unos|unas|the|a|an)\s+/i, "").trim();
      if (stripped && stripped.length >= 3 && stripped.toLowerCase() !== q.toLowerCase()) {
        return search(stripped, page, function (retryErr, retryRes) {
          if (!retryErr && retryRes && Array.isArray(retryRes.items) && retryRes.items.length > 0) {
            setCache(cacheKey, retryRes.items);
          }
          cb(retryErr, retryRes);
        }, true);
      }
    }
    setCache(cacheKey, items);
    cb(null, { items: items, total: items.length, cached: false });
  };

  fetchJson(movieUrl, {}, function (_e, res) { finishOne("movies", res); });
  fetchJson(seriesUrl, {}, function (_e, res) { finishOne("tvshows", res); });
  fetchJson(animeUrl, {}, function (_e, res) { finishOne("animes", res); });
};

var parseId = function (idStr) {
  var s = String(idStr || "");
  if (0 === s.indexOf("mz_")) s = s.slice(3);
  var parts = s.split("_");
  var type = "movies";
  var id = s;
  if (parts.length >= 2) {
    type = parts[0];
    id = parts.slice(1).join("_");
  }
  return { type: type, id: id };
};

var detail = function (contentId, seasonNum, cb) {
  if ("function" === typeof seasonNum) {
    cb = seasonNum;
    seasonNum = 1;
  }
  var activeSeason = Math.max(1, parseInt(seasonNum, 10) || 1);
  var parsed = parseId(contentId);
  var postId = parsed.id;
  var postType = parsed.type;
  var isSeries = "tvshows" === postType || "animes" === postType || "novels" === postType || "ep" === postType;

  if (isSeries) {
    var epUrl = BASE_API + "/single/episodes/list?_id=" + encodeURIComponent(postId) + "&season=" + encodeURIComponent(String(activeSeason)) + "&page=1&postsPerPage=100";
    fetchJson(epUrl, {}, function (err, res) {
      var episodes = [];
      var seasons = [];
      var data = res && res.data;
      var posts = (data && Array.isArray(data.posts)) ? data.posts : [];
      var rawSeasons = (data && Array.isArray(data.seasons)) ? data.seasons : [activeSeason];

      var sIdx;
      for (sIdx = 0; sIdx < rawSeasons.length; sIdx++) {
        var sn = parseInt(rawSeasons[sIdx], 10);
        if (!isNaN(sn) && seasons.indexOf(sn) === -1) seasons.push(sn);
      }
      if (0 === seasons.length) seasons.push(activeSeason);
      seasons.sort(function (a, b) { return a - b; });

      var seasonObjects = seasons.map(function (sn) {
        return {
          id: contentId,
          number: sn,
          seasonNumber: sn,
          title: "Temporada " + sn
        };
      });

      var epIdx;
      for (epIdx = 0; epIdx < posts.length; epIdx++) {
        var ep = posts[epIdx];
        if (ep && ep._id) {
          var epNum = ep.episode_number || (epIdx + 1);
          var epStill = "";
          if (ep.images && ep.images.still) {
            epStill = resolveImageUrl(ep.images.still);
          }
          episodes.push({
            id: "mz_ep_" + ep._id,
            title: ep.title || ("Episodio " + epNum),
            name: ep.title || ("Episodio " + epNum),
            number: epNum,
            seasonNumber: activeSeason,
            duration: ep.runtime ? String(ep.runtime) + " min" : "",
            quality: "HD",
            picture: epStill,
            poster: epStill,
            backdrop: epStill,
            seriesId: contentId
          });
        }
      }

      var item = {
        id: contentId,
        title: (posts[0] && posts[0].title) || "Serie MovieZone",
        name: (posts[0] && posts[0].title) || "Serie MovieZone",
        kind: "serie",
        type: "teleplay",
        category: "series",
        episodes: episodes,
        seasons: seasonObjects,
        seasonNumber: activeSeason,
        source: "moviezone",
        portal: false
      };

      cb(null, { item: item, episodes: episodes, seasons: seasonObjects, seasonNumber: activeSeason });
    });
  } else {
    var itemMovie = {
      id: contentId,
      title: "Película MovieZone",
      name: "Película MovieZone",
      kind: "película",
      type: "movie",
      category: "movies",
      episodes: [],
      seasons: [],
      source: "moviezone",
      portal: false
    };
    cb(null, { item: itemMovie, episodes: [], seasons: [] });
  }
};

var resolve = function (contentId, seriesContentId, opts, cb) {
  var idToResolve = contentId;
  if (seriesContentId && (!contentId || contentId === seriesContentId)) {
    idToResolve = seriesContentId;
  }
  var parsed = parseId(idToResolve);
  var postId = parsed.id;
  var isSeries = "tvshows" === parsed.type || "animes" === parsed.type || "novels" === parsed.type;

  var proceedWithPostId = function (actualPostId) {
    var playerUrl = BASE_API + "/player?postId=" + encodeURIComponent(actualPostId) + "&demo=0";
    fetchJson(playerUrl, {}, function (err, res) {
      if (err) return cb(err);
      var embeds = (res && res.data && Array.isArray(res.data.embeds)) ? res.data.embeds : [];
      if (0 === embeds.length) {
        return cb(new Error("MovieZone: no hay servidores de video disponibles"));
      }

      var validEmbeds = [];
      var i;
      for (i = 0; i < embeds.length; i++) {
        var e = embeds[i];
        if (e && e.url && e.url.indexOf("embed.html?v=1") === -1) {
          validEmbeds.push(e);
        }
      }
      if (0 === validEmbeds.length) {
        return cb(new Error("MovieZone: video aún no disponible"));
      }

      validEmbeds.sort(function (a, b) {
        var aIsV = (a.url || "").indexOf("vimeos.net") !== -1 || (a.url || "").indexOf("videoapp.zip") !== -1;
        var bIsV = (b.url || "").indexOf("vimeos.net") !== -1 || (b.url || "").indexOf("videoapp.zip") !== -1;
        if (aIsV && !bIsV) return -1;
        if (!aIsV && bIsV) return 1;
        return 0;
      });

      var processEmbed = function (idx) {
        if (idx >= validEmbeds.length) {
          var embedList = validEmbeds.map(function (em, i) {
            var lang = em.language || em.lang || "Latino";
            var qual = em.quality ? " · " + em.quality : "";
            var host = "";
            try { host = url.parse(em.url || "").hostname.replace(/^www\./, ""); } catch (e) {}
            return {
              url: em.url,
              label: lang + qual + (host ? " · " + host : " (" + (i + 1) + ")"),
              server: em.server || host || ("Servidor " + (i + 1))
            };
          });
          return cb(null, {
            isEmbed: true,
            embedUrl: embedList[0].url,
            embeds: embedList,
            url: embedList[0].url,
            mime: "text/html",
            duration: 0,
            isHls: false,
            source: "moviezone"
          });
        }
        var targetEmbed = validEmbeds[idx];
        var embedUrl = targetEmbed.url || "";

        var vimeosResult = function (streamUrl, credential) {
          var hdrs = {
            "Referer": "https://vimeos.net/",
            "User-Agent": USER_AGENT
          };
          if (credential) hdrs["X-XVS-Playback"] = credential;
          return {
            url: streamUrl,
            mime: "application/vnd.apple.mpegurl",
            headers: hdrs,
            subtitles: [],
            duration: 0,
            isHls: true,
            source: "moviezone"
          };
        };

        var handleVimeos = function (vUrl) {
          fetchText(vUrl, { "Referer": "https://lamovie.org/" }, function (err, code, html) {
            if (err || !html) return processEmbed(idx + 1);

            /* v3.1.119 — Entrega nueva de vimeos.net: challenge + POST. */
            var fields = parseHiddenInputs(html);
            if (hasChallenge(fields)) {
              var postUrl = formActionOf(html, vUrl);
              return fetchPost(postUrl, {
                "Referer": "https://lamovie.org/",
                "Origin": "https://vimeos.net"
              }, encodeForm(fields), function (pErr, pCode, pBody) {
                if (!pErr && pBody) {
                  var grant = extractPlaybackGrant(pBody);
                  if (grant) return cb(null, vimeosResult(grant.url, grant.credential));
                }
                console.warn("[moviezone] challenge sin autorización (" + (pErr ? pErr.message : "HTTP " + pCode) + ") en " + vUrl);
                processEmbed(idx + 1);
              });
            }

            /* Camino anterior (player con JavaScript empaquetado). */
            var unpacked = unpackDeanEdwards(html);
            if (!unpacked) return processEmbed(idx + 1);
            var m3u8Match = unpacked.match(/file:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/);
            if (m3u8Match && m3u8Match[1]) {
              var subs = extractSubtitles(unpacked);
              var legacy = vimeosResult(m3u8Match[1], "");
              legacy.subtitles = subs;
              return cb(null, legacy);
            }
            processEmbed(idx + 1);
          });
        };

        if (embedUrl.indexOf("videoapp.zip") !== -1) {
          fetchText(embedUrl, { "Referer": "https://lamovie.org/" }, function (err, code, html) {
            if (err || !html) return processEmbed(idx + 1);
            var ifr = html.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/i);
            if (ifr && ifr[1]) {
              handleVimeos(ifr[1]);
            } else {
              processEmbed(idx + 1);
            }
          });
        } else if (embedUrl.indexOf("vimeos.net") !== -1) {
          handleVimeos(embedUrl);
        } else {
          processEmbed(idx + 1);
        }
      };

      processEmbed(0);
    });
  };

  if (isSeries) {
    var epListUrl = BASE_API + "/single/episodes/list?_id=" + encodeURIComponent(postId) + "&season=1&page=1&postsPerPage=1";
    fetchJson(epListUrl, {}, function (err, res) {
      if (!err && res && res.data && Array.isArray(res.data.posts) && res.data.posts[0] && res.data.posts[0]._id) {
        proceedWithPostId(res.data.posts[0]._id);
      } else {
        proceedWithPostId(postId);
      }
    });
  } else {
    proceedWithPostId(postId);
  }
};

module.exports = {
  home: home,
  search: search,
  detail: detail,
  resolve: resolve,
  isMovieZoneId: function (id) {
    return typeof id === "string" && 0 === id.indexOf("mz_");
  }
};

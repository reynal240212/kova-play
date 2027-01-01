(function () {
  "use strict";

  const LISTS_PREFIX = "kova_custom_lists_v1_";

  const SAGA_DEFS = [
    {
      id: "marvel",
      title: "Universo Marvel y Vengadores",
      badge: "SAGA",
      re: /\b(?:avengers|vengadores|iron man|spider-?man|hombre ara[nñ]a|thor|hulk|capit[aá]n am[eé]rica|captain america|guardianes de la galaxia|guardians of the galaxy|doctor strange|black panther|pantera negra|ant-?man|deadpool|wolverine|x-?men|venom|loki|wandavision|eternals|shang-?chi|daredevil)\b/i
    },
    {
      id: "dc",
      title: "DC Comics · Batman y Superman",
      badge: "SAGA",
      re: /\b(?:batman|superman|wonder woman|mujer maravilla|aquaman|flash|joker|guason|guas[oó]n|liga de la justicia|justice league|escuadr[oó]n suicida|suicide squad|shazam|black adam|gotham|ping[uü]ino|penguin)\b/i
    },
    {
      id: "harry-potter",
      title: "Mundo Mágico · Harry Potter",
      badge: "SAGA",
      re: /\b(?:harry potter|animales fant[aá]sticos|fantastic beasts|hogwarts)\b/i
    },
    {
      id: "star-wars",
      title: "Star Wars · La Saga Galáctica",
      badge: "SAGA",
      re: /\b(?:star wars|guerra de las galaxias|mandalorian|ahsoka|andor|obi-?wan|boba fett|rogue one)\b/i
    },
    {
      id: "fast-furious",
      title: "Rápidos y Furiosos",
      badge: "SAGA",
      re: /\b(?:r[aá]pidos? y furiosos?|fast\s*(?:&|and)?\s*furious|fast x|hobbs\s*(?:&|y)\s*shaw|a todo gas)\b/i
    },
    {
      id: "lotr",
      title: "El Señor de los Anillos y El Hobbit",
      badge: "SAGA",
      re: /\b(?:se[nñ]or de los anillos|lord of the rings|el hobbit|the hobbit|anillos de poder|rings of power)\b/i
    },
    {
      id: "jurassic",
      title: "Jurassic Park & World",
      badge: "SAGA",
      re: /\b(?:jurassic|parque jur[aá]sico|mundo jur[aá]sico)\b/i
    },
    {
      id: "action-sagas",
      title: "Sagas de Acción · John Wick, Misión Imposible y más",
      badge: "ACCIÓN",
      re: /\b(?:john wick|misi[oó]n imposible|mission:? impossible|james bond|007|transformers|rambo|rocky|creed|mad max|terminator|depredador|predator|alien|duro de matar|die hard|indiana jones|piratas del caribe|pirates of the caribbean|matriz|matrix)\b/i
    },
    {
      id: "animation-sagas",
      title: "Sagas Animadas · Pixar, Disney y DreamWorks",
      badge: "FAMILIAR",
      re: /\b(?:toy story|shrek|frozen|cars|kung fu panda|mi villano favorito|despicable me|minions|era de hielo|ice age|madagascar|c[oó]mo entrenar a tu drag[oó]n|how to train your dragon|intensamente|inside out|moana|encanto|coco|buscando a nemo|finding nemo|los incre[ií]bles|incredibles|monsters|zootopia)\b/i
    },
    {
      id: "anime-shonen",
      title: "Grandes Sagas de Anime",
      badge: "ANIME",
      re: /\b(?:dragon ball|naruto|boruto|one piece|bleach|demon slayer|kimetsu|jujutsu kaisen|black clover|attack on titan|shingeki|my hero academia|boku no hero|hunter x hunter|solo leveling|chainsaw man|death note|fullmetal|saint seiya|caballeros del zodiaco|pok[eé]mon|digimon)\b/i
    },
    {
      id: "horror-sagas",
      title: "Sagas de Terror y Suspenso",
      badge: "TERROR",
      re: /\b(?:el conjuro|the conjuring|annabelle|la monja|the nun|insidious|la noche del demonio|saw|juego del miedo|scream|terrifier|halloween|chucky|actividad paranormal|paranormal activity|it\b|eso\b|un lugar en silencio|quiet place|destino final|final destination|resident evil)\b/i
    }
  ];

  function getActiveProfileId() {
    try {
      if (typeof window.xuperGetActiveProfile === "function") {
        const p = window.xuperGetActiveProfile();
        if (p && p.id) return String(p.id);
      }
      const saved = localStorage.getItem("xuper_active_profile_id_v1");
      if (saved) return String(saved);
    } catch (_) {}
    return "default";
  }

  function storageKey() {
    return LISTS_PREFIX + getActiveProfileId();
  }

  function loadCustomLists() {
    try {
      const raw = localStorage.getItem(storageKey());
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) return parsed;
    } catch (_) {}
    return [{ id: "list_weekend", name: "Fin de semana", items: [] }];
  }

  function saveCustomLists(lists) {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(lists));
    } catch (_) {}
  }

  function createCustomList(name) {
    const clean = String(name || "").trim().slice(0, 40);
    if (!clean) return null;
    const lists = loadCustomLists();
    if (lists.some((l) => l.name.toLowerCase() === clean.toLowerCase())) return null;
    const created = { id: "list_" + Date.now().toString(36), name: clean, items: [] };
    lists.push(created);
    saveCustomLists(lists);
    return created;
  }

  function deleteCustomList(listId) {
    const lists = loadCustomLists().filter((l) => l.id !== listId);
    saveCustomLists(lists);
  }

  function snapshotItem(item) {
    return {
      id: item.id,
      portalId: item.portalId || "",
      name: item.name || item.title || "Título",
      poster: item.poster || "",
      backdrop: item.backdrop || "",
      year: item.year || "",
      score: item.score || "",
      isSeries: Boolean(item.isSeries),
      isVod: true
    };
  }

  function toggleItemInList(listId, item) {
    if (!item || !item.id) return false;
    const lists = loadCustomLists();
    const list = lists.find((l) => l.id === listId);
    if (!list) return false;
    if (!Array.isArray(list.items)) list.items = [];
    const idx = list.items.findIndex((x) => x && x.id === item.id);
    let added = false;
    if (idx >= 0) {
      list.items.splice(idx, 1);
    } else {
      list.items.unshift(snapshotItem(item));
      added = true;
    }
    saveCustomLists(lists);
    return added;
  }

  function resolveLiveCatalogItem(snap) {
    if (typeof state !== "undefined" && Array.isArray(state.allChannels)) {
      const found = state.allChannels.find((c) => c && (c.id === snap.id || (snap.portalId && c.portalId === snap.portalId)));
      if (found) return found;
    }
    return snap;
  }

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function buildPosterCard(item, extraRemoveFn) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "netflix-card focusable";
    card.style.position = "relative";
    const img = item.poster || item.backdrop || "ui/images/apk/bg_vod_default_stage.webp";
    card.innerHTML = `
      <div class="netflix-card-poster">
        <img src="${esc(img)}" alt="${esc(item.name || "")}" loading="lazy" onerror="this.onerror=null;this.src='ui/images/apk/bg_vod_default_stage.webp';" />
        ${item.score ? `<span class="netflix-card-score">★ ${esc(item.score)}</span>` : ""}
      </div>
      <div class="netflix-card-title">${esc(item.name || "")}</div>
    `;
    if (typeof extraRemoveFn === "function") {
      const rm = document.createElement("span");
      rm.textContent = "✕";
      rm.title = "Quitar de la lista";
      rm.style.cssText = "position:absolute;top:6px;right:6px;width:24px;height:24px;border-radius:999px;background:rgba(0,0,0,0.72);color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;z-index:4;";
      rm.addEventListener("click", (e) => {
        e.stopPropagation();
        extraRemoveFn();
      });
      card.appendChild(rm);
    }
    card.addEventListener("click", (e) => {
      e.stopPropagation();
      const target = resolveLiveCatalogItem(item);
      if (typeof openDetailModal === "function") {
        const gIdx = (typeof state !== "undefined" && Array.isArray(state.filteredChannels))
          ? state.filteredChannels.indexOf(target)
          : -1;
        openDetailModal(target, gIdx >= 0 ? gIdx : 0);
      }
    });
    return card;
  }

  /* =========================================================================
     1. RENDER SECTION: COLECCIONES / SAGAS + MIS LISTAS PERSONALIZADAS
     ========================================================================= */
  function renderCollectionsAndListsSection(container) {
    if (!container) return;
    container.innerHTML = "";
    const heroEl = document.getElementById("home-hero");
    if (heroEl) heroEl.classList.add("hidden");

    const allVod = (typeof state !== "undefined" && Array.isArray(state.allChannels))
      ? state.allChannels.filter((c) => c && c.isVod)
      : [];

    // Header de Mis Listas Personalizadas
    const header = document.createElement("div");
    header.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:8px 4px 14px;";
    header.innerHTML = `
      <div>
        <h2 style="margin:0;font-size:1.35rem;font-weight:800;color:#fff;">Mis Listas Personalizadas</h2>
        <p style="margin:4px 0 0;font-size:0.86rem;color:#9ca3af;">Crea listas propias por perfil y agrega títulos desde el botón "+ Lista" en cualquier ficha.</p>
      </div>
      <button type="button" id="btn-kova-new-list" style="padding:9px 16px;border-radius:999px;border:none;background:#ff8533;color:#0b0d12;font-weight:800;font-size:0.86rem;cursor:pointer;">+ Nueva lista</button>
    `;
    container.appendChild(header);

    const newBtn = header.querySelector("#btn-kova-new-list");
    if (newBtn) {
      newBtn.addEventListener("click", () => {
        const name = window.prompt("Nombre de tu nueva lista (ej. Fin de semana, Comedias, Ver con amigos):");
        if (name && name.trim()) {
          createCustomList(name);
          renderCollectionsAndListsSection(container);
        }
      });
    }

    const customLists = loadCustomLists();
    customLists.forEach((list) => {
      const sec = document.createElement("section");
      sec.className = "netflix-row";
      const count = Array.isArray(list.items) ? list.items.length : 0;
      sec.innerHTML = `
        <div class="netflix-row-header" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <h3 class="netflix-row-title" style="margin:0;">${esc(list.name)} <small style="color:#9ca3af;font-weight:600;">(${count})</small></h3>
          <button type="button" class="kova-del-list-btn" style="background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.12);color:#d1d5db;border-radius:8px;padding:4px 10px;font-size:0.75rem;cursor:pointer;">Eliminar</button>
        </div>
      `;
      const delBtn = sec.querySelector(".kova-del-list-btn");
      if (delBtn) {
        delBtn.addEventListener("click", () => {
          if (window.confirm(`¿Eliminar la lista "${list.name}"?`)) {
            deleteCustomList(list.id);
            renderCollectionsAndListsSection(container);
          }
        });
      }
      if (count === 0) {
        const empty = document.createElement("div");
        empty.style.cssText = "padding:14px 16px;border-radius:12px;background:rgba(255,255,255,0.04);color:#9ca3af;font-size:0.86rem;";
        empty.textContent = "Lista vacía. Abre cualquier película o serie y toca \"+ Lista\" para agregarla aquí.";
        sec.appendChild(empty);
      } else {
        const track = document.createElement("div");
        track.className = "netflix-row-track";
        list.items.forEach((snap) => {
          track.appendChild(buildPosterCard(snap, () => {
            toggleItemInList(list.id, snap);
            renderCollectionsAndListsSection(container);
          }));
        });
        sec.appendChild(track);
      }
      container.appendChild(sec);
    });

    // Separador Sagas Automáticas
    const sagasHeading = document.createElement("div");
    sagasHeading.style.cssText = "padding:18px 4px 8px;border-top:1px solid rgba(255,255,255,0.08);margin-top:12px;";
    sagasHeading.innerHTML = `
      <h2 style="margin:0;font-size:1.35rem;font-weight:800;color:#fff;">Sagas y Colecciones Automáticas</h2>
      <p style="margin:4px 0 0;font-size:0.86rem;color:#9ca3af;">Agrupadas automáticamente de tu catálogo cargado.</p>
    `;
    container.appendChild(sagasHeading);

    const matchedSagas = SAGA_DEFS.map((def) => {
      const items = allVod
        .filter((c) => def.re.test(`${c.name || ""} ${c.alias || ""}`))
        .sort((a, b) => (parseInt(a.year, 10) || 9999) - (parseInt(b.year, 10) || 9999));
      return { def, items };
    })
      .filter((x) => x.items.length >= 2)
      .sort((a, b) => b.items.length - a.items.length);

    if (matchedSagas.length === 0) {
      const none = document.createElement("div");
      none.style.cssText = "padding:16px;color:#9ca3af;";
      none.textContent = "Cargando catálogo para agrupar sagas...";
      container.appendChild(none);
      return;
    }

    matchedSagas.forEach(({ def, items }) => {
      const sec = document.createElement("section");
      sec.className = "netflix-row";
      sec.innerHTML = `
        <div class="netflix-row-header">
          <h3 class="netflix-row-title">${esc(def.title)} <small style="color:#ff8533;font-weight:700;">(${items.length})</small></h3>
        </div>
      `;
      const track = document.createElement("div");
      track.className = "netflix-row-track";
      items.slice(0, 24).forEach((item) => {
        track.appendChild(buildPosterCard(item));
      });
      sec.appendChild(track);
      container.appendChild(sec);
    });
  }

  window.renderCollectionsAndListsSection = renderCollectionsAndListsSection;

  /* =========================================================================
     2. "+ LISTA" BUTTON & PICKER INSIDE DETAIL MODAL
     ========================================================================= */
  function setupDetailListButton() {
    const favBtn = document.getElementById("btn-detail-fav");
    if (!favBtn || !favBtn.parentElement || document.getElementById("btn-detail-custom-list")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "btn-detail-custom-list";
    btn.className = "player-btn player-btn-secondary";
    btn.style.cssText = "padding:0 14px;min-height:42px;font-weight:700;font-size:0.86rem;";
    btn.textContent = "+ Lista";
    favBtn.parentElement.insertBefore(btn, favBtn.nextSibling);

    const popover = document.createElement("div");
    popover.id = "kova-list-picker-popover";
    popover.className = "hidden";
    popover.style.cssText =
      "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;" +
      "width:min(340px,90vw);background:#141822;border:1px solid rgba(255,255,255,0.16);" +
      "border-radius:16px;padding:16px;box-shadow:0 20px 50px rgba(0,0,0,0.7);color:#fff;";
    document.body.appendChild(popover);

    function closePopover() {
      popover.classList.add("hidden");
    }

    function renderPopover(item) {
      const lists = loadCustomLists();
      popover.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <strong style="font-size:1rem;">Guardar en lista</strong>
          <button type="button" id="kova-lp-close" style="background:none;border:none;color:#9ca3af;font-size:1.1rem;cursor:pointer;">✕</button>
        </div>
        <div id="kova-lp-items" style="display:flex;flex-direction:column;gap:8px;max-height:220px;overflow-y:auto;margin-bottom:12px;"></div>
        <div style="display:flex;gap:6px;">
          <input type="text" id="kova-lp-new-name" placeholder="Nueva lista..." style="flex:1;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,255,255,0.16);background:rgba(255,255,255,0.06);color:#fff;font-size:0.86rem;" />
          <button type="button" id="kova-lp-create" style="padding:8px 12px;border-radius:10px;border:none;background:#ff8533;color:#0b0d12;font-weight:800;cursor:pointer;">Crear</button>
        </div>
      `;
      const listWrap = popover.querySelector("#kova-lp-items");
      lists.forEach((l) => {
        const has = Array.isArray(l.items) && l.items.some((x) => x && x.id === item.id);
        const row = document.createElement("button");
        row.type = "button";
        row.style.cssText = `display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border-radius:10px;border:1px solid ${has ? "#ff8533" : "rgba(255,255,255,0.12)"};background:${has ? "rgba(255,133,51,0.16)" : "rgba(255,255,255,0.04)"};color:#fff;font-size:0.88rem;font-weight:600;cursor:pointer;`;
        row.innerHTML = `<span>${esc(l.name)}</span><span>${has ? "✓ En lista" : "+ Agregar"}</span>`;
        row.addEventListener("click", () => {
          toggleItemInList(l.id, item);
          renderPopover(item);
        });
        listWrap.appendChild(row);
      });

      const closeBtn = popover.querySelector("#kova-lp-close");
      if (closeBtn) closeBtn.addEventListener("click", closePopover);

      const createBtn = popover.querySelector("#kova-lp-create");
      const nameInput = popover.querySelector("#kova-lp-new-name");
      if (createBtn && nameInput) {
        createBtn.addEventListener("click", () => {
          const created = createCustomList(nameInput.value);
          if (created) {
            toggleItemInList(created.id, item);
            renderPopover(item);
          }
        });
      }
    }

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const item = typeof state !== "undefined" ? state.detailItem : null;
      if (!item) return;
      renderPopover(item);
      popover.classList.remove("hidden");
    });

    document.addEventListener("click", (e) => {
      if (!popover.classList.contains("hidden") && !popover.contains(e.target) && e.target !== btn) {
        closePopover();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setupDetailListButton);
  } else {
    setupDetailListButton();
  }
})();

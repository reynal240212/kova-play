"use strict";

(function () {
  if (typeof document === "undefined" || window.__kovaAiMounted) return;
  window.__kovaAiMounted = true;

  const AI_API_BASE = (window.location.protocol === "file:" || (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()))
    ? "https://servidor.tail17d29a.ts.net:8444"
    : "";

  const QUICK_PROMPTS = [
    "🎬 Recomiéndame 4 películas de acción del catálogo",
    "🎌 Anime parecido a My Hero Academia",
    "🔥 Series buenas para maratonear hoy",
    "😂 Comedia divertida para ver en familia"
  ];

  let selectedModel = "gemma4:12b";
  let history = [];
  let isBusy = false;

  function escapeHtmlSafe(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normText(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function getCatalogSampleForPrompt(userText) {
    const all = (typeof state !== "undefined" && Array.isArray(state.allChannels))
      ? state.allChannels.filter((c) => c && c.isVod && c.name)
      : [];
    if (!all.length) return [];

    const qNorm = normText(userText);
    const wantAnime = /anime|shonen|manga|my hero|boku|naruto|dragon ball|one piece|nanatsu/.test(qNorm);
    const wantSeries = /serie|temporada|maraton|capitulo/.test(qNorm);
    const wantKids = /ni[nñ]o|familia|infantil|animad/.test(qNorm);
    const wantComedy = /comedia|risa|divertid/.test(qNorm);
    const wantAction = /accion|pelea|guerra|superheroe|aventura/.test(qNorm);
    const wantHorror = /terror|miedo|suspenso|horror/.test(qNorm);

    const scored = all.map((c) => {
      let score = parseFloat(c.score) || 7.5;
      const g = Array.isArray(c.genres) ? c.genres.join(" ").toLowerCase() : "";
      if (wantAnime && (c.section === "anime" || g.includes("anime"))) score += 10;
      if (wantSeries && c.isSeries) score += 6;
      if (wantKids && (c.section === "kids" || g.includes("familiar") || g.includes("animación"))) score += 8;
      if (wantComedy && g.includes("comedia")) score += 8;
      if (wantAction && (g.includes("acción") || g.includes("aventura"))) score += 8;
      if (wantHorror && (g.includes("terror") || g.includes("suspenso"))) score += 8;
      return { c, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 55).map(({ c }) => {
      const kind = c.section === "anime" ? "Anime" : (c.isSeries ? "Serie" : "Película");
      const genres = Array.isArray(c.genres) ? c.genres.slice(0, 2).join("/") : "";
      return `${c.name} [${kind}${genres ? " · " + genres : ""}]`;
    });
  }

  function findMentionedCatalogItems(replyText) {
    const all = (typeof state !== "undefined" && Array.isArray(state.allChannels))
      ? state.allChannels.filter((c) => c && c.isVod && c.name)
      : [];
    if (!all.length || !replyText) return [];
    const replyNorm = " " + normText(replyText) + " ";
    const matches = [];
    const seenIds = new Set();

    for (const item of all) {
      if (matches.length >= 4) break;
      if (seenIds.has(item.id)) continue;
      const baseName = String(item.name || "")
        .replace(/\s*\((?:19|20)\d{2}\)\s*$/g, "")
        .replace(/(?:\s+)(?:T|S|Temp\.?|Temporada)\s*\d+$/i, "")
        .trim();
      const n = normText(baseName);
      if (n.length < 4) continue;
      if (replyNorm.includes(" " + n + " ")) {
        seenIds.add(item.id);
        matches.push(item);
      }
    }
    return matches;
  }

  function formatAiHtml(text) {
    return escapeHtmlSafe(text)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\n/g, "<br>");
  }

  function mountKovaAi() {
    if (document.getElementById("kova-ai-fab")) return;

    const fab = document.createElement("button");
    fab.id = "kova-ai-fab";
    fab.type = "button";
    fab.className = "kova-ai-fab";
    fab.title = "KOVA AI (gemma4:12b)";
    fab.innerHTML = `<span class="kova-ai-dot"></span><span>KOVA AI</span>`;

    const panel = document.createElement("aside");
    panel.id = "kova-ai-panel";
    panel.className = "kova-ai-panel hidden";
    panel.setAttribute("aria-label", "Asistente KOVA AI");
    panel.innerHTML = `
      <div class="kova-ai-header">
        <div class="kova-ai-brand">
          <span class="kova-ai-dot"></span>
          <div>
            <strong>KOVA AI</strong>
            <small id="kova-ai-status-text">Ollama · gemma4:12b</small>
          </div>
        </div>
        <div class="kova-ai-header-actions">
          <select id="kova-ai-model-select" class="kova-ai-model-select" title="Modelo Ollama">
            <option value="gemma4:12b" selected>gemma4:12b</option>
            <option value="llama3.2:3b">llama3.2:3b</option>
          </select>
          <button type="button" id="kova-ai-clear" class="kova-ai-icon-btn" title="Limpiar chat">↺</button>
          <button type="button" id="kova-ai-close" class="kova-ai-icon-btn" title="Cerrar">✕</button>
        </div>
      </div>
      <div id="kova-ai-messages" class="kova-ai-messages">
        <div class="kova-ai-msg is-bot">
          ¡Hola! Soy <strong>KOVA AI</strong> corriendo en tu servidor con <strong>gemma4:12b</strong>. Pídeme recomendaciones de películas, series o anime de tu catálogo.
        </div>
      </div>
      <div id="kova-ai-quick" class="kova-ai-quick">
        ${QUICK_PROMPTS.map((q) => `<button type="button" class="kova-ai-chip">${escapeHtmlSafe(q)}</button>`).join("")}
      </div>
      <form id="kova-ai-form" class="kova-ai-form">
        <input id="kova-ai-input" type="text" class="kova-ai-input" placeholder="Ej: Recomiéndame un anime épico..." autocomplete="off" />
        <button type="submit" id="kova-ai-send" class="kova-ai-send">Enviar</button>
      </form>
    `;

    document.body.appendChild(fab);
    document.body.appendChild(panel);

    const messagesEl = document.getElementById("kova-ai-messages");
    const inputEl = document.getElementById("kova-ai-input");
    const formEl = document.getElementById("kova-ai-form");
    const statusEl = document.getElementById("kova-ai-status-text");
    const modelSel = document.getElementById("kova-ai-model-select");
    const closeBtn = document.getElementById("kova-ai-close");
    const clearBtn = document.getElementById("kova-ai-clear");
    const quickEl = document.getElementById("kova-ai-quick");

    const togglePanel = (forceOpen) => {
      const open = typeof forceOpen === "boolean" ? forceOpen : panel.classList.contains("hidden");
      panel.classList.toggle("hidden", !open);
      fab.classList.toggle("is-open", open);
      if (open) {
        setTimeout(() => inputEl && inputEl.focus(), 60);
        checkStatus();
      }
    };

    const checkStatus = async () => {
      try {
        const res = await fetch(`${AI_API_BASE}/api/ai/status`);
        const data = await res.json();
        if (data && data.ok) {
          statusEl.textContent = `Conectado · ${selectedModel}`;
          if (Array.isArray(data.models) && data.models.length > 0 && modelSel) {
            const cur = selectedModel;
            modelSel.innerHTML = data.models
              .map((m) => `<option value="${escapeHtmlSafe(m)}" ${m === cur ? "selected" : ""}>${escapeHtmlSafe(m)}</option>`)
              .join("");
            if (!data.models.includes(cur)) {
              selectedModel = data.defaultModel || data.models[0];
              modelSel.value = selectedModel;
            }
          }
        } else {
          statusEl.textContent = "Ollama desconectado";
        }
      } catch (_) {
        statusEl.textContent = "Ollama no accesible";
      }
    };

    const appendMsg = (role, html, matchedItems = []) => {
      const wrap = document.createElement("div");
      wrap.className = `kova-ai-msg ${role === "user" ? "is-user" : "is-bot"}`;
      wrap.innerHTML = html;

      if (role !== "user" && matchedItems.length > 0) {
        const grid = document.createElement("div");
        grid.className = "kova-ai-matches";
        matchedItems.forEach((item) => {
          const card = document.createElement("button");
          card.type = "button";
          card.className = "kova-ai-match-card";
          const img = item.poster || item.backdrop || "";
          card.innerHTML = `
            ${img ? `<img src="${escapeHtmlSafe(img)}" alt="" loading="lazy" />` : ""}
            <span>${escapeHtmlSafe(item.name)}</span>
          `;
          card.addEventListener("click", () => {
            panel.classList.add("hidden");
            fab.classList.remove("is-open");
            if (typeof openDetailModal === "function") {
              const gIdx = (typeof state !== "undefined" && Array.isArray(state.filteredChannels))
                ? Math.max(0, state.filteredChannels.indexOf(item))
                : 0;
              openDetailModal(item, gIdx);
            }
          });
          grid.appendChild(card);
        });
        wrap.appendChild(grid);
      }

      messagesEl.appendChild(wrap);
      messagesEl.scrollTop = messagesEl.scrollHeight;
      return wrap;
    };

    const sendMessage = async (text) => {
      const clean = String(text || "").trim();
      if (!clean || isBusy) return;
      isBusy = true;
      inputEl.value = "";
      appendMsg("user", escapeHtmlSafe(clean));
      history.push({ role: "user", content: clean });

      const typingEl = appendMsg("bot", `<span class="kova-ai-typing">Pensando con ${escapeHtmlSafe(selectedModel)}...</span>`);
      try {
        const res = await fetch(`${AI_API_BASE}/api/ai/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: selectedModel,
            messages: history.slice(-8),
            catalogSample: getCatalogSampleForPrompt(clean)
          })
        });
        const data = await res.json();
        typingEl.remove();
        if (!res.ok || !data || !data.ok) {
          appendMsg("bot", `⚠️ ${escapeHtmlSafe((data && data.errorText) || "No se pudo conectar con Ollama.")}`);
        } else {
          const reply = data.reply || "";
          history.push({ role: "assistant", content: reply });
          const matched = findMentionedCatalogItems(reply);
          const note = data.usedFallback
            ? `<div class="kova-ai-note">⚡ Respuesta rápida con ${escapeHtmlSafe(data.model)} (RAM ajustada para 12B)</div>`
            : "";
          appendMsg("bot", formatAiHtml(reply) + note, matched);
          statusEl.textContent = `Conectado · ${data.model}`;
        }
      } catch (err) {
        typingEl.remove();
        appendMsg("bot", `⚠️ Error de conexión con KOVA AI: ${escapeHtmlSafe(err.message || err)}`);
      } finally {
        isBusy = false;
      }
    };

    fab.addEventListener("click", () => togglePanel());
    closeBtn.addEventListener("click", () => togglePanel(false));
    clearBtn.addEventListener("click", () => {
      history = [];
      messagesEl.innerHTML = `<div class="kova-ai-msg is-bot">Chat reiniciado. ¿Qué quieres ver hoy?</div>`;
    });
    modelSel.addEventListener("change", () => {
      selectedModel = modelSel.value;
      statusEl.textContent = `Modelo · ${selectedModel}`;
    });
    quickEl.querySelectorAll(".kova-ai-chip").forEach((chip) => {
      chip.addEventListener("click", () => sendMessage(chip.textContent));
    });
    formEl.addEventListener("submit", (e) => {
      e.preventDefault();
      sendMessage(inputEl.value);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountKovaAi);
  } else {
    mountKovaAi();
  }
})();

(function () {
  'use strict';

  var overlay = document.getElementById('player-overlay');
  var osd = document.getElementById('player-osd');
  var video = document.getElementById('video-element');
  var osdTop = osd && osd.querySelector('.osd-top');
  var osdTopRight = osd && osd.querySelector('.osd-top-right');
  var osdTitle = document.getElementById('osd-channel-title');

  if (!overlay || !osd || !video || !osdTop) return;

  function runAction(action) {
    if (typeof window.executePlayerAction === 'function') {
      window.executePlayerAction(action);
      return;
    }
    var btn = document.querySelector('[data-zone="player"][data-action="' + action + '"]');
    if (btn) btn.click();
  }

  /* 0. Dedicated full-screen tap backdrop behind OSD so tapping ANYWHERE (including letterbox) toggles OSD */
  var tapBackdrop = document.createElement('div');
  tapBackdrop.id = 'mobile-tap-backdrop';
  tapBackdrop.className = 'mobile-tap-backdrop';
  tapBackdrop.setAttribute('aria-hidden', 'true');
  overlay.insertBefore(tapBackdrop, osd);

  /* 1. Mobile Top Title (synced with #osd-channel-title) */
  var mobileTitle = document.createElement('div');
  mobileTitle.id = 'mobile-player-title';
  mobileTitle.className = 'mobile-player-title';
  mobileTitle.textContent = (osdTitle && osdTitle.textContent) || '';
  osdTop.insertBefore(mobileTitle, osdTop.firstChild);

  if (osdTitle && typeof MutationObserver !== 'undefined') {
    new MutationObserver(function () {
      mobileTitle.textContent = osdTitle.textContent || '';
    }).observe(osdTitle, { childList: true, characterData: true, subtree: true });
  }

  /* 2. Clean borderless top-right controls: Lock, Mute, Fit, Speed */
  var speeds = [1, 1.25, 1.5, 2, 0.75];
  var speedIdx = 0;

  var speedBtn = document.createElement('button');
  speedBtn.type = 'button';
  speedBtn.id = 'btn-mobile-speed';
  speedBtn.className = 'mobile-osd-pill-btn';
  speedBtn.setAttribute('aria-label', 'Velocidad de reproducción');
  speedBtn.textContent = '1×';
  speedBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    speedIdx = (speedIdx + 1) % speeds.length;
    var rate = speeds[speedIdx];
    try { video.playbackRate = rate; } catch (_) {}
    speedBtn.textContent = rate + '×';
    speedBtn.classList.toggle('is-boosted', rate !== 1);
    if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
  });

  var lockBtn = document.createElement('button');
  lockBtn.type = 'button';
  lockBtn.id = 'btn-mobile-lock';
  lockBtn.className = 'mobile-osd-icon-btn';
  lockBtn.setAttribute('aria-label', 'Bloquear pantalla');
  lockBtn.title = 'Bloquear pantalla';
  lockBtn.innerHTML = '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1v2z"/></svg>';

  var muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.id = 'btn-mobile-mute';
  muteBtn.className = 'mobile-osd-icon-btn';
  function syncMobileMuteIcon() {
    var muted = Boolean(video.muted);
    muteBtn.setAttribute('aria-label', muted ? 'Activar sonido' : 'Silenciar');
    muteBtn.title = muted ? 'Activar sonido' : 'Silenciar';
    muteBtn.innerHTML = muted
      ? '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z"/></svg>'
      : '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>';
  }
  syncMobileMuteIcon();
  muteBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    runAction('toggle-mute');
    syncMobileMuteIcon();
    if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
  });
  video.addEventListener('volumechange', syncMobileMuteIcon);

  var fitBtn = document.createElement('button');
  fitBtn.type = 'button';
  fitBtn.id = 'btn-mobile-fit';
  fitBtn.className = 'mobile-osd-icon-btn';
  fitBtn.setAttribute('aria-label', 'Ajustar imagen');
  fitBtn.title = 'Ajustar imagen';
  fitBtn.innerHTML = '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12h-2v3h-3v2h5v-5zM7 9h3V7H5v5h2V9zm14-6H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16.01H3V4.99h18v14.02z"/></svg>';
  fitBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    runAction('cycle-fit');
    if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
  });

  if (osdTopRight) {
    osdTopRight.insertBefore(speedBtn, osdTopRight.firstChild);
    osdTopRight.insertBefore(fitBtn, osdTopRight.firstChild);
    osdTopRight.insertBefore(muteBtn, osdTopRight.firstChild);
    osdTopRight.insertBefore(lockBtn, osdTopRight.firstChild);
  }

  /* Unlock floating pill when screen is locked */
  var unlockPill = document.createElement('button');
  unlockPill.type = 'button';
  unlockPill.id = 'btn-mobile-unlock';
  unlockPill.className = 'mobile-unlock-pill hidden';
  unlockPill.innerHTML = '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm0 12H6V10h12v10z"/></svg><span>Desbloquear</span>';
  overlay.appendChild(unlockPill);

  var unlockHideTimer = 0;
  function setLocked(locked) {
    overlay.classList.toggle('is-screen-locked', locked);
    if (locked) {
      unlockPill.classList.remove('hidden');
      window.clearTimeout(unlockHideTimer);
      unlockHideTimer = window.setTimeout(function () {
        if (overlay.classList.contains('is-screen-locked')) unlockPill.classList.add('hidden');
      }, 2800);
    } else {
      window.clearTimeout(unlockHideTimer);
      unlockPill.classList.add('hidden');
      osd.classList.remove('osd-hidden');
      if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
    }
  }

  lockBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    setLocked(true);
  });

  unlockPill.addEventListener('click', function (e) {
    e.stopPropagation();
    setLocked(false);
  });

  /* 3. Center Cinema Controls (Authentic Netflix/Material replay_10 | Play/Pause | forward_10) */
  var centerStage = document.createElement('div');
  centerStage.id = 'mobile-player-center';
  centerStage.className = 'mobile-player-center';
  centerStage.innerHTML =
    '<button type="button" id="btn-mobile-back10" class="mobile-center-btn mobile-center-seek" aria-label="Retroceder 10 segundos">' +
      '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M11.99 5V1l-5 5 5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6h-2c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8zm-1.1 11h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82s-.17.42-.29.57-.28.26-.45.33-.37.1-.59.1-.41-.03-.59-.1-.33-.18-.46-.33-.23-.34-.3-.57-.11-.5-.11-.82v-.74c0-.32.03-.6.1-.82s.17-.42.29-.57.28-.26.45-.33.37-.1.59-.1.41.03.59.1.33.18.46.33.23.34.3.57.11.5.11.82v.74zm-.85-.86c0-.19-.01-.35-.04-.48s-.07-.23-.12-.31-.11-.14-.19-.17-.16-.05-.25-.05-.18.02-.25.05-.14.09-.19.17-.09.18-.12.31-.04.29-.04.48v.97c0 .19.01.35.04.48s.07.24.12.32.11.14.19.17.16.05.25.05.18-.02.25-.05.14-.09.19-.17.09-.19.11-.32.04-.29.04-.48v-.97z"/></svg>' +
    '</button>' +
    '<button type="button" id="btn-mobile-play" class="mobile-center-btn mobile-center-play" aria-label="Pausar o Reproducir">' +
      '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>' +
    '</button>' +
    '<button type="button" id="btn-mobile-fwd10" class="mobile-center-btn mobile-center-seek" aria-label="Adelantar 10 segundos">' +
      '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 13c0 3.31-2.69 6-6 6s-6-2.69-6-6 2.69-6 6-6v4l5-5-5-5v4c-4.42 0-8 3.58-8 8s3.58 8 8 8 8-3.58 8-8h-2zm-7.14 3h-.85v-3.26l-1.01.31v-.69l1.77-.63h.09V16zm4.28-1.76c0 .32-.03.6-.1.82s-.17.42-.29.57-.28.26-.45.33-.37.1-.59.1-.41-.03-.59-.1-.33-.18-.46-.33-.23-.34-.3-.57-.11-.5-.11-.82v-.74c0-.32.03-.6.1-.82s.17-.42.29-.57.28-.26.45-.33.37-.1.59-.1.41.03.59.1.33.18.46.33.23.34.3.57.11.5.11.82v.74zm-.85-.86c0-.19-.01-.35-.04-.48s-.07-.23-.12-.31-.11-.14-.19-.17-.16-.05-.25-.05-.18.02-.25.05-.14.09-.19.17-.09.18-.12.31-.04.29-.04.48v.97c0 .19.01.35.04.48s.07.24.12.32.11.14.19.17.16.05.25.05.18-.02.25-.05.14-.09.19-.17.09-.19.11-.32.04-.29.04-.48v-.97z"/></svg>' +
    '</button>';

  var osdBottom = osd.querySelector('.osd-bottom');
  if (osdBottom) osd.insertBefore(centerStage, osdBottom);
  else osd.appendChild(centerStage);

  var mBack10 = document.getElementById('btn-mobile-back10');
  var mPlay = document.getElementById('btn-mobile-play');
  var mFwd10 = document.getElementById('btn-mobile-fwd10');

  function syncCenterPlayIcon() {
    if (!mPlay) return;
    var isPaused = video.paused;
    mPlay.innerHTML = isPaused
      ? '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>'
      : '<svg class="ui-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>';
  }

  video.addEventListener('play', syncCenterPlayIcon);
  video.addEventListener('playing', syncCenterPlayIcon);
  video.addEventListener('pause', syncCenterPlayIcon);
  video.addEventListener('ended', syncCenterPlayIcon);

  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(function () {
      if (overlay.classList.contains('hidden')) {
        setLocked(false);
        speedIdx = 0;
        speedBtn.textContent = '1×';
        speedBtn.classList.remove('is-boosted');
        try { video.playbackRate = 1; } catch (_) {}
      } else {
        syncCenterPlayIcon();
      }
    }).observe(overlay, { attributes: true, attributeFilter: ['class'] });
  }

  if (mPlay) {
    mPlay.addEventListener('click', function (e) {
      e.stopPropagation();
      runAction('toggle-play');
      syncCenterPlayIcon();
      if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
    });
  }

  /* 4. Double-tap seek feedback toast */
  var seekToast = document.createElement('div');
  seekToast.id = 'mobile-seek-toast';
  seekToast.className = 'mobile-seek-toast';
  seekToast.setAttribute('aria-hidden', 'true');
  overlay.appendChild(seekToast);

  var seekToastTimer = 0;
  function flashSeekToast(direction) {
    seekToast.classList.remove('is-left', 'is-right', 'is-visible');
    seekToast.textContent = direction < 0 ? '« 10s' : '10s »';
    void seekToast.offsetWidth;
    seekToast.classList.add(direction < 0 ? 'is-left' : 'is-right', 'is-visible');
    window.clearTimeout(seekToastTimer);
    seekToastTimer = window.setTimeout(function () {
      seekToast.classList.remove('is-visible');
    }, 650);
  }

  if (mBack10) {
    mBack10.addEventListener('click', function (e) {
      e.stopPropagation();
      runAction('seek-back');
      flashSeekToast(-1);
      if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
    });
  }

  if (mFwd10) {
    mFwd10.addEventListener('click', function (e) {
      e.stopPropagation();
      runAction('seek-forward');
      flashSeekToast(1);
      if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
    });
  }

  /* 5. Center tap = Play/Pause directly (with brief icon flash); side taps = OSD / double-tap +-10s */
  var centerFlash = document.createElement('div');
  centerFlash.id = 'mobile-center-flash';
  centerFlash.setAttribute('aria-hidden', 'true');
  centerFlash.style.cssText =
    'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) scale(0.8);' +
    'width:72px;height:72px;border-radius:999px;background:rgba(0,0,0,0.55);' +
    'display:flex;align-items:center;justify-content:center;color:#fff;' +
    'pointer-events:none;opacity:0;transition:opacity 180ms ease,transform 180ms ease;z-index:25;';
  overlay.appendChild(centerFlash);

  var centerFlashTimer = 0;
  function flashCenterPlayState(willBePaused) {
    centerFlash.innerHTML = willBePaused
      ? '<svg style="width:34px;height:34px;fill:currentColor" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>'
      : '<svg style="width:34px;height:34px;fill:currentColor" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
    centerFlash.style.opacity = '1';
    centerFlash.style.transform = 'translate(-50%,-50%) scale(1)';
    window.clearTimeout(centerFlashTimer);
    centerFlashTimer = window.setTimeout(function () {
      centerFlash.style.opacity = '0';
      centerFlash.style.transform = 'translate(-50%,-50%) scale(1.15)';
    }, 420);
  }

  var lastTapTime = 0;
  var lastTapZone = '';
  var singleTapTimer = 0;

  function handleVideoStageTap(clientX) {
    if (overlay.classList.contains('hidden')) return;
    if (document.getElementById('vod-embed-bar')) return;

    if (overlay.classList.contains('is-screen-locked')) {
      unlockPill.classList.remove('hidden');
      window.clearTimeout(unlockHideTimer);
      unlockHideTimer = window.setTimeout(function () {
        if (overlay.classList.contains('is-screen-locked')) unlockPill.classList.add('hidden');
      }, 2800);
      return;
    }

    var rect = overlay.getBoundingClientRect();
    var relX = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    var zone = relX < 0.30 ? 'left' : (relX > 0.70 ? 'right' : 'center');
    var now = Date.now();
    var isVod = !overlay.classList.contains('is-live-mode');

    if (zone === 'center') {
      window.clearTimeout(singleTapTimer);
      lastTapTime = 0;
      lastTapZone = '';
      var willBePaused = !video.paused;
      runAction('toggle-play');
      syncCenterPlayIcon();
      flashCenterPlayState(willBePaused);
      if (willBePaused) {
        osd.classList.remove('osd-hidden');
        if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
      }
      return;
    }

    if (isVod && now - lastTapTime < 280 && lastTapZone === zone) {
      window.clearTimeout(singleTapTimer);
      lastTapTime = 0;
      lastTapZone = '';
      if (zone === 'left') {
        runAction('seek-back');
        flashSeekToast(-1);
      } else {
        runAction('seek-forward');
        flashSeekToast(1);
      }
      return;
    }

    lastTapTime = now;
    lastTapZone = zone;

    window.clearTimeout(singleTapTimer);
    var isHidden = osd.classList.contains('osd-hidden');
    if (!isHidden) {
      // Hide immediately on single tap for instant Netflix-like responsiveness
      osd.classList.add('osd-hidden');
      if (window.state) window.state.isOsdVisible = false;
      return;
    }
    singleTapTimer = window.setTimeout(function () {
      osd.classList.remove('osd-hidden');
      if (typeof window.showOsdTemporarily === 'function') window.showOsdTemporarily();
    }, isVod ? 160 : 0);
  }

  tapBackdrop.addEventListener('click', function (e) {
    e.stopPropagation();
    handleVideoStageTap(e.clientX);
  });

  osd.addEventListener('click', function (e) {
    if (e.target.closest('button, input, .osd-progress-row, .osd-top, .osd-bottom')) return;
    e.stopPropagation();
    handleVideoStageTap(e.clientX);
  });

  /* 6. Two-finger Pinch-to-Zoom (YouTube / Netflix style: spread = Fill, pinch = Original) */
  var pinchToast = document.createElement('div');
  pinchToast.id = 'mobile-pinch-toast';
  pinchToast.className = 'mobile-pinch-toast';
  pinchToast.setAttribute('aria-hidden', 'true');
  overlay.appendChild(pinchToast);

  var pinchToastTimer = 0;
  function flashPinchToast(text) {
    pinchToast.textContent = text;
    pinchToast.classList.add('is-visible');
    window.clearTimeout(pinchToastTimer);
    pinchToastTimer = window.setTimeout(function () {
      pinchToast.classList.remove('is-visible');
    }, 900);
  }

  var pinchStartDist = 0;
  var pinchHandled = false;

  function touchDist(t1, t2) {
    return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
  }

  overlay.addEventListener('touchstart', function (e) {
    if (overlay.classList.contains('hidden') || overlay.classList.contains('is-screen-locked')) return;
    if (e.touches && e.touches.length === 2) {
      pinchStartDist = touchDist(e.touches[0], e.touches[1]);
      pinchHandled = false;
    }
  }, { passive: true });

  overlay.addEventListener('touchmove', function (e) {
    if (!pinchStartDist || pinchHandled) return;
    if (!e.touches || e.touches.length !== 2) return;
    var delta = touchDist(e.touches[0], e.touches[1]) - pinchStartDist;
    if (delta > 34) {
      pinchHandled = true;
      video.classList.remove('fit-fill');
      video.classList.add('fit-cover');
      try { localStorage.setItem('xuper_video_fit_mode', '1'); } catch (_) {}
      flashPinchToast('Llenar pantalla');
    } else if (delta < -34) {
      pinchHandled = true;
      video.classList.remove('fit-cover', 'fit-fill');
      try { localStorage.setItem('xuper_video_fit_mode', '0'); } catch (_) {}
      flashPinchToast('Tamaño original');
    }
  }, { passive: true });

  overlay.addEventListener('touchend', function (e) {
    if (!e.touches || e.touches.length < 2) {
      pinchStartDist = 0;
      pinchHandled = false;
    }
  }, { passive: true });
})();

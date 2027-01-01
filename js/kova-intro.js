(function () {
  'use strict';

  var SESSION_KEY = 'kova_intro_seen_v2';
  var params = new URLSearchParams(window.location.search || '');
  var forceIntro = params.get('intro') === '1';

  try {
    if (!forceIntro && window.sessionStorage && window.sessionStorage.getItem(SESSION_KEY) === '1') {
      return;
    }
    if (window.sessionStorage) window.sessionStorage.setItem(SESSION_KEY, '1');
  } catch (_) {}

  var isPortrait = window.innerHeight > window.innerWidth;
  var videoSrc = isPortrait
    ? 'ui/media/kova-intro-vertical.mp4?v=1'
    : 'ui/media/kova-intro.mp4?v=2';

  var transparentPoster = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'%3E%3Crect width='1' height='1' fill='%23000'/%3E%3C/svg%3E";

  if (!document.getElementById('kova-intro-no-controls-style')) {
    var st = document.createElement('style');
    st.id = 'kova-intro-no-controls-style';
    st.textContent =
      '#kova-intro-video::-webkit-media-controls,' +
      '#kova-intro-video::-webkit-media-controls-panel,' +
      '#kova-intro-video::-webkit-media-controls-play-button,' +
      '#kova-intro-video::-webkit-media-controls-start-playback-button{display:none!important;-webkit-appearance:none!important;opacity:0!important;pointer-events:none!important;}';
    document.head.appendChild(st);
  }

  var splash = document.createElement('div');
  splash.id = 'kova-intro-splash';
  splash.className = 'kova-intro-splash';
  splash.setAttribute('aria-hidden', 'true');
  splash.innerHTML =
    '<video id="kova-intro-video" class="kova-intro-video" style="opacity:0;transition:opacity 180ms ease;" muted autoplay playsinline webkit-playsinline preload="auto" disablepictureinpicture disableremoteplayback poster="' + transparentPoster + '">' +
      '<source src="' + videoSrc + '" type="video/mp4" />' +
    '</video>';

  document.body.appendChild(splash);

  var vid = document.getElementById('kova-intro-video');
  var dismissed = false;

  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    splash.classList.add('is-leaving');
    window.setTimeout(function () {
      try { if (vid) { vid.pause(); vid.removeAttribute('src'); vid.load(); } } catch (_) {}
      if (splash.parentNode) splash.parentNode.removeChild(splash);
    }, 450);
  }

  if (vid) {
    vid.muted = true;
    vid.defaultMuted = true;
    vid.playsInline = true;
    vid.controls = false;
    vid.addEventListener('playing', function () {
      vid.style.opacity = '1';
    });
    vid.addEventListener('ended', dismiss);
    vid.addEventListener('error', dismiss);
    var playPromise = vid.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(dismiss);
    }
  }

  window.setTimeout(dismiss, 4800);
})();

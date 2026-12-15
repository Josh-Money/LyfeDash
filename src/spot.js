// Spotlight: pointer-tracked light on every glass pane's border (styles in spot.css).
// Finds panes by selector, including ones a card redraws later (a MutationObserver marks the list stale and the
// next frame re-scans). Each pane gets three aria-hidden spans and, while the pointer is near, --mx / --my.
// Colour is the pane's own --spot-rgb, so nothing here knows about accents.
// Opt in any other element with data-spot; opt a pane out with data-spot="off".
// Does nothing on touch-only devices (no hover-capable pointer), and starts if one appears later.
(function () {
  var LD = (window.LD = window.LD || {});
  var SEL = '.card:not(.hl),.hl-cell,[data-spot]';
  var REACH = 240; // px beyond a pane's edge where the light still reaches (largest gradient radius + a margin)
  var panes = [], stale = true, px = -1e4, py = -1e4, raf = 0, started = false, mo = null;

  function decorate(el) {
    if (el.querySelector(':scope>.spot-ring')) return;
    ['spot-ring', 'spot-fill', 'spot-halo'].forEach(function (k) {
      var s = document.createElement('span');
      s.className = 'spot ' + k;
      s.setAttribute('aria-hidden', 'true');
      el.insertBefore(s, el.firstChild);
    });
  }
  function scan() {
    stale = false;
    panes = Array.prototype.filter.call(document.querySelectorAll(SEL), function (el) { return el.getAttribute('data-spot') !== 'off'; });
    panes.forEach(decorate);
  }
  function frame() {
    raf = 0;
    if (stale) scan();
    for (var i = 0; i < panes.length; i++) {
      var c = panes[i], r = c.getBoundingClientRect();
      var near = r.width > 0 && px > r.left - REACH && px < r.right + REACH && py > r.top - REACH && py < r.bottom + REACH;
      if (near) {
        c.style.setProperty('--mx', (px - r.left).toFixed(1) + 'px');
        c.style.setProperty('--my', (py - r.top).toFixed(1) + 'px');
        if (!c.classList.contains('spot-lit')) c.classList.add('spot-lit');
      } else if (c.classList.contains('spot-lit')) {
        c.classList.remove('spot-lit');
      }
    }
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
  function onMove(e) {
    if (e.pointerType === 'touch') return;
    px = e.clientX; py = e.clientY; schedule();
  }
  function onLeave() { px = py = -1e4; schedule(); }
  function ours(rec) {
    for (var i = 0; i < rec.addedNodes.length; i++) { var n = rec.addedNodes[i]; if (!(n.classList && n.classList.contains('spot'))) return false; }
    return rec.removedNodes.length === 0;
  }

  function start() {
    if (started) return;
    started = true;
    document.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerdown', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    // Panes move under a still pointer while scrolling (page or any inner scroller).
    document.addEventListener('scroll', function () { if (px > -1e4) schedule(); }, { passive: true, capture: true });
    mo = new MutationObserver(function (recs) {
      for (var i = 0; i < recs.length; i++) if (!ours(recs[i])) { stale = true; schedule(); return; }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    schedule();
  }

  function init() {
    var mq = window.matchMedia ? window.matchMedia('(any-hover: hover)') : null;
    if (!mq || mq.matches) start();
    else if (mq.addEventListener) mq.addEventListener('change', function () { if (mq.matches) start(); });
  }
  LD.spot = { refresh: function () { stale = true; if (started) schedule(); } };
  if (document.body) init();
  else document.addEventListener('DOMContentLoaded', init);
})();

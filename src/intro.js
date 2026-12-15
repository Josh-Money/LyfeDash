// LD.intro: the opening screen. The logo (h1 .ld-logo, fixed) starts centred and large over an empty first
// screen with the tagline and a chevron; scrolling through that screen shrinks it into the top-left corner at
// its normal size, fades the tagline and chevron, and fades in a scrim behind the docked logo. Reversible.
// The figure's stage (#hero-stage, fixed) is shifted down by the part of the intro still on screen, so the
// figure rises with the hero screen and then stays fixed (CSS var --ld-hero-shift, read in intro.css).
(function () {
  const LD = (window.LD = window.LD || {});
  const DOCK = 0.75; // the logo is docked after 75% of the intro's height of scroll

  const S = { logo: null, intro: null, tag: null, cue: null, scrim: null, geo: null, raf: 0, p: -1 };

  function clamp01(x) { return Math.min(1, Math.max(0, x)); }

  // Where the hero screen starts, in document px: everything above it is the intro.
  function offset() {
    return S.intro ? S.intro.offsetTop + S.intro.offsetHeight : 0;
  }

  function measure() {
    if (!S.logo) return;
    S.logo.style.transform = 'none';
    const r = S.logo.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    if (!r.width || !r.height) { S.geo = null; return; }
    const scale = Math.max(1, Math.min((vw * 0.8) / r.width, (vh * 0.3) / r.height));
    S.geo = { scale, dx: (vw - r.width * scale) / 2 - r.left, dy: vh * 0.44 - (r.height * scale) / 2 - r.top };
    S.p = -1;
    update();
  }

  function update() {
    S.raf = 0;
    if (!S.logo || !S.geo) return;
    const y = window.scrollY;
    const h = offset();
    const p = clamp01(y / Math.max(1, h * DOCK));
    document.documentElement.style.setProperty('--ld-hero-shift', Math.max(0, h - y).toFixed(1) + 'px');
    if (Math.abs(p - S.p) < 0.0005) return;
    S.p = p;
    const k = Math.pow(1 - p, 3); // 1 - easeOutCubic(p)
    const g = S.geo;
    S.logo.style.transform = 'translate(' + (g.dx * k).toFixed(1) + 'px,' + (g.dy * k).toFixed(1) + 'px) scale(' + (1 + (g.scale - 1) * k).toFixed(4) + ')';
    const f = Math.max(0, 1 - p * 2.2);
    if (S.tag) { S.tag.style.opacity = f; S.tag.style.transform = 'translateY(' + (-p * 30).toFixed(1) + 'px)'; }
    if (S.cue) S.cue.style.opacity = f;
    document.documentElement.classList.toggle('ld-intro-past', f === 0); // stops the chevron bounce once it has faded
    if (S.scrim) S.scrim.style.opacity = clamp01((p - 0.6) / 0.4);
    document.documentElement.classList.toggle('ld-docked', p >= 1);
  }

  function queue() { if (!S.raf) S.raf = requestAnimationFrame(update); }

  function mount() {
    if (S.logo) return;
    S.logo = document.querySelector('.ld-logo');
    S.intro = document.querySelector('.ld-intro');
    if (!S.logo || !S.intro) { S.logo = null; return; }
    S.tag = S.intro.querySelector('.ld-tagline');
    S.cue = S.intro.querySelector('.ld-cue');
    S.scrim = document.querySelector('.ld-scrim');
    document.documentElement.classList.add('ld-intro-on');
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', measure);
    if (document.fonts) {
      document.fonts.ready.then(measure);
      if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', measure);
    }
    measure();
  }

  // Diagnostic / test hook: docking progress 0..1 and the logo's current scale.
  function state() {
    return { progress: Math.max(0, S.p), offset: offset(), scale: S.logo ? S.logo.getBoundingClientRect().height / (S.logo.offsetHeight || 1) : 1 };
  }

  LD.intro = { mount, offset, state };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();

// LD.hero: the faceted 3D figure behind the first screen (CONTRACT "Phase 2 — hero figure").
// three.js is loaded with a dynamic import() through the inline import map, so a blocked CDN, a missing
// hero.glb or no WebGL leaves the page exactly as Phase 1 drew it, with one console.info and nothing else.
(function () {
  const LD = (window.LD = window.LD || {});

  const LABELS = {
    chest: 'Chest', front_delts: 'Front delts', side_delts: 'Side delts', rear_delts: 'Rear delts',
    biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms', traps: 'Traps', upper_back: 'Upper back',
    lats: 'Lats', lower_back: 'Lower back', abdominals: 'Abs', glutes: 'Glutes', quadriceps: 'Quads',
    hamstrings: 'Hamstrings', adductors: 'Adductors', abductors: 'Abductors', calves: 'Calves', neck: 'Neck',
  };
  const ORDER = Object.keys(LABELS);
  const GLOW_MS = 400;           // glow transition, ~95% settled after this
  const TURN_S = 24;             // full front -> back -> front cycle
  const TAP_SCROLL = 0.12;       // tap is live while scrollY < 12% of the viewport
  const DRAG_RAD_PER_PX = 0.012; // swivel: ~520px of drag turns the figure once
  const SPIN_FRICTION = 4;       // momentum after release decays as exp(-4 t)
  const AUTO_RESUME_MS = 3500;   // auto-turn waits this long after the user lets go
  const FADE_SCROLL = 0.65;      // stage reaches its faded state after 65% of a viewport of scroll

  const S = {
    stage: null, ui: null, canvas: null, status: 'idle', // idle | loading | ready | failed
    frames: 0, regions: [], glow: null, ctx: null, model: null,
    T: null, renderer: null, scene: null, camera: null, figure: null, pivot: null, mixer: null,
    mats: {}, level: {}, target: {}, box: null, raf: 0, last: 0, clock: 0, reduced: false,
    hidden: false, selected: null, opener: null, dialog: null, list: null, cleanup: [],
    userYaw: 0, spin: 0, drag: null, touchedAt: -1e9,
    tokens: null, scrollP: -1, scrollQueued: false, frame: { x: 0, y: 0, w: 0, h: 0 },
  };

  function info(msg) { if (!S.infoed) { S.infoed = true; console.info('LyfeDash hero: ' + msg + ' (page continues without the figure)'); } }
  function on(target, type, fn, opts) { target.addEventListener(type, fn, opts); S.cleanup.push(() => target.removeEventListener(type, fn, opts)); }
  function token(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  function webglOk() {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (gl && gl.getExtension('WEBGL_lose_context')) gl.getExtension('WEBGL_lose_context').loseContext();
      return !!gl;
    } catch (e) { return false; }
  }
  function regionOf(obj) {
    for (let o = obj; o; o = o.parent) {
      const m = /^m__([a-z_]+?)__/.exec(o.name || '');
      if (m && LABELS[m[1]]) return m[1];
      if (/^[mb]__/.test(o.name || '')) return null;
    }
    return null;
  }

  // ---------------------------------------------------------------- mount / load
  function mount(el) {
    if (S.stage || !el) return;
    S.stage = el;
    S.ui = document.getElementById('hero-ui');
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    S.reduced = mq.matches;
    on(mq, 'change', () => { S.reduced = mq.matches; S.clock = 0; kick(); });
    if (!webglOk()) { info('WebGL is not available'); S.status = 'failed'; return; }
    // Reserve the first screen now so the headline does not jump when the figure arrives.
    document.documentElement.classList.add('hero-on');
    onScroll();
    on(window, 'scroll', onScroll, { passive: true });
    S.status = 'loading';
    load().catch((e) => fail(e && e.message ? e.message : String(e)));
  }

  function fail(why) {
    S.status = 'failed';
    info(why);
    document.documentElement.classList.remove('hero-on');
    teardown();
  }

  async function load() {
    const [T, { GLTFLoader }] = await Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js')]);
    if (S.status !== 'loading') return;
    // The artifact host serves no .glb, so the build ships it base64-wrapped in hero.json.
    const res = await fetch(new URL('hero.json', document.baseURI));
    if (!res.ok) throw new Error('hero.json ' + res.status);
    const wrap = await res.json();
    if (!wrap || wrap.format !== 'glb-base64' || typeof wrap.glb !== 'string') throw new Error('hero.json: unexpected format');
    const bin = atob(wrap.glb);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const buf = bytes.buffer;
    const gltf = await new GLTFLoader().parseAsync(buf, '');
    if (S.status !== 'loading') return;
    S.T = T;
    build(T, gltf);
    S.status = 'ready';
    S.stage.classList.add('ready');
    S.scrollP = -1;
    onScroll();
    renderUi();
    applyGlow(true);
    resize();
    kick();
  }

  function build(T, gltf) {
    S.tokens = { bone: token('--bone', '#d9dbd2'), lime: token('--lime', '#c6ff3d'), bg: token('--bg', '#0a0b0a') };
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const renderer = new T.WebGLRenderer({ canvas, antialias: (window.devicePixelRatio || 1) < 2, alpha: true, powerPreference: 'low-power' });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    S.renderer = renderer;
    S.canvas = canvas;
    S.stage.appendChild(canvas);
    on(canvas, 'webglcontextlost', (e) => { e.preventDefault(); stop(); });
    on(canvas, 'webglcontextrestored', () => kick());

    const scene = new T.Scene();
    scene.fog = new T.Fog(new T.Color(S.tokens.bg), 6, 13);
    S.scene = scene;
    S.camera = new T.PerspectiveCamera(28, 1, 0.1, 40);

    // Light: dim neutral key from front-left, lime rim from behind-right, faint cool fill from behind-left.
    scene.add(new T.HemisphereLight(0x3a3f36, 0x050605, 0.9));
    const key = new T.DirectionalLight(0xf2f1ea, 1.6);
    key.position.set(-2.2, 4, 3.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 2.2, bottom: -0.4, near: 0.5, far: 12 });
    key.shadow.bias = -0.0005;
    key.shadow.radius = 3;
    scene.add(key);
    const rim = new T.DirectionalLight(new T.Color(S.tokens.lime), 3.2);
    rim.position.set(2.6, 0.9, -3); // low, so it edges the silhouette without washing upward faces (feet, shoulders) lime
    scene.add(rim);
    const rim2 = new T.DirectionalLight(0x9fb3a4, 1.1);
    rim2.position.set(-3, 1.8, -2.4);
    scene.add(rim2);

    // Ground: soft shadow catcher plus a faint lime pool of light under the feet.
    const shadow = new T.Mesh(new T.CircleGeometry(2.2, 48), new T.ShadowMaterial({ opacity: 0.55 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.receiveShadow = true;
    scene.add(shadow);
    const g = document.createElement('canvas');
    g.width = g.height = 128;
    const c2 = g.getContext('2d');
    const grad = c2.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.55)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.14)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    c2.fillStyle = grad;
    c2.fillRect(0, 0, 128, 128);
    const glowTex = new T.CanvasTexture(g);
    glowTex.colorSpace = T.SRGBColorSpace;
    const pool = new T.Mesh(new T.PlaneGeometry(2.6, 2.6), new T.MeshBasicMaterial({
      map: glowTex, color: new T.Color(S.tokens.lime), transparent: true, opacity: 0.22,
      depthWrite: false, blending: T.AdditiveBlending, fog: false }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.002;
    scene.add(pool);

    // Figure: drop the file's materials, one shared bone material, one clone per muscle region.
    const bone = new T.MeshStandardMaterial({ color: new T.Color(S.tokens.bone), roughness: 0.88, metalness: 0, flatShading: true });
    S.mats = { _bone: bone };
    S.boneColor = new T.Color(S.tokens.bone);
    S.limeColor = new T.Color(S.tokens.lime);
    const old = new Set();
    const found = new Set();
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m && old.add(m));
      o.castShadow = true;
      o.receiveShadow = true;
      const r = regionOf(o);
      if (r) {
        if (!S.mats[r]) {
          const m = bone.clone();
          m.emissive = new T.Color(S.tokens.lime);
          m.emissiveIntensity = 0;
          S.mats[r] = m;
        }
        o.material = S.mats[r];
        found.add(r);
      } else {
        o.material = bone;
      }
    });
    old.forEach((m) => { for (const k in m) if (m[k] && m[k].isTexture) m[k].dispose(); m.dispose(); });
    if (!found.size) throw new Error('hero.glb has no m__ muscle meshes');
    S.regions = ORDER.filter((r) => found.has(r));
    S.regions.forEach((r) => { S.level[r] = 0; S.target[r] = 0; });

    const pivot = new T.Group();
    pivot.add(gltf.scene);
    scene.add(pivot);
    S.pivot = pivot;
    S.figure = gltf.scene;
    S.box = new T.Box3().setFromObject(gltf.scene);

    const clip = T.AnimationClip.findByName(gltf.animations, 'Idle') || gltf.animations[0];
    if (clip) {
      S.mixer = new T.AnimationMixer(gltf.scene);
      S.mixer.clipAction(clip).play();
    }

    S.ray = new T.Raycaster();
    S.ndc = new T.Vector2();
    on(canvas, 'pointerdown', onDown);
    on(canvas, 'click', onTap);
    on(canvas, 'pointermove', onMove);
    on(canvas, 'pointerup', onUp);
    on(canvas, 'pointercancel', onUp);
    on(document, 'visibilitychange', () => { S.hidden = document.hidden; if (S.hidden) stop(); else kick(); });
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => { S.offscreen = !es[es.length - 1].isIntersecting; if (S.offscreen) stop(); else kick(); });
      io.observe(S.stage);
      S.cleanup.push(() => io.disconnect());
    }
    const ro = new ResizeObserver(() => { resize(); kick(); });
    ro.observe(S.stage);
    S.cleanup.push(() => ro.disconnect());
  }

  // ---------------------------------------------------------------- framing
  // Camera looks straight down -Z at the figure; placing the camera off-centre puts the figure where the
  // layout wants it: centred and a little high on portrait screens (headline sits over its legs),
  // on the right half of wide screens (headline sits bottom-left).
  function resize() {
    if (!S.renderer) return;
    const w = Math.max(1, S.stage.clientWidth), h = Math.max(1, S.stage.clientHeight);
    S.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    S.renderer.setSize(w, h, false);
    const cam = S.camera;
    cam.aspect = w / h;
    const wide = w / h >= 1 && w >= 900;
    const size = S.box.getSize(new S.T.Vector3());
    const centre = S.box.getCenter(new S.T.Vector3());
    const span = Math.hypot(size.x, size.z) * 1.08; // room for the turn
    const fill = wide ? 0.8 : 0.72;                   // share of viewport height the figure takes
    const cx = wide ? 0.68 : 0.5, cy = wide ? 0.47 : 0.43;
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    let d = size.y / (fill * 2 * tan);
    const maxW = wide ? 0.42 : 0.92;                  // horizontal share it may take
    d = Math.max(d, span / (maxW * 2 * tan * cam.aspect));
    const visH = 2 * d * tan, visW = visH * cam.aspect;
    cam.position.set(centre.x - (cx - 0.5) * visW, centre.y - (0.5 - cy) * visH, centre.z + d);
    cam.lookAt(cam.position.x, cam.position.y, centre.z);
    cam.updateProjectionMatrix();
    const fh = (size.y / visH) * h;
    S.frame = { x: cx * w, y: cy * h, w: (size.x / visW) * w, h: fh };
    S.needsRender = true;
  }

  // ---------------------------------------------------------------- loop
  function animating() {
    if (S.status !== 'ready' || S.hidden || S.offscreen) return false;
    if (!S.reduced) return true;
    return S.needsRender || !!S.drag || glowMoving();
  }
  function glowMoving() { return S.regions.some((r) => Math.abs(S.level[r] - S.target[r]) > 0.002); }
  function kick() { if (!S.raf && animating()) { S.last = performance.now(); S.raf = requestAnimationFrame(tick); } }
  function stop() { if (S.raf) cancelAnimationFrame(S.raf); S.raf = 0; }

  function ease(x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
  // Yaw over one cycle: hold front, turn to back, hold back, turn to front.
  function yawAt(t) {
    const p = (t % TURN_S) / TURN_S;
    if (p < 0.35) return 0;
    if (p < 0.5) return Math.PI * ease((p - 0.35) / 0.15);
    if (p < 0.85) return Math.PI;
    return Math.PI * (1 - ease((p - 0.85) / 0.15));
  }

  function tick(now) {
    S.raf = 0;
    const dt = Math.min(0.1, (now - S.last) / 1000);
    S.last = now;
    // Glow: exponential approach, ~95% of the way in GLOW_MS.
    const k = 1 - Math.exp(-dt / (GLOW_MS / 3000));
    for (const r of S.regions) {
      S.level[r] += (S.target[r] - S.level[r]) * k;
      if (Math.abs(S.target[r] - S.level[r]) < 0.002) S.level[r] = S.target[r];
    }
    paintGlow();
    // Swivel: the user's own yaw sits on top of the auto-turn and is kept; momentum only with motion allowed.
    if (!S.drag && S.spin) {
      if (S.reduced) S.spin = 0;
      else {
        S.userYaw += S.spin * dt;
        S.spin *= Math.exp(-SPIN_FRICTION * dt);
        if (Math.abs(S.spin) < 0.02) S.spin = 0;
      }
    }
    if (S.reduced) {
      if (S.mixer) S.mixer.setTime(0);
      S.pivot.rotation.y = S.userYaw;
    } else {
      // Auto-turn holds while the panel is open and for a moment after the user swivels.
      const userIdle = !S.drag && !S.spin && now - S.touchedAt > AUTO_RESUME_MS;
      if (!S.dialogOpen && userIdle) S.clock += dt;
      if (S.mixer) S.mixer.update(dt);
      S.pivot.rotation.y = yawAt(S.clock) + S.userYaw;
    }
    S.renderer.render(S.scene, S.camera);
    S.frames++;
    S.needsRender = false;
    if (animating()) S.raf = requestAnimationFrame(tick);
  }

  function paintGlow() {
    for (const r of S.regions) {
      const m = S.mats[r];
      const lv = Math.max(S.level[r], S.selected === r ? 0.3 : 0);
      m.emissiveIntensity = lv * 0.95;
      m.color.copy(S.boneColor).lerp(S.limeColor, lv * 0.55);
    }
  }

  // ---------------------------------------------------------------- scroll
  function onScroll() {
    if (S.scrollQueued) return;
    S.scrollQueued = true;
    requestAnimationFrame(() => {
      S.scrollQueued = false;
      if (!S.stage) return;
      const vh = window.innerHeight || 1;
      const p = Math.min(1, Math.max(0, window.scrollY / (vh * FADE_SCROLL)));
      if (Math.abs(p - S.scrollP) > 0.002) {
        S.scrollP = p;
        S.stage.style.setProperty('--hero-p', p.toFixed(3));
        S.stage.classList.toggle('scrolled', p > 0.01);
      }
      S.stage.classList.toggle('tappable', window.scrollY < vh * TAP_SCROLL && S.status === 'ready');
    });
  }

  // ---------------------------------------------------------------- picking
  function pickAt(x, y, r) {
    S.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    S.ray.setFromCamera(S.ndc, S.camera);
    const hit = S.ray.intersectObject(S.figure, true)[0];
    return hit ? { region: regionOf(hit.object) } : null;
  }
  // A fingertip is wide: if the exact point lands on a joint or filler piece (or just misses),
  // try a small ring around it and take the first muscle found.
  function pick(x, y, fuzzy) {
    if (S.status !== 'ready') return null;
    const r = S.canvas.getBoundingClientRect();
    const first = pickAt(x, y, r);
    if ((first && first.region) || !fuzzy) return first ? first.region : null;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const h = pickAt(x + Math.cos(a) * 14, y + Math.sin(a) * 14, r);
      if (h && h.region) return h.region;
    }
    return null;
  }

  // Test/diagnostic hook: CSS-pixel position of a region's centre on screen right now.
  function regionPoint(region) {
    if (S.status !== 'ready') return null;
    let mesh = null;
    S.figure.traverse((o) => { if (!mesh && o.isMesh && regionOf(o) === region) mesh = o; });
    if (!mesh) return null;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    const v = mesh.geometry.boundingSphere.center.clone().applyMatrix4(mesh.matrixWorld).project(S.camera);
    const r = S.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }
  function onDown(e) {
    S.down = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    if (S.status !== 'ready' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    S.drag = { id: e.pointerId, x: e.clientX, t: e.timeStamp, moved: false };
    S.spin = 0;
  }
  // Horizontal drag swivels the figure. Touch uses touch-action: pan-y, so vertical swipes still scroll the page.
  function dragMove(e) {
    const d = S.drag;
    if (!d || e.pointerId !== d.id) return false;
    const dx = e.clientX - d.x;
    if (!d.moved) {
      if (Math.abs(e.clientX - S.down.x) < 6) return true;
      d.moved = true;
      try { S.canvas.setPointerCapture(d.id); } catch (_) {}
      S.canvas.classList.add('dragging');
    }
    const dt = Math.max(1, e.timeStamp - d.t) / 1000;
    const dy = dx * DRAG_RAD_PER_PX;
    S.userYaw += dy;
    S.spin = 0.7 * S.spin + 0.3 * (dy / dt); // smoothed angular velocity for the release fling
    d.x = e.clientX; d.t = e.timeStamp;
    S.touchedAt = performance.now();
    S.needsRender = true;
    kick();
    return true;
  }
  function onUp(e) {
    const d = S.drag;
    if (!d || e.pointerId !== d.id) return;
    S.drag = null;
    S.swivelled = d.moved; // the click that follows a swivel must not open a muscle
    S.canvas.classList.remove('dragging');
    if (!d.moved || e.type === 'pointercancel' || e.timeStamp - d.t > 80) S.spin = 0; // paused before letting go: no fling
    S.spin = Math.max(-12, Math.min(12, S.spin));
    S.userYaw %= 2 * Math.PI;
    S.touchedAt = performance.now();
    S.needsRender = true;
    kick();
  }
  // click (not pointerup) so the event is finished before the modal opens; a click that started a drag is ignored.
  function onTap(e) {
    const d = S.down;
    S.down = null;
    const swivelled = S.swivelled;
    S.swivelled = false;
    if (!d || swivelled || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || e.timeStamp - d.t > 600) return;
    if (window.scrollY >= window.innerHeight * TAP_SCROLL) return;
    const r = pick(e.clientX, e.clientY, e.pointerType !== 'mouse');
    if (r) open(r, null);
  }
  function onMove(e) {
    if (dragMove(e)) return;
    if (e.pointerType !== 'mouse' || S.moveQueued) return;
    S.moveQueued = true;
    requestAnimationFrame(() => {
      S.moveQueued = false;
      if (S.canvas) S.canvas.style.cursor = pick(e.clientX, e.clientY) ? 'pointer' : '';
    });
  }

  // ---------------------------------------------------------------- accessible UI
  function mk(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function detailOf(r) { return (S.glow && S.glow.detail && S.glow.detail[r]) || null; }
  function setsText(d) {
    const n = d && d.setsWeek ? d.setsWeek : 0;
    const f = Math.round(n * 10) / 10;
    return (f === 1 ? '1 set' : f + ' sets') + ' this week';
  }
  function relText(d) {
    if (!d || !d.lastTrained) return 'Not trained recently';
    const fmt = (S.ctx && S.ctx.fmt) || LD.fmt;
    return 'Last trained ' + (fmt && fmt.rel ? fmt.rel(d.lastTrained) : new Date(d.lastTrained).toDateString());
  }

  function renderUi() {
    if (!S.ui) return;
    if (!S.dialog) {
      const nav = mk('nav', 'hero-regions');
      nav.setAttribute('aria-label', 'Muscles on the figure');
      S.list = mk('ul');
      nav.appendChild(S.list);
      const hint = mk('p', 'hero-hint', 'Tap a muscle to see its week');
      hint.setAttribute('aria-hidden', 'true');
      const dlg = mk('dialog', 'hero-panel');
      dlg.setAttribute('aria-labelledby', 'hero-panel-h');
      const close = mk('button', 'hero-close');
      close.type = 'button';
      close.setAttribute('aria-label', 'Close');
      close.textContent = '×';
      close.addEventListener('click', () => closePanel());
      const body = mk('div', 'hero-panel-body');
      dlg.append(close, body);
      dlg.addEventListener('close', onClosed);
      dlg.addEventListener('click', (e) => { // backdrop: a click on the dialog box itself but outside its rect
        if (e.target !== dlg) return;
        const r = dlg.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closePanel();
      });
      S.ui.replaceChildren(hint, nav, dlg);
      S.dialog = dlg;
      S.panelBody = body;
    }
    S.list.replaceChildren(...S.regions.map((r) => {
      const li = mk('li');
      const b = mk('button', null, LABELS[r]);
      b.type = 'button';
      b.setAttribute('aria-label', LABELS[r] + ', ' + setsText(detailOf(r)));
      b.addEventListener('click', () => open(r, b));
      li.appendChild(b);
      return li;
    }));
    if (S.dialogOpen && S.selected) fillPanel(S.selected);
  }

  function fillPanel(r) {
    const d = detailOf(r);
    const body = S.panelBody;
    const h = mk('h2', null, LABELS[r]);
    h.id = 'hero-panel-h';
    const lv = (S.glow && S.glow.level && S.glow.level[r]) || 0;
    const stats = mk('p', 'hero-stats');
    stats.append(mk('span', 'num', d && d.setsWeek ? String(Math.round(d.setsWeek * 10) / 10) : '0'),
      mk('span', 'hero-unit', d && d.setsWeek === 1 ? 'set this week' : 'sets this week'));
    const when = mk('p', 'hero-when', relText(d));
    const bar = mk('div', 'bar hero-bar');
    bar.setAttribute('role', 'img');
    bar.setAttribute('aria-label', 'Recovery glow ' + Math.round(lv * 100) + '% (fades over 72 hours)');
    const fill = mk('i');
    fill.style.width = Math.round(lv * 100) + '%';
    bar.appendChild(fill);
    const parts = [h, stats, when, bar];
    const top = (d && d.top) || [];
    if (top.length) {
      parts.push(mk('h3', 'hero-sub', 'Top lifts'));
      const ul = mk('ul', 'hero-lifts');
      top.slice(0, 3).forEach((t) => {
        const li = mk('li');
        li.append(mk('span', 'hero-lift', t.title), mk('span', 'hero-best num', t.best));
        ul.appendChild(li);
      });
      parts.push(ul);
    } else {
      parts.push(mk('p', 'hero-empty', 'No lifts logged for this muscle yet.'));
    }
    body.replaceChildren(...parts);
  }

  function open(r, opener) {
    if (!S.dialog) return;
    S.opener = opener || document.activeElement;
    S.selected = r;
    fillPanel(r);
    if (!S.dialog.open) {
      try { S.dialog.showModal(); } catch (e) { S.dialog.setAttribute('open', ''); }
    }
    S.dialogOpen = true;
    S.dialog.querySelector('.hero-close').focus();
    S.needsRender = true;
    kick();
  }
  function closePanel() { if (S.dialog && S.dialog.open) S.dialog.close(); else onClosed(); }
  function onClosed() {
    S.dialogOpen = false;
    S.selected = null;
    S.needsRender = true;
    kick();
    const o = S.opener;
    S.opener = null;
    if (o && o.isConnected && typeof o.focus === 'function') o.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- data
  function applyGlow(force) {
    const lv = (S.glow && S.glow.level) || {};
    let changed = !!force;
    for (const r of S.regions) {
      const t = Math.max(0, Math.min(1, +lv[r] || 0));
      if (t !== S.target[r]) { S.target[r] = t; changed = true; }
    }
    if (changed) { S.needsRender = true; kick(); }
  }

  function update(glow, model, ctx) {
    S.glow = glow || null;
    S.model = model || null;
    S.ctx = ctx || null;
    if (S.status !== 'ready') return;
    applyGlow(false);
    renderUi();
  }

  // ---------------------------------------------------------------- teardown
  function teardown() {
    stop();
    S.cleanup.splice(0).forEach((f) => { try { f(); } catch (e) { /* already gone */ } });
    if (S.scene) {
      S.scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
      });
    }
    Object.values(S.mats).forEach((m) => m && m.dispose && m.dispose());
    if (S.renderer) { S.renderer.dispose(); S.renderer.forceContextLoss && S.renderer.forceContextLoss(); }
    if (S.canvas) S.canvas.remove();
    if (S.dialog && S.dialog.open) S.dialog.close();
    if (S.ui) S.ui.replaceChildren();
    if (S.stage) { S.stage.classList.remove('ready', 'tappable', 'scrolled'); S.stage.style.removeProperty('--hero-p'); }
    Object.assign(S, { renderer: null, scene: null, camera: null, figure: null, pivot: null, mixer: null, canvas: null,
      mats: {}, regions: [], dialog: null, list: null, panelBody: null });
  }
  function dispose() {
    if (S.status === 'ready' || S.status === 'loading') S.status = 'idle';
    teardown();
    document.documentElement.classList.remove('hero-on');
    S.stage = null;
  }

  function state() {
    return { status: S.status, loaded: S.status === 'ready', regions: S.regions.length, regionNames: S.regions.slice(), frames: S.frames, panel: S.dialogOpen ? S.selected || true : null,
      reduced: S.reduced, animating: !!S.raf, yaw: S.pivot ? S.pivot.rotation.y : 0, userYaw: S.userYaw, figure: Object.assign({}, S.frame) };
  }

  LD.hero = { mount, update, dispose, state, regionPoint, LABELS };
  if (typeof module !== 'undefined') module.exports = LD.hero;
})();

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
  // Phase 3 stage mode (CONTRACT "Hero additions")
  const STAGE_MS = 600;          // step forward / back
  const OUT_MS = 200, IN_MS = 300; // perform swap: fade out, swap, fade in
  const LOAD_WAIT_MS = 6000;     // stage(true) while the figure is still loading waits at most this long
  const DEG = Math.PI / 180;
  const FOV = 28, STAGE_FOV = 20; // the stage uses a longer lens so a bar end near the camera does not balloon
  const PITCH = 7 * DEG;         // staged camera looks a little down so the floor and benches read
  const CAM_YAW = { front: 0, side: 90, three_quarter: 35, back: 180 }; // camera orbits toward the figure's left (+X)
  const MARGIN = 1.1;            // framing: content inflated 10% about its centre
  const CABLE_R = 0.0065;        // cable line radius, metres
  const TWO_HAND = { barbell: 1, bar_short: 1, bar_long: 1, rope: 1, handle_v: 1 };

  const S = {
    stage: null, ui: null, canvas: null, status: 'idle', // idle | loading | ready | failed
    frames: 0, regions: [], glow: null, ctx: null, model: null,
    T: null, renderer: null, scene: null, camera: null, figure: null, pivot: null, mixer: null,
    mats: {}, level: {}, target: {}, box: null, raf: 0, last: 0, clock: 0, reduced: false,
    hidden: false, selected: null, opener: null, dialog: null, list: null, cleanup: [],
    userYaw: 0, spin: 0, drag: null, touchedAt: -1e9,
    tokens: null, scrollP: -1, scrollQueued: false, frame: { x: 0, y: 0, w: 0, h: 0 },
    // stage mode
    staged: false, unstaging: false, glowStage: false, stageMix: 0, stageFromYaw: 0, stageYaw: 0, fade: 1, fadeCss: '',
    camNormal: null, scam: null, tweens: [], queue: Promise.resolve(), perfSeq: 0, perf: null, repClock: 0, pulse: 0,
    clips: {}, idleAction: null, grips: null, hands: null, probe: null, ptsCache: {},
    props: null, propsP: null, propsStatus: 'none', cableGeo: null, cableMat: null,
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

  // The artifact host serves no .glb, so the build ships each one base64-wrapped in <name>.json next to the page.
  async function fetchGlb(file) {
    const res = await fetch(new URL(file, document.baseURI));
    if (!res.ok) throw new Error(file + ' ' + res.status);
    const wrap = await res.json();
    if (!wrap || wrap.format !== 'glb-base64' || typeof wrap.glb !== 'string') throw new Error(file + ': unexpected format');
    const bin = atob(wrap.glb);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  async function load() {
    const [T, { GLTFLoader }] = await Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js')]);
    if (S.status !== 'loading') return;
    const buf = await fetchGlb('hero.json');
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
    S.camera = new T.PerspectiveCamera(FOV, 1, 0.1, 60);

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
    S.key = key;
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

    S.clips = {};
    gltf.animations.forEach((c) => { S.clips[c.name] = c; });
    const clip = T.AnimationClip.findByName(gltf.animations, 'Idle') || gltf.animations[0];
    if (clip) {
      S.mixer = new T.AnimationMixer(gltf.scene);
      S.idleAction = S.mixer.clipAction(clip);
      S.idleAction.play();
      S.clips.Idle = clip;
    }
    // Stage mode: grip empties carry held props; a hidden clone of the figure (never rendered, own mixer) is posed
    // at an action's keys to measure what a camera preset has to frame, without touching the visible figure.
    const by = (n) => gltf.scene.getObjectByName(n) || null;
    S.grips = { L: by('x__grip__L'), R: by('x__grip__R') };
    S.hands = { L: by('handL'), R: by('handR') };
    const probe = gltf.scene.clone(true);
    S.probe = { root: probe, mixer: new T.AnimationMixer(probe), meshes: [],
      grips: { L: probe.getObjectByName('x__grip__L'), R: probe.getObjectByName('x__grip__R') },
      hands: { L: probe.getObjectByName('handL'), R: probe.getObjectByName('handR') } };
    probe.traverse((o) => { if (o.isMesh) S.probe.meshes.push(o); });
    S.ptsCache = {};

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
    const tan = Math.tan((FOV * Math.PI) / 360);
    let d = size.y / (fill * 2 * tan);
    const maxW = wide ? 0.42 : 0.92;                  // horizontal share it may take
    d = Math.max(d, span / (maxW * 2 * tan * cam.aspect));
    const visH = 2 * d * tan, visW = visH * cam.aspect;
    // The camera never rotates in the normal hero (it looks straight down -Z), so its position is the whole pose.
    S.camNormal = new S.T.Vector3(centre.x - (cx - 0.5) * visW, centre.y - (0.5 - cy) * visH, centre.z + d);
    cam.updateProjectionMatrix();
    const fh = (size.y / visH) * h;
    S.frame = { x: cx * w, y: cy * h, w: (size.x / visW) * w, h: fh };
    if (S.staged) { const t = stageCamFor(S.perf); S.scam = { from: t, to: t, u: 1 }; }
    placeCamera();
    S.needsRender = true;
  }

  // Normal hero pose blended into the staged pose by the step-forward progress.
  function placeCamera() {
    const cam = S.camera, fog = S.scene.fog;
    const m = ease(S.stageMix);
    const sc = m > 0 ? curStageCam() : null;
    const fov = FOV + (STAGE_FOV - FOV) * (sc ? m : 0);
    if (Math.abs(cam.fov - fov) > 1e-4) { cam.fov = fov; cam.updateProjectionMatrix(); }
    if (!sc) {
      cam.position.copy(S.camNormal);
      cam.rotation.set(0, 0, 0);
      fog.near = 6; fog.far = 13;
    } else {
      cam.position.copy(S.camNormal).lerp(sc.pos, m);
      cam.rotation.set(-sc.pitch * m, 0, 0);
      // Fog starts just behind the farthest thing framed, so the far stack or bench never greys out.
      fog.near = 6 + (sc.fogNear - 6) * m; fog.far = 13 + (sc.fogNear + 8 - 13) * m;
    }
    cam.updateMatrixWorld();
  }

  // ---------------------------------------------------------------- stage framing
  // Screen area the overlay leaves for the figure: under its header, above the phone panel (bottom ~36%),
  // or right of the bottom-left panel on wide screens (overlay.css: 480px panel at max((100% - 1240px)/2, 2vw)).
  function stageRect(w, h) {
    const wide = w / h >= 1 && w >= 900;
    const y0 = Math.min(0.2, 92 / h);
    if (wide) {
      const x0 = Math.min(0.6, (Math.max((w - 1240) / 2, 0.02 * w) + 480 + 28) / w);
      return { x0, x1: 0.97, y0, y1: 0.95 };
    }
    return { x0: 0.04, x1: 0.96, y0, y1: 0.64 };
  }

  function resolveSpec(spec) {
    const pats = (LD.stage && LD.stage.patterns) || {};
    const pat = spec && spec.pattern ? pats[spec.pattern] : null;
    if (!pat || !S.clips[spec.pattern] || !S.mixer) return null;
    const vars = pat.variants || {};
    const keys = Object.keys(vars);
    const vk = spec.variant && vars[spec.variant] ? spec.variant : keys[0] || null;
    const v = (vk && vars[vk]) || {};
    return { pattern: spec.pattern, variant: vk, camera: CAM_YAW[pat.camera] != null ? pat.camera : 'front',
      fixed: Array.isArray(v.fixed) ? v.fixed : (pat.fixed || []), hold: v.hold || null, cable: v.cable || null,
      regions: Object.assign({}, spec.regions || {}) };
  }
  function holdKind(hold) {
    const p = LD.stage && LD.stage.props && LD.stage.props[hold];
    if (p && p.kind) return p.kind;
    return TWO_HAND[hold] ? 'hold2' : 'hold1';
  }
  function holdLen(hold) {
    const p = LD.stage && LD.stage.props && LD.stage.props[hold];
    return (p && +p.length) || 0.4;
  }

  function probePose(name, t) {
    const P = S.probe;
    P.mixer.stopAllAction();
    const clip = S.clips[name];
    if (clip) { P.mixer.clipAction(clip).reset().play(); P.mixer.setTime(t); }
    P.root.updateMatrixWorld(true);
  }
  // Points (figure space, flat xyz) the camera must keep in view: the figure at both keys, the held props
  // around the grips, and the fixed props' oriented boxes.
  function stagePoints(r) {
    const key = r ? r.pattern + '|' + r.variant + '|' + (S.props ? 1 : 0) : 'Idle';
    if (S.ptsCache[key]) return S.ptsCache[key];
    const T = S.T, P = S.probe, out = [], v = new T.Vector3(), q = new T.Quaternion();
    const push = (p) => out.push(p.x, p.y, p.z);
    const keys = r ? [0, 1] : [0, 3];
    for (const t of keys) {
      probePose(r ? r.pattern : 'Idle', t);
      for (const m of P.meshes) {
        const pos = m.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) push(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
      }
      const src = r && r.hold && S.props ? S.props.byName[r.hold] : null;
      if (src && P.grips.L && P.grips.R) {
        P.root.updateMatrixWorld(true);
        if (holdKind(r.hold) === 'hold2') {
          const M = holdMatrix(P.grips.L.getWorldPosition(new T.Vector3()), P.grips.R.getWorldPosition(new T.Vector3()),
            handUp(P.hands, null, new T.Vector3()), new T.Matrix4());
          propCorners(src, M, push);
        } else {
          for (const g of [P.grips.L, P.grips.R]) propCorners(src, g.matrixWorld, push);
        }
      }
    }
    if (r && S.props) {
      for (const f of r.fixed) {
        const src = S.props.byName[f.prop];
        if (src) propCorners(src, placeMatrix(f, new T.Matrix4()), push);
      }
    }
    return (S.ptsCache[key] = new Float32Array(out));
  }
  function placeMatrix(f, M) {
    const at = f.at || [0, 0, 0];
    return M.makeRotationY((f.yaw || 0) * DEG).setPosition(at[0], at[1], at[2]);
  }
  // Oriented box corners of every mesh under a prop root, with the root placed at M.
  function propCorners(src, M, push) {
    const T = S.T, v = new T.Vector3(), R = new T.Matrix4();
    src.updateMatrixWorld(true);
    const inv = new T.Matrix4().copy(src.matrixWorld).invert();
    src.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox;
      R.multiplyMatrices(M, new T.Matrix4().multiplyMatrices(inv, o.matrixWorld));
      for (let i = 0; i < 8; i++) push(v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(R));
    });
  }
  // Average of the hand bones' +Y (world, or into the space inv maps to), the "up" a two-hand prop keeps.
  function handUp(hands, inv, out) {
    const T = S.T, q = new T.Quaternion(), h = new T.Vector3();
    out.set(0, 0, 0);
    for (const side of ['L', 'R']) {
      const hb = hands && hands[side];
      if (!hb) continue;
      h.set(0, 1, 0).applyQuaternion(hb.getWorldQuaternion(q));
      if (inv) h.transformDirection(inv);
      out.add(h);
    }
    return out;
  }
  // Two-hand prop: origin at the grips' midpoint, X along L->R, +Y as close to the hands' up as X allows.
  function holdMatrix(gL, gR, up, M) {
    const T = S.T, x = new T.Vector3().subVectors(gR, gL), y = up.clone();
    if (x.lengthSq() < 1e-8) x.set(-1, 0, 0); else x.normalize();
    y.addScaledVector(x, -y.dot(x));
    if (y.lengthSq() < 1e-6) y.set(0, 1, 0).addScaledVector(x, -x.y);
    y.normalize();
    const z = new T.Vector3().crossVectors(x, y).normalize();
    return M.makeBasis(x, y, z).setPosition(gL.x + (gR.x - gL.x) / 2, gL.y + (gR.y - gL.y) / 2, gL.z + (gR.z - gL.z) / 2);
  }

  // Camera looking down -Z (pitched PITCH down) placed so every point, inflated by MARGIN about its centre,
  // lands inside stageRect, as close as possible. The figure is turned by the preset yaw, not the camera.
  function fitStage(pts, camera, w, h) {
    const T = S.T;
    const yaw = -(CAM_YAW[camera] || 0) * DEG;
    const cY = Math.cos(yaw), sY = Math.sin(yaw), cP = Math.cos(PITCH), sP = Math.sin(PITCH);
    const n = pts.length / 3, U = new Float32Array(n), V = new Float32Array(n), W = new Float32Array(n);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, wMax = -Infinity, wMin = Infinity;
    for (let i = 0; i < n; i++) {
      const x = pts[3 * i], y = pts[3 * i + 1], z = pts[3 * i + 2];
      const xr = x * cY + z * sY, zr = -x * sY + z * cY;    // figure yaw (rotation about +Y)
      U[i] = xr; V[i] = y * cP - zr * sP; W[i] = y * sP + zr * cP; // into the pitched camera's axes
      u0 = Math.min(u0, U[i]); u1 = Math.max(u1, U[i]); v0 = Math.min(v0, V[i]); v1 = Math.max(v1, V[i]);
      wMax = Math.max(wMax, W[i]); wMin = Math.min(wMin, W[i]);
    }
    if (!n) return null;
    const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
    for (let i = 0; i < n; i++) { U[i] = uc + (U[i] - uc) * MARGIN; V[i] = vc + (V[i] - vc) * MARGIN; }
    const rc = stageRect(w, h);
    const ax0 = 2 * rc.x0 - 1, ax1 = 2 * rc.x1 - 1, ay0 = 1 - 2 * rc.y1, ay1 = 1 - 2 * rc.y0;
    const t = Math.tan((STAGE_FOV * Math.PI) / 360), ta = t * (w / h);
    const solve = (cw) => {
      let lu = -Infinity, hu = Infinity, lv = -Infinity, hv = Infinity;
      for (let i = 0; i < n; i++) {
        const D = cw - W[i];
        lu = Math.max(lu, U[i] - ax1 * D * ta); hu = Math.min(hu, U[i] - ax0 * D * ta);
        lv = Math.max(lv, V[i] - ay1 * D * t); hv = Math.min(hv, V[i] - ay0 * D * t);
      }
      return lu <= hu && lv <= hv ? { cu: (lu + hu) / 2, cv: (lv + hv) / 2 } : null;
    };
    let lo = wMax + 0.4, hi = wMax + 80, best = solve(hi);
    if (!best) return null;
    for (let k = 0; k < 36; k++) { const mid = (lo + hi) / 2, s = solve(mid); if (s) { hi = mid; best = s; } else lo = mid; }
    const cw = hi;
    const pos = new T.Vector3(best.cu, best.cv * cP + cw * sP, -best.cv * sP + cw * cP);
    return { pos, pitch: PITCH, fogNear: cw - wMin + 1.5 };
  }
  function stageCamFor(r) {
    const w = Math.max(1, S.stage.clientWidth), h = Math.max(1, S.stage.clientHeight);
    const fit = fitStage(stagePoints(r), r ? r.camera : 'front', w, h);
    return fit || { pos: S.camNormal.clone(), pitch: 0, fogNear: 6 };
  }
  function curStageCam() {
    const s = S.scam;
    if (!s) return null;
    if (s.u >= 1) return s.to;
    const e = ease(s.u);
    return { pos: s.from.pos.clone().lerp(s.to.pos, e), pitch: s.from.pitch + (s.to.pitch - s.from.pitch) * e,
      fogNear: s.from.fogNear + (s.to.fogNear - s.from.fogNear) * e };
  }
  function moveStageCam(to, ms) {
    const from = curStageCam() || to;
    const sc = S.scam = { from, to, u: ms > 0 ? 0 : 1 };
    return ms > 0 ? tween(ms, (u) => { sc.u = u; }) : Promise.resolve();
  }

  // ---------------------------------------------------------------- loop
  function animating() {
    if (S.status !== 'ready' || S.hidden || (S.offscreen && !S.staged)) return false;
    if (!S.reduced) return true;
    return S.needsRender || !!S.drag || S.tweens.length > 0 || glowMoving();
  }
  function glowTarget(r) {
    if (!S.glowStage) return S.target[r];
    const w = S.perf ? Math.max(0, Math.min(1, +S.perf.regions[r] || 0)) : 0;
    if (!w) return 0;
    return S.reduced ? 0.8 * w : w * (0.35 + 0.65 * S.pulse);
  }
  function glowMoving() { return S.regions.some((r) => Math.abs(S.level[r] - glowTarget(r)) > 0.002); }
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
  function angDiff(a, b) { let d = (a - b) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; }
  function repAt(t) {
    if (LD.anim && LD.anim.rep) return LD.anim.rep(t);
    const u = ((t % 2) + 2) % 2;
    return u < 1.2 ? { actionTime: ease(u / 1.2), pulse: 1 - ease(u / 1.2) } : { actionTime: 1 + ease((u - 1.2) / 0.8), pulse: ease((u - 1.2) / 0.8) };
  }

  // Tweens drive the stage transitions from the render loop; a timer finishes any the loop cannot reach
  // (tab hidden), so a stage()/perform() promise always settles.
  function tween(ms, fn) {
    if (!(ms > 0) || S.reduced) { fn(1); S.needsRender = true; kick(); return Promise.resolve(); }
    return new Promise((res) => {
      const tw = { t0: performance.now(), ms, fn, res, done: false };
      tw.timer = setTimeout(() => endTween(tw), ms + 300);
      S.tweens.push(tw);
      kick();
    });
  }
  function endTween(tw) {
    if (tw.done) return;
    tw.done = true;
    clearTimeout(tw.timer);
    const i = S.tweens.indexOf(tw);
    if (i >= 0) S.tweens.splice(i, 1);
    try { tw.fn(1); } finally { S.needsRender = true; kick(); tw.res(); }
  }
  function runTweens(now) {
    for (const tw of S.tweens.slice()) {
      const u = (now - tw.t0) / tw.ms;
      if (u >= 1) endTween(tw); else tw.fn(Math.max(0, u));
    }
  }

  function tick(now) {
    S.raf = 0;
    const dt = Math.min(0.1, Math.max(0, (now - S.last) / 1000));
    S.last = now;
    runTweens(now);
    if (S.staged) {
      // On stage: no turn or swivel; the exercise is driven by the rep clock (never mixer.update), Idle breathes.
      S.spin = 0;
      if (S.mixer) {
        if (S.perf) {
          if (!S.reduced) S.repClock += dt;
          const rp = repAt(S.reduced ? 0 : S.repClock);
          S.pulse = rp.pulse;
          S.mixer.setTime(S.reduced ? 0 : rp.actionTime);
        } else if (S.reduced) S.mixer.setTime(0);
        else S.mixer.update(dt);
      }
      S.pivot.rotation.y = S.stageFromYaw + angDiff(S.stageYaw, S.stageFromYaw) * ease(S.stageMix);
      updateRig();
    } else {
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
    }
    // Glow: exponential approach, ~95% of the way in GLOW_MS; a rep's pulse follows almost at once.
    const fast = S.glowStage && S.perf;
    const k = 1 - Math.exp(-dt / (fast ? 0.03 : GLOW_MS / 3000));
    for (const r of S.regions) {
      const tg = glowTarget(r);
      S.level[r] += (tg - S.level[r]) * k;
      if (Math.abs(tg - S.level[r]) < 0.002) S.level[r] = tg;
    }
    paintGlow();
    placeCamera();
    const css = S.fade < 0.999 ? S.fade.toFixed(3) : S.staged ? '1' : '';
    if (css !== S.fadeCss) { S.fadeCss = css; S.canvas.style.opacity = css; }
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
  // Scroll measured from the top of the hero screen: the intro (LD.intro) sits above it, and while any of it is
  // on screen the figure is not tappable (negative heroY).
  function heroY() {
    const off = window.LD && LD.intro && LD.intro.offset ? LD.intro.offset() : 0;
    return window.scrollY - off;
  }
  function onScroll() {
    if (S.scrollQueued) return;
    S.scrollQueued = true;
    requestAnimationFrame(() => {
      S.scrollQueued = false;
      if (!S.stage) return;
      const vh = window.innerHeight || 1;
      const y = heroY();
      const p = Math.min(1, Math.max(0, y / (vh * FADE_SCROLL)));
      if (Math.abs(p - S.scrollP) > 0.002) {
        S.scrollP = p;
        S.stage.style.setProperty('--hero-p', p.toFixed(3));
        S.stage.classList.toggle('scrolled', p > 0.01);
      }
      S.stage.classList.toggle('tappable', y > -2 && y < vh * TAP_SCROLL && S.status === 'ready' && !S.staged);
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
    if (S.status !== 'ready' || S.staged) return null;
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
    if (S.status !== 'ready' || S.staged || (e.pointerType === 'mouse' && e.button !== 0)) return;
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
    if (S.staged) return;
    { const y = heroY(); if (y <= -2 || y >= window.innerHeight * TAP_SCROLL) return; }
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

  // ---------------------------------------------------------------- stage mode (Phase 3)
  // stage() and perform() run one at a time through a queue; a perform that a newer call has overtaken is skipped.
  function enqueue(fn) {
    const p = S.queue.then(() => fn());
    S.queue = p.catch(() => {});
    return p;
  }
  function waitLoad() {
    const t0 = Date.now();
    return new Promise((res) => {
      (function poll() { if (S.status !== 'loading' || Date.now() - t0 > LOAD_WAIT_MS) res(); else setTimeout(poll, 100); })();
    });
  }
  function fadeTo(target, ms) {
    const f0 = S.fade;
    return tween(ms, (u) => { S.fade = f0 + (target - f0) * u; });
  }
  function setShadowWide(wide) {
    const c = S.key && S.key.shadow.camera;
    if (!c) return;
    Object.assign(c, wide ? { left: -2.4, right: 2.4, top: 3.2, bottom: -1.6 } : { left: -1.2, right: 1.2, top: 2.2, bottom: -0.4 });
    c.updateProjectionMatrix();
  }

  function stage(on) {
    S.perfSeq++;
    return enqueue(() => (on ? stageOn() : stageOff()));
  }

  async function stageOn() {
    if (S.status === 'loading') await waitLoad();
    if (S.status !== 'ready') return false;
    if (S.staged) return true;
    if (S.dialogOpen) closePanel();
    loadProps();
    S.staged = true;
    S.glowStage = true;
    S.stageFromYaw = S.pivot.rotation.y;
    S.spin = 0;
    S.drag = null;
    S.canvas.classList.remove('dragging');
    S.canvas.style.cursor = '';
    applyPerf(null);
    const t = stageCamFor(null);
    S.scam = { from: t, to: t, u: 1 };
    setShadowWide(true);
    S.stage.classList.remove('tappable');
    if (S.reduced) {
      S.stage.classList.add('staged');
      S.stageMix = 1;
      S.needsRender = true;
      kick();
      return true;
    }
    S.stage.classList.add('hero-tx', 'staged');
    await tween(STAGE_MS, (u) => { S.stageMix = u; });
    if (S.stage) S.stage.classList.remove('hero-tx');
    return S.status === 'ready';
  }

  async function stageOff() {
    if (!S.staged) return S.status === 'ready';
    if (S.status !== 'ready') { S.staged = false; return false; }
    S.unstaging = true;
    if (S.perf && !S.reduced) await fadeTo(0, OUT_MS);
    if (S.status !== 'ready') return false;
    applyPerf(null);
    S.glowStage = false;
    // Back to the scroll-driven hero, facing front, turn restarting from its front hold.
    S.clock = 0; S.userYaw = 0; S.spin = 0; S.stageFromYaw = 0; S.stageYaw = 0;
    const t = stageCamFor(null);
    S.scam = { from: t, to: t, u: 1 };
    if (!S.reduced) {
      S.stage.classList.add('hero-tx');
      S.stage.classList.remove('staged');
      if (S.fade < 1) fadeTo(1, IN_MS);
      await tween(STAGE_MS, (u) => { S.stageMix = 1 - u; });
      if (S.status !== 'ready') return false;
    }
    S.stageMix = 0;
    S.fade = 1;
    S.staged = false;
    S.unstaging = false;
    S.stage.classList.remove('hero-tx', 'staged');
    setShadowWide(false);
    S.scrollP = -1;
    onScroll();
    S.needsRender = true;
    kick();
    return true;
  }

  function perform(spec) {
    const my = ++S.perfSeq;
    return enqueue(async () => {
      if (my !== S.perfSeq || S.status !== 'ready' || !S.staged || S.unstaging) return;
      const r = resolveSpec(spec);
      const cur = S.perf;
      if (!r && !cur) return;
      if (r && cur && r.pattern === cur.pattern && r.variant === cur.variant) { cur.regions = r.regions; S.needsRender = true; kick(); return; }
      const to = stageCamFor(r);
      if (S.reduced) { applyPerf(r); moveStageCam(to, 0); return; }
      moveStageCam(to, OUT_MS + IN_MS);
      await fadeTo(0, OUT_MS);
      if (S.status !== 'ready' || !S.staged) return;
      applyPerf(r);
      await fadeTo(1, IN_MS);
    });
  }

  // Swap the figure's action and props at once (called while the canvas is faded out).
  function clearPerf() {
    const P = S.perf;
    if (!P) return;
    if (P.parts) removeParts(P.parts);
    if (P.action) P.action.stop();
    S.perf = null;
  }
  function removeParts(parts) {
    parts.holds.forEach((h) => h.obj.removeFromParent());
    parts.group.removeFromParent();
  }
  function applyPerf(r) {
    clearPerf();
    S.repClock = 0;
    S.pulse = 0;
    if (!r) {
      if (S.idleAction && !S.idleAction.isRunning()) S.idleAction.reset().play();
      S.stageYaw = 0;
    } else {
      if (S.idleAction) S.idleAction.stop();
      r.action = S.mixer.clipAction(S.clips[r.pattern]);
      r.action.reset().play();
      S.mixer.setTime(0);
      r.parts = S.props ? buildParts(r) : null;
      S.perf = r;
      S.stageYaw = -(CAM_YAW[r.camera] || 0) * DEG;
    }
    S.needsRender = true;
    kick();
  }

  function buildParts(r) {
    const T = S.T, by = S.props.byName;
    const group = new T.Group();
    group.name = 'stage-props';
    const stacks = [], holds = [], cables = [];
    // A fixed prop standing between the camera and the figure (the stack in front of a pulldown seat seen
    // three-quarter) is drawn as a faint ghost so the body stays readable.
    const yaw = -(CAM_YAW[r.camera] || 0) * DEG;
    const depth = (p) => p.y * Math.sin(PITCH) + (-p.x * Math.sin(yaw) + p.z * Math.cos(yaw)) * Math.cos(PITCH);
    const figDepth = depth({ x: 0, y: 0.9, z: 0 });
    for (const f of r.fixed) {
      const src = by[f.prop];
      if (!src) continue;
      const c = src.clone(true);
      const at = f.at || [0, 0, 0];
      c.position.set(at[0], at[1], at[2]);
      c.rotation.set(0, (f.yaw || 0) * DEG, 0);
      const pts = [];
      propCorners(src, placeMatrix(f, new T.Matrix4()), (p) => pts.push(p.clone()));
      const mid = pts.reduce((m, p) => m.add(p), new T.Vector3()).multiplyScalar(1 / Math.max(1, pts.length));
      if (depth(mid) - figDepth > 0.3) {
        if (!S.props.ghost) S.props.ghost = Object.assign(S.props.mat.clone(), { transparent: true, opacity: 0.22, depthWrite: false });
        c.traverse((o) => { if (o.isMesh) { o.material = S.props.ghost; o.castShadow = false; } });
      }
      group.add(c);
      if (f.prop === 'cable_stack') stacks.push({ x: at[0], pulley: r.cable ? c.getObjectByName('x__' + r.cable) : null });
    }
    const src = r.hold && by[r.hold];
    if (src && S.grips.L && S.grips.R) {
      if (holdKind(r.hold) === 'hold2') {
        const c = src.clone(true);
        group.add(c);
        holds.push({ obj: c, two: true });
      } else {
        for (const side of ['L', 'R']) {
          const c = src.clone(true);
          c.position.set(0, 0, 0);
          c.quaternion.identity();
          S.grips[side].add(c); // takes the grip empty's full orientation
          holds.push({ obj: c, side });
        }
      }
    }
    if (r.cable && holds.length) {
      if (!S.cableGeo) {
        S.cableGeo = new T.CylinderGeometry(CABLE_R, CABLE_R, 1, 6, 1, true);
        S.cableMat = new T.MeshBasicMaterial({ color: new T.Color(S.tokens.bone).multiplyScalar(0.62) });
      }
      const line = (pulley, target) => {
        if (!pulley) return;
        const m = new T.Mesh(S.cableGeo, S.cableMat);
        m.name = 'cable';
        group.add(m);
        cables.push({ mesh: m, from: pulley, to: target });
      };
      const live = stacks.filter((s) => s.pulley);
      if (live.length) {
        if (holds[0].two) line(live[0].pulley, holds[0].obj);
        else holds.forEach((h) => {
          // With two stacks the left hand (+X) goes to the stack with at[0] > 0.
          const s = live.length > 1 ? live.find((k) => (k.x > 0) === (h.side === 'L')) || live[0] : live[0];
          line(s.pulley, S.grips[h.side]);
        });
      }
    }
    S.pivot.add(group);
    return { group, holds, cables };
  }

  // Per frame, after the pose: two-hand props between the grips, cables from pulley to hand.
  const tmp = {};
  function updateRig() {
    const P = S.perf;
    if (!P || !P.parts) return;
    const T = S.T;
    if (!tmp.a) Object.assign(tmp, { a: new T.Vector3(), b: new T.Vector3(), x: new T.Vector3(), y: new T.Vector3(), z: new T.Vector3(),
      h: new T.Vector3(), m: new T.Matrix4(), inv: new T.Matrix4(), q: new T.Quaternion(), up: new T.Vector3(0, 1, 0) });
    S.pivot.updateMatrixWorld(true);
    tmp.inv.copy(S.pivot.matrixWorld).invert();
    const local = (o, v) => o.getWorldPosition(v).applyMatrix4(tmp.inv);
    for (const h of P.parts.holds) {
      if (!h.two) continue;
      holdMatrix(local(S.grips.L, tmp.a), local(S.grips.R, tmp.b), handUp(S.hands, tmp.inv, tmp.y), tmp.m);
      tmp.m.decompose(h.obj.position, h.obj.quaternion, tmp.z);
      h.obj.scale.set(1, 1, 1);
      h.obj.updateMatrixWorld(true);
    }
    for (const c of P.parts.cables) {
      const a = local(c.from, tmp.a), b = local(c.to, tmp.b);
      const d = tmp.x.subVectors(b, a), len = d.length();
      c.mesh.visible = len > 1e-3;
      if (!c.mesh.visible) continue;
      c.mesh.position.addVectors(a, b).multiplyScalar(0.5);
      c.mesh.quaternion.setFromUnitVectors(tmp.up, d.divideScalar(len));
      c.mesh.scale.set(1, len, 1);
    }
  }

  // props.glb: fetched on the first stage(true); every use is a clone of its p__<prop> root.
  function loadProps() {
    if (S.propsP) return S.propsP;
    S.propsStatus = 'loading';
    S.propsP = (async () => {
      const [T, { GLTFLoader }] = await Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js')]);
      const buf = await fetchGlb('props.json');
      const gltf = await new GLTFLoader().parseAsync(buf, '');
      if (S.status !== 'ready' || !S.scene) { disposeTree(gltf.scene); return null; }
      // Graphite, flat, a step darker than the bone figure so the body stays the subject; the lime rim still edges it.
      const col = new T.Color(S.tokens.bone).lerp(new T.Color(token('--panel', '#131512')), 0.62);
      const mat = new T.MeshStandardMaterial({ color: col, roughness: 0.72, metalness: 0.18, flatShading: true });
      const old = new Set(), byName = {};
      gltf.scene.traverse((o) => {
        if (o.isMesh) {
          (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m && old.add(m));
          o.material = mat;
          o.castShadow = true;
          o.receiveShadow = true;
        }
        const m = /^p__([a-z_]+)$/.exec(o.name || '');
        if (m && !byName[m[1]]) byName[m[1]] = o;
      });
      old.forEach((m) => m.dispose());
      if (!Object.keys(byName).length) throw new Error('props.glb has no p__ props');
      S.props = { root: gltf.scene, byName, mat };
      S.propsStatus = 'ready';
      // A perform that started before the props arrived gets them now, and the camera eases to the new framing.
      const P = S.perf;
      if (P && !P.parts && S.staged) {
        P.parts = buildParts(P);
        moveStageCam(stageCamFor(P), 400);
      }
      S.needsRender = true;
      kick();
      return S.props;
    })().catch((e) => {
      S.propsStatus = 'failed';
      console.info('LyfeDash hero: props unavailable (' + (e && e.message ? e.message : e) + '); performing without them');
      return null;
    });
    return S.propsP;
  }
  function disposeTree(root) {
    root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    });
  }

  // ---------------------------------------------------------------- teardown
  function teardown() {
    stop();
    S.cleanup.splice(0).forEach((f) => { try { f(); } catch (e) { /* already gone */ } });
    // Stage mode: settle pending promises, drop props (clones live in the scene and are disposed with it).
    S.tweens.splice(0).forEach((tw) => { tw.done = true; clearTimeout(tw.timer); tw.res(); });
    if (S.perf && S.perf.parts) removeParts(S.perf.parts);
    if (S.props) { disposeTree(S.props.root); S.props.mat.dispose(); if (S.props.ghost) S.props.ghost.dispose(); }
    if (S.cableGeo) S.cableGeo.dispose();
    if (S.cableMat) S.cableMat.dispose();
    if (S.probe) S.probe.mixer.stopAllAction();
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
    if (S.stage) { S.stage.classList.remove('ready', 'tappable', 'scrolled', 'staged', 'hero-tx'); S.stage.style.removeProperty('--hero-p'); }
    Object.assign(S, { renderer: null, scene: null, camera: null, figure: null, pivot: null, mixer: null, canvas: null,
      mats: {}, regions: [], dialog: null, list: null, panelBody: null,
      staged: false, unstaging: false, glowStage: false, stageMix: 0, fade: 1, fadeCss: '', scam: null, perf: null,
      clips: {}, idleAction: null, grips: null, hands: null, probe: null, ptsCache: {}, key: null,
      props: null, propsP: null, propsStatus: 'none', cableGeo: null, cableMat: null });
  }
  function dispose() {
    if (S.status === 'ready' || S.status === 'loading') S.status = 'idle';
    teardown();
    document.documentElement.classList.remove('hero-on');
    S.stage = null;
  }

  function state() {
    return { status: S.status, loaded: S.status === 'ready', regions: S.regions.length, regionNames: S.regions.slice(), frames: S.frames, panel: S.dialogOpen ? S.selected || true : null,
      reduced: S.reduced, animating: !!S.raf, yaw: S.pivot ? S.pivot.rotation.y : 0, userYaw: S.userYaw, figure: Object.assign({}, S.frame),
      staged: !!S.staged, stageMix: S.stageMix, pattern: S.perf ? S.perf.pattern : null, variant: S.perf ? S.perf.variant : null,
      camera: S.perf ? S.perf.camera : null, props: S.propsStatus, fade: S.fade, rep: S.repClock };
  }

  LD.hero = { mount, update, dispose, state, regionPoint, stage, perform, LABELS };
  if (typeof module !== 'undefined') module.exports = LD.hero;
})();

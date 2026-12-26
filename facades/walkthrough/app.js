import * as THREE from './three.module.min.js';

/* ============================================================
   MIDEX — first person walkthrough
   All dimensions in metres, derived from the CAD elevations.
   ============================================================ */

const $ = (s) => document.querySelector(s);

/* every failure path ends here, so a broken page is never a black rectangle */
function showFailure(err, title, msg) {
  if (window.__failed) return;
  window.__failed = true;
  const el = document.getElementById('fail');
  const t = document.getElementById('failTitle');
  const m = document.getElementById('failMsg');
  const reason = err ? (err.message || String(err)) : '';
  if (t && title) t.textContent = title;
  if (m) m.textContent = msg || reason || 'حصل خطأ غير معروف.';
  if (el) el.style.display = 'grid';
  try {
    window.__lastFailure = { at: new Date().toISOString(), title: title || '', reason: reason || msg || '' };
    const d = document.createElement('div');
    d.id = 'failReason';
    d.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:60;font:10px/1.4 ui-monospace,monospace;color:#8a8578;max-width:70%;word-break:break-word';
    d.textContent = (title ? title + ' — ' : '') + (reason || msg || '');
    document.body.appendChild(d);
  } catch (e) {}
}
window.showFailure = showFailure;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
const EARLYQ = new URLSearchParams(location.search);
const IS_SHOT = EARLYQ.get('shot') === '1';

/* ---------- renderer ---------- */
const app = $('#app');
let renderer = null;
try {
  renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    stencil: false,
    preserveDrawingBuffer: IS_SHOT,
  });
} catch (e) {
  renderer = null;
}

if (!renderer || !renderer.getContext()) {
  const v = $('#veil');
  if (v) v.style.display = 'none';
  showFailure(null, 'المتصفح مش بيدعم 3D', 'افتح الصفحة من Chrome على الموبايل أو من متصفح حديث على الكمبيوتر.');
  throw new Error('no webgl');
}

const MAXPR = Math.min(window.devicePixelRatio || 1, IS_MOBILE ? 1.6 : 2);
let pixelRatio = IS_MOBILE ? Math.min(MAXPR, 1.35) : MAXPR;

const FORCE_W = parseInt(EARLYQ.get('w') || '0', 10);
const FORCE_H = parseInt(EARLYQ.get('h') || '0', 10);
const VW = FORCE_W || window.innerWidth;
const VH = FORCE_H || window.innerHeight;
if (FORCE_W) pixelRatio = 1;
renderer.setPixelRatio(pixelRatio);
renderer.setSize(VW, VH);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.shadowMap.enabled = EARLYQ.get('noshadow') !== '1';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const ASPECT = VW / VH;
const BASE_FOV = ASPECT < 1 ? 76 : 60;
const camera = new THREE.PerspectiveCamera(BASE_FOV, ASPECT, 0.08, 400);

/* ---------- texture loading ---------- */
const TEX_BASE = './tex/';
const texLoader = new THREE.TextureLoader();
texLoader.setCrossOrigin('anonymous');
const loadedTex = new Map();
let texPending = 0;
let texDone = 0;

function loadTex(file, srgb, onReady) {
  const key = file + (srgb ? '|s' : '');
  if (loadedTex.has(key)) {
    const cached = loadedTex.get(key);
    if (onReady) onReady(cached);
    return cached;
  }
  const t = texLoader.load(
    TEX_BASE + file,
    () => {
      texDone++;
      updateProgress();
      if (onReady) onReady(t);
    },
    undefined,
    () => {
      texDone++;
      updateProgress();
    }
  );
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  loadedTex.set(key, t);
  texPending++;
  return t;
}

function updateProgress() {
  const p = texPending ? Math.round((texDone / texPending) * 100) : 100;
  const el = $('#bar');
  if (el) el.style.width = Math.max(4, p) + '%';
  const chip = document.getElementById('load');
  if (!chip) return;
  if (!texturesStarted) { chip.style.display = 'none'; return; }
  if (texDone >= texPending && texPending > 0) {
    chip.style.opacity = '0';
    setTimeout(() => { chip.style.display = 'none'; }, 700);
    return;
  }
  chip.style.display = 'block';
  chip.textContent = 'بيحمّل الخامات ' + p + '%';
}

/* ---------- material library ---------- */
// every surface gets a real CC0 scan: colour + normal + packed AO/rough/metal
const MATSPEC = {
  plaster: { col: 'white_stucco_col.webp', nrm: 'white_stucco_nrm.webp', orm: 'white_stucco_orm.webp', tile: 1.35, tint: 0xf8f4ec, rough: 1.0 },
  plasterCool: { col: 'white_stucco_col.webp', nrm: 'white_stucco_nrm.webp', orm: 'white_stucco_orm.webp', tile: 1.6, tint: 0xf7f2e9, rough: 1.0 },
  stucco: { col: 'white_stucco_col.webp', nrm: 'white_stucco_nrm.webp', orm: 'white_stucco_orm.webp', tile: 1.45, tint: 0xf2ece0, rough: 1.0 },
  stone: { col: 'marble_tiles_col.webp', nrm: 'marble_tiles_nrm.webp', orm: 'marble_tiles_orm.webp', tile: 2.6, tint: 0xf3eee4, rough: 1.0 },
  travertine: { col: 'marble_tiles_col.webp', nrm: 'marble_tiles_nrm.webp', orm: 'marble_tiles_orm.webp', tile: 3.0, tint: 0xece0cd, rough: 1.05 },
  wood: { col: 'oak_wood_planks_col.webp', nrm: 'oak_wood_planks_nrm.webp', orm: 'oak_wood_planks_orm.webp', tile: 1.5, tint: 0xd8bb95, rough: 1.0 },
  walnut: { col: 'walnut_veneer_col.webp', nrm: 'walnut_veneer_nrm.webp', orm: 'walnut_veneer_orm.webp', tile: 1.1, tint: 0x9a7252, rough: 1.0 },
  linen: { col: 'rough_linen_col.webp', nrm: 'rough_linen_nrm.webp', orm: 'rough_linen_orm.webp', tile: 0.7, tint: 0xd9cdba, rough: 1.0 },
  velvet: { col: 'velour_velvet_col.webp', nrm: 'velour_velvet_nrm.webp', orm: 'velour_velvet_orm.webp', tile: 0.55, tint: 0x2f4a44, rough: 1.0 },
  rug: { col: 'rough_linen_col.webp', nrm: 'rough_linen_nrm.webp', orm: 'rough_linen_orm.webp', tile: 1.1, tint: 0xded2bd, rough: 1.0 },
  concrete: { col: 'concrete_col.webp', nrm: 'concrete_nrm.webp', orm: 'concrete_orm.webp', tile: 2.2, tint: 0xcfc8bd, rough: 1.0 },
  granite: { col: 'granite_tile_col.webp', nrm: 'granite_tile_nrm.webp', orm: 'granite_tile_orm.webp', tile: 1.2, tint: 0x8e8b86, rough: 1.0 },
  foliage: { col: 'leafy_grass_col.webp', nrm: 'leafy_grass_nrm.webp', orm: 'leafy_grass_orm.webp', tile: 0.55, tint: 0x4e7440, rough: 1.0 },
  leather: { col: 'brown_leather_col.webp', nrm: 'brown_leather_nrm.webp', orm: 'brown_leather_orm.webp', tile: 0.8, tint: 0x8a6440, rough: 1.0 },
};

const M = {}; // built materials
const TILES = {}; // metres per texture repeat

const DEFERRED = [];
function buildMaterial(name, spec) {
  const mat = new THREE.MeshStandardMaterial({
    color: spec.tint,
    roughness: spec.rough !== undefined ? spec.rough : 1.0,
    metalness: 0.0,
    envMapIntensity: 0.9,
  });
  mat.normalScale = new THREE.Vector2(name === 'plaster' || name === 'plasterCool' ? 0.35 : 0.85, name === 'plaster' || name === 'plasterCool' ? 0.35 : 0.85);
  TILES[name] = spec.tile;
  DEFERRED.push({ mat, spec, name });
  return mat;
}

/* the scene is visible before a single texture arrives; the maps stream in
   afterwards and each material upgrades itself when its files land */
let texturesStarted = false;
function startTextures() {
  if (texturesStarted) return;
  texturesStarted = true;
  const HERO = { plaster: 1, stone: 1, wood: 1, granite: 1 };
/* how much baked AO each surface takes: walls none (a packed AO map on a big
   plaster plane is what read as grime), floors and timber a little */
const AO_LEVEL = { plaster: 0, plasterCool: 0, stucco: 0, stone: 0.45, travertine: 0.45, wood: 0.5, walnut: 0.5, granite: 0.4 };
  DEFERRED.forEach(({ mat, spec, name }) => {
    // a map is attached only once its file has actually arrived, so a failed
    // or half-finished download leaves a coloured surface, never a black one
    loadTex(spec.col, true, (t) => {
      mat.map = t;
      mat.needsUpdate = true;
    });
    if (HERO[name]) {
      loadTex(spec.nrm, false, (t) => {
        mat.normalMap = t;
        mat.needsUpdate = true;
      });
    }
    const ao = AO_LEVEL[name];
    if (ao !== 0) {
      loadTex(spec.orm, false, (t) => {
        mat.roughnessMap = t;
        // no metalnessMap: forcing metalness to 1 turned every scanned
        // surface into a mirror of the sky, which is why the rug read as a
        // slate slab and the fabric read as metal
        mat.aoMap = t;
        mat.aoMapIntensity = ao === undefined ? 0.4 : ao;
        mat.needsUpdate = true;
      });
    }
  });
}
for (const k in MATSPEC) M[k] = buildMaterial(k, MATSPEC[k]);

// plain PBR materials (no scan needed — metals and glass read better from physics)
function plain(color, rough, metal, extra) {
  const m = new THREE.MeshStandardMaterial(
    Object.assign({ color, roughness: rough, metalness: metal, envMapIntensity: 1.0 }, extra || {})
  );
  return m;
}
M.brass = plain(0xc08a4a, 0.28, 1.0);
M.bronze = plain(0x6d4a2f, 0.34, 1.0);
M.blackMetal = plain(0x1c1c1e, 0.36, 0.9);
M.steel = plain(0xb9bcc0, 0.22, 1.0);
M.white = plain(0xf7f5f1, 0.62, 0.0);
M.darkWood = plain(0x4a3627, 0.55, 0.0);
M.terracotta = plain(0x9c5f42, 0.8, 0.0);
M.soil = plain(0x2b2318, 0.95, 0.0);
M.leaf = plain(0x3f6b3a, 0.72, 0.0, { side: THREE.DoubleSide });
M.leafDark = plain(0x2f5230, 0.75, 0.0, { side: THREE.DoubleSide });
M.bark = plain(0x5a4a38, 0.9, 0.0);
M.glass = new THREE.MeshPhysicalMaterial({
  color: 0xffffff,
  metalness: 0.0,
  roughness: 0.06,
  transparent: true,
  opacity: 0.14,
  envMapIntensity: 1.5,
  side: THREE.DoubleSide,
  depthWrite: false,
});
M.lamp = new THREE.MeshStandardMaterial({
  color: 0xfff0d8,
  emissive: 0xffcf96,
  emissiveIntensity: 2.6,
  roughness: 0.6,
});
M.cove = new THREE.MeshStandardMaterial({
  color: 0xfff2dc,
  emissive: 0xffd9a8,
  emissiveIntensity: 1.5,
  roughness: 0.8,
});
M.art1 = null; // filled after canvas art is made

/* ---------- floors, drawn here instead of downloaded ----------
   the scanned marble tile had dark grout and heavy speckle, so a floor one
   metre away read as bathroom mosaic. Large-format porcelain drawn on a
   canvas costs nothing to download and can be as calm as it needs to be. */
function drawFloor(opt) {
  const o = Object.assign({ base: '#e9e3d8', joint: 'rgba(146,138,126,0.55)', vein: 'rgba(178,168,152,0.13)', cells: 2, size: 512 }, opt || {});
  const c = document.createElement('canvas');
  c.width = c.height = o.size;
  const g = c.getContext('2d');
  g.fillStyle = o.base;
  g.fillRect(0, 0, o.size, o.size);
  // broad, soft variation
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * o.size, y = Math.random() * o.size;
    const r = 34 + Math.random() * 130;
    const rad = g.createRadialGradient(x, y, 0, x, y, r);
    const dark = Math.random() > 0.45;
    rad.addColorStop(0, dark ? 'rgba(198,188,172,0.10)' : 'rgba(255,252,245,0.10)');
    rad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rad;
    g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
  }
  // faint veins
  g.strokeStyle = o.vein;
  for (let i = 0; i < 14; i++) {
    g.lineWidth = 0.6 + Math.random() * 1.6;
    g.beginPath();
    let x = Math.random() * o.size, y = Math.random() * o.size;
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += (Math.random() - 0.5) * 190;
      y += (Math.random() - 0.5) * 190;
      g.quadraticCurveTo(x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60, x, y);
    }
    g.stroke();
  }
  // fine grain, very low contrast
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(150,142,130,0.05)';
    g.fillRect(Math.random() * o.size, Math.random() * o.size, 1.4, 1.4);
  }
  // joints
  g.strokeStyle = o.joint;
  g.lineWidth = 2;
  for (let i = 0; i <= o.cells; i++) {
    const p = (i / o.cells) * o.size;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, o.size); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(o.size, p); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
M.floorStone = new THREE.MeshStandardMaterial({
  map: drawFloor({ base: '#ece6db', cells: 2 }),
  color: 0xffffff, roughness: 0.42, metalness: 0.0, envMapIntensity: 0.55,
});
TILES.floorStone = 2.6;
/* rugs: the scanned linen times its own AO came out slate, so rugs are a
   plain wool colour instead, with one warmer accent for the living room */
M.rug = plain(0xd9d0be, 0.96, 0.0);
M.rugWarm = plain(0xb06a4a, 0.96, 0.0);
M.floorWarm = new THREE.MeshStandardMaterial({
  map: drawFloor({ base: '#e6ddcc', joint: 'rgba(150,138,120,0.45)', cells: 2 }),
  color: 0xffffff, roughness: 0.45, metalness: 0.0, envMapIntensity: 0.5,
});
TILES.floorWarm = 3.0;
/* building B's floor: same large-format porcelain, deeper and warmer, so the
   sun through the open roof does not blow it to white */
M.floorB = new THREE.MeshStandardMaterial({
  map: drawFloor({ base: '#d5c6ae', joint: 'rgba(118,102,82,0.5)', cells: 2 }),
  color: 0xffffff, roughness: 0.52, metalness: 0.0, envMapIntensity: 0.42,
});
TILES.floorB = 2.4;

/* ---------- geometry helpers ---------- */
const GEO = {};

// planar UVs in metres, so a tile is a fixed real-world size on every surface
function worldUV(geo, tile) {
  geo.computeVertexNormals ? null : null;
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  const t = 1 / tile;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i)), ny = Math.abs(nrm.getY(i)), nz = Math.abs(nrm.getZ(i));
    let u, v;
    if (ny >= nx && ny >= nz) { u = x; v = z; }
    else if (nx >= nz) { u = z; v = y; }
    else { u = x; v = y; }
    uv[i * 2] = u * t;
    uv[i * 2 + 1] = v * t;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(uv.slice(), 2));
  return geo;
}

function meshOf(geo, mat, opts) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = !(opts && opts.noCast);
  m.receiveShadow = true;
  return m;
}

// box with world-space UVs
function box(w, h, d, mat, tileOverride) {
  const g = new THREE.BoxGeometry(w, h, d);
  worldUV(g, tileOverride || TILES[matName(mat)] || 1.5);
  return meshOf(g, mat);
}
function matName(mat) {
  for (const k in M) if (M[k] === mat) return k;
  return '';
}

// box positioned by its centre
function put(mesh, x, y, z, ry) {
  mesh.position.set(x, y, z);
  if (ry) mesh.rotation.y = ry;
  return mesh;
}

// rounded box — furniture and cushions must not read as cardboard
function roundedBox(w, h, d, r, seg) {
  const rad = Math.min(r, Math.min(w, h, d) / 2 - 0.001);
  const s = new THREE.Shape();
  const hw = w / 2 - rad, hh = h / 2 - rad;
  s.moveTo(-hw, -h / 2);
  s.lineTo(hw, -h / 2);
  s.quadraticCurveTo(w / 2, -h / 2, w / 2, -hh);
  s.lineTo(w / 2, hh);
  s.quadraticCurveTo(w / 2, h / 2, hw, h / 2);
  s.lineTo(-hw, h / 2);
  s.quadraticCurveTo(-w / 2, h / 2, -w / 2, hh);
  s.lineTo(-w / 2, -hh);
  s.quadraticCurveTo(-w / 2, -h / 2, -hw, -h / 2);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d - rad * 2,
    bevelEnabled: true,
    bevelThickness: rad,
    bevelSize: rad * 0.98,
    bevelSegments: seg || 3,
    curveSegments: seg || 3,
    steps: 1,
  });
  g.translate(0, 0, -(d - rad * 2) / 2);
  g.computeVertexNormals();
  return g;
}

// soft rectangular cushion: heavily rounded, slightly domed
function cushion(w, h, d, mat, tile) {
  const g = roundedBox(w, h, d, Math.min(h * 0.42, 0.055), 4);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2), z = p.getZ(i) / (d / 2);
    const d2 = clamp(1 - (x * x + z * z) * 0.55, 0, 1);
    p.setY(i, p.getY(i) * (0.82 + 0.24 * d2));
  }
  g.computeVertexNormals();
  worldUV(g, tile || 0.7);
  return meshOf(g, mat);
}

function cyl(r1, r2, h, seg, mat, tile) {
  const g = new THREE.CylinderGeometry(r1, r2, h, seg || 16, 1);
  worldUV(g, tile || 0.8);
  return meshOf(g, mat);
}

/* wall with rectangular and arched openings */
function wallGeom(w, h, openings) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(w, 0);
  s.lineTo(w, h);
  s.lineTo(0, h);
  s.lineTo(0, 0);
  (openings || []).forEach((o) => {
    const p = new THREE.Path();
    if (o.arch) {
      const spring = o.v1 !== undefined ? o.v1 : o.spring;
      const crown = o.crown;
      p.moveTo(o.u0, 0);
      p.lineTo(o.u0, spring);
      p.quadraticCurveTo((o.u0 + o.u1) / 2, crown * 2 - spring, o.u1, spring);
      p.lineTo(o.u1, 0);
      p.lineTo(o.u0, 0);
    } else {
      p.moveTo(o.u0, o.v0);
      p.lineTo(o.u0, o.v1);
      p.lineTo(o.u1, o.v1);
      p.lineTo(o.u1, o.v0);
      p.lineTo(o.u0, o.v0);
    }
    s.holes.push(p);
  });
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 12 });
}

/* a wall segment from (x1,z1) to (x2,z2), thickness t, with openings in wall-local u */
const WALLSEGS = []; // collision segments {x1,z1,x2,z2,r,lvl,y0,y1}
const STAIRZONES = []; // walkable ramps {x0,x1,z0,z1,dir,from,to,y0,y1,lvl} or {flat}

function addWall(x1, z1, x2, z2, t, h, openings, mat, yBase, opts) {
  const dx = x2 - x1, dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  const g = wallGeom(len, h, openings);
  g.scale(1, 1, t);
  g.computeVertexNormals();
  worldUV(g, TILES[matName(mat)] || 2.0);
  const m = meshOf(g, mat);
  m.position.set(x1, yBase || 0, z1);
  m.rotation.y = -Math.atan2(dz, dx);
  m.translateZ(-t / 2);
  scene.add(m);
  if (!(opts && opts.noCollide)) {
    addWallCollider(x1, z1, x2, z2, t, openings, (opts && opts.lvl) || 0);
  }
  return m;
}

// collider that matches a wall with openings: split into solid spans
function addWallCollider(x1, z1, x2, z2, t, openings, lvl) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const ux = (x2 - x1) / len, uz = (z2 - z1) / len;
  const spans = [];
  const ops = (openings || []).slice().sort((a, b) => a.u0 - b.u0);
  let cur = 0;
  ops.forEach((o) => {
    if (o.u0 > cur + 0.01) spans.push([cur, o.u0]);
    cur = Math.max(cur, o.u1);
  });
  if (cur < len - 0.01) spans.push([cur, len]);
  spans.forEach(([a, b]) => {
    WALLSEGS.push({
      x1: x1 + ux * a, z1: z1 + uz * a,
      x2: x1 + ux * b, z2: z1 + uz * b,
      r: t / 2 + 0.05,
      lvl: lvl || 0,
    });
  });
}

// collider for a solid box footprint
function addBoxCollider(x0, z0, x1, z1, lvl) {
  WALLSEGS.push({ x1: x0, z1: z0, x2: x1, z2: z0, r: 0.02, lvl: lvl || 0 });
  WALLSEGS.push({ x1: x1, z1: z0, x2: x1, z2: z1, r: 0.02, lvl: lvl || 0 });
  WALLSEGS.push({ x1: x1, z1: z1, x2: x0, z2: z1, r: 0.02, lvl: lvl || 0 });
  WALLSEGS.push({ x1: x0, z1: z1, x2: x0, z2: z0, r: 0.02, lvl: lvl || 0 });
}
/* ============================================================
   world: sky, sun, environment, small helpers
   ============================================================ */

const SUN_DIR = new THREE.Vector3(0.42, 0.72, 0.55).normalize();

/* ---------- sky dome ---------- */
const skyGeo = new THREE.SphereGeometry(240, 32, 20);
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: {
    top: { value: new THREE.Color(0x2f6ea8) },
    mid: { value: new THREE.Color(0x9dc0dd) },
    bot: { value: new THREE.Color(0xe8dfd0) },
    sunDir: { value: SUN_DIR.clone() },
  },
  vertexShader: `
    varying vec3 vDir;
    void main(){
      vDir = normalize(position);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
    }`,
  fragmentShader: `
    uniform vec3 top, mid, bot, sunDir;
    varying vec3 vDir;
    void main(){
      float h = clamp(vDir.y*0.5+0.5, 0.0, 1.0);
      vec3 c = mix(bot, mid, smoothstep(0.44, 0.60, h));
      c = mix(c, top, smoothstep(0.58, 0.95, h));
      float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
      c += vec3(1.0,0.92,0.78) * pow(s, 220.0) * 1.4;
      c += vec3(1.0,0.88,0.70) * pow(s, 8.0) * 0.10;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
const sky = new THREE.Mesh(skyGeo, skyMat);
sky.frustumCulled = false;
scene.add(sky);

// fog starts close enough to soften the ground, so a window looks out onto
// a hazy distance instead of a hard band of green under a band of sky
scene.fog = new THREE.Fog(0xe2e0d7, 26, 175);

/* ---------- environment (reflections on stone, brass, glass) ---------- */
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), skyMat.clone());
  envSky.material.side = THREE.BackSide;
  envScene.add(envSky);
  // a warm floor plane so downward reflections are not black
  const envFloor = new THREE.Mesh(
    new THREE.CircleGeometry(48, 24),
    new THREE.MeshBasicMaterial({ color: 0x8d8375 })
  );
  envFloor.rotation.x = -Math.PI / 2;
  envFloor.position.y = -2;
  envScene.add(envFloor);
  // a couple of soft light cards, like bounce from a courtyard wall
  const card = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 18),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  card.position.set(-16, 9, -18);
  card.lookAt(0, 4, 0);
  envScene.add(card);
  const rt = pmrem.fromScene(envScene, 0.04, 0.1, 120);
  scene.environment = rt.texture;
  if ('environmentIntensity' in scene) scene.environmentIntensity = 0.62;
  pmrem.dispose();
}

/* ---------- lights ---------- */
const sun = new THREE.DirectionalLight(0xfff4e2, 2.35);
sun.position.copy(SUN_DIR).multiplyScalar(60);
sun.target.position.set(14, 0, -6);
sun.castShadow = true;
const SHADOW_SIZE = IS_MOBILE ? 1536 : 2048;
sun.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
sun.shadow.camera.left = -44;
sun.shadow.camera.right = 44;
sun.shadow.camera.top = 44;
sun.shadow.camera.bottom = -44;
sun.shadow.camera.near = 20;
sun.shadow.camera.far = 130;
sun.shadow.bias = -0.0014;
sun.shadow.normalBias = 0.06;
sun.shadow.radius = 2.2;
scene.add(sun);
scene.add(sun.target);

// shadows used to fall to a dark slate blue: the sun was 3.1 against a 0.64
// sky, so anything out of the sun lost almost all its light. Interior shade
// now keeps about 40% of the lit value, which is what a room actually does.
const hemi = new THREE.HemisphereLight(0xd9e3e8, 0xa39c92, 1.02);
scene.add(hemi);
if (new URLSearchParams(location.search).get('dbg') === '1') {
  const amb = new THREE.AmbientLight(0xffffff, 2.2);
  scene.add(amb);
}

// warm fill that stands in for bounced interior light
const bounce = new THREE.DirectionalLight(0xffe6c4, 0.30);
bounce.position.set(-18, 6, 22);
bounce.target.position.set(8, 1.4, -8);
scene.add(bounce);
scene.add(bounce.target);

const interiorLights = [];
function roomLight(x, y, z, intensity, color, dist) {
  const l = new THREE.PointLight(color || 0xffcb92, intensity, dist || 9, 2);
  l.position.set(x, y, z);
  scene.add(l);
  interiorLights.push(l);
  return l;
}

/* ---------- contact shadow decal ---------- */
function shadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(0,0,0,0.46)');
  grd.addColorStop(0.45, 'rgba(0,0,0,0.24)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const SHADOW_TEX = shadowTexture();
const shadowMat = new THREE.MeshBasicMaterial({
  map: SHADOW_TEX,
  transparent: true,
  opacity: 0.42,
  depthWrite: false,
  polygonOffset: true,
  polygonOffsetFactor: -3,
});

function contact(x, z, w, d, y, op, rot) {
  const g = new THREE.PlaneGeometry(w, d);
  const m = new THREE.Mesh(g, shadowMat.clone());
  m.material.opacity = (op === undefined ? 0.5 : op) * 0.62;
  m.rotation.x = -Math.PI / 2;
  if (rot) m.rotation.z = rot;
  m.position.set(x, (y === undefined ? 0 : y) + 0.022, z);
  m.renderOrder = 1;
  scene.add(m);
  return m;
}

/* ---------- artwork (procedural canvases, no downloads) ---------- */
function artCanvas(kind, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (kind === 'wash') {
    g.fillStyle = '#efe9dd';
    g.fillRect(0, 0, w, h);
    const cols = ['#8d6a4a', '#3d5a54', '#b9a184', '#6d4a35'];
    for (let i = 0; i < 26; i++) {
      g.globalAlpha = 0.10 + Math.random() * 0.16;
      g.fillStyle = cols[(Math.random() * cols.length) | 0];
      const r = 20 + Math.random() * 90;
      g.beginPath();
      g.ellipse(Math.random() * w, Math.random() * h, r, r * (0.4 + Math.random()), Math.random() * 3, 0, 6.3);
      g.fill();
    }
    g.globalAlpha = 1;
  } else if (kind === 'line') {
    g.fillStyle = '#f4efe6';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2c2721';
    g.lineWidth = 2.2;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      const y = (i / 8) * h;
      g.moveTo(w * 0.1, y);
      g.bezierCurveTo(w * 0.35, y - 30 - i * 3, w * 0.6, y + 34 + i * 2, w * 0.92, y);
      g.stroke();
    }
    g.fillStyle = '#8a5a3a';
    g.globalAlpha = 0.5;
    g.fillRect(w * 0.1, h * 0.42, w * 0.8, h * 0.1);
  } else {
    // deep abstract
    g.fillStyle = '#20211d';
    g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#3c4a41');
    grd.addColorStop(1, '#7a5b3a');
    g.fillStyle = grd;
    g.globalAlpha = 0.8;
    g.beginPath();
    g.moveTo(0, h);
    g.bezierCurveTo(w * 0.3, h * 0.35, w * 0.6, h * 0.9, w, h * 0.2);
    g.lineTo(w, h);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/* ---------- leaf card texture ---------- */
function leafTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  const draw = (cx, cy, len, wid, ang, col) => {
    g.save();
    g.translate(cx, cy);
    g.rotate(ang);
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(wid, -len * 0.45, 0, -len);
    g.quadraticCurveTo(-wid, -len * 0.45, 0, 0);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -len);
    g.stroke();
    g.restore();
  };
  draw(64, 122, 100, 26, 0.1, '#3f6b3a');
  draw(50, 116, 78, 20, -0.55, '#4a7a41');
  draw(80, 118, 74, 19, 0.62, '#365c33');
  draw(64, 96, 60, 16, -0.1, '#578a4a');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const LEAF_TEX = leafTexture();
M.leafCard = new THREE.MeshStandardMaterial({
  map: LEAF_TEX,
  transparent: false,
  alphaTest: 0.5,
  side: THREE.DoubleSide,
  roughness: 0.7,
  metalness: 0.0,
  color: 0xffffff,
});
/* ============================================================
   furniture and fittings — real objects, not boxes
   each builder returns a Group with y=0 at the floor,
   front facing +Z
   ============================================================ */

const G = (x, y, z) => {
  const g = new THREE.Group();
  g.position.set(x || 0, y || 0, z || 0);
  scene.add(g);
  return g;
};

function leg(g, x, z, h, r, mat) {
  const m = cyl(r, r * 0.86, h, 12, mat || M.walnut, 0.6);
  m.position.set(x, h / 2, z);
  g.add(m);
  return m;
}

/* ---------- seating ---------- */
function sofa(width, mat) {
  const g = new THREE.Group();
  const d = 0.94;
  const base = meshOf(roundedBox(width, 0.24, d, 0.045), mat || M.linen);
  base.position.y = 0.26;
  g.add(base);
  const back = meshOf(roundedBox(width, 0.56, 0.17, 0.05), mat || M.linen);
  back.position.set(0, 0.62, -d / 2 + 0.085);
  g.add(back);
  [-1, 1].forEach((s) => {
    const arm = meshOf(roundedBox(0.17, 0.40, d, 0.055), mat || M.linen);
    arm.position.set(s * (width / 2 - 0.085), 0.44, 0);
    g.add(arm);
  });
  const n = width > 1.9 ? 3 : 2;
  const cw = (width - 0.34) / n - 0.02;
  for (let i = 0; i < n; i++) {
    const x = -((n - 1) / 2) * (cw + 0.02) + i * (cw + 0.02);
    const c = cushion(cw, 0.17, d - 0.24, mat || M.linen, 0.7);
    c.position.set(x, 0.47, 0.045);
    g.add(c);
    const bc = cushion(cw - 0.03, 0.40, 0.15, mat || M.linen, 0.7);
    bc.position.set(x, 0.68, -d / 2 + 0.20);
    bc.rotation.x = -0.16;
    g.add(bc);
  }
  // accent cushions
  const acc = cushion(0.34, 0.32, 0.13, M.velvet, 0.5);
  acc.position.set(-width / 2 + 0.46, 0.66, -d / 2 + 0.30);
  acc.rotation.set(-0.22, 0.18, 0.06);
  g.add(acc);
  const acc2 = cushion(0.30, 0.28, 0.12, M.leather, 0.5);
  acc2.position.set(width / 2 - 0.42, 0.64, -d / 2 + 0.31);
  acc2.rotation.set(-0.2, -0.2, -0.05);
  g.add(acc2);
  [
    [-width / 2 + 0.13, -d / 2 + 0.13],
    [width / 2 - 0.13, -d / 2 + 0.13],
    [-width / 2 + 0.13, d / 2 - 0.13],
    [width / 2 - 0.13, d / 2 - 0.13],
  ].forEach(([x, z]) => {
    const l = cyl(0.021, 0.016, 0.14, 10, M.brass, 0.4);
    l.position.set(x, 0.07, z);
    g.add(l);
  });
  return g;
}

function armchair(mat) {
  const g = sofa(0.94, mat);
  return g;
}

function diningChair(mat) {
  const g = new THREE.Group();
  const seat = meshOf(roundedBox(0.47, 0.055, 0.46, 0.02), mat || M.walnut);
  seat.position.y = 0.455;
  g.add(seat);
  const cush = cushion(0.44, 0.055, 0.43, M.leather, 0.45);
  cush.position.y = 0.492;
  g.add(cush);
  const back = meshOf(roundedBox(0.45, 0.42, 0.05, 0.02), mat || M.walnut);
  back.position.set(0, 0.69, -0.205);
  back.rotation.x = 0.09;
  g.add(back);
  [
    [-0.19, -0.18],
    [0.19, -0.18],
    [-0.19, 0.18],
    [0.19, 0.18],
  ].forEach(([x, z]) => {
    const l = cyl(0.016, 0.012, 0.45, 10, mat || M.walnut, 0.5);
    l.position.set(x, 0.225, z);
    g.add(l);
  });
  return g;
}

/* ---------- tables ---------- */
function coffeeTable(w, d, h) {
  const g = new THREE.Group();
  const top = meshOf(roundedBox(w, 0.045, d, 0.015), M.walnut);
  top.position.y = h || 0.38;
  g.add(top);
  const shelf = meshOf(roundedBox(w - 0.16, 0.03, d - 0.16, 0.01), M.walnut);
  shelf.position.y = 0.12;
  g.add(shelf);
  [
    [-w / 2 + 0.09, -d / 2 + 0.09],
    [w / 2 - 0.09, -d / 2 + 0.09],
    [-w / 2 + 0.09, d / 2 - 0.09],
    [w / 2 - 0.09, d / 2 - 0.09],
  ].forEach(([x, z]) => {
    const l = cyl(0.02, 0.016, (h || 0.38) - 0.02, 10, M.brass, 0.5);
    l.position.set(x, (h || 0.38) / 2, z);
    g.add(l);
  });
  // a book and a bowl so it is not a bare slab
  const bk = meshOf(new THREE.BoxGeometry(0.26, 0.035, 0.19), M.leather, 0.3);
  worldUV(bk.geometry, 0.4);
  bk.position.set(-0.24, (h || 0.38) + 0.04, 0.05);
  bk.rotation.y = 0.16;
  g.add(bk);
  const bowl = cyl(0.13, 0.09, 0.07, 18, M.terracotta, 0.4);
  bowl.position.set(0.28, (h || 0.38) + 0.06, -0.02);
  g.add(bowl);
  return g;
}

function diningTable(w, d) {
  const g = new THREE.Group();
  const top = meshOf(roundedBox(w, 0.055, d, 0.018), M.walnut);
  top.position.y = 0.745;
  g.add(top);
  const apron = meshOf(roundedBox(w - 0.3, 0.07, d - 0.3, 0.01), M.darkWood);
  apron.position.y = 0.69;
  g.add(apron);
  [
    [-w / 2 + 0.16, -d / 2 + 0.14],
    [w / 2 - 0.16, -d / 2 + 0.14],
    [-w / 2 + 0.16, d / 2 - 0.14],
    [w / 2 - 0.16, d / 2 - 0.14],
  ].forEach(([x, z]) => {
    const l = cyl(0.036, 0.026, 0.72, 14, M.walnut, 0.6);
    l.position.set(x, 0.36, z);
    g.add(l);
  });
  return g;
}

function console_(w, d, h) {
  const g = new THREE.Group();
  const top = meshOf(roundedBox(w, 0.04, d, 0.012), M.walnut);
  top.position.y = h;
  g.add(top);
  const body = meshOf(roundedBox(w - 0.1, h - 0.16, d - 0.08, 0.01), M.walnut);
  body.position.y = h / 2 + 0.02;
  g.add(body);
  [-0.24, 0.24].forEach((x) => {
    const kn = cyl(0.014, 0.014, 0.03, 10, M.brass, 0.3);
    kn.rotation.z = Math.PI / 2;
    kn.position.set(x, h / 2, d / 2 - 0.03);
    g.add(kn);
  });
  return g;
}

/* ---------- bed ---------- */
function bed(w, l) {
  const g = new THREE.Group();
  const frame = meshOf(roundedBox(w, 0.28, l, 0.03), M.walnut);
  frame.position.y = 0.20;
  g.add(frame);
  const matt = meshOf(roundedBox(w - 0.08, 0.26, l - 0.12, 0.06), M.white);
  matt.position.y = 0.44;
  g.add(matt);
  const duvet = meshOf(roundedBox(w - 0.02, 0.14, l * 0.68, 0.07), M.linen);
  duvet.position.set(0, 0.56, l * 0.14);
  g.add(duvet);
  const fold = meshOf(roundedBox(w - 0.02, 0.06, 0.22, 0.03), M.linen);
  fold.position.set(0, 0.63, -l * 0.19);
  g.add(fold);
  const head = meshOf(roundedBox(w + 0.1, 1.0, 0.09, 0.03), M.linen);
  head.position.set(0, 0.66, -l / 2 - 0.02);
  g.add(head);
  [-1, 1].forEach((s) => {
    const p = cushion(0.60, 0.17, 0.40, M.white, 0.5);
    p.position.set(s * (w / 4), 0.60, -l / 2 + 0.28);
    p.rotation.x = -0.10;
    g.add(p);
    const p2 = cushion(0.44, 0.14, 0.30, M.linen, 0.5);
    p2.position.set(s * (w / 4), 0.72, -l / 2 + 0.34);
    p2.rotation.x = -0.22;
    g.add(p2);
  });
  const throw_ = meshOf(roundedBox(w * 0.5, 0.05, 0.9, 0.02), M.velvet);
  throw_.position.set(w * 0.18, 0.64, l * 0.22);
  throw_.rotation.y = 0.05;
  g.add(throw_);
  return g;
}

function nightstand() {
  const g = new THREE.Group();
  const b = meshOf(roundedBox(0.48, 0.42, 0.42, 0.015), M.walnut);
  b.position.y = 0.21;
  g.add(b);
  const dr = meshOf(roundedBox(0.42, 0.17, 0.02, 0.008), M.walnut);
  dr.position.set(0, 0.29, 0.212);
  g.add(dr);
  const kn = cyl(0.012, 0.012, 0.03, 10, M.brass, 0.3);
  kn.rotation.x = Math.PI / 2;
  kn.position.set(0, 0.29, 0.235);
  g.add(kn);
  [
    [-0.19, -0.16],
    [0.19, -0.16],
    [-0.19, 0.16],
    [0.19, 0.16],
  ].forEach(([x, z]) => {
    const l = cyl(0.013, 0.011, 0.09, 8, M.brass, 0.4);
    l.position.set(x, 0.045, z);
    g.add(l);
  });
  return g;
}

function wardrobe(w, h) {
  const g = new THREE.Group();
  const body = meshOf(roundedBox(w, h, 0.60, 0.012), M.walnut);
  body.position.y = h / 2 + 0.06;
  g.add(body);
  const n = Math.round(w / 0.6);
  for (let i = 0; i < n; i++) {
    const dw = w / n - 0.02;
    const d = meshOf(roundedBox(dw, h - 0.08, 0.03, 0.008), M.walnut);
    d.position.set(-w / 2 + (i + 0.5) * (w / n), h / 2 + 0.06, 0.30);
    g.add(d);
    const hd = cyl(0.011, 0.011, 0.22, 8, M.brass, 0.3);
    hd.position.set(-w / 2 + (i + 0.5) * (w / n) + (i % 2 ? -dw / 2 + 0.06 : dw / 2 - 0.06), h / 2 + 0.06, 0.33);
    g.add(hd);
  }
  return g;
}

/* ---------- kitchen ---------- */
function kitchenRun(len, opts) {
  const g = new THREE.Group();
  const depth = 0.62;
  const cab = meshOf(roundedBox(len, 0.82, depth, 0.008), M.walnut);
  cab.position.set(0, 0.41, 0);
  g.add(cab);
  const top = meshOf(roundedBox(len + 0.02, 0.045, depth + 0.03, 0.008), M.granite);
  top.position.set(0, 0.865, 0.015);
  g.add(top);
  // door fronts + handles
  const n = Math.max(2, Math.round(len / 0.6));
  for (let i = 0; i < n; i++) {
    const dw = len / n - 0.02;
    const d = meshOf(roundedBox(dw, 0.74, 0.02, 0.006), M.walnut);
    d.position.set(-len / 2 + (i + 0.5) * (len / n), 0.44, depth / 2 + 0.005);
    g.add(d);
    const hd = meshOf(new THREE.BoxGeometry(0.16, 0.012, 0.012), M.brass);
    hd.position.set(-len / 2 + (i + 0.5) * (len / n), 0.74, depth / 2 + 0.028);
    hd.castShadow = false;
    g.add(hd);
  }
  // splashback
  const sb = meshOf(roundedBox(len, 0.6, 0.02, 0.004), M.stone);
  sb.position.set(0, 1.19, -depth / 2 + 0.01);
  g.add(sb);
  // sink
  const sink = meshOf(new THREE.BoxGeometry(0.72, 0.02, 0.42), M.steel);
  sink.position.set(opts && opts.sinkAt ? opts.sinkAt : -len / 2 + 0.9, 0.87, 0.02);
  g.add(sink);
  const tap = cyl(0.014, 0.014, 0.30, 10, M.steel, 0.4);
  tap.position.set((opts && opts.sinkAt ? opts.sinkAt : -len / 2 + 0.9), 1.03, -0.16);
  g.add(tap);
  const spout = cyl(0.012, 0.012, 0.16, 10, M.steel, 0.4);
  spout.rotation.x = Math.PI / 2;
  spout.position.set((opts && opts.sinkAt ? opts.sinkAt : -len / 2 + 0.9), 1.18, -0.08);
  g.add(spout);
  // upper cabinets
  const up = meshOf(roundedBox(len, 0.72, 0.34, 0.008), M.walnut);
  up.position.set(0, 1.92, -depth / 2 + 0.17);
  g.add(up);
  for (let i = 0; i < n; i++) {
    const dw = len / n - 0.02;
    const d = meshOf(roundedBox(dw, 0.68, 0.02, 0.006), M.walnut);
    d.position.set(-len / 2 + (i + 0.5) * (len / n), 1.92, -depth / 2 + 0.345);
    g.add(d);
    const hd = meshOf(new THREE.BoxGeometry(0.16, 0.012, 0.012), M.brass);
    hd.position.set(-len / 2 + (i + 0.5) * (len / n), 1.6, -depth / 2 + 0.368);
    hd.castShadow = false;
    g.add(hd);
  }
  // under-cabinet light strip
  const strip = meshOf(new THREE.BoxGeometry(len - 0.1, 0.012, 0.03), M.cove);
  strip.castShadow = false;
  strip.position.set(0, 1.555, -depth / 2 + 0.3);
  g.add(strip);
  return g;
}

function island(len) {
  const g = new THREE.Group();
  const body = meshOf(roundedBox(len, 0.84, 0.9, 0.01), M.walnut);
  body.position.y = 0.42;
  g.add(body);
  const top = meshOf(roundedBox(len + 0.12, 0.05, 1.02, 0.01), M.granite);
  top.position.y = 0.875;
  g.add(top);
  for (let i = 0; i < Math.round(len / 0.7); i++) {
    const d = meshOf(roundedBox(len / Math.round(len / 0.7) - 0.02, 0.76, 0.02, 0.006), M.walnut);
    d.position.set(-len / 2 + (i + 0.5) * (len / Math.round(len / 0.7)), 0.44, 0.45);
    g.add(d);
  }
  return g;
}

/* ---------- lighting fittings ---------- */
function pendant(x, y, z, size) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const cord = cyl(0.006, 0.006, 0.9, 6, M.blackMetal, 0.4);
  cord.position.y = 0.45;
  cord.castShadow = false;
  g.add(cord);
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(size * 0.24, size, size * 0.75, 24, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf2ece1, roughness: 0.85, side: THREE.DoubleSide })
  );
  shade.position.y = -size * 0.38;
  shade.castShadow = true;
  g.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(size * 0.16, 10, 8), M.lamp);
  bulb.position.y = -size * 0.5;
  g.add(bulb);
  scene.add(g);
  return g;
}

function floorLamp(x, z, h) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const base = cyl(0.15, 0.17, 0.03, 20, M.brass, 0.4);
  base.position.y = 0.015;
  g.add(base);
  const stem = cyl(0.016, 0.016, h, 10, M.brass, 0.5);
  stem.position.y = h / 2;
  g.add(stem);
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.22, 0.26, 22, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf6efe2, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffd9a8, emissiveIntensity: 0.25 })
  );
  shade.position.y = h + 0.05;
  shade.castShadow = true;
  g.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), M.lamp);
  bulb.position.y = h + 0.02;
  g.add(bulb);
  scene.add(g);
  return g;
}

function tableLamp(x, y, z) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const base = cyl(0.055, 0.075, 0.24, 14, M.terracotta, 0.35);
  base.position.y = 0.12;
  g.add(base);
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.10, 0.14, 0.16, 18, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xf7f0e2, roughness: 0.9, side: THREE.DoubleSide, emissive: 0xffd9a8, emissiveIntensity: 0.35 })
  );
  shade.position.y = 0.32;
  g.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), M.lamp);
  bulb.position.y = 0.3;
  g.add(bulb);
  scene.add(g);
  return g;
}

/* ---------- soft furnishing ---------- */
function rug(w, d, x, z, y, mat) {
  const g = new THREE.BoxGeometry(w, 0.014, d);
  worldUV(g, TILES[matName(mat || M.rug)] || 1.4);
  const m = meshOf(g, mat || M.rug, { noCast: true });
  m.position.set(x, (y || 0) + 0.014, z);
  m.receiveShadow = true;
  scene.add(m);
  return m;
}

function curtain(x, y, z, w, h, rotY) {
  const seg = 26;
  const g = new THREE.PlaneGeometry(w, h, seg, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = (p.getX(i) + w / 2) / w;
    p.setZ(i, Math.sin(u * Math.PI * 7) * 0.045);
  }
  g.computeVertexNormals();
  worldUV(g, 0.85);
  const m = new THREE.Mesh(g, M.linen);
  m.castShadow = true;
  m.receiveShadow = true;
  m.position.set(x, y + h / 2, z);
  if (rotY) m.rotation.y = rotY;
  scene.add(m);
  return m;
}

/* ---------- plants ---------- */
function plant(x, z, scale, y) {
  const g = new THREE.Group();
  const s = scale || 1;
  g.position.set(x, y || 0, z);
  const pot = cyl(0.17 * s, 0.13 * s, 0.32 * s, 18, M.terracotta, 0.4);
  pot.position.y = 0.16 * s;
  g.add(pot);
  const soil = cyl(0.155 * s, 0.155 * s, 0.02, 16, M.soil, 0.4);
  soil.position.y = 0.31 * s;
  g.add(soil);
  const trunk = cyl(0.018 * s, 0.024 * s, 0.55 * s, 8, M.bark, 0.5);
  trunk.position.y = 0.58 * s;
  g.add(trunk);
  const leafMats = [M.leafCard];
  for (let i = 0; i < 16; i++) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.34 * s, 0.34 * s), leafMats[0]);
    const a = (i / 16) * Math.PI * 2 + Math.random() * 0.5;
    const r = 0.06 + Math.random() * 0.20;
    const hh = 0.62 * s + Math.random() * 0.42 * s;
    card.position.set(Math.cos(a) * r, hh, Math.sin(a) * r);
    card.rotation.set((Math.random() - 0.5) * 1.1, a + Math.PI / 2, (Math.random() - 0.5) * 0.7);
    card.castShadow = false;
    g.add(card);
  }
  scene.add(g);
  return g;
}

/* ---------- wall decoration ---------- */
function artwork(x, y, z, w, h, rotY, kind) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY || 0;
  const fr = meshOf(new THREE.BoxGeometry(w + 0.07, h + 0.07, 0.035), M.brass);
  fr.position.z = -0.018;
  g.add(fr);
  const tex = artCanvas(kind || 'wash', 512, Math.round((512 * h) / w));
  const canvasMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.86, metalness: 0.0 });
  const cv = new THREE.Mesh(new THREE.PlaneGeometry(w, h), canvasMat);
  cv.position.z = 0.003;
  cv.receiveShadow = true;
  g.add(cv);
  scene.add(g);
  return g;
}

function mirror(x, y, z, w, h, rotY) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY || 0;
  const fr = meshOf(new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.03), M.brass);
  g.add(fr);
  const gl = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({ color: 0xb9c3ca, metalness: 1.0, roughness: 0.16, envMapIntensity: 0.85 })
  );
  gl.position.z = 0.017;
  g.add(gl);
  scene.add(g);
  return g;
}

/* ---------- openings ---------- */
function glazing(cx, cy, cz, w, h, rotY, cols, rows) {
  const g = new THREE.Group();
  g.position.set(cx, cy, cz);
  if (rotY) g.rotation.y = rotY;
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.glass);
  pane.renderOrder = 2;
  g.add(pane);
  const frameT = 0.045;
  const mk = (ww, hh, x, y) => {
    const b = meshOf(new THREE.BoxGeometry(ww, hh, 0.06), M.blackMetal, { noCast: true });
    b.position.set(x, y, 0);
    g.add(b);
  };
  mk(w, frameT, 0, h / 2);
  mk(w, frameT, 0, -h / 2);
  mk(frameT, h, -w / 2, 0);
  mk(frameT, h, w / 2, 0);
  for (let i = 1; i < (cols || 1); i++) mk(frameT * 0.7, h, -w / 2 + (i * w) / (cols || 1), 0);
  for (let j = 1; j < (rows || 1); j++) mk(w, frameT * 0.7, 0, -h / 2 + (j * h) / (rows || 1));
  scene.add(g);
  return g;
}

function doorLeaf(x, z, w, h, rotY, mat) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rotY || 0;
  const panel = meshOf(roundedBox(w, h, 0.045, 0.008), mat || M.walnut);
  panel.position.y = h / 2;
  g.add(panel);
  // recessed panels for relief
  const inset = meshOf(roundedBox(w - 0.16, h * 0.34, 0.012, 0.006), mat || M.walnut);
  inset.position.set(0, h * 0.68, 0.026);
  g.add(inset);
  const inset2 = meshOf(roundedBox(w - 0.16, h * 0.34, 0.012, 0.006), mat || M.walnut);
  inset2.position.set(0, h * 0.28, 0.026);
  g.add(inset2);
  const handle = cyl(0.012, 0.012, 0.11, 10, M.brass, 0.3);
  handle.rotation.x = Math.PI / 2;
  handle.position.set(w / 2 - 0.09, 1.02, 0.05);
  handle.castShadow = false;
  g.add(handle);
  scene.add(g);
  return g;
}

/* ---------- skirting and coves ---------- */
function skirting(x1, z1, x2, z2, lvlY, t) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const g = new THREE.BoxGeometry(len, 0.09, t || 0.018);
  worldUV(g, 1.0);
  const m = meshOf(g, M.white, { noCast: true });
  m.position.set((x1 + x2) / 2, (lvlY || 0) + 0.045, (z1 + z2) / 2);
  m.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
  scene.add(m);
  return m;
}
/* ============================================================
   BUILDING A — the house
   envelope taken from the CAD elevation (FACE_R2000):
   width 40.11 dxf units = 13.37 m, ground storey 4.467 m,
   three upper storeys at 3.177 m, arcade of two arches at the
   ground floor, balconies on both flanks, mashrabiya screens.
   ============================================================ */

const A = {
  W: 13.37,
  D: 12.0,
  f0: 0,
  f1: 4.467,
  f2: 7.644,
  f3: 10.821,
  roof: 13.998,
  parapet: 16.8,
  extT: 0.32,
  intT: 0.13,
  loggia: 2.2,
};
const AF = -A.D; // back wall z
const AY = 0; // ground floor level

/* ---- foundation + ground slab ---- */
{
  const g = new THREE.BoxGeometry(A.W + 0.6, 0.5, A.D + 0.6);
  worldUV(g, 2.0);
  const m = meshOf(g, M.concrete, { noCast: true });
  // top sits 3 cm under the floor finish: two surfaces at the same height
  // fight for the depth test, and that is the flicker he saw at floor level
  m.position.set(A.W / 2, -0.28, AF / 2);
  scene.add(m);
}

/* ---- ground floor floor finish (stone) ---- */
{
  const g = new THREE.BoxGeometry(A.W, 0.06, A.D);
  worldUV(g, TILES.floorStone);
  const m = meshOf(g, M.floorStone, { noCast: true });
  m.position.set(A.W / 2, -0.03, AF / 2);
  m.receiveShadow = true;
  scene.add(m);
}

/* ---- loggia floor (two steps up from the garden) ---- */
{
  const g = new THREE.BoxGeometry(A.W, 0.20, A.loggia);
  worldUV(g, 1.4);
  const m = meshOf(g, M.travertine, { noCast: true });
  m.position.set(A.W / 2, 0.10 - 0.0, -A.loggia / 2);
  scene.add(m);
}

/* ---- front facade: two great arches ---- */
const FRONT_ARCHES = [
  { u0: 0.40, u1: 6.35, spring: 2.45, crown: 4.05, arch: true },
  { u0: 7.02, u1: 12.97, spring: 2.45, crown: 4.05, arch: true },
];
addWall(0, 0, A.W, 0, A.extT, A.f1, FRONT_ARCHES, M.stucco, 0, { lvl: 0 });

/* ---- loggia side walls ---- */
addWall(0, 0, 0, -A.loggia, A.extT, A.f1, [], M.stucco, 0, { lvl: 0 });
addWall(A.W, 0, A.W, -A.loggia, A.extT, A.f1, [], M.stucco, 0, { lvl: 0 });

/* ---- house front wall behind the loggia (entrance + study windows) ---- */
const INNER_FRONT = [
  { u0: 5.55, u1: 7.35, v0: 0, v1: 2.75 }, // entrance double door
  { u0: 1.05, u1: 3.15, v0: 0.85, v1: 2.55 }, // study window
  { u0: 9.95, u1: 11.55, v0: 0.85, v1: 2.55 }, // stair lobby window
];
addWall(0, -A.loggia, A.W, -A.loggia, A.extT, A.f1, INNER_FRONT, M.stucco, 0, { lvl: 0 });
glazing(2.10, 1.70, -A.loggia + 0.02, 2.06, 1.66, 0, 3, 1);
glazing(10.75, 1.70, -A.loggia + 0.02, 1.56, 1.66, 0, 2, 1);
doorLeaf(5.57, -A.loggia + 0.04, 0.88, 2.72, 0, M.walnut);
doorLeaf(7.33, -A.loggia + 0.04, 0.88, 2.72, 0, M.walnut);

/* ---- back wall with garden glazing ---- */
const BACK_OPEN = [
  { u0: 1.10, u1: 6.30, v0: 0.10, v1: 2.75 }, // living: full height glass
  { u0: 8.20, u1: 12.30, v0: 0.10, v1: 2.75 }, // kitchen/dining glass
];
addWall(0, AF, A.W, AF, A.extT, A.f1, BACK_OPEN, M.stucco, 0, { lvl: 0 });
glazing(3.70, 1.45, AF + 0.03, 5.16, 2.62, 0, 4, 2);
glazing(10.25, 1.45, AF + 0.03, 4.06, 2.62, 0, 3, 2);

/* ---- side walls ---- */
addWall(0, 0, 0, AF, A.extT, A.f1, [], M.stucco, 0, { lvl: 0 });
addWall(A.W, 0, A.W, AF, A.extT, A.f1, [], M.stucco, 0, { lvl: 0 });

/* ---- ground floor ceiling / first floor slab ---- */
function slabWithHole(x0, z0, x1, z1, y, holes, mat, tile) {
  const s = new THREE.Shape();
  s.moveTo(x0, z0);
  s.lineTo(x1, z0);
  s.lineTo(x1, z1);
  s.lineTo(x0, z1);
  s.lineTo(x0, z0);
  (holes || []).forEach((h) => {
    const p = new THREE.Path();
    p.moveTo(h[0], h[1]);
    p.lineTo(h[2], h[1]);
    p.lineTo(h[2], h[3]);
    p.lineTo(h[0], h[3]);
    p.lineTo(h[0], h[1]);
    s.holes.push(p);
  });
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.22, bevelEnabled: false, curveSegments: 4 });
  g.rotateX(Math.PI / 2);
  g.translate(0, y + 0.22, 0);
  worldUV(g, tile || 2.0);
  const m = meshOf(g, mat || M.plaster);
  scene.add(m);
  return m;
}

const STAIR_HOLE = [11.52, -5.98, 13.16, -3.84];
slabWithHole(0, 0, A.W, AF, A.f1 - 0.22, [STAIR_HOLE], M.plaster, 2.2);

/* ---- soffit of the loggia (a coffered ceiling outside the door) ---- */
{
  const g = new THREE.BoxGeometry(A.W - 0.1, 0.10, A.loggia - 0.05);
  worldUV(g, 1.2);
  const m = meshOf(g, M.stucco, { noCast: true });
  m.position.set(A.W / 2, A.f1 - 0.10, -A.loggia / 2);
  scene.add(m);
}

/* ---- interior walls, ground floor ---- */
const IW = A.intT;
function iwall(x1, z1, x2, z2, h, openings, mat) {
  addWall(x1, z1, x2, z2, IW, h, openings || [], mat || M.plaster, A.f0, { lvl: 0 });
}

// study / hall divider
addWall(4.45, -A.loggia, 4.45, -6.0, IW, A.f1, [{ u0: 1.25, u1: 2.15, v0: 0, v1: 2.25 }], M.plaster, A.f0, { lvl: 0 });
// hall / stair-strip divider
addWall(9.90, -A.loggia, 9.90, -6.0, IW, A.f1, [{ u0: 0.35, u1: 1.45, v0: 0, v1: 2.45 }], M.plaster, A.f0, { lvl: 0 });
// front band / back band divider
addWall(0.0, -6.0, A.W, -6.0, IW, A.f1, [
  { u0: 0.55, u1: 4.0, v0: 0, v1: 2.9 },   // study -> living
  { u0: 4.85, u1: 7.4, v0: 0, v1: 3.0 },   // hall -> living wide opening
  { u0: 9.9, u1: 12.7, v0: 0, v1: 2.6 },   // hall -> kitchen
], M.plaster, A.f0, { lvl: 0 });
// living / kitchen divider
addWall(7.60, -6.0, 7.60, AF, IW, A.f1, [{ u0: 0.0, u1: 2.45, v0: 0, v1: 3.0 }], M.plaster, A.f0, { lvl: 0 });

/* ---- ceiling detail: cove + downlights on the ground floor ---- */
function cove(x0, z0, x1, z1, y) {
  const w = Math.abs(x1 - x0), d = Math.abs(z1 - z0);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const g = new THREE.BoxGeometry(w, 0.05, d);
  const m = meshOf(g, M.plaster, { noCast: true });
  m.position.set(cx, y - 0.30, cz);
  scene.add(m);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(w - 0.12, 0.03, d - 0.12), M.cove);
  strip.position.set(cx, y - 0.325, cz);
  strip.castShadow = false;
  scene.add(strip);
}
cove(4.55, -6.1, 9.8, -2.4, A.f1);
cove(0.2, -11.6, 7.5, -6.1, A.f1);
cove(9.5, -11.6, 13.2, -6.1, A.f1);

/* ---- upper storeys: the drawn facade ---- */
const UPPER_WIN = [
  { u0: 0.55, u1: 2.62, v0: 0.95, v1: 2.62 },
  { u0: 3.33, u1: 4.35, v0: 0.63, v1: 2.62 },
  { u0: 9.02, u1: 10.04, v0: 0.63, v1: 2.62 },
  { u0: 10.75, u1: 12.82, v0: 0.95, v1: 2.62 },
];
const STOREYS = [
  { y: A.f1, h: A.f2 - A.f1 },
  { y: A.f2, h: A.f3 - A.f2 },
  { y: A.f3, h: A.roof - A.f3 },
];

// solid volume behind the upper facade so the house reads as built, not hollow
STOREYS.forEach((s, i) => {
  if (i === 0) return; // first floor is real
  const g = new THREE.BoxGeometry(A.W, s.h, A.D);
  worldUV(g, 2.4);
  const m = meshOf(g, M.plasterCool, { noCast: true });
  m.position.set(A.W / 2, s.y + s.h / 2, AF / 2);
  scene.add(m);
});

const BALC_DOOR = [{ u0: 0.45, u1: 2.05, v0: 0, v1: 2.35 }];
STOREYS.forEach((s, si) => {
  const sideOpen = si === 0 ? BALC_DOOR : [];
  // front
  addWall(0, 0, A.W, 0, A.extT, s.h, UPPER_WIN, M.stucco, s.y, { noCollide: true });
  // back
  addWall(0, AF, A.W, AF, A.extT, s.h, UPPER_WIN, M.stucco, s.y, { noCollide: true });
  // sides
  addWall(0, 0, 0, AF, A.extT, s.h, sideOpen, M.stucco, s.y, { noCollide: true });
  addWall(A.W, 0, A.W, AF, A.extT, s.h, sideOpen, M.stucco, s.y, { noCollide: true });
  if (si === 0) {
    glazing(0.03, s.y + 1.18, -1.25, 1.6, 2.32, Math.PI / 2, 2, 2);
    glazing(A.W - 0.03, s.y + 1.18, -1.25, 1.6, 2.32, Math.PI / 2, 2, 2);
  }
  // glazing: a drawn glass face, so a window reads as a window and not a hole.
  // A flat metalness-0.9 plane with no map turned every first-floor window into
  // a black rectangle from the courtyard, which reads as a missing wall.
  const glassFace = (() => {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0.00, '#b3c5d0');
    grd.addColorStop(0.20, '#8b9ca7');
    grd.addColorStop(0.44, '#63707a');
    grd.addColorStop(0.70, '#454e56');
    grd.addColorStop(1.00, '#2e353b');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 256);
    // the sky, reflected as a slanted band across the upper half
    g.save(); g.translate(64, 82); g.rotate(-0.5);
    const band = g.createLinearGradient(-120, 0, 120, 0);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.45, 'rgba(255,255,255,0.20)');
    band.addColorStop(0.55, 'rgba(255,255,255,0.20)');
    band.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = band; g.fillRect(-150, -44, 300, 88); g.restore();
    // a hint of the room behind: floor and the top of a wall
    g.fillStyle = 'rgba(216,199,172,0.15)';
    g.fillRect(0, 214, 128, 42);
    g.fillStyle = 'rgba(255,247,233,0.09)';
    g.fillRect(0, 196, 128, 8);
    // frame and mullions
    g.strokeStyle = 'rgba(247,243,236,0.93)'; g.lineWidth = 7;
    g.strokeRect(3.5, 3.5, 121, 249);
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(64, 4); g.lineTo(64, 252); g.stroke();
    g.beginPath(); g.moveTo(4, 150); g.lineTo(124, 150); g.stroke();
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  })();
  const darkGlass = new THREE.MeshStandardMaterial({
    map: glassFace, color: 0x7e878f, metalness: 0.30, roughness: 0.16, envMapIntensity: 1.1,
  });
  const innerGlass = M.glass;
  UPPER_WIN.forEach((w) => {
    const ww = w.u1 - w.u0, hh = w.v1 - w.v0;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(ww, hh), darkGlass);
    m.position.set((w.u0 + w.u1) / 2, s.y + (w.v0 + w.v1) / 2, 0.02);
    scene.add(m);
    const m2 = m.clone();
    m2.material = innerGlass; // from inside, the opening shows sky, not the drawn face
    m2.position.z = AF - 0.02;
    m2.rotation.y = Math.PI;
    scene.add(m2);
    // stone surround
    const sur = meshOf(new THREE.BoxGeometry(ww + 0.14, 0.07, 0.08), M.travertine, { noCast: true });
    sur.position.set((w.u0 + w.u1) / 2, s.y + w.v1 + 0.02, -0.02);
    scene.add(sur);
    // jambs and sill, so the opening has depth instead of being a hole in a wall
    [-1, 1].forEach((sgn) => {
      const j = meshOf(new THREE.BoxGeometry(0.07, hh + 0.07, 0.09), M.travertine, { noCast: true });
      j.position.set((w.u0 + w.u1) / 2 + sgn * (ww / 2 + 0.02), s.y + (w.v0 + w.v1) / 2 + 0.02, -0.02);
      scene.add(j);
    });
    const sill = meshOf(new THREE.BoxGeometry(ww + 0.14, 0.06, 0.10), M.travertine, { noCast: true });
    sill.position.set((w.u0 + w.u1) / 2, s.y + w.v0 - 0.03, -0.03);
    scene.add(sill);
  });
});

/* ---- parapet and roof crown ---- */
{
  const g = new THREE.BoxGeometry(A.W + 0.3, 0.55, A.D + 0.3);
  worldUV(g, 2.0);
  const m = meshOf(g, M.travertine);
  m.position.set(A.W / 2, A.roof + 0.27, AF / 2);
  scene.add(m);
  const cap = meshOf(new THREE.BoxGeometry(A.W + 0.5, 0.10, A.D + 0.5), M.stucco, { noCast: true });
  cap.position.set(A.W / 2, A.roof + 0.60, AF / 2);
  scene.add(cap);
  // the roof pavilion drawn at the crown
  const pav = new THREE.Group();
  const body = meshOf(new THREE.BoxGeometry(3.6, 1.9, 2.6), M.stucco);
  body.position.set(0, 0.95, 0);
  pav.add(body);
  const roofp = meshOf(new THREE.BoxGeometry(4.0, 0.22, 3.0), M.travertine);
  roofp.position.set(0, 2.0, 0);
  pav.add(roofp);
  pav.position.set(A.W / 2, A.roof + 0.65, AF / 2 - 0.4);
  scene.add(pav);
}

/* ---- balconies with mashrabiya on both flanks ---- */
function mashrabiya(cx, cy, cz, w, h, rotY) {
  const g = new THREE.Group();
  g.position.set(cx, cy, cz);
  if (rotY) g.rotation.y = rotY;
  const frame = meshOf(roundedBox(w, h, 0.07, 0.01), M.darkWood);
  frame.position.y = h / 2;
  g.add(frame);
  const cols = Math.max(3, Math.round(w / 0.085));
  for (let i = 0; i < cols; i++) {
    const x = -w / 2 + (i + 0.5) * (w / cols);
    const s = cyl(0.017, 0.017, h - 0.08, 6, M.darkWood, 0.4);
    s.position.set(x, h / 2, 0.045);
    s.castShadow = false;
    g.add(s);
  }
  for (let j = 1; j < 4; j++) {
    const r = meshOf(new THREE.BoxGeometry(w, 0.02, 0.02), M.darkWood, { noCast: true });
    r.position.set(0, (j * h) / 4, 0.05);
    g.add(r);
  }
  scene.add(g);
  return g;
}

function balcony(side, y) {
  const x0 = side < 0 ? -1.35 : A.W;
  const x1 = side < 0 ? 0 : A.W + 1.35;
  const g = new THREE.BoxGeometry(1.35, 0.24, 2.4);
  worldUV(g, 1.6);
  const m = meshOf(g, M.travertine);
  m.position.set((x0 + x1) / 2, y + 0.12, -1.2);
  scene.add(m);
  // parapet on the outer face
  const p = meshOf(new THREE.BoxGeometry(0.10, 1.0, 2.4), M.travertine);
  p.position.set(side < 0 ? x0 + 0.05 : x1 - 0.05, y + 0.72, -1.2);
  scene.add(p);
  mashrabiya(side < 0 ? x0 + 0.06 : x1 - 0.06, y + 1.2, -1.2, 2.4, 1.55, side < 0 ? Math.PI / 2 : -Math.PI / 2);
  // side rails
  [0, 1].forEach((k) => {
    const r = meshOf(new THREE.BoxGeometry(1.35, 0.9, 0.08), M.travertine);
    r.position.set((x0 + x1) / 2, y + 0.68, k ? -2.36 : -0.04);
    scene.add(r);
  });
}
balcony(-1, A.f1);
balcony(1, A.f1);
balcony(-1, A.f2);
balcony(1, A.f2);
balcony(-1, A.f3);
balcony(1, A.f3);
/* ============================================================
   the stair has its own room, east of the hall:
   entry landing, nine treads up, quarter landing, nine back
   ============================================================ */

const RISER = A.f1 / 20;
const TREAD = 0.235;
const SW = { x0: 9.98, x1: 13.18, z0: -2.38, z1: -5.98 };
const FA = { x0: 9.98, x1: 11.52, zStart: -3.20, n: 9 };
const FB = { x0: 11.60, x1: 13.14, zStart: -5.98, n: 9 };
const LANDY = 10 * RISER;

function stepBox(x, z, w, d, top, mat) {
  const h = top;
  const g = new THREE.BoxGeometry(w, h, d);
  worldUV(g, 1.4);
  const m = meshOf(g, mat || M.stone);
  m.position.set(x, h / 2, z);
  scene.add(m);
  return m;
}

/* flight A: down the east-west axis, rising north to south */
for (let i = 0; i < FA.n; i++) {
  const zc = FA.zStart - i * TREAD - TREAD / 2;
  stepBox((FA.x0 + FA.x1) / 2, zc, FA.x1 - FA.x0, TREAD, (i + 1) * RISER);
}
/* quarter landing */
stepBox((SW.x0 + SW.x1) / 2, (FA.zStart - FA.n * TREAD + SW.z1) / 2,
  SW.x1 - SW.x0, Math.abs(SW.z1 - (FA.zStart - FA.n * TREAD)), LANDY);
/* flight B: back north, arriving on the first floor */
for (let i = 0; i < FB.n; i++) {
  const zc = FB.zStart + i * TREAD + TREAD / 2;
  stepBox((FB.x0 + FB.x1) / 2, zc, FB.x1 - FB.x0, TREAD, LANDY + (i + 1) * RISER);
}

/* balustrades */
function balPanel(x0, z0, x1, z1, yBase, yTop) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(len, yTop - yBase), M.glass);
  p.position.set((x0 + x1) / 2, (yBase + yTop) / 2, (z0 + z1) / 2);
  p.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  scene.add(p);
  const r = cyl(0.021, 0.021, len, 10, M.brass, 0.4);
  r.rotation.z = Math.PI / 2;
  const hd = new THREE.Group();
  hd.position.set((x0 + x1) / 2, yTop, (z0 + z1) / 2);
  hd.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  hd.add(r);
  scene.add(hd);
  WALLSEGS.push({ x1: x0, z1: z0, x2: x1, z2: z1, r: 0.05, lvl: 0, y0: yBase, y1: yTop });
}
for (let i = 0; i < FA.n; i++) {
  const z = FA.zStart - i * TREAD;
  balPanel(FA.x0, z, FA.x0, z - TREAD, (i + 1) * RISER, (i + 1) * RISER + 0.95);
}
for (let i = 0; i < FB.n; i++) {
  const z = FB.zStart + i * TREAD;
  balPanel(FB.x0, z, FB.x0, z + TREAD, LANDY + (i + 1) * RISER, LANDY + (i + 1) * RISER + 0.95);
}

/* walkable ramps */
STAIRZONES.push({
  x0: FA.x0, x1: FA.x1, z0: FA.zStart - FA.n * TREAD, z1: FA.zStart,
  dir: 'z', from: FA.zStart, to: FA.zStart - FA.n * TREAD, y0: 0, y1: 9 * RISER, lvl: 0,
});
STAIRZONES.push({
  x0: SW.x0, x1: SW.x1, z0: SW.z1, z1: FA.zStart - FA.n * TREAD, flat: LANDY, lvl: 0,
});
STAIRZONES.push({
  x0: FB.x0, x1: FB.x1, z0: FB.zStart, z1: FB.zStart + FB.n * TREAD,
  dir: 'z', from: FB.zStart, to: FB.zStart + FB.n * TREAD, y0: LANDY, y1: A.f1, lvl: 0,
});

/* a pendant over the stairwell so it reads as a room of its own */
pendant((SW.x0 + SW.x1) / 2, A.f1 - 0.55, (SW.z0 + SW.z1) / 2, 0.34);
/* ============================================================
   ground floor interior
   ============================================================ */

function place(obj, x, y, z, ry) {
  obj.position.set(x, y || 0, z);
  if (ry) obj.rotation.y = ry;
  scene.add(obj);
  return obj;
}

/* ---------- entrance loggia ---------- */
{
  // doormat
  const mat_ = meshOf(new THREE.BoxGeometry(1.9, 0.02, 0.8), M.rug, { noCast: true });
  mat_.position.set(A.W / 2, 0.21, -1.55);
  scene.add(mat_);
  // lanterns hanging in each arch
  pendant(3.4, 4.0, -1.1, 0.30);
  pendant(10.0, 4.0, -1.1, 0.30);
  plant(1.15, -1.75, 1.15, 0.2);
  plant(12.2, -1.75, 1.15, 0.2);
  roomLight(3.4, 3.4, -1.1, 6, 0xffc98a, 7);
  roomLight(10.0, 3.4, -1.1, 6, 0xffc98a, 7);
}

/* ---------- dining room (front left) ---------- */
{
  const cx = 2.28, cz = -4.1;
  rug(3.5, 3.2, cx, cz, 0);
  const t = diningTable(2.1, 1.0);
  place(t, cx, 0, cz);
  const seats = [
    [-0.62, -0.78, 0], [0.62, -0.78, 0], [-0.62, 0.78, Math.PI], [0.62, 0.78, Math.PI],
  ];
  seats.forEach(([dx, dz, ry]) => {
    place(diningChair(), cx + dx, 0, cz + dz, ry);
  });
  // sideboard against the back wall
  const sb = console_(1.7, 0.42, 0.78);
  place(sb, cx, 0, -5.72);
  artwork(cx, 1.75, -5.90, 1.35, 0.95, 0, 'wash');
  // bowl on the table
  const bowl = cyl(0.15, 0.1, 0.08, 20, M.terracotta, 0.35);
  bowl.position.set(cx, 0.82, cz);
  scene.add(bowl);
  pendant(cx, A.f1 - 0.06, cz, 0.42);
  roomLight(cx, A.f1 - 0.9, cz, 11, 0xffc286, 8);
  contact(cx, cz, 4.4, 3.6, 0, 0.35);
  // door frame to the hall
  const fr = meshOf(new THREE.BoxGeometry(0.08, 2.55, 2.3), M.walnut, { noCast: true });
  fr.position.set(4.45, 1.27, -4.15);
  scene.add(fr);
}

/* ---------- hall ---------- */
{
  // console and mirror on the front wall
  const c = console_(1.5, 0.38, 0.8);
  place(c, 4.95, 0, -2.55, Math.PI);
  mirror(4.95, 1.55, -2.40, 0.95, 1.15, 0);
  rug(2.6, 3.4, 6.9, -4.3, 0);
  pendant(6.9, A.f1 - 0.1, -4.1, 0.46);
  roomLight(6.9, A.f1 - 1.0, -4.1, 13, 0xffc286, 9);
  roomLight(5.0, 2.2, -2.9, 3.5, 0xffc286, 5);
  plant(4.75, -5.6, 1.25);
}

/* ---------- living room (back left) ---------- */
{
  const cz = -8.9;
  rug(4.6, 3.4, 3.6, cz, 0, M.rugWarm);
  const s = sofa(2.6, M.linen);
  place(s, 3.6, 0, cz - 1.45, 0);
  contact(3.6, cz - 1.45, 3.0, 1.5, 0, 0.5);
  const ct = coffeeTable(1.3, 0.72, 0.40);
  place(ct, 3.6, 0, cz + 0.05);
  contact(3.6, cz + 0.05, 1.7, 1.1, 0, 0.4);
  const a1 = armchair(M.linen);
  place(a1, 1.35, 0, cz + 0.9, Math.PI * 0.72);
  const a2 = armchair(M.leather);
  place(a2, 5.85, 0, cz + 0.9, -Math.PI * 0.72);
  contact(1.35, cz + 0.9, 1.3, 1.3, 0, 0.45);
  contact(5.85, cz + 0.9, 1.3, 1.3, 0, 0.45);
  floorLamp(1.05, cz - 1.5, 1.55);
  roomLight(1.05, 1.9, cz - 1.5, 4.5, 0xffc98a, 5);
  // sideboard on the west wall
  const sb = console_(2.0, 0.45, 0.72);
  place(sb, 0.42, 0, -10.0, Math.PI / 2);
  artwork(0.30, 1.85, -10.0, 1.5, 0.95, Math.PI / 2, 'deep');
  // curtains and a plant at the garden glazing
  curtain(1.55, 0, AF + 0.34, 0.95, A.f1 - 0.15);
  curtain(5.85, 0, AF + 0.34, 0.95, A.f1 - 0.15);
  plant(6.9, -11.2, 1.5);
  plant(0.95, -6.55, 1.1);
  pendant(3.6, A.f1 - 0.12, cz + 0.2, 0.5);
  roomLight(3.6, A.f1 - 1.0, cz, 16, 0xffc286, 11);
  roomLight(2.0, 2.0, -11.0, 6, 0xffd0a0, 7);
  // skirting
  skirting(0.2, -6.12, 0.2, -11.8, 0);
  skirting(0.2, -11.8, 7.4, -11.8, 0);
}

/* ---------- kitchen (back right) ---------- */
{
  const run = kitchenRun(5.4, { sinkAt: 1.4 });
  place(run, 12.86, 0, -8.9, -Math.PI / 2);
  const isl = island(2.4);
  place(isl, 11.15, 0, -8.9, -Math.PI / 2);
  contact(12.86, -8.9, 0.9, 5.6, 0, 0.4);
  contact(11.15, -8.9, 1.2, 2.7, 0, 0.4);
  // stools
  [0, 1].forEach((i) => {
    const st = new THREE.Group();
    const seat = cyl(0.19, 0.19, 0.07, 18, M.leather, 0.4);
    seat.position.y = 0.66;
    st.add(seat);
    const pole = cyl(0.028, 0.028, 0.63, 10, M.brass, 0.4);
    pole.position.y = 0.33;
    st.add(pole);
    const foot = cyl(0.17, 0.17, 0.03, 16, M.brass, 0.4);
    foot.position.y = 0.015;
    st.add(foot);
    place(st, 10.35, 0, -7.7 - i * 1.2);
  });
  pendant(11.15, A.f1 - 0.12, -7.7, 0.34);
  pendant(11.15, A.f1 - 0.12, -10.1, 0.34);
  roomLight(11.4, A.f1 - 1.1, -8.9, 14, 0xffc286, 9);
  roomLight(12.6, 1.75, -9.4, 3.0, 0xffe0b8, 3.5);
  plant(9.75, -11.3, 1.2);
}

/* ---------- the stair room gets its own light ---------- */
roomLight(11.6, 3.4, -4.2, 9, 0xffc98a, 6);
/* ============================================================
   first floor
   ============================================================ */

const F1 = A.f1;
const LW = 0.13;

/* ---- timber floor with the stair opening ---- */
{
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(A.W, 0);
  s.lineTo(A.W, AF);
  s.lineTo(0, AF);
  s.lineTo(0, 0);
  const h = new THREE.Path();
  h.moveTo(STAIR_HOLE[0], STAIR_HOLE[1]);
  h.lineTo(STAIR_HOLE[2], STAIR_HOLE[1]);
  h.lineTo(STAIR_HOLE[2], STAIR_HOLE[3]);
  h.lineTo(STAIR_HOLE[0], STAIR_HOLE[3]);
  h.lineTo(STAIR_HOLE[0], STAIR_HOLE[1]);
  s.holes.push(h);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  g.translate(0, F1 + 0.02, 0);
  worldUV(g, TILES.wood);
  const m = meshOf(g, M.wood, { noCast: true });
  scene.add(m);
}

/* ---- first floor walls ---- */
function w1(x1, z1, x2, z2, openings, h) {
  addWall(x1, z1, x2, z2, LW, h || A.f2 - A.f1, openings || [], M.plaster, F1, { lvl: 1 });
}
w1(4.45, -A.loggia, 4.45, -6.0, [{ u0: 1.3, u1: 2.2, v0: 0, v1: 2.2 }]);
w1(9.90, -A.loggia, 9.90, -6.0, [{ u0: 1.2, u1: 2.1, v0: 0, v1: 2.2 }]);
addWall(0.0, -6.0, A.W, -6.0, LW, A.f2 - A.f1, [
  { u0: 1.5, u1: 2.4, v0: 0, v1: 2.2 },    // master door
  { u0: 7.45, u1: 9.9, v0: 0, v1: 2.45 },  // corridor opening
  { u0: 9.95, u1: 11.05, v0: 0, v1: 2.45 },// landing -> corridor
  { u0: 11.7, u1: 12.6, v0: 0, v1: 2.2 },  // bathroom door
], M.plaster, F1, { lvl: 1 });
w1(7.60, -6.0, 7.60, AF, [{ u0: 0.55, u1: 1.45, v0: 0, v1: 2.2 }]);
w1(9.90, -6.0, 9.90, AF, [{ u0: 0.6, u1: 1.5, v0: 0, v1: 2.2 }]);

/* ---- landing balustrade around the stair opening ---- */
{
  const rail1 = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.95), M.glass);
    p.position.set((x0 + x1) / 2, F1 + 0.48, (z0 + z1) / 2);
    p.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    scene.add(p);
    const r = cyl(0.022, 0.022, len, 10, M.brass, 0.4);
    r.rotation.z = Math.PI / 2;
    const hd = new THREE.Group();
    hd.position.set((x0 + x1) / 2, F1 + 0.96, (z0 + z1) / 2);
    hd.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
    hd.add(r);
    scene.add(hd);
    WALLSEGS.push({ x1: x0, z1: z0, x2: x1, z2: z1, r: 0.05, lvl: 1, y0: F1, y1: F1 + 1.0 });
  };
  rail1(STAIR_HOLE[0], STAIR_HOLE[1], STAIR_HOLE[0], STAIR_HOLE[3] + 0.1);
  rail1(STAIR_HOLE[0], STAIR_HOLE[3], STAIR_HOLE[2], STAIR_HOLE[3]);
}

/* ---- ceilings: cove detail on the first floor ---- */
cove(0.2, -5.9, 7.45, -2.35, A.f2);
cove(0.2, -11.85, 7.45, -6.1, A.f2);
cove(9.95, -11.85, 13.2, -6.1, A.f2);

/* ---- skirting ---- */
skirting(0.2, -2.35, 0.2, -5.9, F1);
skirting(0.2, -5.9, 4.4, -5.9, F1);
skirting(0.2, -6.15, 0.2, -11.8, F1);
skirting(7.7, -6.15, 7.7, -11.8, F1);

/* ---------- master bedroom (back left) ---------- */
{
  const cz = -9.2;
  rug(3.6, 3.0, 3.2, cz, F1);
  const b = bed(1.85, 2.1);
  place(b, 3.2, F1, cz - 1.5);
  contact(3.2, cz - 1.5, 2.4, 2.6, F1, 0.5);
  const n1 = nightstand();
  place(n1, 1.95, F1, cz - 2.35);
  const n2 = nightstand();
  place(n2, 4.45, F1, cz - 2.35);
  tableLamp(1.95, F1 + 0.44, cz - 2.35);
  tableLamp(4.45, F1 + 0.44, cz - 2.35);
  roomLight(3.2, F1 + 1.9, cz - 2.0, 4, 0xffc98a, 4.5);
  const wd = wardrobe(2.6, 2.25);
  place(wd, 6.2, F1, -11.6, 0);
  const a = armchair(M.velvet);
  place(a, 1.2, F1, cz + 1.5, Math.PI * 0.62);
  contact(1.2, cz + 1.5, 1.3, 1.3, F1, 0.45);
  floorLamp(0.75, cz + 2.2, 1.5);
  artwork(0.36, F1 + 1.7, -9.0, 1.4, 1.0, Math.PI / 2, 'wash');
  curtain(0.9, F1, -11.55, 0.9, A.f2 - F1 - 0.1);
  curtain(6.1, F1, -11.55, 0.9, A.f2 - F1 - 0.1);
  pendant(3.2, A.f2 - 0.15, cz + 0.6, 0.44);
  roomLight(3.2, A.f2 - 1.1, cz + 0.6, 13, 0xffc286, 9);
  plant(0.9, -11.3, 1.35, F1);
}

/* ---------- bedroom 2 (front left) ---------- */
{
  const cz = -4.2;
  rug(2.6, 2.4, 2.3, cz + 0.3, F1);
  const b = bed(1.5, 2.0);
  place(b, 2.3, F1, cz - 0.7);
  contact(2.3, cz - 0.7, 2.0, 2.4, F1, 0.45);
  const n = nightstand();
  place(n, 1.35, F1, cz - 1.5);
  tableLamp(1.35, F1 + 0.44, cz - 1.5);
  const wd = wardrobe(1.6, 2.2);
  place(wd, 3.7, F1, -5.85, 0);
  artwork(2.3, F1 + 1.7, -2.42, 0.9, 1.1, 0, 'line');
  curtain(0.62, F1, -2.42, 0.8, A.f2 - F1 - 0.1);
  pendant(2.3, A.f2 - 0.15, cz + 0.6, 0.36);
  roomLight(2.3, A.f2 - 1.0, cz + 0.4, 9, 0xffc286, 7);
}

/* ---------- bedroom 3 (front centre) ---------- */
{
  const cz = -4.1;
  rug(2.8, 2.4, 7.1, cz + 0.2, F1);
  const b = bed(1.5, 2.0);
  place(b, 7.1, F1, cz - 0.8);
  contact(7.1, cz - 0.8, 2.0, 2.4, F1, 0.45);
  const n = nightstand();
  place(n, 6.15, F1, cz - 1.6);
  tableLamp(6.15, F1 + 0.44, cz - 1.6);
  const wd = wardrobe(1.8, 2.2);
  place(wd, 9.2, F1, -4.2, -Math.PI / 2);
  artwork(7.1, F1 + 1.7, -2.42, 0.9, 1.0, 0, 'deep');
  pendant(7.1, A.f2 - 0.15, cz + 0.5, 0.36);
  roomLight(7.1, A.f2 - 1.0, cz + 0.3, 9, 0xffc286, 7);
}

/* ---------- stair landing (front right) ---------- */
{
  const c = console_(1.1, 0.36, 0.78);
  place(c, 10.25, F1, -2.55, Math.PI);
  mirror(10.25, F1 + 1.5, -2.42, 0.8, 1.0, 0);
  artwork(13.1, F1 + 1.6, -5.4, 0.8, 1.0, -Math.PI / 2, 'wash');
  pendant(10.6, A.f2 - 0.3, -4.6, 0.3);
  roomLight(11.9, A.f2 - 1.1, -4.6, 12, 0xffc286, 7);
}

/* ---------- bathroom (back right) ---------- */
{
  const cz = -9.4;
  // tiled walls
  const t = meshOf(new THREE.BoxGeometry(0.03, 2.5, 5.6), M.stone);
  t.position.set(13.2, F1 + 1.25, -9.0);
  scene.add(t);
  const t2 = meshOf(new THREE.BoxGeometry(3.2, 2.5, 0.03), M.stone);
  t2.position.set(11.6, F1 + 1.25, -11.85);
  scene.add(t2);
  // vanity
  const v = meshOf(roundedBox(1.8, 0.82, 0.55, 0.01), M.walnut);
  v.position.set(11.6, F1 + 0.41, -11.6);
  scene.add(v);
  const vt = meshOf(new THREE.BoxGeometry(1.84, 0.05, 0.58), M.stone);
  vt.position.set(11.6, F1 + 0.845, -11.6);
  scene.add(vt);
  const basin = cyl(0.2, 0.17, 0.13, 20, M.white, 0.4);
  basin.position.set(11.6, F1 + 0.93, -11.6);
  scene.add(basin);
  const tap = cyl(0.014, 0.014, 0.24, 10, M.brass, 0.3);
  tap.position.set(11.6, F1 + 1.02, -11.78);
  scene.add(tap);
  mirror(11.6, F1 + 1.65, -11.86, 1.6, 0.95, 0);
  // free standing bath
  const bath = meshOf(roundedBox(1.7, 0.56, 0.8, 0.16), M.white);
  bath.position.set(10.9, F1 + 0.28, -7.4);
  scene.add(bath);
  const bathIn = meshOf(roundedBox(1.5, 0.4, 0.62, 0.12), M.stone);
  bathIn.position.set(10.9, F1 + 0.4, -7.4);
  scene.add(bathIn);
  const btap = cyl(0.016, 0.016, 0.5, 10, M.brass, 0.3);
  btap.position.set(10.9, F1 + 0.55, -7.75);
  scene.add(btap);
  // wc
  const wc = meshOf(roundedBox(0.4, 0.42, 0.62, 0.06), M.white);
  wc.position.set(12.8, F1 + 0.21, -10.6);
  scene.add(wc);
  const cis = meshOf(roundedBox(0.42, 0.5, 0.18, 0.03), M.white);
  cis.position.set(12.8, F1 + 0.7, -10.9);
  scene.add(cis);
  // towel rail
  const tr = cyl(0.012, 0.012, 0.9, 8, M.brass, 0.3);
  tr.rotation.x = Math.PI / 2;
  tr.position.set(13.05, F1 + 1.3, -8.6);
  scene.add(tr);
  roomLight(11.6, F1 + 2.2, -9.4, 11, 0xfff0d8, 7);
  rug(1.4, 1.0, 11.6, -10.4, F1);
}

/* ---------- corridor ---------- */
{
  rug(1.4, 3.6, 8.75, -8.4, F1);
  artwork(8.75, F1 + 1.6, -11.9, 1.1, 0.8, 0, 'line');
  roomLight(8.75, A.f2 - 0.7, -7.4, 7, 0xffc286, 6);
  roomLight(8.75, A.f2 - 0.7, -10.4, 7, 0xffc286, 6);
}
/* ============================================================
   BUILDING B — the second house, from the FACADE2 elevation
   24.94 m wide, two storeys, central entrance tower with a
   hipped roof, mashrabiya band, balconies on both flanks.
   The ground floor is a real, walkable interior.
   ============================================================ */

const B = { X: 20.9, W: 24.94, D: 14.0, g: 4.6, u: 4.6 };
B.X1 = B.X + B.W;
B.ZB = -B.D;
const BP = 0.35;            // interior floor level (top of the plinth)
const BG = BP + B.g;        // first floor level
const B2 = BG + B.u;        // top of the upper storey
const BT = 5.6;             // tower width
const BWG = (B.W - BT) / 2; // wing width
const BCX = B.X + B.W / 2;  // centre line

/* ---- plinth ---- */
{
  const g = new THREE.BoxGeometry(B.W + 0.8, BP + 0.25, B.D + 0.8);
  worldUV(g, 2.0);
  const m = meshOf(g, M.travertine);
  // 3 cm below the interior finish, so the plinth and the floor never fight
  m.position.set(BCX, (BP + 0.25) / 2 - 0.28, B.ZB / 2);
  scene.add(m);
}

/* ---- ground floor: floor, walls with a real entrance ---- */
{
  const g = new THREE.BoxGeometry(B.W - 0.4, 0.06, B.D - 0.4);
  worldUV(g, TILES.floorB);
  const m = meshOf(g, M.floorB, { noCast: true });
  m.position.set(BCX, BP - 0.03, B.ZB / 2);
  scene.add(m);
}
/* the first-floor slab, with a real opening over the stair */
const BUX0 = B.X + BWG + 0.2, BUX1 = B.X + BWG + 1.8;   // stair run, against the tower's left wall
const BUZ1 = -4.6, BUZ0 = -10.6;
function bslab(x0, z0, x1, z1, y, th, mat, tile) {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), th, Math.abs(z1 - z0));
  worldUV(g, tile || 2.2);
  const m = meshOf(g, mat || M.plaster, { noCast: true });
  m.position.set((x0 + x1) / 2, y - th / 2, (z0 + z1) / 2);
  scene.add(m);
}
bslab(B.X + 0.2, B.ZB + 0.2, BUX0, -0.2, BG, 0.24);
bslab(BUX1, B.ZB + 0.2, B.X1 - 0.2, -0.2, BG, 0.24);
bslab(BUX0, BUZ1, BUX1, -0.2, BG, 0.24);
bslab(BUX0, B.ZB + 0.2, BUX1, BUZ0, BG, 0.24);
/* the first floor gets the same porcelain underfoot as the ground floor,
   otherwise the upstairs rooms stand on bare grey slab */
bslab(B.X + 0.2, B.ZB + 0.2, BUX0, -0.2, BG + 0.02, 0.02, M.floorB, TILES.floorB);
bslab(BUX1, B.ZB + 0.2, B.X1 - 0.2, -0.2, BG + 0.02, 0.02, M.floorB, TILES.floorB);
bslab(BUX0, BUZ1, BUX1, -0.2, BG + 0.02, 0.02, M.floorB, TILES.floorB);
bslab(BUX0, B.ZB + 0.2, BUX1, BUZ0, BG + 0.02, 0.02, M.floorB, TILES.floorB);

/* front wall: arched entrance in the tower, three windows per wing */
const B_WING_WIN = [];
for (let i = 0; i < 3; i++) {
  const w = 1.35;
  const span = (BWG - 1.2) / 3;
  const cx0 = 0.6 + span * i + span / 2;
  B_WING_WIN.push(cx0);
  B_WING_WIN.push(B.W - cx0);
}
const B_OPENINGS = [];
B_WING_WIN.forEach((cx) => B_OPENINGS.push({ u0: cx - 0.675, u1: cx + 0.675, v0: 1.3, v1: 3.35 }));
B_OPENINGS.push({ u0: B.W / 2 - 1.55, u1: B.W / 2 + 1.55, spring: 2.35, crown: 3.35, arch: true });
addWall(B.X, 0, B.X1, 0, 0.35, B.g, B_OPENINGS, M.stucco, BP, { lvl: 0 });
addWall(B.X, B.ZB, B.X1, B.ZB, 0.35, B.g, [
  { u0: 3.0, u1: 9.5, v0: 0.1, v1: 2.9 },
  { u0: 15.5, u1: 22.0, v0: 0.1, v1: 2.9 },
  { u0: B.W / 2 - 1.3, u1: B.W / 2 + 1.3, v0: 0.05, v1: 2.55 },
], M.stucco, BP, { lvl: 0 });
addWall(B.X, 0, B.X, B.ZB, 0.35, B.g, [], M.stucco, BP, { lvl: 0 });
addWall(B.X1, 0, B.X1, B.ZB, 0.35, B.g, [], M.stucco, BP, { lvl: 0 });

/* glazing in the wing windows */
B_WING_WIN.forEach((cx) => {
  const g = new THREE.Group();
  g.position.set(B.X + cx, BP + 1.3, 0.02);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 2.05), M.glass);
  pane.position.y = 1.025;
  pane.renderOrder = 2;
  g.add(pane);
  const mv = meshOf(new THREE.BoxGeometry(0.045, 2.05, 0.05), M.blackMetal, { noCast: true });
  mv.position.set(0, 1.025, 0.03);
  g.add(mv);
  scene.add(g);
});

/* the entrance: frame, two leaves that stand open, threshold */
{
  const dx = BCX;
  const jamb = 0.1;
  [-1, 1].forEach((s) => {
    const j = meshOf(new THREE.BoxGeometry(jamb, 2.9, 0.45), M.travertine);
    j.position.set(dx + s * 1.55, BP + 1.45, 0);
    scene.add(j);
  });
  const head = meshOf(new THREE.BoxGeometry(3.2, 0.14, 0.45), M.travertine);
  head.position.set(dx, BP + 2.62, 0);
  scene.add(head);
  // leaves stand open against the reveal, so the doorway is walkable
  [-1, 1].forEach((s) => {
    const pivot = new THREE.Group();
    pivot.position.set(dx + s * 1.42, 0, -0.16);
    pivot.rotation.y = s * 1.72;
    scene.add(pivot);
    const leaf = meshOf(roundedBox(1.38, 2.55, 0.065, 0.01), M.darkWood);
    leaf.position.set(-s * 0.69, BP + 1.28, 0);
    pivot.add(leaf);
    const hd = cyl(0.016, 0.016, 0.26, 10, M.brass, 0.3);
    hd.rotation.x = Math.PI / 2;
    hd.position.set(-s * 1.30, BP + 1.05, 0.09);
    pivot.add(hd);
  });
  // threshold and a mat
  const th = meshOf(new THREE.BoxGeometry(3.3, 0.06, 0.5), M.travertine, { noCast: true });
  th.position.set(dx, BP - 0.02, -0.02);
  scene.add(th);
}

/* ---- interior light: the hall and the two wings ---- */
roomLight(BCX, BG - 1.0, -4.2, 15, 0xffd2a4, 6.5);
roomLight(B.X + BWG / 2, BG - 1.0, -8.2, 12, 0xffd2a4, 5.5);
roomLight(B.X + BWG + BT + BWG / 2, BG - 1.0, -8.2, 12, 0xffd2a4, 5.5);
roomLight(BCX, BP + 1.9, -1.6, 4.5, 0xffd8ac, 5.0);
roomLight(BCX, BG - 1.2, -9.6, 14, 0xffd2a4, 6.0);

/* ---- interior partitions ---- */
const BL = B.X + BWG;          // left wing / tower line
const BR = B.X + BWG + BT;     // tower / right wing line
addWall(BL, 0, BL, B.ZB, 0.14, B.g, [{ u0: 2.2, u1: 4.6, v0: 0, v1: 2.6 }], M.plaster, BP, { lvl: 0 });
addWall(BR, 0, BR, B.ZB, 0.14, B.g, [{ u0: 2.2, u1: 4.6, v0: 0, v1: 2.6 }], M.plaster, BP, { lvl: 0 });

/* ---- upper storey: solid mass with the drawn facade ---- */
{
  const g = new THREE.BoxGeometry(B.W, B.u, B.D);
  worldUV(g, 2.4);
  const m = meshOf(g, M.plasterCool, { noCast: true });
  m.position.set(BCX, BG + B.u / 2, B.ZB / 2);
  scene.add(m);
}
function bwin(cx, cy, arch) {
  const g = new THREE.Group();
  g.position.set(B.X + cx, cy, 0.02);
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 2.05),
    new THREE.MeshStandardMaterial({ color: 0x46545f, metalness: 0.78, roughness: 0.10, envMapIntensity: 2.2 })
  );
  glass.position.y = 1.025;
  g.add(glass);
  const fr = meshOf(new THREE.BoxGeometry(1.61, 0.1, 0.12), M.travertine, { noCast: true });
  fr.position.y = 2.1;
  g.add(fr);
  const fr2 = meshOf(new THREE.BoxGeometry(1.61, 0.1, 0.12), M.travertine, { noCast: true });
  fr2.position.y = -0.05;
  g.add(fr2);
  [-1, 1].forEach((s) => {
    const side = meshOf(new THREE.BoxGeometry(0.11, 2.15, 0.12), M.travertine, { noCast: true });
    side.position.set(s * 0.755, 1.02, 0);
    g.add(side);
  });
  const mv = meshOf(new THREE.BoxGeometry(0.045, 2.05, 0.05), M.blackMetal, { noCast: true });
  mv.position.set(0, 1.025, 0.02);
  g.add(mv);
  scene.add(g);
  return g;
}
B_WING_WIN.forEach((cx) => bwin(cx, BG + 0.85, true));
[-1.5, 1.5].forEach((d) => bwin(B.W / 2 + d, BG + 2.0, true));

/* ---- mashrabiya panels on the upper wings ---- */
function mashPanel(cx, cy, w, h) {
  const g = new THREE.Group();
  g.position.set(B.X + cx, cy, -0.02);
  const back = meshOf(new THREE.BoxGeometry(w, h, 0.06), M.darkWood, { noCast: true });
  back.position.y = h / 2;
  g.add(back);
  const cols = Math.max(3, Math.round(w / 0.1));
  for (let i = 0; i < cols; i++) {
    const s = cyl(0.016, 0.016, h - 0.1, 5, M.darkWood, 0.4);
    s.position.set(-w / 2 + (i + 0.5) * (w / cols), h / 2, 0.055);
    s.castShadow = false;
    g.add(s);
  }
  scene.add(g);
}
[B.X + 1.0, B.X + BWG - 2.6, BR + 1.0, B.X1 - 3.6].forEach((x) => {
  mashPanel(x - B.X + 0.8, BG + 0.6, 2.2, 2.4);
});

/* ---- roof terrace, parapet and railing ---- */
{
  const p = meshOf(new THREE.BoxGeometry(B.W, 0.9, 0.3), M.travertine);
  p.position.set(BCX, B2 + 0.45, 0);
  scene.add(p);
  const cap = meshOf(new THREE.BoxGeometry(B.W + 0.2, 0.1, 0.42), M.stucco, { noCast: true });
  cap.position.set(BCX, B2 + 0.95, 0);
  scene.add(cap);
  const rail = cyl(0.022, 0.022, B.W - 1.0, 10, M.blackMetal, 0.4);
  rail.rotation.z = Math.PI / 2;
  rail.position.set(BCX, B2 + 1.55, 0);
  rail.castShadow = false;
  scene.add(rail);
  for (let i = 0; i < 26; i++) {
    const s = cyl(0.011, 0.011, 0.62, 6, M.blackMetal, 0.4);
    s.position.set(B.X + 0.5 + (i * (B.W - 1.0)) / 25, B2 + 1.25, 0);
    s.castShadow = false;
    scene.add(s);
  }
}

/* ---- central tower ---- */
{
  const towerH = 10.2;
  // the tower is a portal, not a block: two piers and a header, so the
  // entrance behind it is real and can be walked through
  const pierW = 0.95;
  [-1, 1].forEach((s2) => {
    const g = new THREE.BoxGeometry(pierW, towerH, 1.5);
    worldUV(g, 2.4);
    const m = meshOf(g, M.stucco, { noCast: true });
    m.position.set(BCX + s2 * (BT / 2 - pierW / 2), BP + towerH / 2, 0.75);
    scene.add(m);
  });
  const headH = towerH - 3.9;
  const hg = new THREE.BoxGeometry(BT - pierW * 2, headH, 1.5);
  worldUV(hg, 2.4);
  const hm = meshOf(hg, M.stucco, { noCast: true });
  hm.position.set(BCX, BP + 3.9 + headH / 2, 0.75);
  scene.add(hm);
  const cor = meshOf(new THREE.BoxGeometry(BT + 0.7, 0.35, 2.2), M.travertine);
  cor.position.set(BCX, BP + towerH + 0.1, 0.75);
  scene.add(cor);
  const roofGeo = new THREE.ConeGeometry(BT * 0.78, 2.9, 4, 1);
  roofGeo.rotateY(Math.PI / 4);
  const roof = meshOf(roofGeo, M.terracotta);
  roof.position.set(BCX, BP + towerH + 0.35 + 1.45, 0.75);
  roof.scale.set(1.0, 1.0, 0.44);
  scene.add(roof);
  const fin = cyl(0.03, 0.05, 0.7, 8, M.brass, 0.4);
  fin.position.set(BCX, BP + towerH + 0.35 + 2.9 + 0.3, 0.75);
  scene.add(fin);
}

/* ---- end balconies ---- */
[0, 1].forEach((side) => {
  const x0 = side ? B.X1 : B.X - 1.3;
  const x1 = side ? B.X1 + 1.3 : B.X;
  [BG, B2].forEach((lvl) => {
    const g = new THREE.BoxGeometry(1.3, 0.22, 2.6);
    worldUV(g, 1.6);
    const m = meshOf(g, M.travertine);
    m.position.set((x0 + x1) / 2, lvl + 0.11, -1.3);
    scene.add(m);
    mashrabiya(side ? x1 - 0.06 : x0 + 0.06, lvl + 0.22, -1.3, 2.6, 1.4, side ? -Math.PI / 2 : Math.PI / 2);
    const p = meshOf(new THREE.BoxGeometry(0.1, 0.95, 2.6), M.travertine);
    p.position.set(side ? x1 - 0.05 : x0 + 0.05, lvl + 0.7, -1.3);
    scene.add(p);
  });
});

/* ============================================================
   the ground floor, furnished and walkable
   ============================================================ */
const BFL = BP;

/* the walker stands on the plinth inside this house, not on the garden */
STAIRZONES.push({ x0: B.X + 0.35, x1: B.X1 - 0.35, z0: B.ZB + 0.35, z1: -0.05, flat: BP, lvl: 0 });
STAIRZONES.push({ x0: BCX - 1.7, x1: BCX + 1.7, z0: -0.6, z1: 0.6, flat: BP, lvl: 0 });

/* entrance hall in the tower */
{
  const cx = BCX, cz = -3.4;
  rug(2.6, 3.6, cx, cz, BFL);
  const c = console_(1.5, 0.4, 0.8);
  place(c, cx, BFL, -1.1, Math.PI);
  mirror(cx, BFL + 1.55, -0.95, 1.0, 1.2, 0);
  pendant(cx, BG - 0.9, cz, 0.42);
  roomLight(cx, BG - 1.4, cz, 12, 0xffd2a4, 5.0);
  plant(cx - 2.1, -1.1, 1.2, BFL);
  const bench = new THREE.Group();
  const seat = meshOf(new THREE.BoxGeometry(2.2, 0.12, 0.5), M.walnut);
  seat.position.y = 0.42;
  bench.add(seat);
  [-0.9, 0.9].forEach((dx) => {
    const leg = meshOf(new THREE.BoxGeometry(0.1, 0.42, 0.42), M.blackMetal);
    leg.position.set(dx, 0.21, 0);
    bench.add(leg);
  });
  place(bench, cx + 2.05, BFL, -7.4, -Math.PI / 2);
  contact(cx + 2.05, -7.4, 0.8, 2.4, BFL, 0.4);
  artwork(cx - 2.78, BFL + 1.85, -6.2, 1.2, 1.6, Math.PI / 2, 'wash');
  artwork(cx + 2.78, BFL + 1.85, -10.4, 1.2, 1.6, -Math.PI / 2, 'wash');
  plant(cx - 2.15, -9.2, 1.5, BFL);
  plant(cx + 2.15, -12.0, 1.3, BFL);
  pendant(cx, BG - 0.9, -9.6, 0.44);
  rug(1.8, 6.0, cx, -9.0, BFL);
  tableLamp(cx - 0.45, BFL + 0.84, -1.1);
  artwork(cx + 2.78, BFL + 1.45, -3.3, 0.85, 1.15, -Math.PI / 2, 'line');
  cove(BL + 0.1, -0.25, BR - 0.1, B.ZB + 0.25, BG);
  skirting(BL + 0.12, -0.12, BL + 0.12, B.ZB + 0.12, BFL);
  skirting(BL + 0.12, B.ZB + 0.12, BR - 0.12, B.ZB + 0.12, BFL);
  skirting(BR - 0.12, B.ZB + 0.12, BR - 0.12, -0.12, BFL);
}

/* left wing: salon */
{
  const cx = B.X + BWG / 2, cz = -8.2;
  rug(4.6, 3.4, cx, cz, BFL, M.rugWarm);
  const s = sofa(2.6, M.linen);
  place(s, cx, BFL, cz - 1.5);
  contact(cx, cz - 1.5, 3.0, 1.5, BFL, 0.5);
  const ct = coffeeTable(1.3, 0.72, 0.40);
  place(ct, cx, BFL, cz);
  contact(cx, cz, 1.7, 1.1, BFL, 0.4);
  const a1 = armchair(M.velvet);
  place(a1, cx - 2.1, BFL, cz + 0.5, Math.PI * 0.62);
  const a2 = armchair(M.leather);
  place(a2, cx + 2.1, BFL, cz + 0.5, -Math.PI * 0.62);
  floorLamp(cx - 2.4, cz - 1.6, 1.5);
  artwork(B.X + 0.18, BFL + 1.75, cz + 0.4, 1.5, 1.0, Math.PI / 2, 'wash');
  curtain(B.X + 1.6, BFL, B.ZB + 0.34, 0.95, B.g - 0.2);
  curtain(B.X + BWG - 1.6, BFL, B.ZB + 0.34, 0.95, B.g - 0.2);
  roomLight(cx, BG - 1.4, cz, 12, 0xffd2a4, 5.5);
  plant(B.X + 1.0, B.ZB + 1.2, 1.3, BFL);
  /* the back half of the wing, so the room does not stop at the sofa */
  rug(2.8, 2.4, cx, -11.4, BFL);
  const rd1 = armchair(M.leather);
  place(rd1, cx + 2.4, BFL, -11.4, Math.PI * 0.72);
  const rd2 = armchair(M.velvet);
  place(rd2, cx - 2.4, BFL, -11.4, -Math.PI * 0.72);
  const st = coffeeTable(0.9, 0.5, 0.36);
  place(st, cx, BFL, -11.4);
  contact(cx, -11.4, 1.3, 0.8, BFL, 0.35);
  const sb3 = console_(1.6, 0.4, 0.7);
  place(sb3, cx, BFL, B.ZB + 0.55);
  tableLamp(cx - 0.45, BFL + 0.74, B.ZB + 0.55);
  plant(cx + 3.1, B.ZB + 1.0, 1.5, BFL);
  floorLamp(cx - 3.3, -11.0, 1.5);
  cove(B.X + 0.25, -0.25, BL - 0.25, B.ZB + 0.25, BG);
  pendant(cx, BG - 0.9, cz, 0.46);
  skirting(B.X + 0.12, -0.12, B.X + 0.12, B.ZB + 0.12, BFL);
  skirting(B.X + 0.12, B.ZB + 0.12, BL - 0.12, B.ZB + 0.12, BFL);
  skirting(BL - 0.12, B.ZB + 0.12, BL - 0.12, -0.12, BFL);
}

/* right wing: dining */
{
  const cx = BR + BWG / 2, cz = -8.2;
  rug(3.4, 3.0, cx, cz, BFL);
  const t = diningTable(2.1, 1.0);
  place(t, cx, BFL, cz);
  [
    [-0.62, -0.78, 0], [0.62, -0.78, 0], [-0.62, 0.78, Math.PI], [0.62, 0.78, Math.PI],
  ].forEach(([dx, dz, ry]) => place(diningChair(), cx + dx, BFL, cz + dz, ry));
  const sb = console_(1.8, 0.44, 0.8);
  place(sb, cx, BFL, B.ZB + 0.5);
  artwork(cx, BFL + 1.75, B.ZB + 0.16, 1.4, 0.95, 0, 'line');
  pendant(cx, BG - 0.9, cz, 0.44);
  roomLight(cx, BG - 1.4, cz, 12, 0xffd2a4, 5.5);
  place(diningChair(), cx - 1.35, BFL, cz, -Math.PI / 2);
  place(diningChair(), cx + 1.35, BFL, cz, Math.PI / 2);
  const bf = console_(1.9, 0.44, 0.8);
  place(bf, cx, BFL, B.ZB + 0.55);
  tableLamp(cx + 0.5, BFL + 0.84, B.ZB + 0.55);
  plant(cx - 2.7, B.ZB + 1.0, 1.4, BFL);
  rug(2.4, 2.0, cx, -11.8, BFL);
  cove(BR + 0.25, -0.25, B.X1 - 0.25, B.ZB + 0.25, BG);
  skirting(BR + 0.12, -0.12, BR + 0.12, B.ZB + 0.12, BFL);
  skirting(BR + 0.12, B.ZB + 0.12, B.X1 - 0.12, B.ZB + 0.12, BFL);
  skirting(B.X1 - 0.12, B.ZB + 0.12, B.X1 - 0.12, -0.12, BFL);
}

/* a warm glow behind the upper glazing so the house is not dead at night */
roomLight(BCX, BG + 1.6, -1.2, 6, 0xffd2a4, 7);


/* ============================================================
   the first floor, built for real: a stair, four walls, two rooms
   ============================================================ */
{
  const n = 12, ris = B.g / n, tr = (BUZ1 - BUZ0) / n;
  for (let i = 0; i < n; i++) {
    const zc = BUZ1 - i * tr - tr / 2;
    const top = BP + (i + 1) * ris;
    const g = new THREE.BoxGeometry(BUX1 - BUX0, top - BP, tr + 0.02);
    worldUV(g, 1.6);
    const m = meshOf(g, M.travertine);
    m.position.set((BUX0 + BUX1) / 2, BP + (top - BP) / 2, zc);
    scene.add(m);
  }
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(BUZ1 - BUZ0, 1.1), M.glass);
  pane.position.set(BUX1 - 0.02, (BP + BG) / 2 + 0.75, (BUZ0 + BUZ1) / 2);
  pane.rotation.y = Math.PI / 2;
  scene.add(pane);
  const hand = cyl(0.022, 0.022, BUZ1 - BUZ0, 10, M.brass, 0.4);
  hand.rotation.x = Math.PI / 2;
  hand.position.set(BUX1 - 0.02, BG + 0.28, (BUZ0 + BUZ1) / 2);
  scene.add(hand);
  STAIRZONES.push({ x0: BUX0, x1: BUX1, z0: BUZ0 - 0.7, z1: BUZ1, dir: 'z', from: BUZ1, to: BUZ0, y0: BP, y1: BG, lvl: 0 });
  /* the landing itself is a first-floor surface, or the walker drops back to
     the plinth the instant he steps off the last riser */
  STAIRZONES.push({ x0: B.X + 0.35, x1: B.X1 - 0.35, z0: B.ZB + 0.35, z1: -0.05, flat: BG, lvl: 1 });
}

{
  /* the upper walls stand on the slab, with the same window rhythm */
  const winOpen = B_WING_WIN.map((cx) => ({ u0: cx - 0.675, u1: cx + 0.675, v0: 0.75, v1: 2.9 }));
  addWall(B.X, 0, B.X1, 0, 0.35, B.u, winOpen, M.stucco, BG, { lvl: 1 });
  addWall(B.X, B.ZB, B.X1, B.ZB, 0.35, B.u, [
    { u0: 3.6, u1: 7.4, v0: 0.8, v1: 2.7 },
    { u0: 17.5, u1: 21.3, v0: 0.8, v1: 2.7 },
  ], M.stucco, BG, { lvl: 1 });
  addWall(B.X, 0, B.X, B.ZB, 0.35, B.u, [], M.stucco, BG, { lvl: 1 });
  addWall(B.X1, 0, B.X1, B.ZB, 0.35, B.u, [], M.stucco, BG, { lvl: 1 });
  /* party walls to the tower, a doorway in each */
  addWall(BL, 0, BL, B.ZB, 0.28, B.u, [{ u0: 5.4, u1: 7.6, v0: 0, v1: 2.4 }], M.plaster, BG, { lvl: 1 });
  addWall(BR, 0, BR, B.ZB, 0.28, B.u, [{ u0: 5.4, u1: 7.6, v0: 0, v1: 2.4 }], M.plaster, BG, { lvl: 1 });
  /* the deck that closes the storey and carries the roof terrace */
  bslab(B.X + 0.2, B.ZB + 0.2, B.X1 - 0.2, -0.2, B2, 0.24);
}

/* landing at the top of the stair */
{
  rug(1.9, 3.0, BCX, -9.4, BG);
  plant(BCX + 1.9, -11.6, 1.2, BG);
  artwork(BCX + 2.6, BG + 1.5, -7.4, 0.9, 1.2, -Math.PI / 2, 'line');
  roomLight(BCX, B2 - 1.2, -7.0, 10, 0xffd2a4, 5.0);
}

/* left wing upstairs: the main bedroom */
{
  const cx = B.X + BWG / 2;
  rug(3.6, 3.0, cx, -7.6, BG);
  const b1 = bed(2.2, 2.9);
  place(b1, cx, BG, -10.6, 0);
  place(nightstand(), cx - 1.5, BG, -11.6);
  place(nightstand(), cx + 1.5, BG, -11.6);
  tableLamp(cx - 1.5, BG + 0.46, -11.6);
  const w1 = wardrobe(2.0, 2.2);
  place(w1, B.X + 0.45, BG, -6.2, Math.PI / 2);
  artwork(B.X + 0.18, BG + 1.6, -7.0, 1.5, 1.0, Math.PI / 2, 'wash');
  plant(cx + 2.6, -5.2, 1.3, BG);
  curtain(B.X + 1.6, BG, B.ZB + 0.34, 0.95, B.g - 0.2);
  roomLight(cx, B2 - 1.2, -8.0, 12, 0xffd2a4, 5.5);
  cove(B.X + 0.25, -0.25, BL - 0.25, B.ZB + 0.25, B2);
}

/* right wing upstairs: the second bedroom */
{
  const cx = BR + BWG / 2;
  rug(3.4, 2.8, cx, -7.4, BG);
  const b2 = bed(2.0, 2.7);
  place(b2, cx, BG, -10.2, 0);
  place(nightstand(), cx - 1.4, BG, -11.1);
  place(nightstand(), cx + 1.4, BG, -11.1);
  tableLamp(cx + 1.4, BG + 0.46, -11.1);
  const w2 = wardrobe(1.9, 2.2);
  place(w2, B.X1 - 0.45, BG, -5.8, -Math.PI / 2);
  artwork(B.X1 - 0.18, BG + 1.6, -7.2, 1.3, 0.9, -Math.PI / 2, 'line');
  plant(cx - 2.5, -4.8, 1.2, BG);
  curtain(B.X1 - 1.6, BG, B.ZB + 0.34, 0.95, B.g - 0.2);
  roomLight(cx, B2 - 1.2, -7.6, 12, 0xffd2a4, 5.5);
  cove(BR + 0.25, -0.25, B.X1 - 0.25, B.ZB + 0.25, B2);

  /* a bathroom across the front of the wing, so the upper floor is a home
     and not two empty boxes */
  addWall(BR + 0.15, -3.6, B.X1 - 0.15, -3.6, 0.2, B.u, [{ u0: 2.3, u1: 4.0, v0: 0, v1: 2.3 }], M.plaster, BG, { lvl: 1 });
  const bx = BR + BWG / 2;
  const van = meshOf(new THREE.BoxGeometry(2.2, 0.8, 0.52), M.walnut);
  van.position.set(bx, BG + 0.4, -0.78);
  scene.add(van);
  const vtop = meshOf(new THREE.BoxGeometry(2.3, 0.05, 0.58), M.travertine, { noCast: true });
  vtop.position.set(bx, BG + 0.83, -0.78);
  scene.add(vtop);
  [-0.6, 0.6].forEach((dx) => {
    const basin = cyl(0.19, 0.15, 0.1, 18, M.white, 0.35);
    basin.position.set(bx + dx, BG + 0.9, -0.78);
    scene.add(basin);
  });
  mirror(bx, BG + 1.55, -0.44, 1.8, 1.0, 0);
  const wc = meshOf(new THREE.BoxGeometry(0.42, 0.4, 0.6), M.white);
  wc.position.set(B.X1 - 0.6, BG + 0.2, -1.7);
  scene.add(wc);
  const tank = meshOf(new THREE.BoxGeometry(0.42, 0.5, 0.18), M.white);
  tank.position.set(B.X1 - 0.6, BG + 0.45, -1.42);
  scene.add(tank);
  const tray = meshOf(new THREE.BoxGeometry(1.3, 0.1, 1.3), M.travertine, { noCast: true });
  tray.position.set(BR + 1.05, BG + 0.05, -2.6);
  scene.add(tray);
  const gp = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.0), M.glass);
  gp.position.set(BR + 1.72, BG + 1.0, -2.6);
  gp.rotation.y = Math.PI / 2;
  scene.add(gp);
  /* tiled splashback, towel rail and a plant, so it is not a grey box */
  const splash = meshOf(new THREE.BoxGeometry(2.6, 1.1, 0.05), M.travertine, { noCast: true });
  splash.position.set(bx, BG + 0.95, -0.2);
  scene.add(splash);
  const rail = cyl(0.02, 0.02, 1.0, 10, M.brass, 0.4);
  rail.rotation.z = Math.PI / 2;
  rail.position.set(BR + 2.3, BG + 1.5, -3.42);
  scene.add(rail);
  const towel = meshOf(new THREE.BoxGeometry(0.9, 0.55, 0.06), M.white);
  towel.position.set(BR + 2.3, BG + 1.2, -3.35);
  scene.add(towel);
  plant(B.X1 - 1.0, -2.9, 0.9, BG);
  roomLight(bx, B2 - 1.2, -2.2, 8, 0xffe6c8, 4.0);
  rug(1.8, 1.1, bx, -2.5, BG);
}
/* ============================================================
   the garden between and around the two houses
   ============================================================ */

MATSPEC.grass = { col: 'leafy_grass_col.webp', nrm: 'leafy_grass_nrm.webp', orm: 'leafy_grass_orm.webp', tile: 1.6, tint: 0xa8b878, rough: 1.0 };
M.grass = buildMaterial('grass', MATSPEC.grass);
MATSPEC.paving = { col: 'marble_tiles_col.webp', nrm: 'marble_tiles_nrm.webp', orm: 'marble_tiles_orm.webp', tile: 1.9, tint: 0xe9e2d4, rough: 1.0 };
M.paving = buildMaterial('paving', MATSPEC.paving);
TILES.paving = 2.2; // the scan was tiling at 1 unit, which read as gravel up close
/* the marble scan is noisy at a metre, so the courtyard uses the same
   canvas-drawn large-format stone as the interiors, a shade cooler */
M.paving = M.floorStone.clone();
M.paving.color.set(0xd9d3c6);
M.paving.roughness = 0.55;
M.paving.envMapIntensity = 0.4;
TILES.paving = 3.2;

const PLOT = { x0: -14, x1: 64, z0: 19, z1: -30 };

/* ---- distant ground so the horizon reads as land, not a hard edge ---- */
{
  const g = new THREE.PlaneGeometry(900, 900, 1, 1);
  g.rotateX(-Math.PI / 2);
  worldUV(g, 8.0);
  const m = meshOf(g, M.grass, { noCast: true });
  m.position.set(25, -0.06, 0);
  scene.add(m);
}

/* ---- lawn ---- */
{
  const g = new THREE.PlaneGeometry(PLOT.x1 - PLOT.x0, PLOT.z0 - PLOT.z1, 1, 1);
  g.rotateX(-Math.PI / 2);
  worldUV(g, TILES.grass);
  const m = meshOf(g, M.grass, { noCast: true });
  m.position.set((PLOT.x0 + PLOT.x1) / 2, -0.02, (PLOT.z0 + PLOT.z1) / 2);
  m.receiveShadow = true;
  scene.add(m);
}

/* ---- courtyard paving in front of the two houses ---- */
function pave(x0, z0, x1, z1, y, tile) {
  const g = new THREE.PlaneGeometry(Math.abs(x1 - x0), Math.abs(z1 - z0));
  g.rotateX(-Math.PI / 2);
  worldUV(g, tile || TILES.paving);
  const m = meshOf(g, M.paving, { noCast: true });
  m.position.set((x0 + x1) / 2, (y === undefined ? 0 : y), (z0 + z1) / 2);
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
pave(-2.2, 0.2, 47.0, 7.6, 0.02);
pave(5.2, 7.6, 9.4, 19.0, 0.02); // path to the gate
pave(-2.2, 7.6, 2.2, 19.0, 0.02);

/* ---- boundary wall with a gate ---- */
function boundary(x0, z0, x1, z1, h) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const g = new THREE.BoxGeometry(len, h, 0.35);
  worldUV(g, 2.4);
  const m = meshOf(g, M.stucco);
  m.position.set((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
  m.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
  scene.add(m);
  const cap = meshOf(new THREE.BoxGeometry(len, 0.12, 0.45), M.travertine, { noCast: true });
  cap.position.set((x0 + x1) / 2, h + 0.06, (z0 + z1) / 2);
  cap.rotation.y = m.rotation.y;
  scene.add(cap);
  WALLSEGS.push({ x1: x0, z1: z0, x2: x1, z2: z1, r: 0.25, lvl: 0 });
}
boundary(PLOT.x0 + 1, PLOT.z0, PLOT.x1 - 1, PLOT.z0, 2.4);
boundary(PLOT.x0 + 1, PLOT.z0, PLOT.x0 + 1, PLOT.z1 + 2, 2.4);
boundary(PLOT.x1 - 1, PLOT.z0, PLOT.x1 - 1, PLOT.z1 + 2, 2.4);
boundary(PLOT.x0 + 1, PLOT.z1 + 2, PLOT.x1 - 1, PLOT.z1 + 2, 2.4);

/* ---- trees ---- */
function tree(x, z, h, spread) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const trunk = cyl(0.14 * spread, 0.22 * spread, h * 0.55, 10, M.bark, 0.9);
  trunk.position.y = h * 0.275;
  g.add(trunk);
  for (let i = 0; i < 5; i++) {
    const br = cyl(0.05 * spread, 0.09 * spread, h * 0.4, 7, M.bark, 0.8);
    const a = (i / 5) * Math.PI * 2;
    br.position.set(Math.cos(a) * 0.25 * spread, h * 0.6, Math.sin(a) * 0.25 * spread);
    br.rotation.set(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4);
    g.add(br);
  }
  const n = 58;
  for (let i = 0; i < n; i++) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(0.9 * spread, 0.9 * spread), M.leafCard);
    const a = Math.random() * Math.PI * 2;
    const r = Math.pow(Math.random(), 0.6) * 1.9 * spread;
    const yy = h * 0.55 + Math.random() * h * 0.5;
    card.position.set(Math.cos(a) * r, yy, Math.sin(a) * r);
    card.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    card.castShadow = true;
    card.receiveShadow = false;
    g.add(card);
  }
  scene.add(g);
  return g;
}
tree(-7.5, 13.0, 6.2, 1.35);
tree(52.0, 13.5, 6.8, 1.45);
tree(-8.0, -14.0, 7.4, 1.5);
tree(56.0, -12.0, 6.6, 1.4);
tree(15.2, 12.6, 4.6, 1.05);
tree(37.6, 13.6, 5.2, 1.15);
tree(46.0, -18.0, 7.0, 1.45);
tree(-9.0, 3.0, 5.4, 1.2);

/* ---- hedges and planters along the fronts ---- */
function hedge(x0, z0, x1, z1, h) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const ang = Math.atan2(z1 - z0, x1 - x0);
  const ux = Math.cos(ang), uz = Math.sin(ang);
  /* clipped core for the mass, then two passes of small faceted leaf clusters
     over the top and the face, so at arm's length it is foliage, not a box */
  const g = new THREE.BoxGeometry(len, h * 0.8, 0.58);
  worldUV(g, 0.9);
  const m = meshOf(g, M.foliage);
  m.position.set((x0 + x1) / 2, h * 0.4, (z0 + z1) / 2);
  m.rotation.y = -ang;
  scene.add(m);
  const n = Math.max(6, Math.round(len / 0.42));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    for (let k = 0; k < 3; k++) {
      const rr = h * (0.17 + Math.random() * 0.1);
      const cl = new THREE.Mesh(new THREE.IcosahedronGeometry(rr, 0), (i + k) % 3 ? M.leaf : M.leafDark);
      cl.position.set(
        x0 + ux * len * t + (Math.random() - 0.5) * 0.26,
        h * (0.62 + k * 0.16 + Math.random() * 0.08),
        z0 + uz * len * t + (Math.random() - 0.5) * 0.52
      );
      cl.rotation.set(Math.random(), Math.random(), Math.random());
      cl.castShadow = true;
      cl.receiveShadow = true;
      scene.add(cl);
    }
  }
}
hedge(-2.0, 7.0, 4.6, 7.0, 0.7);
hedge(9.9, 7.0, 18.5, 7.0, 0.7);
hedge(46.6, 7.4, 46.6, 2.0, 0.7);

/* ---- bollard lights along the path ---- */
function bollard(x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const post = cyl(0.05, 0.055, 0.62, 10, M.blackMetal, 0.4);
  post.position.y = 0.31;
  g.add(post);
  const head = cyl(0.07, 0.07, 0.08, 12, M.lamp, 0.4);
  head.position.y = 0.64;
  g.add(head);
  scene.add(g);
  roomLight(x, 0.7, z, 2.2, 0xffcf9a, 4);
}
[3.4, 7.0, 11.0, 15.0].forEach((z) => {
  bollard(4.4, z);
  bollard(10.2, z);
});
bollard(0.4, 4.2);
bollard(19.6, 4.2);

/* ---- planters at the two entrances ---- */
function planter(x, z, w) {
  const b = meshOf(new THREE.BoxGeometry(w, 0.5, 0.6), M.travertine);
  b.position.set(x, 0.25, z);
  scene.add(b);
  for (let i = 0; i < 4; i++) {
    plant(x - w / 2 + 0.25 + (i * (w - 0.5)) / 3, z, 0.55, 0.45);
  }
}
planter(3.9, 0.9, 1.6);
planter(9.4, 0.9, 1.6);
planter(28.4, 0.9, 2.0);
planter(38.2, 0.9, 2.0);

/* ---- the rear garden, seen through building B's back windows ---- */
tree(25.0, -21.5, 5.6, 1.25);
tree(38.5, -24.5, 6.4, 1.35);
tree(31.5, -18.8, 4.4, 0.95);
tree(45.0, -19.0, 5.0, 1.1);
hedge(21.6, -26.4, 33.0, -26.4, 0.85);
hedge(34.2, -26.4, 45.4, -26.4, 0.85);
for (let i = 0; i < 14; i++) {
  const x = 16 + i * 2.4 + (Math.random() - 0.5) * 1.4;
  const z = -20.5 - Math.random() * 4.5;
  const rr = 0.5 + Math.random() * 0.45;
  const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rr, 1), Math.random() > 0.5 ? M.leaf : M.leafDark);
  b.position.set(x, rr * 0.8, z);
  b.castShadow = false;
  b.receiveShadow = false;
  scene.add(b);
}

/* ---- what you see beyond the boundary ----
   a window with nothing behind it reads as stripes: ground, wall, sky.
   A broken tree line and a few neighbour masses give the view layers. */
function farTree(x, z, h, r) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const t = cyl(r * 0.13, r * 0.17, h * 0.55, 6, M.bark, 0.7);
  t.position.y = h * 0.275;
  g.add(t);
  const greens = [M.leaf, M.leafDark, M.leaf];
  for (let i = 0; i < 4; i++) {
    const c = new THREE.Mesh(new THREE.IcosahedronGeometry(r * (1.0 - i * 0.15), 1), greens[i % 3]);
    c.position.set((Math.random() - 0.5) * r * 0.9, h * (0.58 + i * 0.13), (Math.random() - 0.5) * r * 0.9);
    c.castShadow = false;
    c.receiveShadow = false;
    g.add(c);
  }
  scene.add(g);
}
const FAR_TREES = [
  [-14, -6, 7.5, 1.9], [-11, -22, 6.2, 1.6], [-16, 12, 8.2, 2.1], [-4, 26, 7.0, 1.8],
  [12, 30, 6.6, 1.7], [26, 28, 7.8, 2.0], [40, 26, 6.4, 1.6], [52, 18, 7.2, 1.9],
  [58, 2, 8.4, 2.2], [56, -14, 6.8, 1.7], [46, -26, 7.6, 2.0], [30, -30, 6.2, 1.6],
  [14, -32, 7.4, 1.9], [-2, -30, 6.6, 1.7], [64, 12, 9.0, 2.3], [-20, 0, 8.6, 2.2],
];
FAR_TREES.forEach(function (a) { farTree(a[0], a[1], a[2], a[3]); });

function farBlock(x, z, w, d, h, rot) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rot || 0;
  const body = meshOf(new THREE.BoxGeometry(w, h, d), M.stucco, { noCast: true });
  body.position.y = h / 2;
  g.add(body);
  const cap = meshOf(new THREE.BoxGeometry(w + 0.5, 0.35, d + 0.5), M.travertine, { noCast: true });
  cap.position.y = h + 0.17;
  g.add(cap);
  const win = meshOf(new THREE.BoxGeometry(w * 0.22, h * 0.3, 0.1), M.blackMetal, { noCast: true });
  win.position.set(0, h * 0.55, d / 2 + 0.06);
  g.add(win);
  scene.add(g);
}
farBlock(-26, 18, 14, 11, 9, 0.3);
farBlock(74, 6, 18, 12, 11, -0.2);
farBlock(18, 44, 20, 13, 8, 0.05);
farBlock(-18, -38, 16, 12, 10, 0.5);
farBlock(48, -34, 15, 10, 9, -0.35);

/* a broken shrub row just past the boundary, so the wall is not a ruled line */
for (let i = 0; i < 26; i++) {
  const x = -22 + i * 3.6 + (Math.random() - 0.5) * 1.6;
  const z = 9.2 + Math.random() * 2.4;
  const rr = 0.55 + Math.random() * 0.5;
  const b = new THREE.Mesh(new THREE.IcosahedronGeometry(rr, 1), Math.random() > 0.5 ? M.leaf : M.leafDark);
  b.position.set(x, rr * 0.85, z);
  b.castShadow = false;
  b.receiveShadow = false;
  scene.add(b);
}
/* ============================================================
   performance: merge the static scene into one mesh per material
   and keep only a few real lights (emissive fixtures still glow)
   ============================================================ */

function mergeStatics() {
  scene.updateMatrixWorld(true);
  const buckets = new Map();
  const originals = [];

  scene.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const m = o.material;
    if (!m || Array.isArray(m)) return;
    if (m.transparent || m.isShaderMaterial) return;
    if (o.userData.noMerge) return;
    const geo = o.geometry;
    if (!geo || !geo.attributes || !geo.attributes.position) return;
    originals.push(o);
    if (!buckets.has(m)) buckets.set(m, []);
    buckets.get(m).push(o);
  });

  const merged = [];
  const used = new Set();
  buckets.forEach((list, mat) => {
    if (list.length < 2) return;
    let total = 0;
    const parts = [];
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      let g;
      try {
        g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      } catch (e) {
        continue;
      }
      g.applyMatrix4(o.matrixWorld);
      const p = g.attributes.position;
      if (!p) continue;
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) {
        const uv = new Float32Array(p.count * 2);
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
      if (!g.attributes.uv1) g.setAttribute('uv1', g.attributes.uv.clone());
      parts.push(g);
      total += p.count;
    }
    if (parts.length < 2) return;
    const pos = new Float32Array(total * 3);
    const nor = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    const uv1 = new Float32Array(total * 2);
    let off = 0;
    for (let i = 0; i < parts.length; i++) {
      const g = parts[i];
      const n = g.attributes.position.count;
      pos.set(g.attributes.position.array.subarray(0, n * 3), off * 3);
      nor.set(g.attributes.normal.array.subarray(0, n * 3), off * 3);
      uv.set(g.attributes.uv.array.subarray(0, n * 2), off * 2);
      uv1.set(g.attributes.uv1.array.subarray(0, n * 2), off * 2);
      off += n;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    out.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
    out.computeBoundingSphere();
    const mesh = new THREE.Mesh(out, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    merged.push(mesh);
    list.forEach((o) => used.add(o));
  });

  used.forEach((o) => {
    if (o.parent) o.parent.remove(o);
  });
  merged.forEach((m) => scene.add(m));
  return { meshes: originals.length, mergedInto: merged.length };
}

/* keep only the strongest few real lights: every extra one costs a full
   lighting pass per pixel, which is what made the phone crawl */
function trimLights(max) {
  interiorLights.sort((a, b) => b.intensity - a.intensity);
  for (let i = max; i < interiorLights.length; i++) {
    const l = interiorLights[i];
    if (l.parent) l.parent.remove(l);
    l.dispose();
  }
  interiorLights.length = Math.min(interiorLights.length, max);
  return interiorLights.length;
}

/* run once, after every builder has added its geometry */
const MERGE_STATS = mergeStatics();
function trimLightsBalanced(perBuilding) {
  const west = [], east = [];
  interiorLights.forEach((l) => (l.position.x >= 20.9 ? east : west).push(l));
  const keep = new Set();
  [west, east].forEach((arr) => {
    arr.sort((a, b) => b.intensity - a.intensity);
    arr.slice(0, perBuilding).forEach((l) => keep.add(l));
  });
  interiorLights.slice().forEach((l) => {
    if (keep.has(l)) return;
    if (l.parent) l.parent.remove(l);
    l.dispose();
  });
  const kept = interiorLights.filter((l) => keep.has(l));
  interiorLights.length = 0;
  kept.forEach((l) => interiorLights.push(l));
  return interiorLights.length;
}
const LIGHT_COUNT = trimLightsBalanced(2);
window.__perf = { merged: MERGE_STATS, lights: LIGHT_COUNT };
/* ============================================================
   walking: joystick + drag to look, solid walls, two floors
   ============================================================ */

const P = {
  x: 6.685,
  z: 14.2,
  y: 0,
  yaw: 0,
  pitch: -0.02,
  lvl: 0,
  eye: 1.66,
  bob: 0,
  speed: 2.05,
};

const Q = new URLSearchParams(location.search);

/* ---------- height above the two floors ---------- */
function stairHeight(x, z) {
  /* ramps win over flat zones: building B's plinth covers the whole ground
     floor including the stair, so a flat-first search made the stair dead */
  let flat = null;
  for (let i = 0; i < STAIRZONES.length; i++) {
    const s = STAIRZONES[i];
    if (!(x >= s.x0 && x <= s.x1 && z >= s.z0 && z <= s.z1)) continue;
    if (s.flat === undefined) {
      const t = s.dir === 'x' ? (x - s.from) / (s.to - s.from) : (z - s.from) / (s.to - s.from);
      const steps = Math.floor(clamp(t, 0, 0.9999) * 12) + 1;
      return s.y0 + (s.y1 - s.y0) * (steps / 12);
    }
    if (flat === null && (s.lvl === undefined || s.lvl === (P.lvl || 0))) flat = s.flat;
  }
  return flat;
}

function heightAt(x, z) {
  const s = stairHeight(x, z);
  if (s !== null) return s;
  if (P.lvl === 1) {
    const inB = x >= B.X - 1 && x <= B.X1 + 1 && z >= B.ZB - 1 && z <= 1;
    return inB ? BG : A.f1;
  }
  return 0;
}

/* ---------- collision ---------- */
const PR = 0.34;
function collide(x, z, y) {
  const lvl = y > 4.2 ? 1 : 0;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (let i = 0; i < WALLSEGS.length; i++) {
      const s = WALLSEGS[i];
      if ((s.lvl || 0) !== lvl) continue;
      if (s.y0 !== undefined && (y + 0.2 < s.y0 - 0.35 || y > s.y1 + 0.1)) continue;
      const vx = s.x2 - s.x1, vz = s.z2 - s.z1;
      const L2 = vx * vx + vz * vz;
      let t = L2 > 0 ? ((x - s.x1) * vx + (z - s.z1) * vz) / L2 : 0;
      t = clamp(t, 0, 1);
      const px = s.x1 + vx * t, pz = s.z1 + vz * t;
      let dx = x - px, dz = z - pz;
      let d = Math.hypot(dx, dz);
      const rr = s.r + PR;
      if (d < rr) {
        if (d < 1e-5) {
          dx = vz; dz = -vx;
          d = Math.hypot(dx, dz) || 1;
        }
        x = px + (dx / d) * rr;
        z = pz + (dz / d) * rr;
        moved = true;
      }
    }
    if (!moved) break;
  }
  // keep the walker on the plot
  x = clamp(x, PLOT.x0 + 1.6, PLOT.x1 - 1.6);
  z = clamp(z, PLOT.z1 + 2.6, PLOT.z0 - 0.6);
  return [x, z];
}

/* ---------- input ---------- */
const input = { fx: 0, fz: 0, run: false };
const keys = {};

window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.run = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') input.run = false;
});

const stick = $('#stick');
const knob = $('#knob');
let stickId = null;
let stickOx = 0, stickOy = 0;
let lookId = null, lookX = 0, lookY = 0;

const H = () => window.innerHeight;
const Wd = () => window.innerWidth;

const R_STICK = 78;

function showStick(x, y) {
  stick.style.display = 'block';
  stick.style.left = x + 'px';
  stick.style.top = y + 'px';
  stickOx = x;
  stickOy = y;
  knob.style.transform = 'translate(-50%,-50%)';
}

function moveStick(x, y) {
  const R = 52;
  let dx = x - stickOx, dy = y - stickOy;
  const d = Math.hypot(dx, dy);
  if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
  knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  input.fx = dx / R;
  input.fz = dy / R;
}

function hideStick() {
  stick.style.display = 'none';
  input.fx = 0;
  input.fz = 0;
}

const cvs = renderer.domElement;
cvs.style.touchAction = 'none';

cvs.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const low = e.clientY > H() * 0.46;
  if (low && MODE.state === 'overview') enterWalk();
  if (low && stickId === null) {
    stickId = e.pointerId;
    showStick(e.clientX, e.clientY);
    moveStick(e.clientX, e.clientY);
  } else if (lookId === null) {
    lookId = e.pointerId;
    lookX = e.clientX;
    lookY = e.clientY;
  }
  cvs.setPointerCapture(e.pointerId);
});

cvs.addEventListener('pointermove', (e) => {
  if (e.pointerId === stickId) {
    moveStick(e.clientX, e.clientY);
  } else if (e.pointerId === lookId) {
    const dx = e.clientX - lookX, dy = e.clientY - lookY;
    lookX = e.clientX;
    lookY = e.clientY;
    const k = e.pointerType === 'mouse' ? 0.0032 : 0.0042;
    P.yaw -= dx * k;
    P.pitch = clamp(P.pitch - dy * k, -1.15, 1.05);
  }
});

function endPointer(e) {
  if (e.pointerId === stickId) { stickId = null; hideStick(); }
  if (e.pointerId === lookId) lookId = null;
}
cvs.addEventListener('pointerup', endPointer);
cvs.addEventListener('pointercancel', endPointer);
cvs.addEventListener('contextmenu', (e) => e.preventDefault());

/* ---------- camera ---------- */
camera.rotation.order = 'YXZ';

let velX = 0, velZ = 0;

function update(dt) {
  // keyboard
  let kx = 0, kz = 0;
  if (keys.KeyW || keys.ArrowUp) kz -= 1;
  if (keys.KeyS || keys.ArrowDown) kz += 1;
  if (keys.KeyA || keys.ArrowLeft) kx -= 1;
  if (keys.KeyD || keys.ArrowRight) kx += 1;

  let fx = clamp(input.fx + kx, -1, 1);
  let fz = clamp(input.fz + kz, -1, 1);
  const mag = Math.min(1, Math.hypot(fx, fz));
  if (mag > 0.001) {
    const n = Math.hypot(fx, fz) || 1;
    fx /= n; fz /= n;
  }

  const run = input.run || keys.ShiftLeft;
  const sp = P.speed * (run ? 1.85 : 1) * mag;
  const sinY = Math.sin(P.yaw), cosY = Math.cos(P.yaw);
  // forward is -Z rotated by yaw
  const wx = (-sinY * -fz + cosY * fx) * sp;
  const wz = (-cosY * -fz - sinY * fx) * sp;

  velX = lerp(velX, wx, clamp(dt * 12, 0, 1));
  velZ = lerp(velZ, wz, clamp(dt * 12, 0, 1));

  let nx = P.x + velX * dt;
  let nz = P.z + velZ * dt;
  const here = heightAt(P.x, P.z);
  const res = collide(nx, nz, here);
  P.x = res[0];
  P.z = res[1];

  const target = heightAt(P.x, P.z);
  P.y = lerp(P.y, target, clamp(dt * 11, 0, 1));
  if (Math.abs(P.y - target) < 0.02) P.y = target;
  const inB2 = P.x >= B.X - 1 && P.x <= B.X1 + 1 && P.z >= B.ZB - 1 && P.z <= 1;
  P.lvl = P.y > (inB2 ? BG : A.f1) - 0.35 ? 1 : 0;

  // head bob
  const moving = mag > 0.08 && Math.hypot(velX, velZ) > 0.25;
  P.bob += dt * (run ? 11.5 : 8.0) * (moving ? 1 : 0);
  const bobY = moving ? Math.sin(P.bob) * 0.016 : 0;
  const bobRoll = moving ? Math.sin(P.bob * 0.5) * 0.004 : 0;

  camera.position.set(P.x, P.y + P.eye + bobY, P.z);
  camera.rotation.y = P.yaw;
  camera.rotation.x = P.pitch;
  camera.rotation.z = bobRoll;
}

/* ---------- resize ---------- */
function onResize() {
  camera.aspect = (window.innerWidth) / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 120));

/* ---------- adaptive resolution so a mid-range phone holds a frame rate ---------- */
let acc = 0, frames = 0, lowStreak = 0, hiStreak = 0;
const STATS_CHIP = Q.get('stats') === '1' ? (function () {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;top:52px;right:14px;z-index:9;font:11px/1.5 ui-monospace,monospace;color:#e9dfc9;background:rgba(8,10,13,.72);border:1px solid rgba(217,182,117,.35);padding:4px 8px;border-radius:8px';
  d.textContent = '...';
  document.body.appendChild(d);
  return d;
})() : null;
function adapt(dt) {
  acc += dt;
  frames++;
  if (acc < 1.4) return;
  const fps = frames / acc;
  acc = 0;
  frames = 0;
  if (STATS_CHIP) {
    STATS_CHIP.textContent = Math.round(fps) + ' fps · ' + renderer.info.render.calls + ' calls · ' + Math.round(pixelRatio * 100) / 100 + 'x';
  }
  if (fps < 34) {
    lowStreak++;
    hiStreak = 0;
  } else if (fps > 56) {
    hiStreak++;
    lowStreak = 0;
  } else {
    lowStreak = hiStreak = 0;
  }
  const minPR = 0.7;
  if (lowStreak >= 2 && pixelRatio > minPR) {
    pixelRatio = Math.max(minPR, pixelRatio - 0.16);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    lowStreak = 0;
  } else if (hiStreak >= 6 && pixelRatio < MAXPR) {
    pixelRatio = Math.min(MAXPR, pixelRatio + 0.1);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    hiStreak = 0;
  }
}

/* ---------- optional camera override for stills ---------- */
if (Q.get('x')) P.x = parseFloat(Q.get('x'));
if (Q.get('z')) P.z = parseFloat(Q.get('z'));
if (Q.get('yaw')) P.yaw = parseFloat(Q.get('yaw'));
if (Q.get('pitch')) P.pitch = parseFloat(Q.get('pitch'));
if (Q.get('lvl')) { P.lvl = parseInt(Q.get('lvl'), 10); P.y = P.lvl ? A.f1 : 0; }
if (Q.get('eye')) P.eye = parseFloat(Q.get('eye'));
const SHOT = Q.get('shot') === '1';
const AUTO = parseInt(Q.get('auto') || '0', 10) || 0;
if (SHOT) {
  document.body.classList.add('shot');
  P.bob = 0;
  velX = velZ = 0;
}

/* ---------- debug: what surface is at this point ---------- */
/* ---------- main loop ---------- */
let last = performance.now();
let grabbed = false;
const shotStart = performance.now();
let readyFrames = 0;
function loop(now) {
  try {
  if (window.__failed) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!SHOT) {
    modeUpdate(dt);
    adapt(dt);
  } else {
    P.y = heightAt(P.x, P.z);
    /* ?auto=N holds the walk forward for N frames, so a headless run can
       prove a stair is actually climbable */
    if (AUTO) {
      const d = $('#diag');
      if (readyFrames < AUTO) input.fz = 1; else input.fz = 0;
      if (readyFrames % 30 === 0 && d) {
        d.textContent = (d.textContent || '') + ' f' + readyFrames + ' y=' + P.y.toFixed(2) + ' lvl=' + P.lvl + ' z=' + P.z.toFixed(1) + ' x=' + P.x.toFixed(1) + ' |';
      }
    }
    if (Q.get('mode') === 'walk') {
      setDollhouse(null);
      MODE.state = 'walk';
      document.body.classList.add('walking');
      document.body.classList.remove('overview');
    } else if (Q.get('mode') === 'over1') {
      MODE.state = 'overview';
      MODE.floor = 1;
      setDollhouse(1);
      if (typeof filterRoomBtns === 'function') filterRoomBtns();
    }
    modeUpdate(AUTO ? 1 / 60 : 0);
  }
  sky.position.set(camera.position.x, 0, camera.position.z);
  renderer.render(scene, camera);
  readyFrames++;
  window.__renderedOnce = true;
  if (readyFrames === 2) startTextures();
  if (Q.get('pick') && readyFrames === 3 && !window.__picked) {
    window.__picked = true;
    const [nx, ny] = Q.get('pick').split(',').map(Number);
    const rc2 = new THREE.Raycaster();
    rc2.setFromCamera(new THREE.Vector2(nx, ny), camera);
    const h2 = rc2.intersectObjects(scene.children, true);
    const el2 = document.createElement('div');
    el2.id = 'ray';
    el2.textContent = 'PICK ' + h2.slice(0, 4).map((h) => {
      const m = h.object.material;
      const c = m && m.color ? m.color.getHexString() : '??';
      return c + '@' + h.distance.toFixed(2) + ':' + (h.object.geometry ? h.object.geometry.type.slice(0, 9) : '') + '|y' + h.point.y.toFixed(2) + '|x' + h.point.x.toFixed(2) + '|z' + h.point.z.toFixed(2);
    }).join(' ; ');
    document.body.appendChild(el2);
  }
  if (SHOT && !grabbed) {
    const allTex = texPending > 0 && texDone >= texPending;
    const autoDone = !AUTO || readyFrames > AUTO + 8;
    if (autoDone && ((allTex && readyFrames > 4) || readyFrames > 260 + AUTO)) {
      grabbed = true;
      try {
        const d = renderer.domElement.toDataURL('image/png');
        const ta = document.createElement('div');
        ta.id = 'png';
        ta.style.display = 'none';
        ta.textContent = d;
        document.body.appendChild(ta);
        document.title = 'READY calls=' + renderer.info.render.calls + ' tris=' + renderer.info.render.triangles + ' m0=' + window.__perf.merged.meshes + ' m1=' + window.__perf.merged.mergedInto + ' L=' + window.__perf.lights;
      } catch (e) { document.title = 'GRABFAIL'; }
    }
  }
  if (grabbed && Q.get('live') !== '1') return;
  // keep producing frames: headless capture needs a live canvas
  if (readyFrames === 2) {
    renderer.shadowMap.autoUpdate = false;
    document.title = 'READY calls=' + renderer.info.render.calls + ' tris=' + renderer.info.render.triangles + ' m0=' + window.__perf.merged.meshes + ' m1=' + window.__perf.merged.mergedInto + ' L=' + window.__perf.lights;
    const v = $('#veil');
    if (v) v.classList.add('off');
  }
  requestAnimationFrame(loop);
  } catch (err) {
    showFailure(err);
  }
}

/* shadow map is baked once: the sun and the building never move */
renderer.shadowMap.autoUpdate = true;
requestAnimationFrame(loop);
/* ============================================================
   presentation: dollhouse overview, room names, fly-to-room
   ============================================================ */

const CLIP_Y = 1.38;
const NO_CLIP = ['grass', 'leafCard', 'lamp', 'cove', 'soil', 'paving', 'bark', 'leaf', 'leafDark'];
renderer.localClippingEnabled = true;

const PL_UP = new THREE.Plane(new THREE.Vector3(0, -1, 0), CLIP_Y);
const PL_UP1 = new THREE.Plane(new THREE.Vector3(0, -1, 0), A.f1 + CLIP_Y);
const PL_LO1 = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(A.f1 - 0.16));

let dollhouseFloor = null; // null = off, 0 or 1
let clipH = CLIP_Y;
const CLIP_TWEEN = { active: false, from: CLIP_Y, to: CLIP_Y, t: 0, dur: 1.15 };

/* the cut is animated, never switched: a wall that is there one frame and
   gone the next is exactly the popping he saw */
function tweenClip(to, dur) {
  CLIP_TWEEN.from = clipH;
  CLIP_TWEEN.to = to;
  CLIP_TWEEN.t = 0;
  CLIP_TWEEN.dur = dur || 1.15;
  CLIP_TWEEN.active = true;
}
function stepClip(dt) {
  if (!CLIP_TWEEN.active) return;
  CLIP_TWEEN.t += dt / CLIP_TWEEN.dur;
  const k = easeInOut(clamp(CLIP_TWEEN.t, 0, 1));
  clipH = lerp(CLIP_TWEEN.from, CLIP_TWEEN.to, k);
  PL_UP.constant = clipH;
  PL_UP1.constant = (CUR_HOUSE === 'B' ? BG : A.f1) + clipH;
  if (CLIP_TWEEN.t >= 1) CLIP_TWEEN.active = false;
}
const SKIP_MATS = new Set(['grass', 'leafCard', 'soil', 'paving', 'bark', 'leaf', 'leafDark']
  .map((k) => M[k]).filter(Boolean));
let clipTargets = null;

function collectClipTargets() {
  const seen = new Set();
  const list = [];
  scene.traverse((o) => {
    const m = o.material;
    if (!m) return;
    const arr = Array.isArray(m) ? m : [m];
    arr.forEach((mm) => {
      if (!mm || seen.has(mm)) return;
      seen.add(mm);
      if (SKIP_MATS.has(mm)) return;
      if (mm.type === 'ShaderMaterial') return;
      if (mm === shadowMat) return;
      list.push(mm);
    });
  });
  return list;
}

function setDollhouse(floor) {
  if (dollhouseFloor === floor) return;
  if (floor !== null && !CLIP_TWEEN.active) clipH = CLIP_Y;
  PL_UP.constant = clipH;
  PL_UP1.constant = (CUR_HOUSE === 'B' ? BG : A.f1) + clipH;
  dollhouseFloor = floor;
  const planes = floor === null ? null : floor === 0 ? [PL_UP] : [PL_UP1, PL_LO1];
  if (!clipTargets) clipTargets = collectClipTargets();
  clipTargets.forEach((m) => {
    m.clippingPlanes = planes;
    m.clipShadows = !!planes;
    m.needsUpdate = true;
  });
  renderer.shadowMap.needsUpdate = true;
}

/* ---------- rooms ---------- */
const ROOMS = [
  { id: 'hall', label: 'المدخل', x: 6.9, z: -2.8, yaw: 0, pitch: -0.04, lvl: 0 },
  { id: 'dining', label: 'السفرة', x: 2.3, z: -2.8, yaw: 0, pitch: -0.06, lvl: 0 },
  { id: 'living', label: 'الريسبشن', x: 6.55, z: -7.1, yaw: 0.86, pitch: -0.04, lvl: 0 },
  { id: 'kitchen', label: 'المطبخ', x: 10.25, z: -6.4, yaw: 0.06, pitch: -0.05, lvl: 0 },
  { id: 'stair', label: 'السلّم', x: 10.6, z: -2.85, yaw: 0.12, pitch: 0.02, lvl: 0 },
  { id: 'master', label: 'غرفة النوم الرئيسية', x: 3.2, z: -6.6, yaw: 0, pitch: -0.02, lvl: 1 },
  { id: 'bed2', label: 'غرفة نوم ٢', x: 2.3, z: -2.8, yaw: 0, pitch: -0.03, lvl: 1 },
  { id: 'bath', label: 'الحمام', x: 11.5, z: -7.2, yaw: 0.1, pitch: -0.03, lvl: 1 },
  { id: 'bhall', label: 'مدخل', x: 33.4, z: -3.6, yaw: 0, pitch: -0.03, lvl: 0, base: BP, house: 'B' },
  { id: 'bsalon', label: 'الصالون', x: 30.0, z: -8.6, yaw: -0.35, pitch: -0.03, lvl: 0, base: BP, house: 'B' },
  { id: 'bdining', label: 'السفرة', x: 36.8, z: -8.4, yaw: 0.35, pitch: -0.03, lvl: 0, base: BP, house: 'B' },
  { id: 'bmaster', label: 'غرفة النوم الرئيسية', x: 25.7, z: -8.6, yaw: 0, pitch: -0.03, lvl: 1, house: 'B' },
  { id: 'bbed2', label: 'غرفة نوم ٢', x: 41.0, z: -8.4, yaw: 0, pitch: -0.03, lvl: 1, house: 'B' },
  { id: 'bbath', label: 'الحمام', x: 41.0, z: -2.0, yaw: 0, pitch: -0.02, lvl: 1, house: 'B' },
  { id: 'bland', label: 'الصالة', x: 33.37, z: -7.4, yaw: 0, pitch: -0.02, lvl: 1, house: 'B', noBtn: true },
];
ROOMS.forEach((r) => {
  if (r.house === undefined) r.house = 'A';
  if (r.base === undefined) r.base = 0;
});
const roomY = (r) => (r.lvl ? (r.house === 'B' ? BG : A.f1) : 0) + r.base;

const roomBar = $('#rooms');
const labelLayer = $('#labels');

function enterWalk() {
  if (MODE.state === 'overview') goRoom(ROOMS[0]);
}
window.enterWalk = enterWalk;

const btnStart = document.createElement('button');
btnStart.textContent = 'ابدأ الجولة';
btnStart.style.cssText = 'background:#d9b675;color:#14100a;border-color:#d9b675;font-weight:700';
btnStart.addEventListener('click', enterWalk);
roomBar.appendChild(btnStart);

// floor switch first, then the rooms of that floor
const floorBar = document.createElement('div');
floorBar.style.cssText = 'display:flex;gap:7px;flex:0 0 auto';
const fBtns = [0, 1].map((f) => {
  const b = document.createElement('button');
  b.textContent = f === 0 ? 'الدور الأرضي' : 'الدور الأول';
  b.dataset.floor = String(f);
  b.addEventListener('click', () => showFloor(f));
  floorBar.appendChild(b);
  return b;
});
$('#floors').appendChild(floorBar);

// two houses: the room buttons belong to whichever one is showing
const houseBar = document.createElement('div');
houseBar.style.cssText = 'display:flex;gap:7px;flex:0 0 auto';
const hBtns = [['A', 'البيت ١'], ['B', 'البيت ٢']].map(([h, txt]) => {
  const b = document.createElement('button');
  b.textContent = txt;
  b.dataset.house = h;
  b.addEventListener('click', () => {
    const wasWalk = MODE.state !== 'overview';
    setHouse(h);
    if (wasWalk) goOverview();
  });
  houseBar.appendChild(b);
  return b;
});
$('#houses').appendChild(houseBar);

function setHouse(h) {
  CUR_HOUSE = h;
  hBtns.forEach((b) => b.classList.toggle('on', b.dataset.house === h));
  filterRoomBtns();
  floorBar.style.display = 'flex';
  if (MODE.state === 'overview') {
    setDollhouse(0);
    const c = overCam(0);
    camera.position.set(c.x, c.y, c.z);
    camera.rotation.y = curOver().yaw;
    camera.rotation.x = curOver().pitch;
  }
}
window.setHouse = setHouse;

const sep = document.createElement('div');
sep.style.cssText = 'flex:0 0 1px;background:rgba(217,182,117,.25);margin:4px 3px';
roomBar.appendChild(sep);

ROOMS.forEach((r) => {
  if (r.noBtn) return;
  const b = document.createElement('button');
  b.textContent = r.label;
  b.dataset.id = r.id;
  b.addEventListener('click', () => goRoom(r));
  roomBar.appendChild(b);
});

const labelEls = ROOMS.map((r) => {
  const d = document.createElement('div');
  d.className = 'lbl';
  d.textContent = r.label;
  d.style.opacity = '0';
  labelLayer.appendChild(d);
  return d;
});

/* ---------- modes ---------- */
const MODE = { state: 'overview', t: 0, dur: 1.15, from: null, to: null, then: null, floor: 0 };
const OVER = { x: 6.685, z: 5.2, yaw: 0, pitch: -0.87 };
const OVER_B = { x: 33.4, z: 11.0, y: 40.5, yaw: 0, pitch: -1.19 };
let CUR_HOUSE = (Q.get('house') || 'A').toUpperCase();
const curOver = () => (CUR_HOUSE === 'B' ? OVER_B : OVER);

function overCam(floor) {
  const o = curOver();
  return { x: o.x, y: (o.y || 13.2) + (floor ? (CUR_HOUSE === 'B' ? BG : A.f1) : 0), z: o.z, yaw: o.yaw, pitch: o.pitch };
}

function easeInOut(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function shortestAngle(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d;
}

function cameraState() {
  return { x: camera.position.x, y: camera.position.y, z: camera.position.z, yaw: camera.rotation.y, pitch: camera.rotation.x };
}

function flyTo(target, then) {
  MODE.from = cameraState();
  MODE.to = target;
  MODE.to.yaw = shortestAngle(MODE.from.yaw, target.yaw);
  MODE.t = 0;
  MODE.state = 'fly';
  MODE.then = then || null;
  roomBar.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
}

function filterRoomBtns() {
  roomBar.querySelectorAll('button[data-id]').forEach((b) => {
    const r = ROOMS.filter((x) => x.id === b.dataset.id)[0];
    b.style.display = r && r.house === CUR_HOUSE && r.lvl === MODE.floor ? '' : 'none';
  });
}

function showFloor(f) {
  MODE.floor = f;
  fBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.floor) === f));
  filterRoomBtns();
  if (MODE.state === 'overview') {
    setDollhouse(f);
    const c = overCam(f);
    camera.position.set(c.x, c.y, c.z);
  } else {
    const c = overCam(f);
    clipH = 60; PL_UP.constant = 60; PL_UP1.constant = A.f1 + 60;
    setDollhouse(f);
    tweenClip(CLIP_Y, MODE.dur);
    MODE.state = 'fly';
    MODE.from = cameraState();
    MODE.to = { x: c.x, y: c.y, z: c.z, yaw: curOver().yaw, pitch: curOver().pitch };
    MODE.t = 0;
    MODE.then = () => {
      MODE.state = 'overview';
      document.body.classList.remove('walking');
      document.body.classList.add('overview');
    };
  }
}

function goRoom(r) {
  if (dollhouseFloor !== null) tweenClip(60, MODE.dur);
  const y = roomY(r) + P.eye;
  flyTo({ x: r.x, y: y, z: r.z, yaw: r.yaw, pitch: r.pitch }, () => {
    setDollhouse(null);
    P.x = r.x;
    P.z = r.z;
    P.lvl = r.lvl;
    P.y = roomY(r);
    P.yaw = r.yaw;
    P.pitch = r.pitch;
    velX = velZ = 0;
    MODE.state = 'walk';
    document.body.classList.add('walking');
    document.body.classList.remove('overview');
    const b = roomBar.querySelector('button[data-id="' + r.id + '"]');
    if (b) b.classList.add('on');
  });
}

function goOverview() {
  const f = P.lvl;
  MODE.floor = f;
  fBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.floor) === f));
  clipH = 60; PL_UP.constant = 60; PL_UP1.constant = A.f1 + 60;
  setDollhouse(f);
  tweenClip(CLIP_Y, MODE.dur);
  MODE.state = 'fly';
  MODE.from = cameraState();
  const c = overCam(f);
  MODE.to = { x: c.x, y: c.y, z: c.z, yaw: curOver().yaw, pitch: curOver().pitch };
  MODE.t = 0;
  MODE.then = () => {
    MODE.state = 'overview';
    document.body.classList.remove('walking');
    document.body.classList.add('overview');
  };
  roomBar.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
}
$('#back').addEventListener('click', goOverview);

/* ---------- per-frame ---------- */
const projV = new THREE.Vector3();
const houseAt = (x) => (x >= 20 ? 'B' : 'A');
function walkRoomNow() {
  const h = houseAt(P.x), lv = P.lvl || 0;
  let best = null, bd = 64;
  for (const r of ROOMS) {
    if (r.house !== h || r.lvl !== lv) continue;
    const dx = P.x - r.x, dz = P.z - r.z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = r; }
  }
  return best;
}
const placed = [];
const roomNowEl = $('#roomnow');
function projectLabels() {
  const walk = MODE.state !== 'overview';
  placed.length = 0;
  if (!walk) {
    for (let i = 0; i < ROOMS.length; i++) {
      const r = ROOMS[i];
      const el = labelEls[i];
      if (r.lvl !== MODE.floor) { el.style.opacity = '0'; continue; }
      projV.set(r.x, roomY(r) + 1.3, r.z);
      projV.project(camera);
      if (projV.z > 1 || Math.abs(projV.x) > 1.2 || Math.abs(projV.y) > 1.2) { el.style.opacity = '0'; continue; }
      const sx = (projV.x * 0.5 + 0.5) * window.innerWidth;
      const sy = (-projV.y * 0.5 + 0.5) * window.innerHeight;
      const w = el.offsetWidth || 90, h = el.offsetHeight || 22;
      let ty = sy, ok = false;
      for (const dy of [0, -24, 24, -48, 48]) {
        let hit = false;
        for (const q of placed) {
          if (Math.abs(sx - q.x) < (w + q.w) / 2 + 6 && Math.abs(sy + dy - q.y) < (h + q.h) / 2 + 4) { hit = true; break; }
        }
        if (!hit) { ty = sy + dy; ok = true; break; }
      }
      if (!ok) { el.style.opacity = '0'; continue; }
      placed.push({ x: sx, y: ty, w: w, h: h });
      el.style.left = sx.toFixed(1) + 'px';
      el.style.top = ty.toFixed(1) + 'px';
      el.style.opacity = '1';
    }
    return;
  }
  const cur = walkRoomNow();
  if (roomNowEl && cur && roomNowEl.textContent !== cur.label) roomNowEl.textContent = cur.label;
  const hh = houseAt(P.x), lv = P.lvl || 0;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  for (let i = 0; i < ROOMS.length; i++) {
    const r = ROOMS[i];
    const el = labelEls[i];
    const dx = r.x - P.x, dz = r.z - P.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (r.house !== hh || r.lvl !== lv || d > 12 || d < 0.001 || (dx * fx + dz * fz) / d < 0.30) {
      el.style.opacity = '0';
      continue;
    }
    projV.set(r.x, roomY(r) + P.eye + 0.35, r.z);
    projV.project(camera);
    if (projV.z > 1 || Math.abs(projV.x) > 0.94 || Math.abs(projV.y) > 0.94) { el.style.opacity = '0'; continue; }
    el.style.left = ((projV.x * 0.5 + 0.5) * window.innerWidth).toFixed(1) + 'px';
    el.style.top = ((-projV.y * 0.5 + 0.5) * window.innerHeight).toFixed(1) + 'px';
    el.style.opacity = Math.min(0.66, Math.max(0.2, 0.95 - d / 22)).toFixed(2);
  }
}

function modeUpdate(dt) {
  stepClip(dt);
  if (MODE.state === 'overview') {
    const o = curOver();
    camera.position.set(o.x, (o.y || 13.2) + (MODE.floor ? (CUR_HOUSE === 'B' ? BG : A.f1) : 0), o.z);
    camera.rotation.y = o.yaw;
    camera.rotation.x = o.pitch;
    camera.rotation.z = 0;
    projectLabels();
    return;
  }
  if (MODE.state === 'fly') {
    MODE.t += dt / MODE.dur;
    const k = easeInOut(clamp(MODE.t, 0, 1));
    camera.position.set(
      lerp(MODE.from.x, MODE.to.x, k),
      lerp(MODE.from.y, MODE.to.y, k),
      lerp(MODE.from.z, MODE.to.z, k)
    );
    camera.rotation.y = lerp(MODE.from.yaw, MODE.to.yaw, k);
    camera.rotation.x = lerp(MODE.from.pitch, MODE.to.pitch, k);
    camera.rotation.z = 0;
    if (MODE.t >= 1) {
      const then = MODE.then;
      MODE.then = null;
      if (then) then();
      else MODE.state = 'walk';
    }
    projectLabels();
    return;
  }
  update(dt);
  projectLabels();
}

/* ---------- start in the dollhouse ---------- */
setDollhouse(0);
fBtns[0].classList.add('on');
document.body.classList.add('overview');
MODE.state = 'overview';
const c0 = overCam(0);
camera.position.set(c0.x, c0.y, c0.z);
camera.rotation.y = curOver().yaw;
camera.rotation.x = curOver().pitch;
P.y = 0;

/* start on whichever house the URL asked for */
setHouse(CUR_HOUSE);

/* verification entry: ?mode=walk&x=..&z=..&yaw=..&pitch=.. opens straight into the walk */
if (Q.get('mode') === 'walk') {
  const qx = parseFloat(Q.get('x')), qz = parseFloat(Q.get('z'));
  const start = isNaN(qx) || isNaN(qz) ? ROOMS[0] : { x: qx, z: qz };
  P.x = start.x;
  P.z = start.z;
  P.lvl = Q.get('lvl') === '1' ? 1 : 0;
  P.yaw = parseFloat(Q.get('yaw') || 0) || 0;
  P.pitch = parseFloat(Q.get('pitch') || 0) || 0;
  const hB = houseAt(P.x) === 'B';
  P.y = (P.lvl ? (hB ? BG : A.f1) : 0) + (hB && !P.lvl ? BP : 0);
  CUR_HOUSE = hB ? 'B' : 'A';
  setHouse(CUR_HOUSE);
  setDollhouse(null);
  MODE.state = 'walk';
  document.body.classList.add('walking');
  document.body.classList.remove('overview');
  camera.position.set(P.x, P.y + P.eye, P.z);
  camera.rotation.y = P.yaw;
  camera.rotation.x = P.pitch;
  camera.rotation.z = 0;
}

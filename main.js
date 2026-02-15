/* Hex RPG – minimal technical foundations (Phaser 3, no bundler)
   - axial coords (q,r)
   - circular map radius R
   - deterministic RNG (seed)
   - map generation: weighted terrains + road south->NE + START at (0,0)
   - render: Phaser Graphics polygons, simple procedural decorations
   - movement: click neighbor to move, UI updates
   - picking: pixelToAxial + axialRound
   - error trap to UI log
*/

(() => {
  'use strict';

  // ------------------------------
  // UI helpers (DOM)
  // ------------------------------
  const UI = {
    seedVal: document.getElementById('seedVal'),
    posVal: document.getElementById('posVal'),
    terrainVal: document.getElementById('terrainVal'),
    descVal: document.getElementById('descVal'),
    hoverVal: document.getElementById('hoverVal'),
    logList: document.getElementById('logList'),
    btnRegen: document.getElementById('btnRegen'),
    btnNewSeed: document.getElementById('btnNewSeed'),
  };

  function logLine(msg, kind = 'info') {
    const el = document.createElement('div');
    el.className = 'logline' + (kind === 'error' ? ' error' : '');
    el.textContent = msg;
    UI.logList.prepend(el);
  }

  // Error trap -> UI log
  window.addEventListener('error', (e) => {
    const msg = (e && e.error && e.error.stack) ? e.error.stack : String(e.message || e);
    logLine('ERROR: ' + msg, 'error');
  });
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e && e.reason ? e.reason : e;
    const msg = reason && reason.stack ? reason.stack : String(reason);
    logLine('PROMISE ERROR: ' + msg, 'error');
  });

  // ------------------------------
  // Deterministic RNG (mulberry32)
  // ------------------------------
  function xmur3(str) {
    // String -> 32-bit seed
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function() {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return h >>> 0;
    };
  }

  function mulberry32(a) {
    return function() {
      let t = a += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeRng(seedStr) {
    const seedGen = xmur3(seedStr);
    return mulberry32(seedGen());
  }

  function randInt(rng, min, maxInclusive) {
    return Math.floor(rng() * (maxInclusive - min + 1)) + min;
  }

  // ------------------------------
  // Hex math (axial coords)
  // ------------------------------
  const SQRT3 = Math.sqrt(3);

  // Pointy-top axial layout
  function axialToPixel(q, r, size) {
    const x = size * (SQRT3 * q + (SQRT3 / 2) * r);
    const y = size * (3 / 2) * r;
    return { x, y };
  }

  function pixelToAxial(x, y, size) {
    const q = (SQRT3 / 3 * x - 1 / 3 * y) / size;
    const r = (2 / 3 * y) / size;
    return { q, r };
  }

  function axialRound(fracQ, fracR) {
    // Convert axial fractional -> cube, then round, then back
    let x = fracQ;
    let z = fracR;
    let y = -x - z;

    let rx = Math.round(x);
    let ry = Math.round(y);
    let rz = Math.round(z);

    const xDiff = Math.abs(rx - x);
    const yDiff = Math.abs(ry - y);
    const zDiff = Math.abs(rz - z);

    if (xDiff > yDiff && xDiff > zDiff) {
      rx = -ry - rz;
    } else if (yDiff > zDiff) {
      ry = -rx - rz;
    } else {
      rz = -rx - ry;
    }

    return { q: rx, r: rz };
  }

  function hexDistance(aq, ar, bq, br) {
    // axial distance = (|dq| + |dr| + |ds|)/2
    const dq = aq - bq;
    const dr = ar - br;
    const ds = (-aq - ar) - (-bq - br);
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(ds)) / 2;
  }

  const DIRS = [
    { q: 1, r: 0 },   // E
    { q: 1, r: -1 },  // NE
    { q: 0, r: -1 },  // NW
    { q: -1, r: 0 },  // W
    { q: -1, r: 1 },  // SW
    { q: 0, r: 1 },   // SE
  ];

  function neighbors(q, r) {
    return DIRS.map(d => ({ q: q + d.q, r: r + d.r }));
  }

  function key(q, r) { return q + ',' + r; }

  // ------------------------------
  // World model
  // ------------------------------
  const TERRAIN = {
    START: 'START',
    PLAIN: 'PLAIN',
    FOREST: 'FOREST',
    HILL: 'HILL',
    WATER: 'WATER',
    ROAD: 'ROAD',
  };

  const TERRAIN_META = {
    START:  { name: 'Start',  desc: 'Twój punkt startu – bezpieczne miejsce w centrum mapy.' },
    PLAIN:  { name: 'Równina', desc: 'Otwarte tereny, dobre do podróży i eksploracji.' },
    FOREST: { name: 'Las',    desc: 'Gęste zarośla. Coś może się tu ukrywać.' },
    HILL:   { name: 'Wzgórza',desc: 'Wyżej położone tereny z dobrą widocznością.' },
    WATER:  { name: 'Woda',   desc: 'Nieprzekraczalna przeszkoda (w przyszłości: mosty/łodzie).' },
    ROAD:   { name: 'Droga',  desc: 'Udeptany trakt prowadzący przez mapę.' },
  };

  // Weighted terrain distribution (excluding START/ROAD)
  const TERRAIN_WEIGHTS = [
    { t: TERRAIN.PLAIN,  w: 52 },
    { t: TERRAIN.FOREST, w: 22 },
    { t: TERRAIN.HILL,   w: 16 },
    { t: TERRAIN.WATER,  w: 10 },
  ];

  function weightedPick(rng, items) {
    let total = 0;
    for (const it of items) total += it.w;
    let roll = rng() * total;
    for (const it of items) {
      roll -= it.w;
      if (roll <= 0) return it.t;
    }
    return items[items.length - 1].t;
  }

  // world.hexes: Map "q,r" -> cell
  const world = {
    radius: 7,
    seed: 'demo-0001',
    rng: null,
    hexes: new Map(),
    player: { q: 0, r: 0 },
    hover: null,
  };

  // ------------------------------
  // World generation
  // ------------------------------
  function generateWorld(seedStr, radius) {
    world.radius = radius;
    world.seed = seedStr;
    world.rng = makeRng(seedStr);
    world.hexes = new Map();
    world.player = { q: 0, r: 0 };
    world.hover = null;

    // Create ring/circle radius R in axial coords
    const R = radius;
    for (let q = -R; q <= R; q++) {
      const rMin = Math.max(-R, -q - R);
      const rMax = Math.min(R, -q + R);
      for (let r = rMin; r <= rMax; r++) {
        const cell = {
          q, r,
          terrain: TERRAIN.PLAIN,
          flags: {},
        };
        world.hexes.set(key(q, r), cell);
      }
    }

    // START always at (0,0)
    const start = world.hexes.get(key(0, 0));
    if (start) start.terrain = TERRAIN.START;

    // Road: from south border (0,R) to NE-ish (R,0) using direction NE (1,-1),
    // adjusting if a step goes outside map.
    const roadCells = new Set();
    let rq = 0, rr = R;
    for (let i = 0; i < R * 2 + 1; i++) {
      const k = key(rq, rr);
      const c = world.hexes.get(k);
      if (c && !(rq === 0 && rr === 0)) roadCells.add(k);

      // try NE step
      let nq = rq + 1, nr = rr - 1;
      if (!world.hexes.has(key(nq, nr))) {
        // fallback: step E or NW to stay inside (keeps roughly diagonal path)
        const alt = [
          { q: rq + 1, r: rr },     // E
          { q: rq, r: rr - 1 },     // NW
          { q: rq + 0, r: rr + 1 }, // SE
        ].find(p => world.hexes.has(key(p.q, p.r)));
        if (!alt) break;
        nq = alt.q; nr = alt.r;
      }
      rq = nq; rr = nr;
      if (rq === R && rr === 0) {
        const kk = key(rq, rr);
        if (world.hexes.has(kk)) roadCells.add(kk);
        break;
      }
    }

    // Assign random terrain with rules:
    // - near start (distance <= 2): no WATER
    // - ROAD cells forced
    for (const cell of world.hexes.values()) {
      const k = key(cell.q, cell.r);
      if (cell.q === 0 && cell.r === 0) continue;

      if (roadCells.has(k)) {
        cell.terrain = TERRAIN.ROAD;
        continue;
      }

      const dist = hexDistance(0, 0, cell.q, cell.r);
      let terrain = weightedPick(world.rng, TERRAIN_WEIGHTS);
      if (dist <= 2 && terrain === TERRAIN.WATER) {
        // re-roll without water
        terrain = weightedPick(world.rng, TERRAIN_WEIGHTS.filter(x => x.t !== TERRAIN.WATER));
      }
      cell.terrain = terrain;
    }

    // Ensure neighbors of start are not WATER (extra safety)
    for (const n of neighbors(0, 0)) {
      const c = world.hexes.get(key(n.q, n.r));
      if (c && c.terrain === TERRAIN.WATER) c.terrain = TERRAIN.PLAIN;
    }

    logLine(`Wygenerowano mapę: R=${R}, hexów=${world.hexes.size}, seed="${seedStr}"`);
    updateStatusUI();
  }

  function enterHex(q, r) {
    world.player.q = q;
    world.player.r = r;

    const cell = world.hexes.get(key(q, r));
    if (cell) {
      logLine(`Wejście na heks (${q},${r}) – ${TERRAIN_META[cell.terrain].name}`);
    } else {
      logLine(`Wejście poza mapę? (${q},${r})`, 'error');
    }
    updateStatusUI();
  }

  function tryMove(q, r) {
    const from = world.player;
    const dist = hexDistance(from.q, from.r, q, r);
    if (dist !== 1) {
      logLine(`Ruch odrzucony: (${q},${r}) nie jest sąsiadem.`, 'error');
      return false;
    }
    const cell = world.hexes.get(key(q, r));
    if (!cell) return false;

    // For now: WATER blocks movement
    if (cell.terrain === TERRAIN.WATER) {
      logLine('Nie możesz wejść na wodę.', 'error');
      return false;
    }

    enterHex(q, r);
    return true;
  }

  // ------------------------------
  // Rendering (Phaser)
  // ------------------------------
  const COLORS = {
    [TERRAIN.START]: 0xC7FF6B,
    [TERRAIN.PLAIN]: 0x4FB477,
    [TERRAIN.FOREST]:0x2B7F4C,
    [TERRAIN.HILL]:  0x8E9960,
    [TERRAIN.WATER]: 0x3B77C6,
    [TERRAIN.ROAD]:  0xB48A5A,
  };

  // Simple outline colors
  const OUTLINE_NORMAL = 0x000000;
  const OUTLINE_HOVER = 0x7CF7D4;
  const OUTLINE_PLAYER = 0xFFFFFF;

  function hexCorner(centerX, centerY, size, i) {
    // pointy-top corners: angle 30 + 60*i degrees
    const angle = (Math.PI / 180) * (60 * i - 30);
    return {
      x: centerX + size * Math.cos(angle),
      y: centerY + size * Math.sin(angle),
    };
  }

  function hexPolygonPoints(cx, cy, size) {
    const pts = [];
    for (let i = 0; i < 6; i++) {
      const p = hexCorner(cx, cy, size, i);
      pts.push(p.x, p.y);
    }
    return pts;
  }

  function drawDecorations(g, cell, cx, cy, size) {
    // No assets: stylized procedural marks per terrain
    // Keep it lightweight (a few primitives)
    const t = cell.terrain;

    if (t === TERRAIN.FOREST) {
      // a few small "trees" as triangles + trunks
      const count = 3;
      for (let i = 0; i < count; i++) {
        const ox = (i - 1) * (size * 0.25) + (cell.q * 7 + cell.r * 11) % 5 - 2;
        const oy = ((i % 2) - 0.5) * (size * 0.20) + (cell.q * 13 + cell.r * 5) % 5 - 2;
        const tx = cx + ox;
        const ty = cy + oy;

        // trunk
        g.fillStyle(0x3A2A1D, 0.55);
        g.fillRect(tx - 1.5, ty + size * 0.10, 3, size * 0.14);

        // canopy
        g.fillStyle(0x154D2E, 0.55);
        g.beginPath();
        g.moveTo(tx, ty - size * 0.22);
        g.lineTo(tx - size * 0.18, ty + size * 0.05);
        g.lineTo(tx + size * 0.18, ty + size * 0.05);
        g.closePath();
        g.fillPath();
      }
    } else if (t === TERRAIN.HILL) {
      // soft ridge lines
      g.lineStyle(2, 0x2A2A2A, 0.12);
      for (let i = 0; i < 3; i++) {
        const y = cy + (i - 1) * size * 0.18;
        g.beginPath();
        g.moveTo(cx - size * 0.35, y);
        g.quadraticCurveTo(cx, y - size * 0.12, cx + size * 0.35, y);
        g.strokePath();
      }
    } else if (t === TERRAIN.WATER) {
      // small waves
      g.lineStyle(2, 0xFFFFFF, 0.12);
      for (let i = 0; i < 3; i++) {
        const y = cy + (i - 1) * size * 0.16;
        g.beginPath();
        g.moveTo(cx - size * 0.32, y);
        g.quadraticCurveTo(cx - size * 0.16, y - size * 0.08, cx, y);
        g.quadraticCurveTo(cx + size * 0.16, y + size * 0.08, cx + size * 0.32, y);
        g.strokePath();
      }
    } else if (t === TERRAIN.ROAD) {
      // dashed center line
      g.lineStyle(3, 0x2A1F16, 0.22);
      g.beginPath();
      g.moveTo(cx - size * 0.30, cy);
      g.lineTo(cx + size * 0.30, cy);
      g.strokePath();
    } else if (t === TERRAIN.PLAIN) {
      // subtle dots as "grass"
      g.fillStyle(0x000000, 0.06);
      const dots = 6;
      for (let i = 0; i < dots; i++) {
        const ox = ((cell.q * 31 + cell.r * 17 + i * 19) % 17) - 8;
        const oy = ((cell.q * 23 + cell.r * 29 + i * 13) % 17) - 8;
        g.fillCircle(cx + ox * 0.6, cy + oy * 0.6, 1.2);
      }
    } else if (t === TERRAIN.START) {
      // small star-ish mark
      g.lineStyle(2, 0x1A1A1A, 0.28);
      g.beginPath();
      g.moveTo(cx, cy - size * 0.25); g.lineTo(cx, cy + size * 0.25);
      g.moveTo(cx - size * 0.22, cy); g.lineTo(cx + size * 0.22, cy);
      g.moveTo(cx - size * 0.16, cy - size * 0.16); g.lineTo(cx + size * 0.16, cy + size * 0.16);
      g.moveTo(cx + size * 0.16, cy - size * 0.16); g.lineTo(cx - size * 0.16, cy + size * 0.16);
      g.strokePath();
    }
  }

  class MainScene extends Phaser.Scene {
    constructor() {
      super('MainScene');
      this.gTerrain = null;
      this.gOverlay = null;
      this.gPlayer = null;

      this.hexSize = 34; // px
      this.origin = { x: 0, y: 0 };
      this.cameraTarget = { x: 0, y: 0 };
      this.isDragging = false;
      this.dragStart = null;
      this.camStart = null;
    }

    create() {
      // Layers
      this.gTerrain = this.add.graphics();
      this.gOverlay = this.add.graphics();
      this.gPlayer = this.add.graphics();

      // Background subtle vignette by filling rect once (not required)
      this.cameras.main.setBackgroundColor('#0b0e1a');

      // Compute origin to center map
      this.recenterOrigin();

      this.drawAll();

      // Mouse move -> hover cell
      this.input.on('pointermove', (p) => {
        if (this.isDragging) {
          const dx = p.x - this.dragStart.x;
          const dy = p.y - this.dragStart.y;
          this.cameras.main.scrollX = this.camStart.x - dx;
          this.cameras.main.scrollY = this.camStart.y - dy;
          return;
        }
        const cell = this.pickCell(p.worldX, p.worldY);
        if (cell) {
          world.hover = { q: cell.q, r: cell.r };
          UI.hoverVal.textContent = `(${cell.q},${cell.r})`;
        } else {
          world.hover = null;
          UI.hoverVal.textContent = '—';
        }
        this.drawOverlay();
      });

      // Click -> try move
      this.input.on('pointerup', (p) => {
        if (p.rightButtonReleased()) return;
        if (this.isDragging) {
          this.isDragging = false;
          return;
        }
        const cell = this.pickCell(p.worldX, p.worldY);
        if (!cell) return;
        tryMove(cell.q, cell.r);
        this.drawOverlay();
        this.drawPlayer();
      });

      // Drag to pan (middle mouse or space? keep simple: right mouse drag)
      this.input.on('pointerdown', (p) => {
        if (p.rightButtonDown()) {
          this.isDragging = true;
          this.dragStart = { x: p.x, y: p.y };
          this.camStart = { x: this.cameras.main.scrollX, y: this.cameras.main.scrollY };
        }
      });

      // Keyboard shortcuts
      this.input.keyboard.on('keydown-R', () => {
        // regenerate same seed
        generateWorld(world.seed, world.radius);
        this.recenterOrigin();
        this.drawAll();
        logLine('Regeneracja świata (ten sam seed).');
      });
      this.input.keyboard.on('keydown-N', () => {
        // new seed
        world.seed = 'seed-' + Date.now().toString(36);
        generateWorld(world.seed, world.radius);
        this.recenterOrigin();
        this.drawAll();
        logLine('Nowy seed -> nowa mapa.');
      });

      // Buttons
      UI.btnRegen.addEventListener('click', () => this.input.keyboard.emit('keydown-R'));
      UI.btnNewSeed.addEventListener('click', () => this.input.keyboard.emit('keydown-N'));

      // Start state
      enterHex(0, 0);
      this.drawOverlay();
      this.drawPlayer();

      logLine('Tip: PPM przeciągnij, aby przesunąć kamerę.');
    }

    recenterOrigin() {
      // Center the map around canvas center
      const cam = this.cameras.main;
      this.origin.x = cam.width / 2;
      this.origin.y = cam.height / 2;

      // also reset camera scroll so that origin is "world center"
      cam.scrollX = 0;
      cam.scrollY = 0;
    }

    pickCell(worldX, worldY) {
      const localX = worldX - this.origin.x;
      const localY = worldY - this.origin.y;
      const frac = pixelToAxial(localX, localY, this.hexSize);
      const rounded = axialRound(frac.q, frac.r);
      const cell = world.hexes.get(key(rounded.q, rounded.r));
      return cell || null;
    }

    drawAll() {
      this.drawTerrain();
      this.drawOverlay();
      this.drawPlayer();
    }

    drawTerrain() {
      const g = this.gTerrain;
      g.clear();

      // Slight shadow under each hex (cheap depth)
      const shadow = this.add.graphics();
      shadow.clear();
      shadow.fillStyle(0x000000, 0.10);

      for (const cell of world.hexes.values()) {
        const p = axialToPixel(cell.q, cell.r, this.hexSize);
        const cx = this.origin.x + p.x;
        const cy = this.origin.y + p.y;

        // shadow
        const ptsShadow = hexPolygonPoints(cx + 1.5, cy + 2.0, this.hexSize * 0.98);
        shadow.fillPoints(ptsShadow, true);

        // hex fill
        g.fillStyle(COLORS[cell.terrain] || 0xffffff, 0.92);
        const pts = hexPolygonPoints(cx, cy, this.hexSize * 0.98);
        g.fillPoints(pts, true);

        // border
        g.lineStyle(1, OUTLINE_NORMAL, 0.18);
        g.strokePoints(pts, true);

        // decorations
        drawDecorations(g, cell, cx, cy, this.hexSize);
      }

      shadow.destroy(); // one-off helper
    }

    drawOverlay() {
      const g = this.gOverlay;
      g.clear();

      // Hover outline
      if (world.hover) {
        const cell = world.hexes.get(key(world.hover.q, world.hover.r));
        if (cell) {
          const p = axialToPixel(cell.q, cell.r, this.hexSize);
          const cx = this.origin.x + p.x;
          const cy = this.origin.y + p.y;
          const pts = hexPolygonPoints(cx, cy, this.hexSize * 1.02);
          g.lineStyle(3, OUTLINE_HOVER, 0.55);
          g.strokePoints(pts, true);
        }
      }

      // Player hex outline
      const pc = world.hexes.get(key(world.player.q, world.player.r));
      if (pc) {
        const p = axialToPixel(pc.q, pc.r, this.hexSize);
        const cx = this.origin.x + p.x;
        const cy = this.origin.y + p.y;
        const pts = hexPolygonPoints(cx, cy, this.hexSize * 1.03);
        g.lineStyle(3, OUTLINE_PLAYER, 0.60);
        g.strokePoints(pts, true);
      }
    }

    drawPlayer() {
      const g = this.gPlayer;
      g.clear();

      const cell = world.hexes.get(key(world.player.q, world.player.r));
      if (!cell) return;

      const p = axialToPixel(cell.q, cell.r, this.hexSize);
      const cx = this.origin.x + p.x;
      const cy = this.origin.y + p.y;

      // soft shadow
      g.fillStyle(0x000000, 0.22);
      g.fillCircle(cx + 2.2, cy + 3.2, this.hexSize * 0.22);

      // body
      g.fillStyle(0xF2E9FF, 0.95);
      g.fillCircle(cx, cy, this.hexSize * 0.22);

      // head dot
      g.fillStyle(0x1A1A1A, 0.55);
      g.fillCircle(cx + this.hexSize * 0.07, cy - this.hexSize * 0.05, this.hexSize * 0.04);
    }

    resize(w, h) {
      this.scale.resize(w, h);
      this.recenterOrigin();
      this.drawAll();
    }
  }

  // ------------------------------
  // UI updates
  // ------------------------------
  function updateStatusUI() {
    UI.seedVal.textContent = world.seed;
    UI.posVal.textContent = `(${world.player.q},${world.player.r})`;
    const cell = world.hexes.get(key(world.player.q, world.player.r));
    if (cell) {
      UI.terrainVal.textContent = TERRAIN_META[cell.terrain].name;
      UI.descVal.textContent = TERRAIN_META[cell.terrain].desc;
    } else {
      UI.terrainVal.textContent = '—';
      UI.descVal.textContent = '—';
    }
  }

  // ------------------------------
  // Boot
  // ------------------------------
  // Seed: from URL ?seed=..., else default
  function readSeedFromUrl() {
    const params = new URLSearchParams(location.search);
    const seed = params.get('seed');
    if (seed && seed.trim().length) return seed.trim();
    return world.seed;
  }

  generateWorld(readSeedFromUrl(), world.radius);
  UI.seedVal.textContent = world.seed;

  const config = {
    type: Phaser.AUTO,
    parent: 'game',
    width: window.innerWidth - 340,
    height: window.innerHeight,
    scene: [MainScene],
    render: { pixelArt: false, antialias: true },
    scale: { mode: Phaser.Scale.NONE },
    input: { mouse: { preventDefaultWheel: false } },
  };

  const game = new Phaser.Game(config);

  // Resize handler
  window.addEventListener('resize', () => {
    const w = window.innerWidth - 340;
    const h = window.innerHeight;
    const scene = game.scene.getScene('MainScene');
    if (scene) scene.resize(w, h);
  });

  // expose a tiny debug API in console (optional)
  window.__hex = {
    world,
    generateWorld,
    enterHex,
    tryMove,
    neighbors,
    axialToPixel,
    pixelToAxial,
    axialRound,
    hexDistance,
  };
})();

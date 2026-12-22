/**
 * Symbols of the World — Immersive 3D Earth Welcome Environment
 *
 * Uses local Three.js r170 (no CDN, zero external texture downloads).
 * Renders ONLY while #screen-welcome is active and the tab is visible.
 * Gracefully falls back to CSS cosmic gradient + stars if WebGL is unavailable.
 */

import * as THREE from "../assets/vendor/three/three.module.min.js";

let containerEl = null;
let canvasEl = null;
let renderer = null;
let scene = null;
let camera = null;
let earthGroup = null;
let earthMesh = null;
let cloudsMesh = null;
let flagsGroup = null;
let satellites = [];
let starPoints = null;
let dustPoints = null;
let orbitingFlags = [];

let rafId = null;
let isActive = false;
let initialized = false;
let webglFailed = false;
let animTime = 0;
let lastTs = 0;
let pointerX = 0;
let pointerY = 0;
let smoothPointerX = 0;
let smoothPointerY = 0;

const reducedMotion = () =>
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ===================================================
   EQUIRRECTANGULAR PROCEDURAL EARTH TEXTURE (Stylised!)
   Recognisable continents on vibrant cartoon-realistic oceans.
   =================================================== */
function llToXY(lon, lat, w, h) {
  return [((lon + 180) / 360) * w, ((90 - lat) / 180) * h];
}

function drawPolygonLL(ctx, pts, w, h, fill, stroke = null, strokeW = 0) {
  if (!pts.length) return;
  ctx.beginPath();
  const [sx, sy] = llToXY(pts[0][0], pts[0][1], w, h);
  ctx.moveTo(sx, sy);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = llToXY(pts[i][0], pts[i][1], w, h);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke && strokeW > 0) {
    ctx.lineJoin = "round";
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function createEarthTextures() {
  const W = 1024;
  const H = 512;

  // --- 1. Color (Albedo) Canvas ---
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // Vibrant ocean gradient
  const ocean = ctx.createLinearGradient(0, 0, 0, H);
  ocean.addColorStop(0.0, "#75D2F8");
  ocean.addColorStop(0.18, "#299CEE");
  ocean.addColorStop(0.5, "#1D7FD9");
  ocean.addColorStop(0.82, "#2495E8");
  ocean.addColorStop(1.0, "#7ED6FA");
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, W, H);

  // Subtle soft ocean wave shimmer bands
  ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
  for (let i = 0; i < 36; i++) {
    const rx = (i * 197) % W;
    const ry = 40 + ((i * 89) % (H - 80));
    ctx.beginPath();
    ctx.ellipse(rx, ry, 42 + (i % 5) * 14, 4 + (i % 3) * 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Approximate stylised continent polygons (lon, lat)
  const continents = [
    // North America
    {
      pts: [
        [-168, 66], [-142, 70], [-112, 70], [-92, 62], [-84, 52],
        [-78, 56], [-64, 58], [-56, 48], [-66, 44], [-75, 36],
        [-80, 25], [-83, 29], [-90, 29], [-96, 26], [-97, 21],
        [-88, 21], [-83, 10], [-78, 8], [-85, 11], [-94, 16],
        [-105, 20], [-114, 30], [-122, 36], [-125, 48], [-134, 56],
        [-148, 60], [-162, 56]
      ],
      fill: "#4CD07E"
    },
    // Greenland
    {
      pts: [[-56, 62], [-44, 60], [-22, 70], [-18, 80], [-42, 83], [-68, 76]],
      fill: "#E8F8FF"
    },
    // South America
    {
      pts: [
        [-78, 10], [-62, 10], [-50, 1], [-36, -6], [-38, -16],
        [-43, -23], [-52, -32], [-64, -44], [-68, -55], [-74, -50],
        [-72, -34], [-71, -18], [-81, -5], [-79, 4]
      ],
      fill: "#43C876"
    },
    // Europe
    {
      pts: [
        [-9, 37], [-9, 43], [-2, 46], [2, 51], [8, 55], [10, 62],
        [20, 69], [34, 70], [42, 65], [40, 50], [32, 45], [24, 38],
        [18, 40], [14, 44], [6, 43], [0, 38]
      ],
      fill: "#59D682"
    },
    // UK & Ireland
    { pts: [[-8, 51], [-2, 50], [2, 52], [-2, 58], [-7, 56]], fill: "#5FD988" },
    // Africa
    {
      pts: [
        [-17, 15], [-16, 28], [-6, 35], [10, 37], [25, 32],
        [33, 30], [43, 12], [51, 10], [41, -3], [36, -24],
        [28, -33], [18, -34], [14, -20], [10, -4], [8, 5],
        [-4, 5], [-13, 9]
      ],
      fill: "#66D97C"
    },
    // Madagascar
    { pts: [[44, -24], [49, -13], [50, -16], [47, -25]], fill: "#4DC976" },
    // Asia
    {
      pts: [
        [28, 40], [36, 36], [36, 20], [44, 13], [56, 22], [50, 29],
        [62, 26], [68, 22], [74, 8], [80, 14], [88, 22], [96, 16],
        [102, 2], [105, 10], [112, 20], [122, 28], [124, 38],
        [136, 42], [144, 54], [168, 62], [178, 68], [140, 74],
        [98, 76], [60, 72], [42, 66], [40, 50], [32, 45]
      ],
      fill: "#4DD17E"
    },
    // Japan
    { pts: [[130, 32], [136, 34], [142, 40], [144, 44], [139, 43], [132, 36]], fill: "#6EE092" },
    // Indonesia / SE Asia islands
    { pts: [[98, 3], [112, -4], [120, -6], [116, -9], [102, -6]], fill: "#5AD382" },
    { pts: [[110, 4], [118, 4], [119, -2], [112, -3]], fill: "#5AD382" },
    // Australia
    {
      pts: [
        [114, -22], [126, -14], [136, -12], [143, -11], [153, -24],
        [150, -37], [139, -36], [130, -32], [116, -34], [113, -26]
      ],
      fill: "#72DA7C"
    },
    // New Zealand
    { pts: [[167, -45], [173, -41], [177, -36], [174, -40], [170, -46]], fill: "#5AD382" },
    // Antarctica
    {
      pts: [
        [-180, -90], [-180, -72], [-120, -70], [-60, -68],
        [0, -71], [60, -68], [120, -67], [180, -72], [180, -90]
      ],
      fill: "#EBF8FF"
    }
  ];

  // Draw bright turquoise coastal glow first!
  continents.forEach((ct) => {
    drawPolygonLL(ctx, ct.pts, W, H, ct.fill, "rgba(101, 224, 232, 0.6)", 12);
  });
  // Crisp soft landmass pass (no harsh dark line — silky stylised Pixar feel)
  continents.forEach((ct) => {
    drawPolygonLL(ctx, ct.pts, W, H, ct.fill);
  });

  // Warm sunny desert accents (Sahara, Arabia, Outback, SW USA)
  const deserts = [
    [[-12, 20], [10, 18], [32, 18], [34, 29], [10, 32], [-10, 29]], // Sahara
    [[39, 18], [52, 18], [50, 28], [41, 28]], // Arabia
    [[120, -24], [140, -22], [142, -29], [124, -30]], // Outback
    [[-114, 34], [-103, 33], [-104, 28], [-112, 29]], // SW US
    [[82, 40], [102, 40], [100, 44], [84, 44]] // Gobi touch
  ];
  ctx.globalAlpha = 0.72;
  deserts.forEach((pts) => drawPolygonLL(ctx, pts, W, H, "#F2D27A"));
  ctx.globalAlpha = 1.0;

  // Soft snowy cap touch at far north
  const arctic = ctx.createLinearGradient(0, 0, 0, 44);
  arctic.addColorStop(0, "rgba(240, 250, 255, 0.95)");
  arctic.addColorStop(1, "rgba(240, 250, 255, 0)");
  ctx.fillStyle = arctic;
  ctx.fillRect(0, 0, W, 44);

  const albedoTex = new THREE.CanvasTexture(c);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = 4;

  // --- 2. Drifting Cloud Layer Texture ---
  const cc = document.createElement("canvas");
  cc.width = W;
  cc.height = H;
  const cctx = cc.getContext("2d");
  cctx.clearRect(0, 0, W, H);

  // Soft rounded cartoon cloud bands
  const cloudSeeds = [
    [120, 115, 76, 16], [310, 145, 92, 18], [520, 108, 68, 15],
    [760, 136, 105, 19], [930, 118, 64, 15], [190, 232, 88, 16],
    [430, 250, 74, 14], [650, 224, 96, 18], [860, 256, 80, 15],
    [95, 342, 72, 15], [340, 365, 104, 19], [585, 345, 86, 16],
    [800, 372, 92, 18], [970, 348, 56, 14], [240, 426, 68, 12],
    [700, 434, 80, 13]
  ];
  cctx.fillStyle = "rgba(255, 255, 255, 0.78)";
  cloudSeeds.forEach(([x, y, rx, ry]) => {
    for (let dx = -rx * 0.55; dx <= rx * 0.55; dx += rx * 0.36) {
      const rScale = 1 - Math.abs(dx) / (rx * 1.15);
      cctx.beginPath();
      cctx.ellipse(x + dx, y - rScale * 5, rx * 0.42 * rScale + 12, ry * rScale + 4, 0, 0, Math.PI * 2);
      cctx.fill();
    }
  });
  const cloudTex = new THREE.CanvasTexture(cc);
  cloudTex.colorSpace = THREE.SRGBColorSpace;

  return { albedoTex, cloudTex };
}

/* ===================================================
   SOFT ATMOSPHERIC FRESNEL GLOW SHADER
   =================================================== */
function createAtmosphereMesh(radius) {
  const geo = new THREE.SphereGeometry(radius, 48, 48);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      glowColor: { value: new THREE.Color("#65C7F2") },
      rimColor: { value: new THREE.Color("#C7B8FF") }
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 glowColor;
      uniform vec3 rimColor;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float fresnel = pow(0.66 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.2);
        vec3 col = mix(glowColor, rimColor, 0.32);
        gl_FragColor = vec4(col, clamp(fresnel * 1.15, 0.0, 0.85));
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false
  });
  return new THREE.Mesh(geo, mat);
}

/* ===================================================
   MINIATURE STYLISED SATELLITES
   =================================================== */
function createSatellite() {
  const sat = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.32, metalness: 0.72 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.1), goldMat);
  sat.add(body);

  // Sky-blue solar panels
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x3b8eea,
    emissive: 0x1a4f8a,
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.4
  });
  const panelGeo = new THREE.BoxGeometry(0.24, 0.015, 0.11);
  const leftPanel = new THREE.Mesh(panelGeo, panelMat);
  leftPanel.position.x = -0.19;
  const rightPanel = new THREE.Mesh(panelGeo, panelMat);
  rightPanel.position.x = 0.19;
  sat.add(leftPanel, rightPanel);

  // Cute tiny white antenna dish + glowing tip
  const mast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.01, 0.09, 8),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 })
  );
  mast.position.y = 0.08;
  sat.add(mast);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.024, 10, 10),
    new THREE.MeshBasicMaterial({ color: 0x7ef7d4 })
  );
  beacon.position.y = 0.13;
  sat.add(beacon);

  return sat;
}

/* ===================================================
   STARFIELD & FLOATING SPARKLE PARTICLES
   =================================================== */
function createSoftDotTexture() {
  const s = document.createElement("canvas");
  s.width = 64;
  s.height = 64;
  const ctx = s.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.35, "rgba(255,255,255,0.75)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(s);
}

function createStarfield(dotTex) {
  const count = 420;
  const pos = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = [
    new THREE.Color("#FFFFFF"),
    new THREE.Color("#FFF2B3"),
    new THREE.Color("#A8E6FF"),
    new THREE.Color("#E5CCFF")
  ];

  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 26;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 15;
    pos[i * 3 + 2] = -3 - Math.random() * 12;
    const col = palette[i % palette.length];
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.19,
    map: dotTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  return new THREE.Points(geo, mat);
}

function createFloatingDust(dotTex) {
  const count = 75;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 14;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 8;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 5;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.14,
    map: dotTex,
    color: 0xa8e6ff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  return new THREE.Points(geo, mat);
}

/* ===================================================
   FLOATING 3D COUNTRY FLAGS (From existing COUNTRIES_DATA!)
   =================================================== */
function buildFlagBadgeTexture(img) {
  const W = 216;
  const H = 152;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // Rounded crisp white sticker border
  const r = 22;
  ctx.beginPath();
  ctx.roundRect(4, 4, W - 8, H - 8, r);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "rgba(101, 199, 242, 0.85)";
  ctx.stroke();

  // Clip & draw accurate SVG flag inside
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(14, 14, W - 28, H - 28, 14);
  ctx.clip();
  ctx.drawImage(img, 14, 14, W - 28, H - 28);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createOrbitingFlags() {
  const countries = (window.COUNTRIES_DATA || []).slice();
  // Choose 6 vibrant, geographically diverse flags so the sky feels airy, never crowded
  const preferred = ["india", "brazil", "usa", "japan", "south-africa", "france"];
  const picked = preferred
    .map((id) => countries.find((c) => c.id === id))
    .filter(Boolean);
  const list = picked.length >= 4 ? picked : countries.slice(0, 6);

  list.forEach((country, idx) => {
    const img = new Image();
    img.onload = () => {
      const tex = buildFlagBadgeTexture(img);
      const geo = new THREE.PlaneGeometry(0.76, 0.53);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(geo, mat);
      const angle = (idx / list.length) * Math.PI * 2 + 0.35;
      const orbitRadiusX = 3.85 + (idx % 2) * 0.45;
      const orbitRadiusZ = 2.15 + (idx % 2) * 0.35;
      const heightOffset = ((idx % 3) - 1) * 1.25;
      const speed = 0.14 + (idx % 3) * 0.02;

      flagsGroup.add(mesh);
      orbitingFlags.push({ mesh, angle, orbitRadiusX, orbitRadiusZ, heightOffset, speed, phase: idx * 1.1 });
      if (isActive && !rafId) {
        updateOrbitPositions();
        renderer.render(scene, camera);
      }
    };
    img.src = country.flag.image;
  });
}

function updateOrbitPositions() {
  const t = animTime;
  orbitingFlags.forEach((f) => {
    const a = f.angle + t * f.speed;
    const x = Math.cos(a) * f.orbitRadiusX;
    const z = Math.sin(a) * f.orbitRadiusZ;
    const y = f.heightOffset + Math.sin(t * 1.3 + f.phase) * 0.2;
    f.mesh.position.set(x, y, z);
    // Keep sticker always facing viewer nicely with gentle wobble
    f.mesh.rotation.set(0, 0, Math.sin(t * 1.1 + f.phase) * 0.06);
    // Soft depth scale & gentle fade behind Earth
    const depthScale = 0.72 + (z + 2.4) * 0.085;
    f.mesh.scale.setScalar(depthScale);
    f.mesh.material.opacity = z < -1.1 ? 0.52 : 0.96;
  });

  satellites.forEach((s) => {
    const a = s.angle + t * s.speed;
    s.obj.position.set(
      Math.cos(a) * s.rx,
      Math.sin(a) * s.ry + s.yBase,
      Math.sin(a) * s.rz
    );
    s.obj.rotation.y = -a + Math.PI / 2;
    s.obj.rotation.z = Math.sin(t * 1.5 + s.angle) * 0.22;
  });
}

/* ===================================================
   SCENE SETUP & RESPONSIVE FRAMING
   =================================================== */
function initScene() {
  if (initialized || webglFailed) return;
  containerEl = document.getElementById("welcome-earth-bg");
  canvasEl = document.getElementById("welcome-earth-canvas");
  if (!containerEl || !canvasEl) return;

  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvasEl,
      antialias: true,
      alpha: true,
      powerPreference: "low-power"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 60);
    camera.position.set(0, 0.25, 7.6);

    // Cheerful sunlight + soft cosmic fill (never harsh or scary!)
    scene.add(new THREE.HemisphereLight(0xcceeff, 0x5c4a9c, 1.15));
    const sun = new THREE.DirectionalLight(0xfff6dc, 1.65);
    sun.position.set(6, 4.5, 5.5);
    scene.add(sun);

    const purpleRim = new THREE.DirectionalLight(0xb99cff, 0.85);
    purpleRim.position.set(-6, -1.5, -3);
    scene.add(purpleRim);

    const dotTex = createSoftDotTexture();
    starPoints = createStarfield(dotTex);
    dustPoints = createFloatingDust(dotTex);
    scene.add(starPoints, dustPoints);

    // Earth Assembly
    earthGroup = new THREE.Group();
    const { albedoTex, cloudTex } = createEarthTextures();

    earthMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 48, 48),
      new THREE.MeshStandardMaterial({
        map: albedoTex,
        roughness: 0.72,
        metalness: 0.08
      })
    );
    // Start rotated nicely so Europe / Africa / Asia face forward!
    earthMesh.rotation.y = -1.65;
    earthGroup.add(earthMesh);

    // Subtle translucent cloud sphere
    cloudsMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.21, 40, 40),
      new THREE.MeshStandardMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
        roughness: 0.9
      })
    );
    earthGroup.add(cloudsMesh);

    // Soft glowing atmospheric halo
    earthGroup.add(createAtmosphereMesh(2.52));

    // Gentle axial tilt for authentic Earth charm
    earthGroup.rotation.z = 0.22;
    earthGroup.rotation.x = 0.14;
    scene.add(earthGroup);

    // Soft orbital ring track around Earth
    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(3.2, 0.012, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0x99dcff, transparent: true, opacity: 0.25 })
    );
    orbitRing.rotation.x = Math.PI / 2.25;
    orbitRing.rotation.y = -0.25;
    scene.add(orbitRing);

    // 2 cute orbiting satellites
    const sat1 = createSatellite();
    const sat2 = createSatellite();
    sat2.scale.setScalar(0.8);
    scene.add(sat1, sat2);
    satellites = [
      { obj: sat1, angle: 0.5, rx: 3.15, ry: 0.85, rz: 2.35, yBase: 0.35, speed: 0.22 },
      { obj: sat2, angle: 3.6, rx: 3.45, ry: -0.7, rz: 2.55, yBase: -0.45, speed: 0.17 }
    ];

    // Orbiting country flags from COUNTRIES_DATA
    flagsGroup = new THREE.Group();
    scene.add(flagsGroup);
    createOrbitingFlags();

    canvasEl.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      webglFailed = true;
      stopLoop();
      canvasEl.hidden = true;
    });

    initialized = true;
    handleResize();
    updateOrbitPositions();
    renderer.render(scene, camera);
  } catch (err) {
    console.warn("[Welcome Earth] WebGL unavailable — using CSS space fallback:", err);
    webglFailed = true;
    if (canvasEl) canvasEl.hidden = true;
  }
}

function handleResize() {
  if (!renderer || !camera || !containerEl) return;
  const w = Math.max(window.innerWidth, 1);
  const h = Math.max(window.innerHeight, 1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;

  // Responsive Earth scale & position
  if (w <= 640) {
    camera.position.z = 9.0;
    if (earthGroup) {
      earthGroup.position.set(0, 1.85, -0.5);
      earthGroup.scale.setScalar(0.82);
    }
    if (flagsGroup) {
      flagsGroup.position.set(0, 1.85, -0.5);
      flagsGroup.scale.setScalar(0.76);
    }
  } else if (w <= 960) {
    camera.position.z = 8.4;
    if (earthGroup) {
      earthGroup.position.set(0, 0.55, -0.4);
      earthGroup.scale.setScalar(0.94);
    }
    if (flagsGroup) {
      flagsGroup.position.set(0, 0.55, -0.4);
      flagsGroup.scale.setScalar(0.9);
    }
  } else {
    camera.position.z = 7.6;
    if (earthGroup) {
      earthGroup.position.set(0, 0.05, -0.35);
      earthGroup.scale.setScalar(1.06);
    }
    if (flagsGroup) {
      flagsGroup.position.set(0, 0.05, -0.35);
      flagsGroup.scale.setScalar(1.04);
    }
  }
  camera.updateProjectionMatrix();
  if (isActive && initialized && !rafId) {
    renderer.render(scene, camera);
  }
}

function tick(now) {
  if (!isActive || document.hidden || webglFailed) {
    rafId = null;
    return;
  }
  const dt = Math.min((now - lastTs) / 1000, 0.05);
  lastTs = now;

  if (!reducedMotion()) {
    animTime += dt;
    // Slow peaceful rotation + gentle faster cloud drift
    earthMesh.rotation.y += dt * 0.085;
    cloudsMesh.rotation.y += dt * 0.125;
    if (starPoints) starPoints.rotation.y = Math.sin(animTime * 0.08) * 0.04;
    if (dustPoints) {
      dustPoints.rotation.y += dt * 0.02;
      dustPoints.position.y = Math.sin(animTime * 0.35) * 0.18;
    }
    updateOrbitPositions();

    // Subtle pointer parallax
    smoothPointerX += (pointerX - smoothPointerX) * Math.min(1, dt * 3);
    smoothPointerY += (pointerY - smoothPointerY) * Math.min(1, dt * 3);
    camera.position.x = smoothPointerX * 0.32;
    camera.position.y = 0.25 + smoothPointerY * 0.22;
    camera.lookAt(0, 0, -0.2);
  }

  renderer.render(scene, camera);
  rafId = requestAnimationFrame(tick);
}

function startLoop() {
  if (rafId || !initialized || webglFailed || !isActive || document.hidden) return;
  lastTs = performance.now();
  rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function setWelcomeActive(active) {
  isActive = Boolean(active);
  document.body.classList.toggle("is-welcome-space", isActive);
  if (containerEl) containerEl.hidden = !isActive;

  if (isActive) {
    if (!initialized) initScene();
    handleResize();
    if (!reducedMotion()) startLoop();
    else if (renderer && scene && camera) renderer.render(scene, camera);
  } else {
    stopLoop();
  }
}

function dispose() {
  stopLoop();
  if (renderer) {
    renderer.dispose();
    renderer = null;
  }
}

/* ===================================================
   INIT & EVENT WIRING
   =================================================== */
function init() {
  const welcomeScreen = document.getElementById("screen-welcome");
  const startsOnWelcome = welcomeScreen && !welcomeScreen.hidden;
  setWelcomeActive(startsOnWelcome);

  window.addEventListener("resize", () => {
    if (isActive) handleResize();
  });

  window.addEventListener(
    "pointermove",
    (e) => {
      if (!isActive) return;
      pointerX = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      pointerY = -(e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
    },
    { passive: true }
  );

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else if (isActive) startLoop();
  });

  window.addEventListener("beforeunload", dispose);
}

window.welcomeEarth = {
  setActive: setWelcomeActive
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

/**
 * Symbols of the World — Shared Interactive 3D Earth Engine
 *
 * Powers THREE modes using ONE Three.js r170 renderer (zero duplicate WebGL scenes!):
 *   1. "welcome"   : Glowing Earth + satellites + orbiting 3D flags behind Explorer Portal
 *   2. "dashboard" : Serene zoomed-back Earth behind the 3D World Exploration Hub
 *   3. "explore"   : Interactive 3D Earth Atlas with:
 *                    - Accurate Natural Earth 110m country boundaries & coastlines
 *                    - Drag-to-rotate with gentle inertia & safe zoom limits
 *                    - All 10 clickable 3D country pins at verified lat/lon coordinates
 *                    - Smooth quaternion slerp rotation to center any selected country
 *                    - Glowing country polygon fill + crisp 3D border outline
 *                    - Animated golden travel arc & sparkle burst particles
 *
 * Automatically pauses rendering on all other game modes and hidden tabs.
 */

import * as THREE from "../assets/vendor/three/three.module.min.js";

const EARTH_RADIUS = 2.15;
const HIGHLIGHT_FILL_RADIUS = 2.162;
const HIGHLIGHT_LINE_RADIUS = 2.172;
const PIN_RADIUS = 2.17;
const MIN_ZOOM_Z = 4.55;
const MAX_ZOOM_Z = 9.4;

const EARTH_TEX_URLS = {
  albedo: "assets/images/earth/earth-albedo.jpg",
  bump: "assets/images/earth/earth-bump.jpg",
  roughness: "assets/images/earth/earth-roughness.jpg",
  clouds: "assets/images/earth/earth-clouds.png"
};

let containerEl = null;
let canvasEl = null;
let pinTooltipEl = null;
let markerLabelEl = null;
let regionBannerEl = null;
let renderer = null;
let scene = null;
let camera = null;
let earthGroup = null;
let earthMesh = null;
let cloudsMesh = null;
let cloudShadowMesh = null;
let innerAtmoMesh = null;
let outerAtmoMesh = null;
let welcomeOrbitGroup = null;
let flagOrbitTiltGroup = null;
let craftOrbitTiltGroup = null;
let distantPlanetsGroup = null;
let orbitRingMesh = null;
let craftOrbitRingMesh = null;
let flagsGroup = null;
let satellites = [];
let starPoints = null;
let dustPoints = null;
let sunLight = null;
let orbitingFlags = [];
let welcomeTitleEl = null;
let welcomeActionEl = null;

// Atlas interactive objects (all parented inside earthGroup so they rotate with Earth!)
let highlightOverlayMesh = null;
let highlightCanvas = null;
let highlightCtx = null;
let highlightTex = null;
let highlightLinesGroup = null;
let markersGroup = null;
let markerEntries = new Map(); // id -> { country, group, hitMesh, dot, ring, basePos }
let activePinRing = null;
let travelArcGroup = null;
let travelArcCurve = null;
let travelDot = null;
let travelProgress = 1;
let burstPoints = null;
let burstVelocities = [];
let burstLife = 0;

// State & animation
let rafId = null;
let isActive = false;
let sceneMode = "welcome"; // "welcome" | "dashboard" | "explore" | "off"
let atlasDetailOpen = false;
let selectedCountryId = null;
let selectedContinent = "All";
let prevCountryPos = null;

// Verified geographic centers & comfortable zoom distances for all 6 continents
const CONTINENT_META = {
  Asia: { lat: 36, lon: 94, camZDesktop: 8.2, camZMobile: 9.0, emoji: "🌏" },
  "North America": { lat: 43, lon: -98, camZDesktop: 8.4, camZMobile: 9.1, emoji: "🌎" },
  "South America": { lat: -14, lon: -60, camZDesktop: 7.9, camZMobile: 8.5, emoji: "🌎" },
  Europe: { lat: 50, lon: 14, camZDesktop: 7.35, camZMobile: 8.1, emoji: "🌍" },
  Africa: { lat: -2, lon: 20, camZDesktop: 8.35, camZMobile: 8.9, emoji: "🌍" },
  Oceania: { lat: -25, lon: 142, camZDesktop: 7.4, camZMobile: 8.1, emoji: "🌏" }
};
let initialized = false;
let webglFailed = false;
let contextLost = false;
let animTime = 0;
let lastTs = null;
let lastCanvasW = 0;
let lastCanvasH = 0;
let lastDpr = 0;
let albedoTexRef = null;
let bumpTexRef = null;
let roughTexRef = null;
let cloudTexRef = null;
let dotTexRef = null;
let maxAniso = 4;
const tmpSunDir = new THREE.Vector3();

// Smooth rotation slerp state
let rotAnim = null; // { startQ, endQ, startTime, duration }
let targetEarthPos = new THREE.Vector3(0, 0.05, -0.35);
let targetEarthScale = 1.06;
let targetCamZ = 7.6;

// Interactive drag / pointer parallax
let isDragging = false;
let dragMoved = 0;
let lastPointerX = 0;
let lastPointerY = 0;
let velYaw = 0;
let velPitch = 0;
let pointerX = 0;
let pointerY = 0;
let smoothPointerX = 0;
let smoothPointerY = 0;
let prevSmoothPX = 0;
let prevSmoothPY = 0;

const raycaster = new THREE.Raycaster();
const ndcPointer = new THREE.Vector2();

const reducedMotion = () =>
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ===================================================
   EXACT SPHERICAL GEOGRAPHY HELPERS
   Matches Three.js SphereGeometry UV mapping (u=(lon+180)/360, v=(90-lat)/180).
   =================================================== */
function latLonToVec3(lat, lon, r = EARTH_RADIUS) {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon + 180);
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
     r * Math.cos(phi),
     r * Math.sin(phi) * Math.sin(theta)
  );
}

function isFiniteVec3(v) {
  return Boolean(v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z));
}

function isFiniteQuat(q) {
  return Boolean(
    q &&
    Number.isFinite(q.x) &&
    Number.isFinite(q.y) &&
    Number.isFinite(q.z) &&
    Number.isFinite(q.w)
  );
}

function getTargetQuatForLatLon(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return new THREE.Quaternion();
  }
  const p = latLonToVec3(lat, lon, 1);
  if (!isFiniteVec3(p) || p.lengthSq() < 1e-8) {
    return new THREE.Quaternion();
  }
  p.normalize();
  const ry = -Math.atan2(p.x, p.z);
  const rx = Math.asin(THREE.MathUtils.clamp(p.y, -1, 1));
  const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
  const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rx);
  return qX.multiply(qY).normalize();
}

function llToXY(lon, lat, w, h) {
  return [((lon + 180) / 360) * w, ((90 - lat) / 180) * h];
}

function traceRingLL(ctx, pts, w, h) {
  if (!pts || pts.length < 3) return;
  let [prevX, prevY] = llToXY(pts[0][0], pts[0][1], w, h);
  ctx.moveTo(prevX, prevY);
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = llToXY(pts[i][0], pts[i][1], w, h);
    // Avoid drawing giant horizontal streaks across the antimeridian (±180°)
    if (Math.abs(x - prevX) > w * 0.5) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
    prevX = x;
    prevY = y;
  }
  ctx.closePath();
}

/* ===================================================
   PROCEDURAL EARTH TEXTURE (Uses Real Natural Earth Rings!)
   =================================================== */
function createEarthTextures() {
  const W = 1024;
  const H = 512;

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // Cheerful bright ocean gradient
  const ocean = ctx.createLinearGradient(0, 0, 0, H);
  ocean.addColorStop(0.0, "#75D2F8");
  ocean.addColorStop(0.18, "#299CEE");
  ocean.addColorStop(0.5, "#1B7CD8");
  ocean.addColorStop(0.82, "#2495E8");
  ocean.addColorStop(1.0, "#7ED6FA");
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, W, H);

  // Soft ocean shimmer waves
  ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
  for (let i = 0; i < 36; i++) {
    const rx = (i * 197) % W;
    const ry = 40 + ((i * 89) % (H - 80));
    ctx.beginPath();
    ctx.ellipse(rx, ry, 42 + (i % 5) * 14, 4 + (i % 3) * 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Real Natural Earth 110m coastlines -> 100% pixel-exact alignment with highlights!
  const worldRings = window.WORLD_LAND_RINGS || [];
  if (worldRings.length > 0) {
    // 1. Soft turquoise coastal glow around all continents
    ctx.strokeStyle = "rgba(104, 228, 232, 0.45)";
    ctx.lineWidth = 7;
    ctx.lineJoin = "round";
    worldRings.forEach((entry) => {
      ctx.beginPath();
      traceRingLL(ctx, entry.r, W, H);
      ctx.stroke();
    });

    // 2. Vibrant lush landmass fill with delicate subtle border lines between countries
    worldRings.forEach((entry) => {
      ctx.beginPath();
      traceRingLL(ctx, entry.r, W, H);
      ctx.fillStyle = entry.ice ? "#EBF8FF" : "#4FD17E";
      ctx.fill();
      ctx.strokeStyle = entry.ice ? "rgba(180,224,244,0.6)" : "rgba(42, 148, 86, 0.32)";
      ctx.lineWidth = 0.85;
      ctx.stroke();
    });
  } else {
    // Graceful fallback if boundary data is missing
    ctx.fillStyle = "#4FD17E";
    ctx.beginPath();
    ctx.ellipse(W * 0.52, H * 0.42, 140, 80, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft painterly desert tints safely tucked inside continents (zero sharp edges!)
  const desertBlobs = [
    [13, 24, 52, 16],   // Sahara
    [45, 23, 18, 11],   // Arabia
    [132, -25, 22, 11], // Outback
    [-108, 32, 13, 8]   // SW North America
  ];
  desertBlobs.forEach(([lon, lat, rx, ry]) => {
    const [dx, dy] = llToXY(lon, lat, W, H);
    const g = ctx.createRadialGradient(dx, dy, 2, dx, dy, rx);
    g.addColorStop(0, "rgba(246, 214, 118, 0.56)");
    g.addColorStop(1, "rgba(246, 214, 118, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(dx, dy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  // Soft snow halo at far north edge
  const arctic = ctx.createLinearGradient(0, 0, 0, 30);
  arctic.addColorStop(0, "rgba(240, 250, 255, 0.88)");
  arctic.addColorStop(1, "rgba(240, 250, 255, 0)");
  ctx.fillStyle = arctic;
  ctx.fillRect(0, 0, W, 30);

  const albedoTex = new THREE.CanvasTexture(c);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = 4;

  // Translucent drifting cloud layer
  const cc = document.createElement("canvas");
  cc.width = W;
  cc.height = H;
  const cctx = cc.getContext("2d");
  const cloudSeeds = [
    [120, 115, 72, 14], [310, 145, 86, 16], [520, 108, 64, 13],
    [760, 136, 98, 17], [930, 118, 60, 13], [190, 232, 82, 14],
    [430, 250, 70, 12], [650, 224, 90, 16], [860, 256, 76, 13],
    [95, 342, 68, 13], [340, 365, 96, 17], [585, 345, 80, 14],
    [800, 372, 86, 16], [970, 348, 52, 12], [240, 426, 62, 11],
    [700, 434, 74, 12]
  ];
  cctx.fillStyle = "rgba(255, 255, 255, 0.72)";
  cloudSeeds.forEach(([x, y, rx, ry]) => {
    for (let dx = -rx * 0.55; dx <= rx * 0.55; dx += rx * 0.36) {
      const rScale = 1 - Math.abs(dx) / (rx * 1.15);
      cctx.beginPath();
      cctx.ellipse(x + dx, y - rScale * 4, rx * 0.4 * rScale + 10, ry * rScale + 3, 0, 0, Math.PI * 2);
      cctx.fill();
    }
  });
  const cloudTex = new THREE.CanvasTexture(cc);
  cloudTex.colorSpace = THREE.SRGBColorSpace;

  return { albedoTex, cloudTex };
}

/* ===================================================
   HIGH-RES PIXAR PBR EARTH TEXTURES (Offline 2K Baked Assets)
   Loads assets/images/earth/* asynchronously over an instant
   procedural fallback so the globe is never blank on frame 0.
   =================================================== */
function loadHighResEarthTextures(onLoaded) {
  const loader = new THREE.TextureLoader();
  const configureTex = (tex, isSRGB) => {
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = maxAniso;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };

  loader.load(
    EARTH_TEX_URLS.albedo,
    (tex) => {
      configureTex(tex, true);
      if (earthMesh && earthMesh.material) {
        earthMesh.material.map = tex;
        earthMesh.material.needsUpdate = true;
        albedoTexRef = tex;
        onLoaded();
      }
    },
    undefined,
    () => {}
  );

  loader.load(
    EARTH_TEX_URLS.bump,
    (tex) => {
      configureTex(tex, false);
      if (earthMesh && earthMesh.material) {
        earthMesh.material.bumpMap = tex;
        earthMesh.material.bumpScale = 0.052;
        earthMesh.material.needsUpdate = true;
        bumpTexRef = tex;
        onLoaded();
      }
    },
    undefined,
    () => {}
  );

  loader.load(
    EARTH_TEX_URLS.roughness,
    (tex) => {
      configureTex(tex, false);
      if (earthMesh && earthMesh.material) {
        earthMesh.material.roughnessMap = tex;
        earthMesh.material.roughness = 1.0;
        earthMesh.material.needsUpdate = true;
        roughTexRef = tex;
        onLoaded();
      }
    },
    undefined,
    () => {}
  );

  loader.load(
    EARTH_TEX_URLS.clouds,
    (tex) => {
      configureTex(tex, true);
      if (cloudsMesh && cloudsMesh.material) {
        cloudsMesh.material.map = tex;
        cloudsMesh.material.opacity = 0.72;
        cloudsMesh.material.needsUpdate = true;
      }
      if (cloudShadowMesh && cloudShadowMesh.material) {
        cloudShadowMesh.material.map = tex;
        cloudShadowMesh.material.opacity = 0.14;
        cloudShadowMesh.material.needsUpdate = true;
      }
      cloudTexRef = tex;
      onLoaded();
    },
    undefined,
    () => {}
  );
}

/* ===================================================
   COUNTRY BOUNDARY HIGHLIGHT (Exact Natural Earth Polygon!)
   =================================================== */
function initHighlightLayer() {
  highlightCanvas = document.createElement("canvas");
  highlightCanvas.width = 2048;
  highlightCanvas.height = 1024;
  highlightCtx = highlightCanvas.getContext("2d");

  highlightTex = new THREE.CanvasTexture(highlightCanvas);
  highlightTex.colorSpace = THREE.SRGBColorSpace;
  highlightTex.anisotropy = maxAniso;

  highlightOverlayMesh = new THREE.Mesh(
    new THREE.SphereGeometry(HIGHLIGHT_FILL_RADIUS, 96, 72),
    new THREE.MeshBasicMaterial({
      map: highlightTex,
      transparent: true,
      opacity: 1.0,
      depthTest: true,
      depthWrite: false
    })
  );
  highlightOverlayMesh.frustumCulled = false;
  highlightOverlayMesh.renderOrder = 1;
  earthGroup.add(highlightOverlayMesh);

  highlightLinesGroup = new THREE.Group();
  earthGroup.add(highlightLinesGroup);
}

function updateRegionBanner() {
  if (!regionBannerEl) regionBannerEl = document.getElementById("atlas-region-banner");
  if (!regionBannerEl) return;
  if (sceneMode === "explore" && !selectedCountryId && selectedContinent && selectedContinent !== "All") {
    const meta = CONTINENT_META[selectedContinent] || { emoji: "🌍" };
    regionBannerEl.textContent = `EXPLORE ${selectedContinent.toUpperCase()} ${meta.emoji}`;
    regionBannerEl.hidden = false;
  } else {
    regionBannerEl.hidden = true;
  }
}

function populateMarkerLabel(country) {
  if (!markerLabelEl) return;
  if (!country) {
    markerLabelEl.hidden = true;
    markerLabelEl.dataset.countryId = "";
    return;
  }
  if (markerLabelEl.dataset.countryId === country.id) return;
  markerLabelEl.dataset.countryId = country.id;
  markerLabelEl.innerHTML = "";

  const flagImg = document.createElement("img");
  flagImg.className = "atlas-marker-flag";
  flagImg.src = country.flag.image;
  flagImg.alt = "";

  const textWrap = document.createElement("div");
  textWrap.className = "atlas-marker-text";

  const nameEl = document.createElement("strong");
  nameEl.className = "atlas-marker-name";
  nameEl.textContent = country.name.toUpperCase();

  const contEl = document.createElement("span");
  contEl.className = "atlas-marker-cont";
  contEl.textContent = country.continent.toUpperCase();

  textWrap.append(nameEl, contEl);
  markerLabelEl.append(flagImg, textWrap);
}

const tmpLabelWorld = new THREE.Vector3();
const tmpEarthWorld = new THREE.Vector3();
const tmpLabelProj = new THREE.Vector3();
const tmpLabelFacing = new THREE.Vector3();
const tmpLabelToCam = new THREE.Vector3();

function updateMarkerLabelPosition() {
  if (!markerLabelEl) return;
  if (
    sceneMode !== "explore" ||
    !selectedCountryId ||
    !camera ||
    !earthGroup ||
    !canvasEl ||
    webglFailed ||
    contextLost
  ) {
    markerLabelEl.hidden = true;
    return;
  }
  const entry = markerEntries.get(selectedCountryId);
  if (!entry) {
    markerLabelEl.hidden = true;
    return;
  }

  entry.dot.getWorldPosition(tmpLabelWorld);
  earthGroup.getWorldPosition(tmpEarthWorld);
  tmpLabelFacing.copy(tmpLabelWorld).sub(tmpEarthWorld).normalize();
  tmpLabelToCam.copy(camera.position).sub(tmpEarthWorld).normalize();

  // Hide cleanly when the selected country rotates onto the far side of Earth
  if (tmpLabelFacing.dot(tmpLabelToCam) < 0.14) {
    markerLabelEl.hidden = true;
    return;
  }

  const rect = canvasEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    markerLabelEl.hidden = true;
    return;
  }

  tmpLabelProj.copy(tmpLabelWorld).project(camera);
  if (tmpLabelProj.z < -1 || tmpLabelProj.z > 1) {
    markerLabelEl.hidden = true;
    return;
  }

  const rawX = rect.left + (tmpLabelProj.x * 0.5 + 0.5) * rect.width;
  const rawY = rect.top + (-tmpLabelProj.y * 0.5 + 0.5) * rect.height - 20;

  // Keep label safely inside visible viewport & strictly inside the globe slot on desktop Country Detail
  const slotEl = atlasDetailOpen ? document.getElementById("atlas-detail-globe-slot") : null;
  const slotRect = slotEl ? slotEl.getBoundingClientRect() : null;
  const useSlotBounds = Boolean(slotRect && slotRect.width > 120 && slotRect.height > 120 && rect.width > 960);

  const minX = useSlotBounds ? Math.max(rect.left + 72, slotRect.left + 76) : rect.left + 78;
  const maxX = useSlotBounds ? Math.min(rect.right - 72, slotRect.right - 76) : rect.right - 78;
  const minY = useSlotBounds ? Math.max(rect.top + 82, slotRect.top + 48) : rect.top + 86;
  const maxY = useSlotBounds ? Math.min(rect.bottom - 36, slotRect.bottom - 18) : rect.bottom - 52;

  const clampedX = THREE.MathUtils.clamp(rawX, minX, Math.max(minX, maxX));
  const clampedY = THREE.MathUtils.clamp(rawY, minY, Math.max(minY, maxY));

  populateMarkerLabel(entry.country);
  markerLabelEl.style.left = `${Math.round(clampedX)}px`;
  markerLabelEl.style.top = `${Math.round(clampedY)}px`;
  markerLabelEl.hidden = false;
}

function clearCountryHighlight() {
  if (highlightCtx && highlightCanvas) {
    highlightCtx.save();
    highlightCtx.globalCompositeOperation = "source-over";
    highlightCtx.clearRect(0, 0, highlightCanvas.width, highlightCanvas.height);
    highlightCtx.restore();
    if (highlightTex) highlightTex.needsUpdate = true;
  }
  if (highlightOverlayMesh && highlightOverlayMesh.material) {
    highlightOverlayMesh.material.opacity = 1.0;
  }
  if (highlightLinesGroup) {
    while (highlightLinesGroup.children.length > 0) {
      const child = highlightLinesGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }
  }
  if (activePinRing) activePinRing.visible = false;
  if (travelArcGroup) travelArcGroup.visible = false;
  if (markerLabelEl) markerLabelEl.hidden = true;

  markerEntries.forEach((m) => {
    m.dot.material.color.set("#7CE6FF");
    m.dot.scale.setScalar(1);
    m.dot.material.opacity = 1.0;
    m.dot.material.transparent = false;
    m.halo.material.color.set("#65C7F2");
    m.halo.material.opacity = 0.62;
    m.halo.scale.setScalar(1);
  });
}

function applyContinentHighlight(continentName) {
  clearCountryHighlight();
  if (!continentName || continentName === "All" || !highlightCtx || !highlightCanvas || !highlightTex) {
    updateRegionBanner();
    return;
  }

  const rings = (window.CONTINENT_BOUNDARIES || {})[continentName] || [];
  const W = highlightCanvas.width;
  const H = highlightCanvas.height;

  // 1. Unified seamless continent tint (solid interior first -> destination-over outer glow hides all internal borders!)
  if (rings.length > 0) {
    highlightCtx.save();
    try {
      highlightCtx.globalCompositeOperation = "source-over";
      highlightCtx.fillStyle = "#5CF0FF";
      highlightCtx.beginPath();
      rings.forEach((ring) => {
        traceRingLL(highlightCtx, ring, W, H);
      });
      highlightCtx.fill();

      // Pure outer coastal halo strictly outside the unified silhouette
      highlightCtx.globalCompositeOperation = "destination-over";
      highlightCtx.shadowColor = "#7CF4FF";
      highlightCtx.shadowBlur = 18;
      highlightCtx.strokeStyle = "#E8FEFF";
      highlightCtx.lineWidth = 7.5;
      highlightCtx.lineJoin = "round";
      rings.forEach((ring) => {
        highlightCtx.beginPath();
        traceRingLL(highlightCtx, ring, W, H);
        highlightCtx.stroke();
      });
    } finally {
      highlightCtx.restore();
    }
    if (highlightOverlayMesh && highlightOverlayMesh.material) {
      highlightOverlayMesh.material.opacity = 0.56;
    }
    highlightTex.needsUpdate = true;
  }

  // 2. Highlight pins belonging to this continent and gently dim pins elsewhere
  markerEntries.forEach((m) => {
    const inCont = m.country.continent === continentName;
    if (inCont) {
      m.dot.material.color.set("#FFE066");
      m.dot.material.transparent = false;
      m.dot.material.opacity = 1.0;
      m.dot.scale.setScalar(0.95);
      m.halo.material.color.set("#7CF4FF");
      m.halo.material.opacity = 0.94;
      m.halo.scale.setScalar(1.05);
    } else {
      m.dot.material.color.set("#8BC8E6");
      m.dot.material.transparent = true;
      m.dot.material.opacity = 0.25;
      m.dot.scale.setScalar(0.65);
      m.halo.material.color.set("#65C7F2");
      m.halo.material.opacity = 0.12;
      m.halo.scale.setScalar(0.65);
    }
  });

  updateRegionBanner();
}

function applyCountryHighlight(country) {
  clearCountryHighlight();
  if (!country || !highlightCtx || !highlightCanvas || !highlightTex) return;

  const rings = (window.COUNTRY_BOUNDARIES || {})[country.id] || [];
  const W = highlightCanvas.width;
  const H = highlightCanvas.height;

  // 1. Soft illuminated polygon fill + crisp glowing edge on 2K overlay canvas
  // Keeps underlying forests, mountains & coastlines visibly sharp!
  if (rings.length > 0) {
    highlightCtx.save();
    try {
      highlightCtx.globalCompositeOperation = "source-over";
      highlightCtx.shadowColor = "#FFD166";
      highlightCtx.shadowBlur = 18;
      rings.forEach((ring) => {
        highlightCtx.beginPath();
        traceRingLL(highlightCtx, ring, W, H);
        highlightCtx.fillStyle = "rgba(255, 224, 96, 0.42)";
        highlightCtx.fill();
        highlightCtx.strokeStyle = "#FFF6BF";
        highlightCtx.lineWidth = 4.6;
        highlightCtx.lineJoin = "round";
        highlightCtx.stroke();
      });
    } finally {
      highlightCtx.restore();
    }
    if (highlightOverlayMesh && highlightOverlayMesh.material) {
      highlightOverlayMesh.material.opacity = 1.0;
    }
    highlightTex.needsUpdate = true;

    // 2. Crisp glowing 3D boundary LineLoops right on the sphere (depth-occluded behind Earth!)
    rings.forEach((ring) => {
      const pts3 = [];
      for (let i = 0; i < ring.length; i++) {
        const [lon, lat] = ring[i];
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        // Skip segment break across antimeridian
        if (i > 0 && Math.abs(lon - ring[i - 1][0]) > 180) continue;
        pts3.push(latLonToVec3(lat, lon, HIGHLIGHT_LINE_RADIUS));
      }
      if (pts3.length >= 3) {
        const geo = new THREE.BufferGeometry().setFromPoints(pts3);
        const coreMat = new THREE.LineBasicMaterial({
          color: 0xfff8c9,
          transparent: true,
          opacity: 0.98,
          depthTest: true
        });
        const loop = new THREE.LineLoop(geo, coreMat);
        loop.renderOrder = 2;
        highlightLinesGroup.add(loop);
      }
    });
  }

  // 3. Activate glowing golden pin + pulsing ripple ring + floating flag/name/continent label
  const entry = markerEntries.get(country.id);
  if (entry) {
    entry.dot.material.color.set("#FFE066");
    entry.dot.material.transparent = false;
    entry.dot.material.opacity = 1.0;
    entry.dot.scale.setScalar(1.55);
    entry.halo.material.color.set("#FFD166");
    entry.halo.material.opacity = 0.95;

    if (activePinRing) {
      activePinRing.position.copy(entry.basePos);
      // Copy local-space marker orientation so the ring lies flat against Earth regardless of translation/rotation!
      activePinRing.quaternion.copy(entry.group.quaternion);
      activePinRing.visible = true;
    }

    populateMarkerLabel(country);

    // 4. Spawn gentle golden sparkle burst at the selected location
    spawnSparkleBurst(entry.basePos);
  }

  updateRegionBanner();
}

/* ===================================================
   CLICKABLE 3D COUNTRY MARKER PINS (All 10 Countries!)
   =================================================== */
function initCountryMarkers() {
  markersGroup = new THREE.Group();
  earthGroup.add(markersGroup);

  const countries = window.COUNTRIES_DATA || [];
  countries.forEach((country) => {
    if (typeof country.lat !== "number" || typeof country.lon !== "number") return;
    const basePos = latLonToVec3(country.lat, country.lon, PIN_RADIUS);
    const normal = basePos.clone().normalize();

    const g = new THREE.Group();
    g.position.copy(basePos);
    g.lookAt(basePos.clone().add(normal));

    // Tiny glowing surface dot
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.058, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0x7ce6ff })
    );
    dot.position.z = 0.04;
    dot.renderOrder = 4;
    g.add(dot);

    // Outer translucent glow halo disc
    const halo = new THREE.Mesh(
      new THREE.RingGeometry(0.072, 0.118, 24),
      new THREE.MeshBasicMaterial({
        color: 0x65c7f2,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide
      })
    );
    halo.position.z = 0.025;
    halo.renderOrder = 4;
    g.add(halo);

    // Generous invisible hit sphere for easy kid-friendly tapping!
    const hitMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitMesh.position.z = 0.06;
    hitMesh.userData.countryId = country.id;
    hitMesh.userData.countryName = country.name;
    g.add(hitMesh);

    markersGroup.add(g);
    markerEntries.set(country.id, { country, group: g, hitMesh, dot, halo, basePos });
  });

  // Pulsating golden expanding ring for the currently selected country
  activePinRing = new THREE.Mesh(
    new THREE.RingGeometry(0.11, 0.165, 32),
    new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  activePinRing.visible = false;
  activePinRing.renderOrder = 5;
  earthGroup.add(activePinRing);

  // Subtle golden travel arc between previous & newly selected country
  travelArcGroup = new THREE.Group();
  travelArcGroup.visible = false;
  earthGroup.add(travelArcGroup);

  travelDot = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xfff5b8 })
  );
  travelDot.renderOrder = 6;
  travelArcGroup.add(travelDot);
}

function buildTravelArc(fromVec, toVec) {
  if (!travelArcGroup || !fromVec || !toVec) return;
  if (fromVec.distanceTo(toVec) < 0.2) return;

  // Remove previous line
  const old = travelArcGroup.getObjectByName("arc-line");
  if (old) {
    travelArcGroup.remove(old);
    old.geometry.dispose();
    old.material.dispose();
  }

  const dist = fromVec.distanceTo(toVec);
  const mid = fromVec.clone().add(toVec).multiplyScalar(0.5);
  mid.normalize().multiplyScalar(EARTH_RADIUS + 0.55 + dist * 0.24);

  travelArcCurve = new THREE.QuadraticBezierCurve3(fromVec.clone(), mid, toVec.clone());
  const pts = travelArcCurve.getPoints(48);
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0.85
  });
  const line = new THREE.Line(geo, mat);
  line.name = "arc-line";
  line.renderOrder = 6;
  travelArcGroup.add(line);
  travelProgress = 0;
  travelArcGroup.visible = true;
}

/* ===================================================
   SPARKLE BURST PARTICLES (On Country Selection!)
   =================================================== */
function initBurstParticles() {
  const count = 24;
  const pos = new Float32Array(count * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.16,
    map: createSoftDotTexture(),
    color: 0xffe478,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  burstPoints = new THREE.Points(geo, mat);
  burstPoints.frustumCulled = false;
  burstPoints.renderOrder = 7;
  earthGroup.add(burstPoints);
}

function spawnSparkleBurst(origin) {
  if (!burstPoints || reducedMotion()) return;
  const attr = burstPoints.geometry.getAttribute("position");
  const normal = origin.clone().normalize();
  const up = Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const tangent = new THREE.Vector3().crossVectors(normal, up).normalize();
  const bitangent = new THREE.Vector3().crossVectors(normal, tangent).normalize();

  burstVelocities = [];
  for (let i = 0; i < attr.count; i++) {
    attr.setXYZ(i, origin.x, origin.y, origin.z);
    const ang = (i / attr.count) * Math.PI * 2 + Math.random() * 0.3;
    const speed = 0.25 + Math.random() * 0.45;
    const v = normal.clone().multiplyScalar(0.35 + Math.random() * 0.5)
      .add(tangent.clone().multiplyScalar(Math.cos(ang) * speed))
      .add(bitangent.clone().multiplyScalar(Math.sin(ang) * speed));
    burstVelocities.push(v);
  }
  attr.needsUpdate = true;
  burstLife = 1.0;
}

/* ===================================================
   ATMOSPHERE, SATELLITES, STARS & ORBITING FLAGS
   =================================================== */
function createInnerAtmosphereMesh(radius) {
  const geo = new THREE.SphereGeometry(radius, 72, 54);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.62, 0.42, 0.66).normalize() },
      uDayColor: { value: new THREE.Color("#7BE0FF") },
      uTwilightColor: { value: new THREE.Color("#6D8EFF") }
    },
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uDayColor;
      uniform vec3 uTwilightColor;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = max(dot(N, V), 0.0);
        float fresnel = pow(1.0 - ndotv, 3.25);
        float sunWrap = smoothstep(-0.35, 0.68, dot(N, normalize(uSunDir)));
        vec3 col = mix(uTwilightColor, uDayColor, sunWrap);
        float alpha = fresnel * mix(0.24, 0.78, sunWrap);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
      }
    `,
    side: THREE.FrontSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false
  });
  return new THREE.Mesh(geo, mat);
}

function createAtmosphereMesh(radius) {
  const geo = new THREE.SphereGeometry(radius, 72, 54);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(0.62, 0.42, 0.66).normalize() },
      glowColor: { value: new THREE.Color("#62C8FF") },
      rimColor: { value: new THREE.Color("#9B98FF") }
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 glowColor;
      uniform vec3 rimColor;
      varying vec3 vNormal;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 N = normalize(vWorldNormal);
        float viewFalloff = clamp(0.68 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
        float halo = pow(viewFalloff, 4.1);
        float sunWrap = smoothstep(-0.45, 0.75, dot(N, normalize(uSunDir)));
        vec3 col = mix(rimColor, glowColor, 0.62 + 0.32 * sunWrap);
        float alpha = halo * mix(0.32, 1.05, sunWrap);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.76));
      }
    `,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false
  });
  return new THREE.Mesh(geo, mat);
}

function createSatellite() {
  const sat = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.32, metalness: 0.72 });
  sat.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.1), goldMat));
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x3b8eea,
    emissive: 0x1a4f8a,
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.4
  });
  const panelGeo = new THREE.BoxGeometry(0.24, 0.015, 0.11);
  const l = new THREE.Mesh(panelGeo, panelMat); l.position.x = -0.19;
  const r = new THREE.Mesh(panelGeo, panelMat); r.position.x = 0.19;
  sat.add(l, r);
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
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 0.19,
      map: dotTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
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
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 0.14,
      map: dotTex,
      color: 0xa8e6ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
}

function buildFlagBadgeTexture(img) {
  const W = 216, H = 152;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.beginPath();
  ctx.roundRect(4, 4, W - 8, H - 8, 22);
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "rgba(101, 199, 242, 0.85)";
  ctx.stroke();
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

function createSpacecraft() {
  const craft = new THREE.Group();
  // Glossy white rocket body oriented along +Y (pitched forward along orbit tangent)
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.14, 0.42, 16),
    new THREE.MeshStandardMaterial({ color: 0xf7fbff, roughness: 0.28, metalness: 0.18 })
  );
  craft.add(body);

  const nose = new THREE.Mesh(
    new THREE.ConeGeometry(0.11, 0.24, 16),
    new THREE.MeshStandardMaterial({ color: 0xff7b6e, roughness: 0.35, metalness: 0.15 })
  );
  nose.position.y = 0.33;
  craft.add(nose);

  const windowRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.055, 0.012, 8, 18),
    new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.3, metalness: 0.65 })
  );
  windowRim.position.set(0, 0.06, 0.115);
  craft.add(windowRim);

  const viewport = new THREE.Mesh(
    new THREE.CircleGeometry(0.05, 16),
    new THREE.MeshBasicMaterial({ color: 0x7ef3ff })
  );
  viewport.position.set(0, 0.06, 0.117);
  craft.add(viewport);

  // Three ocean-blue swept fins
  const finMat = new THREE.MeshStandardMaterial({ color: 0x2ea8e6, roughness: 0.38, metalness: 0.2 });
  const finGeo = new THREE.BoxGeometry(0.16, 0.14, 0.025);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const fin = new THREE.Mesh(finGeo, finMat);
    fin.position.set(Math.cos(a) * 0.16, -0.14, Math.sin(a) * 0.16);
    fin.rotation.y = -a;
    fin.rotation.z = -0.35;
    craft.add(fin);
  }

  // Warm thruster glow cone
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.095, 0.26, 12),
    new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.88 })
  );
  flame.rotation.x = Math.PI;
  flame.position.y = -0.33;
  flame.name = "craft-flame";
  craft.add(flame);

  craft.scale.setScalar(0.92);
  return craft;
}

function createDistantPlanets() {
  const g = new THREE.Group();

  // Soft pastel peach-lavender ringed planet in open upper-right sky
  const ringed = new THREE.Group();
  ringed.position.set(8.2, 3.25, -8.8);
  ringed.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 24, 24),
      new THREE.MeshStandardMaterial({
        color: 0xf4c7a1,
        emissive: 0x4b2f68,
        emissiveIntensity: 0.22,
        roughness: 0.78
      })
    )
  );
  const pRing = new THREE.Mesh(
    new THREE.RingGeometry(0.84, 1.18, 36),
    new THREE.MeshBasicMaterial({
      color: 0xe6d4ff,
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide
    })
  );
  pRing.rotation.set(1.25, 0.35, -0.2);
  ringed.add(pRing);
  g.add(ringed);

  // Small dreamy mint-sky moon in open lower-left sky (clear of buttons!)
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(0.3, 20, 20),
    new THREE.MeshStandardMaterial({
      color: 0xbfe8ff,
      emissive: 0x264b78,
      emissiveIntensity: 0.3,
      roughness: 0.82
    })
  );
  moon.position.set(-7.4, -3.55, -9.2);
  g.add(moon);

  return g;
}

function createOrbitingFlags() {
  const countries = window.COUNTRIES_DATA || [];
  // 5 evenly spaced iconic flags gliding neatly just outside the glowing orbital ring
  const preferred = ["india", "usa", "brazil", "japan", "france"];
  const picked = preferred.map((id) => countries.find((c) => c.id === id)).filter(Boolean);
  const list = picked.length >= 4 ? picked : countries.slice(0, 5);
  const FLAG_ORBIT_R = 2.74;

  list.forEach((country, idx) => {
    const img = new Image();
    img.onload = () => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.5, 0.35),
        new THREE.MeshBasicMaterial({ map: buildFlagBadgeTexture(img), transparent: true, side: THREE.DoubleSide })
      );
      flagsGroup.add(mesh);
      orbitingFlags.push({
        mesh,
        angle: (idx / list.length) * Math.PI * 2 + 0.62,
        radius: FLAG_ORBIT_R,
        speed: 0.11
      });
      if (isActive && !rafId) {
        updateOrbitPositions();
        renderNow();
      }
    };
    img.onerror = () => {};
    img.src = country.flag.image;
  });
}

function updateOrbitPositions() {
  const t = animTime;
  const showOrbits = sceneMode === "welcome" || sceneMode === "dashboard";
  if (welcomeOrbitGroup) welcomeOrbitGroup.visible = showOrbits;
  if (distantPlanetsGroup) distantPlanetsGroup.visible = sceneMode === "welcome";

  if (showOrbits && camera) {
    // Keep flags evenly spaced above/outside the orbit ring so lines never cut across flag art
    orbitingFlags.forEach((f) => {
      const a = f.angle + t * f.speed;
      f.mesh.position.set(Math.cos(a) * f.radius, 0.32, Math.sin(a) * f.radius);
      f.mesh.quaternion.copy(camera.quaternion);
      if (flagOrbitTiltGroup) {
        const inv = flagOrbitTiltGroup.quaternion.clone().invert();
        f.mesh.quaternion.premultiply(inv);
      }
      const depthWorld = f.mesh.getWorldPosition(tmpLabelWorld).z;
      const earthZ = earthGroup ? earthGroup.position.z : 0;
      const relZ = depthWorld - earthZ;
      const inBack = relZ < -0.3;
      f.mesh.scale.setScalar(inBack ? 0.78 : 1.0);
      const maxOp = sceneMode === "dashboard" ? 0.45 : 0.96;
      const minOp = sceneMode === "dashboard" ? 0.18 : 0.34;
      f.mesh.material.opacity = inBack ? minOp : maxOp;
    });

    // Spacecraft & satellite ride smoothly along the secondary inclined orbit ring
    satellites.forEach((s) => {
      const a = s.angle + t * s.speed;
      const x = Math.cos(a) * s.radius;
      const z = Math.sin(a) * s.radius;
      s.obj.position.set(x, 0, z);
      // Aim nose along orbit tangent direction (-sin a, 0, cos a)
      if (s.isCraft) {
        s.obj.rotation.set(Math.PI / 2, 0, a);
        const flame = s.obj.getObjectByName("craft-flame");
        if (flame) flame.scale.y = 0.85 + Math.sin(t * 24) * 0.22;
      } else {
        s.obj.rotation.set(0, -a + Math.PI / 2, Math.sin(t * 1.6 + s.angle) * 0.2);
      }
    });
  }
}

/* ===================================================
   SCENE INIT & INTERACTION WIRING
   =================================================== */
function renderNow() {
  if (!renderer || !scene || !camera || webglFailed || contextLost) return;
  if (earthGroup) earthGroup.visible = true;
  if (earthMesh) earthMesh.visible = true;
  renderer.render(scene, camera);
  updateMarkerLabelPosition();
}

function handleContextLost(e) {
  e.preventDefault();
  contextLost = true;
  stopLoop();
  if (markerLabelEl) markerLabelEl.hidden = true;
  if (containerEl) containerEl.classList.add("is-earth-fallback");
}

function handleContextRestored() {
  contextLost = false;
  lastCanvasW = 0;
  lastCanvasH = 0;
  if (containerEl) containerEl.classList.remove("is-earth-fallback");
  if (canvasEl) canvasEl.hidden = false;

  // Defer one frame so Three.js finishes rebuilding its internal WebGL state first
  requestAnimationFrame(() => {
    if (!renderer || !scene || !camera || webglFailed || contextLost) return;
    [albedoTexRef, bumpTexRef, roughTexRef, cloudTexRef, dotTexRef, highlightTex].forEach((tex) => {
      if (tex) tex.needsUpdate = true;
    });
    orbitingFlags.forEach((f) => {
      if (f.mesh && f.mesh.material && f.mesh.material.map) {
        f.mesh.material.map.needsUpdate = true;
      }
    });
    if (selectedCountryId) {
      const country = (window.COUNTRIES_DATA || []).find((c) => c.id === selectedCountryId);
      if (country) applyCountryHighlight(country);
    } else if (selectedContinent && selectedContinent !== "All") {
      applyContinentHighlight(selectedContinent);
    }
    if (typeof renderer.resetState === "function") renderer.resetState();
    applyLayoutTargets(false);
    updateOrbitPositions();
    renderNow();
    if (isActive && !document.hidden && !reducedMotion()) startLoop();
  });
}

function initScene() {
  if (initialized || webglFailed) return;
  containerEl = document.getElementById("welcome-earth-bg");
  canvasEl = document.getElementById("welcome-earth-canvas");
  if (!containerEl || !canvasEl) return;

  // Floating crisp pin hover tooltip (shown on Atlas hover)
  if (!pinTooltipEl) {
    pinTooltipEl = document.createElement("div");
    pinTooltipEl.className = "atlas-pin-tooltip";
    pinTooltipEl.hidden = true;
    document.body.appendChild(pinTooltipEl);
  }

  // Floating 3D-tracked country marker label (flag + name + continent)
  if (!markerLabelEl) {
    markerLabelEl = document.createElement("div");
    markerLabelEl.className = "atlas-marker-label";
    markerLabelEl.hidden = true;
    document.body.appendChild(markerLabelEl);
  }

  regionBannerEl = document.getElementById("atlas-region-banner");

  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvasEl,
      antialias: true,
      alpha: true,
      powerPreference: "low-power"
    });
    const initDpr = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(initDpr);
    lastDpr = initDpr;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy() || 4, 8);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 60);
    camera.position.set(0, 0.2, 7.6);

    // Three-point Pixar look-dev lighting:
    // Warm sunlit key + serene twilight hemisphere fill + soft cool-lavender rim backlight
    scene.add(new THREE.HemisphereLight(0xaee0ff, 0x33397c, 0.94));
    sunLight = new THREE.DirectionalLight(0xfff5e2, 1.92);
    sunLight.position.set(5.8, 3.8, 6.2);
    scene.add(sunLight);
    const rim = new THREE.DirectionalLight(0xb2beff, 0.34);
    rim.position.set(-6.0, 1.2, -5.5);
    scene.add(rim);

    dotTexRef = createSoftDotTexture();
    starPoints = createStarfield(dotTexRef);
    dustPoints = createFloatingDust(dotTexRef);
    scene.add(starPoints, dustPoints);

    // Core Earth group (quaternion-driven for clean North-up flight to any country!)
    earthGroup = new THREE.Group();
    const { albedoTex, cloudTex } = createEarthTextures();
    albedoTexRef = albedoTex;
    cloudTexRef = cloudTex;

    earthMesh = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS, 96, 72),
      new THREE.MeshStandardMaterial({
        map: albedoTex,
        roughness: 0.78,
        metalness: 0.0
      })
    );
    earthMesh.frustumCulled = false;
    earthMesh.renderOrder = 0;
    earthGroup.add(earthMesh);

    // Subtle soft cloud shadow layer right above continents/oceans for genuine floating depth
    cloudShadowMesh = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS + 0.016, 64, 48),
      new THREE.MeshBasicMaterial({
        map: cloudTex,
        color: 0x0b214d,
        transparent: true,
        opacity: 0.1,
        depthWrite: false
      })
    );
    cloudShadowMesh.rotation.y = 0.028;
    cloudShadowMesh.rotation.x = 0.014;
    cloudShadowMesh.frustumCulled = false;
    cloudShadowMesh.renderOrder = 0.5;
    earthGroup.add(cloudShadowMesh);

    // Soft swirling white clouds rotating gently above Earth
    cloudsMesh = new THREE.Mesh(
      new THREE.SphereGeometry(EARTH_RADIUS + 0.048, 72, 54),
      new THREE.MeshStandardMaterial({
        map: cloudTex,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        roughness: 0.96,
        metalness: 0.0
      })
    );
    cloudsMesh.frustumCulled = false;
    cloudsMesh.renderOrder = 3;
    earthGroup.add(cloudsMesh);

    // Dual-layer Rayleigh atmospheric scattering: delicate inner horizon sheen + velvety outer halo
    innerAtmoMesh = createInnerAtmosphereMesh(EARTH_RADIUS + 0.012);
    innerAtmoMesh.renderOrder = 3.5;
    earthGroup.add(innerAtmoMesh);

    outerAtmoMesh = createAtmosphereMesh(2.50);
    outerAtmoMesh.renderOrder = 0;
    earthGroup.add(outerAtmoMesh);

    // Upgrade seamlessly to offline 2K Pixar PBR maps (albedo + bump + ocean roughness + swirling clouds)
    loadHighResEarthTextures(() => {
      if (isActive) renderNow();
    });

    // Atlas interactive layers
    initHighlightLayer();
    initCountryMarkers();
    initBurstParticles();

    // Start facing Europe / Africa / India nicely!
    earthGroup.quaternion.copy(getTargetQuatForLatLon(20, 45));
    scene.add(earthGroup);

    // Distant planets add layered cosmic depth strictly on Welcome
    distantPlanetsGroup = createDistantPlanets();
    scene.add(distantPlanetsGroup);

    // Unified orbital rig that tracks Earth's position & scale seamlessly across ALL layouts!
    welcomeOrbitGroup = new THREE.Group();
    scene.add(welcomeOrbitGroup);

    // Ring 1: Tight inclined flag orbit centered around the globe
    flagOrbitTiltGroup = new THREE.Group();
    flagOrbitTiltGroup.rotation.set(0.36, 0.06, -0.2);
    welcomeOrbitGroup.add(flagOrbitTiltGroup);

    orbitRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.011, 10, 128),
      new THREE.MeshBasicMaterial({ color: 0x99dcff, transparent: true, opacity: 0.36 })
    );
    orbitRingMesh.rotation.x = Math.PI / 2;
    flagOrbitTiltGroup.add(orbitRingMesh);

    flagsGroup = new THREE.Group();
    flagOrbitTiltGroup.add(flagsGroup);
    createOrbitingFlags();

    // Ring 2: Gently crisscrossing spacecraft + satellite track
    craftOrbitTiltGroup = new THREE.Group();
    craftOrbitTiltGroup.rotation.set(-0.24, 0.14, 0.26);
    welcomeOrbitGroup.add(craftOrbitTiltGroup);

    craftOrbitRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(2.58, 0.009, 8, 112),
      new THREE.MeshBasicMaterial({ color: 0xdcc5ff, transparent: true, opacity: 0.28 })
    );
    craftOrbitRingMesh.rotation.x = Math.PI / 2;
    craftOrbitTiltGroup.add(craftOrbitRingMesh);

    const rocket = createSpacecraft();
    rocket.scale.setScalar(0.8);
    const sat = createSatellite();
    sat.scale.setScalar(0.76);
    craftOrbitTiltGroup.add(rocket, sat);
    satellites = [
      { obj: rocket, angle: 0.32, radius: 2.58, speed: 0.22, isCraft: true },
      { obj: sat, angle: 3.46, radius: 2.58, speed: 0.22, isCraft: false }
    ];

    // Interactive Atlas drag, click-marker, and wheel zoom listeners
    bindCanvasInteractions();

    canvasEl.addEventListener("webglcontextlost", handleContextLost, false);
    canvasEl.addEventListener("webglcontextrestored", handleContextRestored, false);

    initialized = true;
    contextLost = false;
    containerEl.classList.remove("is-earth-fallback");
    applyLayoutTargets(true);
    updateOrbitPositions();
    renderNow();
  } catch (err) {
    console.warn("[3D Earth] WebGL unavailable — using CSS space fallback:", err);
    webglFailed = true;
    if (canvasEl) canvasEl.hidden = true;
    if (containerEl) containerEl.classList.add("is-earth-fallback");
  }
}

function getHitMarker(clientX, clientY) {
  if (!markersGroup || !camera || !earthGroup || !canvasEl || sceneMode !== "explore") return null;
  const rect = canvasEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  ndcPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  ndcPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndcPointer, camera);

  const hitMeshes = [];
  markerEntries.forEach((m) => hitMeshes.push(m.hitMesh));
  const hits = raycaster.intersectObjects(hitMeshes, false);
  if (!hits.length) return null;

  // Ignore markers on the far back side of the globe!
  const hitWorld = hits[0].object.getWorldPosition(new THREE.Vector3());
  const earthWorld = earthGroup.getWorldPosition(new THREE.Vector3());
  const facing = hitWorld.clone().sub(earthWorld).normalize();
  const toCam = camera.position.clone().sub(earthWorld).normalize();
  if (facing.dot(toCam) < 0.08) return null;

  return hits[0].object.userData;
}

function bindCanvasInteractions() {
  canvasEl.addEventListener("pointerdown", (e) => {
    if (sceneMode !== "explore") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    isDragging = true;
    dragMoved = 0;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    rotAnim = null; // Let user freely spin!
    velYaw = 0;
    velPitch = 0;
    try {
      canvasEl.setPointerCapture?.(e.pointerId);
    } catch (_err) {
      // Ignore synthetic or expired pointer IDs
    }
  });

  canvasEl.addEventListener("pointermove", (e) => {
    if (sceneMode !== "explore") return;
    if (isDragging) {
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      dragMoved += Math.abs(dx) + Math.abs(dy);
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;

      const sensitivity = 0.0055;
      velYaw = THREE.MathUtils.clamp(dx * sensitivity, -0.3, 0.3);
      velPitch = THREE.MathUtils.clamp(dy * sensitivity, -0.3, 0.3);
      applyWorldDeltaRotation(velYaw, velPitch);
      if (pinTooltipEl) pinTooltipEl.hidden = true;
    } else {
      const hit = getHitMarker(e.clientX, e.clientY);
      if (hit && pinTooltipEl) {
        canvasEl.style.cursor = "pointer";
        pinTooltipEl.textContent = hit.countryName;
        pinTooltipEl.style.left = `${e.clientX}px`;
        pinTooltipEl.style.top = `${e.clientY - 18}px`;
        pinTooltipEl.hidden = false;
      } else {
        canvasEl.style.cursor = "grab";
        if (pinTooltipEl) pinTooltipEl.hidden = true;
      }
    }
  });

  const endDrag = (e) => {
    if (!isDragging) return;
    isDragging = false;
    try {
      canvasEl.releasePointerCapture?.(e.pointerId);
    } catch (_err) {
      // Ignore already-released pointer IDs
    }
    // Clean tap on a 3D pin selects that country!
    if (dragMoved < 7 && sceneMode === "explore") {
      const hit = getHitMarker(e.clientX, e.clientY);
      if (hit && typeof window.onGlobeCountryClick === "function") {
        window.onGlobeCountryClick(hit.countryId);
      }
    }
  };

  canvasEl.addEventListener("pointerup", endDrag);
  canvasEl.addEventListener("pointercancel", endDrag);
  canvasEl.addEventListener("pointerleave", () => {
    if (pinTooltipEl) pinTooltipEl.hidden = true;
  });

  canvasEl.addEventListener(
    "wheel",
    (e) => {
      if (sceneMode !== "explore") return;
      e.preventDefault();
      targetCamZ = THREE.MathUtils.clamp(targetCamZ + e.deltaY * 0.0032, MIN_ZOOM_Z, MAX_ZOOM_Z);
    },
    { passive: false }
  );
}

function applyWorldDeltaRotation(dYaw, dPitch) {
  if (!earthGroup || !Number.isFinite(dYaw) || !Number.isFinite(dPitch)) return;
  const clampedYaw = THREE.MathUtils.clamp(dYaw, -0.35, 0.35);
  const clampedPitch = THREE.MathUtils.clamp(dPitch, -0.35, 0.35);
  const qY = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), clampedYaw);
  const qX = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), clampedPitch);
  earthGroup.quaternion.premultiply(qY);
  earthGroup.quaternion.premultiply(qX);
  earthGroup.quaternion.normalize();
}

/* ===================================================
   PUBLIC ATLAS CONTROLS (Focus, Zoom, Reset)
   =================================================== */
function focusCountry(countryId, { openDetail = true, instant = false } = {}) {
  const country = (window.COUNTRIES_DATA || []).find((c) => c.id === countryId);
  if (!country || !Number.isFinite(country.lat) || !Number.isFinite(country.lon)) return;
  if (!initialized) initScene();
  if (!earthGroup) return;

  // Cancel any lingering manual drag or inertia so rotation flies cleanly to target
  isDragging = false;
  velYaw = 0;
  velPitch = 0;

  const newVec = latLonToVec3(country.lat, country.lon, PIN_RADIUS);
  const fromVec =
    prevCountryPos && isFiniteVec3(prevCountryPos) && selectedCountryId !== country.id
      ? prevCountryPos.clone()
      : null;
  prevCountryPos = newVec.clone();
  selectedCountryId = country.id;
  atlasDetailOpen = Boolean(openDetail);

  applyCountryHighlight(country);
  // Build travel arc AFTER applyCountryHighlight (which calls clearCountryHighlight and hides travelArcGroup)
  if (fromVec) {
    buildTravelArc(fromVec, newVec);
  }
  applyLayoutTargets(Boolean(instant));
  if (atlasDetailOpen) {
    syncMascotDock();
    requestAnimationFrame(() => {
      if (!isActive || sceneMode !== "explore" || !atlasDetailOpen) return;
      syncMascotDock();
      applyLayoutTargets(Boolean(instant));
      renderNow();
    });
  }

  const endQ = getTargetQuatForLatLon(country.lat, country.lon);
  if (instant || reducedMotion()) {
    earthGroup.quaternion.copy(endQ);
    rotAnim = null;
  } else {
    // startTime: null is anchored on the next rAF callback's `now` to prevent negative elapsed time
    rotAnim = {
      startQ: isFiniteQuat(earthGroup.quaternion)
        ? earthGroup.quaternion.clone().normalize()
        : new THREE.Quaternion(),
      endQ,
      startTime: null,
      duration: 1050
    };
  }

  renderNow();
  if (isActive && !reducedMotion()) startLoop();
}

function focusContinent(continentName, { instant = false } = {}) {
  const validName =
    continentName && continentName !== "All" && CONTINENT_META[continentName]
      ? continentName
      : "All";
  if (!initialized) initScene();
  if (!earthGroup) return;

  // Cancel any prior country highlight, drag inertia, or in-flight rotation
  isDragging = false;
  velYaw = 0;
  velPitch = 0;
  selectedCountryId = null;
  atlasDetailOpen = false;
  selectedContinent = validName;

  if (validName === "All") {
    clearCountryHighlight();
    updateRegionBanner();
    applyLayoutTargets(Boolean(instant));
    const overviewQ = getTargetQuatForLatLon(20, 45);
    if (instant || reducedMotion()) {
      earthGroup.quaternion.copy(overviewQ);
      rotAnim = null;
    } else {
      rotAnim = {
        startQ: isFiniteQuat(earthGroup.quaternion)
          ? earthGroup.quaternion.clone().normalize()
          : new THREE.Quaternion(),
        endQ: overviewQ,
        startTime: null,
        duration: 900
      };
    }
  } else {
    const meta = CONTINENT_META[validName];
    applyContinentHighlight(validName);
    applyLayoutTargets(Boolean(instant));
    const endQ = getTargetQuatForLatLon(meta.lat, meta.lon);
    if (instant || reducedMotion()) {
      earthGroup.quaternion.copy(endQ);
      rotAnim = null;
    } else {
      rotAnim = {
        startQ: isFiniteQuat(earthGroup.quaternion)
          ? earthGroup.quaternion.clone().normalize()
          : new THREE.Quaternion(),
        endQ,
        startTime: null,
        duration: 950
      };
    }
  }

  renderNow();
  if (isActive && !reducedMotion()) startLoop();
}

function clearSelection({ keepContinent = false } = {}) {
  selectedCountryId = null;
  atlasDetailOpen = false;
  velYaw = 0;
  velPitch = 0;
  rotAnim = null;
  if (keepContinent && selectedContinent && selectedContinent !== "All") {
    applyContinentHighlight(selectedContinent);
  } else {
    selectedContinent = "All";
    clearCountryHighlight();
    updateRegionBanner();
  }
  if (isActive) {
    applyLayoutTargets(false);
    renderNow();
  }
}

function zoomBy(delta) {
  if (!Number.isFinite(delta)) return;
  targetCamZ = THREE.MathUtils.clamp(targetCamZ + delta, MIN_ZOOM_Z, MAX_ZOOM_Z);
}

function resetView() {
  if (!earthGroup || !initialized) return;
  isDragging = false;
  velYaw = 0;
  velPitch = 0;
  if (selectedCountryId) {
    focusCountry(selectedCountryId, { openDetail: atlasDetailOpen });
  } else if (selectedContinent && selectedContinent !== "All") {
    focusContinent(selectedContinent);
  } else {
    rotAnim = {
      startQ: isFiniteQuat(earthGroup.quaternion)
        ? earthGroup.quaternion.clone().normalize()
        : new THREE.Quaternion(),
      endQ: getTargetQuatForLatLon(20, 45),
      startTime: null,
      duration: 850
    };
    applyLayoutTargets(false);
    renderNow();
    if (isActive && !reducedMotion()) startLoop();
  }
}

/* ===================================================
   RESPONSIVE LAYOUT TARGETS
   =================================================== */
function syncCanvasSize(force = false) {
  if (!renderer || !camera || !canvasEl || webglFailed || contextLost) return false;
  // Measure actual container CSS box so canvas matches viewport excluding scrollbars
  const cw = containerEl && !containerEl.hidden ? containerEl.clientWidth : 0;
  const ch = containerEl && !containerEl.hidden ? containerEl.clientHeight : 0;
  const w = Math.max(Math.round(cw || window.innerWidth || 1), 1);
  const h = Math.max(Math.round(ch || window.innerHeight || 1), 1);
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);

  let changed = false;
  if (force || dpr !== lastDpr) {
    renderer.setPixelRatio(dpr);
    lastDpr = dpr;
    changed = true;
  }
  const expectedW = Math.floor(w * dpr);
  const expectedH = Math.floor(h * dpr);
  if (
    force ||
    w !== lastCanvasW ||
    h !== lastCanvasH ||
    canvasEl.width !== expectedW ||
    canvasEl.height !== expectedH
  ) {
    // Only reassign canvas backing dimensions when size or DPR truly changed (avoids WebGL buffer wipe!)
    renderer.setSize(w, h, false);
    lastCanvasW = w;
    lastCanvasH = h;
    changed = true;
  }
  if (changed) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  return changed;
}

function applyLayoutTargets(snap = false) {
  if (!camera || !earthGroup || !renderer) return;
  const resized = syncCanvasSize(snap && lastCanvasW === 0);
  const w = Math.max(window.innerWidth || 1, 1);

  const cw = Math.max((containerEl && !containerEl.hidden ? containerEl.clientWidth : 0) || w, 1);
  const ch = Math.max((containerEl && !containerEl.hidden ? containerEl.clientHeight : 0) || window.innerHeight || 1, 1);
  const canvasRect = canvasEl ? canvasEl.getBoundingClientRect() : { left: 0, top: 0, width: cw, height: ch };
  const viewW = Math.max(canvasRect.width || cw, 1);
  const viewH = Math.max(canvasRect.height || ch, 1);
  const viewAspect = viewW / viewH;

  if (sceneMode === "explore") {
    const contMeta =
      !selectedCountryId && selectedContinent && selectedContinent !== "All"
        ? CONTINENT_META[selectedContinent]
        : null;
    if (atlasDetailOpen) {
      const slotEl = document.getElementById("atlas-detail-globe-slot");
      const slotRect = slotEl ? slotEl.getBoundingClientRect() : null;
      const hasSlot = Boolean(slotRect && slotRect.width > 100 && slotRect.height > 100);

      if (w <= 960) {
        const camZ = selectedCountryId ? 6.6 : 7.0;
        const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * camZ;
        if (hasSlot) {
          const slotCy = slotRect.top + slotRect.height * 0.5;
          const ndcY = -((slotCy - canvasRect.top) / viewH) * 2 + 1;
          const minPx = Math.min(slotRect.width, slotRect.height);
          const maxAtmoR = ((minPx * 0.45) / viewH) * (2 * halfH);
          targetCamZ = camZ;
          targetEarthPos.set(0, ndcY * halfH, 0);
          targetEarthScale = THREE.MathUtils.clamp(maxAtmoR / 2.5, 0.52, 0.92);
        } else {
          targetCamZ = 7.6;
          targetEarthPos.set(0, 1.45, -0.2);
          targetEarthScale = 0.72;
        }
      } else {
        // Mathematically center the 3D Earth & atmosphere glow inside the left 45% globe slot!
        const camZ = selectedCountryId ? 6.35 : 6.75;
        const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * camZ;
        const halfW = halfH * viewAspect;

        if (hasSlot) {
          const slotCx = slotRect.left + slotRect.width * 0.5;
          const slotCy = slotRect.top + slotRect.height * 0.5;
          const ndcX = ((slotCx - canvasRect.left) / viewW) * 2 - 1;
          const ndcY = -((slotCy - canvasRect.top) / viewH) * 2 + 1;
          const minSlotPx = Math.min(slotRect.width, slotRect.height);
          // Leave clean margin around atmospheric glow (r = 2.50) so nothing ever clips!
          const maxAtmoWorldR = ((minSlotPx * 0.455) / viewH) * (2 * halfH);

          targetCamZ = camZ;
          targetEarthPos.set(ndcX * halfW, ndcY * halfH, 0);
          targetEarthScale = THREE.MathUtils.clamp(maxAtmoWorldR / 2.5, 0.54, 1.24);
        } else {
          targetCamZ = 6.35;
          targetEarthPos.set(-2.05, 0.12, 0);
          targetEarthScale = 0.86;
        }
      }
    } else if (w <= 640) {
      targetCamZ = contMeta ? contMeta.camZMobile : 7.6;
      targetEarthPos.set(0, 0.95, -0.2);
      targetEarthScale = 0.84;
    } else if (w <= 960) {
      // Matches atlas-explore.css max-width: 960px stacked layout
      targetCamZ = contMeta ? contMeta.camZMobile - 0.2 : 7.4;
      targetEarthPos.set(0, 0.82, -0.2);
      targetEarthScale = 0.88;
    } else {
      targetCamZ = selectedCountryId ? 6.0 : contMeta ? contMeta.camZDesktop : 6.55;
      targetEarthPos.set(0, contMeta ? 0.3 : 0.42, 0);
      targetEarthScale = contMeta ? 0.94 : 0.96;
    }
  } else if (sceneMode === "dashboard") {
    if (w <= 640) {
      targetCamZ = 9.8; targetEarthPos.set(0, 0.9, -0.6); targetEarthScale = 0.72;
    } else if (w <= 960) {
      targetCamZ = 9.1; targetEarthPos.set(0, 0.25, -0.5); targetEarthScale = 0.88;
    } else {
      targetCamZ = 8.35; targetEarthPos.set(0, 0.05, -0.65); targetEarthScale = 1.0;
    }
  } else {
    const cw = Math.max((containerEl && !containerEl.hidden ? containerEl.clientWidth : 0) || w, 1);
    const ch = Math.max((containerEl && !containerEl.hidden ? containerEl.clientHeight : 0) || window.innerHeight || 1, 1);
    const aspect = cw / ch;

    if (w <= 640) {
      targetCamZ = 10.6;
      targetEarthPos.set(0, 0.16, -0.2);
      targetEarthScale = 0.78;
    } else if (w <= 960) {
      targetCamZ = 9.5;
      targetEarthPos.set(0, 0.1, -0.2);
      targetEarthScale = 0.9;
    } else {
      // Exact viewport-relative placement:
      // Center at (66% width, 48% height), solid Earth diameter = ~70% viewport height
      const earthZ = -0.2;
      const camZ = 8.6;
      const dist = camZ - earthZ;
      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * dist;
      const halfW = halfH * aspect;

      const desiredCenterX = (0.66 * 2 - 1) * halfW;
      const desiredCenterY = (1 - 0.48 * 2) * halfH;

      // Account for atmosphere glow (r = 2.50) so globe never clips top, bottom, right, or left text
      const ATMO_R = 2.5;
      const desiredScaleByHeight = (0.70 * halfH) / EARTH_RADIUS;
      const maxRightSpace = halfW - desiredCenterX - 0.025 * (2 * halfW);
      const maxTopBottomSpace = Math.min(
        halfH - desiredCenterY - 0.04 * (2 * halfH),
        halfH + desiredCenterY - 0.06 * (2 * halfH)
      );
      const leftSafeX = (0.43 * 2 - 1) * halfW;
      const maxLeftSpace = desiredCenterX - leftSafeX;
      const maxScaleByBounds = Math.min(maxRightSpace, maxTopBottomSpace, maxLeftSpace) / ATMO_R;

      targetCamZ = camZ;
      targetEarthScale = THREE.MathUtils.clamp(
        Math.min(desiredScaleByHeight, maxScaleByBounds),
        0.55,
        1.25
      );
      targetEarthPos.set(desiredCenterX, desiredCenterY, earthZ);
    }
  }

  if (snap) {
    earthGroup.position.copy(targetEarthPos);
    earthGroup.scale.setScalar(targetEarthScale);
    camera.position.z = targetCamZ;
    if (sceneMode === "welcome") camera.position.y = 0;
    if (welcomeOrbitGroup) {
      const orbitFactor = sceneMode === "welcome" ? 1.0 : 0.96;
      welcomeOrbitGroup.position.copy(targetEarthPos);
      welcomeOrbitGroup.scale.setScalar(targetEarthScale * orbitFactor);
    }
  } else if (resized && isActive) {
    renderNow();
  }
}

/* ===================================================
   RENDER LOOP
   =================================================== */
function easeInOutCubic(x) {
  const c = THREE.MathUtils.clamp(x, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function tick(now) {
  if (!isActive || document.hidden || webglFailed || contextLost || !renderer || !scene || !camera || !earthGroup || !earthMesh) {
    rafId = null;
    return;
  }

  // Anchor first frame to rAF's own timestamp so dt is never negative
  if (lastTs === null || !Number.isFinite(lastTs)) {
    lastTs = now;
  }
  let dt = (now - lastTs) / 1000;
  if (!Number.isFinite(dt) || dt < 0) dt = 0;
  dt = Math.min(dt, 0.05);
  lastTs = now;
  animTime += dt;

  // Always guarantee Earth mesh remains visible
  earthGroup.visible = true;
  earthMesh.visible = true;

  // Smooth layout lerp with strict clamping (prevents scale flip / disappearing globe)
  const lerpK = THREE.MathUtils.clamp(1 - Math.exp(-dt * 6.5), 0, 1);
  if (isFiniteVec3(earthGroup.position) && isFiniteVec3(targetEarthPos)) {
    earthGroup.position.lerp(targetEarthPos, lerpK);
  } else {
    earthGroup.position.copy(targetEarthPos);
  }

  const nextScale = THREE.MathUtils.clamp(
    THREE.MathUtils.lerp(earthGroup.scale.x, targetEarthScale, lerpK),
    0.4,
    1.5
  );
  earthGroup.scale.setScalar(Number.isFinite(nextScale) ? nextScale : targetEarthScale);

  const nextCamZ = THREE.MathUtils.clamp(
    THREE.MathUtils.lerp(camera.position.z, targetCamZ, lerpK),
    MIN_ZOOM_Z - 0.5,
    MAX_ZOOM_Z + 1.5
  );
  camera.position.z = Number.isFinite(nextCamZ) ? nextCamZ : targetCamZ;

  if (welcomeOrbitGroup) {
    const orbitFactor = sceneMode === "welcome" ? 1.0 : 0.96;
    welcomeOrbitGroup.position.copy(earthGroup.position);
    welcomeOrbitGroup.scale.setScalar(earthGroup.scale.x * orbitFactor);
  }

  // Rotation logic
  if (rotAnim) {
    if (rotAnim.startTime === null) rotAnim.startTime = now;
    const duration = Math.max(1, rotAnim.duration || 1000);
    const p = THREE.MathUtils.clamp((now - rotAnim.startTime) / duration, 0, 1);
    if (isFiniteQuat(rotAnim.startQ) && isFiniteQuat(rotAnim.endQ)) {
      earthGroup.quaternion
        .slerpQuaternions(rotAnim.startQ, rotAnim.endQ, easeInOutCubic(p))
        .normalize();
    }
    if (p >= 1) rotAnim = null;
  } else if (sceneMode === "explore") {
    // Apply gentle drag inertia when user releases spin
    if (!isDragging && (Math.abs(velYaw) > 0.0002 || Math.abs(velPitch) > 0.0002)) {
      applyWorldDeltaRotation(velYaw, velPitch);
      const decay = Math.pow(0.9, dt * 60);
      velYaw *= decay;
      velPitch *= decay;
    }
  } else if (!reducedMotion()) {
    // Gentle continuous Earth spin on Welcome / Dashboard Hub (normalized to prevent drift)
    let spinDelta = dt * 0.085;
    if (sceneMode === "welcome") {
      // Smoothly let horizontal mouse sweeps gently turn the globe like a tactile diorama
      const kPtr = Math.min(1, dt * 5.0);
      prevSmoothPX = smoothPointerX;
      prevSmoothPY = smoothPointerY;
      smoothPointerX += (pointerX - smoothPointerX) * kPtr;
      smoothPointerY += (pointerY - smoothPointerY) * kPtr;
      const dxPtr = smoothPointerX - prevSmoothPX;
      if (Number.isFinite(dxPtr)) spinDelta += THREE.MathUtils.clamp(dxPtr * 0.65, -0.06, 0.06);
    }
    const qSpin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), spinDelta);
    earthGroup.quaternion.premultiply(qSpin).normalize();
  }

  if (!isFiniteQuat(earthGroup.quaternion)) {
    earthGroup.quaternion.copy(getTargetQuatForLatLon(20, 45));
  }

  // Cloud drift (clouds + subtle matching floating shadow layer)
  if (!reducedMotion() && cloudsMesh) {
    cloudsMesh.rotation.y += dt * 0.032;
    if (cloudShadowMesh) {
      cloudShadowMesh.rotation.y = cloudsMesh.rotation.y + 0.028;
    }
    if (starPoints) starPoints.rotation.y = Math.sin(animTime * 0.08) * 0.04;
    if (dustPoints) {
      dustPoints.rotation.y += dt * 0.02;
      dustPoints.position.y = Math.sin(animTime * 0.35) * 0.16;
    }
  }

  // Keep atmosphere sun-scattering aligned with key sunlight + subtle breathing country glow
  if (sunLight) {
    tmpSunDir.copy(sunLight.position).normalize();
    if (innerAtmoMesh && innerAtmoMesh.material.uniforms.uSunDir) {
      innerAtmoMesh.material.uniforms.uSunDir.value.copy(tmpSunDir);
    }
    if (outerAtmoMesh && outerAtmoMesh.material.uniforms.uSunDir) {
      outerAtmoMesh.material.uniforms.uSunDir.value.copy(tmpSunDir);
    }
  }
  if (sceneMode === "explore" && selectedCountryId && highlightOverlayMesh && highlightOverlayMesh.material) {
    const pulseOp = reducedMotion() ? 0.95 : 0.86 + Math.sin(animTime * 3.0) * 0.14;
    highlightOverlayMesh.material.opacity = pulseOp;
  }

  // Pulse markers & active pin ripple
  if (markersGroup) {
    markersGroup.visible = sceneMode === "explore";
    if (sceneMode === "explore") {
      const hasContFilter = !selectedCountryId && selectedContinent && selectedContinent !== "All";
      markerEntries.forEach((m) => {
        if (m.country.id === selectedCountryId) return;
        if (hasContFilter && m.country.continent === selectedContinent) {
          const pulse = 1.0 + Math.sin(animTime * 3.4 + m.country.lon) * 0.16;
          m.halo.scale.setScalar(pulse);
        } else if (hasContFilter) {
          m.halo.scale.setScalar(0.65);
        } else {
          const pulse = 1 + Math.sin(animTime * 3.0 + m.country.lon) * 0.15;
          m.halo.scale.setScalar(pulse);
        }
      });
      if (activePinRing && activePinRing.visible) {
        const wave = (animTime * 1.15) % 1;
        activePinRing.scale.setScalar(0.85 + wave * 2.1);
        activePinRing.material.opacity = (1 - wave) * 0.92;
      }
      if (travelArcGroup && travelArcGroup.visible && travelArcCurve && travelDot) {
        travelProgress = Math.min(1, travelProgress + dt * 0.95);
        const pt = travelArcCurve.getPoint(easeInOutCubic(travelProgress));
        if (isFiniteVec3(pt)) travelDot.position.copy(pt);
        travelDot.visible = travelProgress < 1;
      }
      if (burstPoints && burstLife > 0) {
        burstLife = Math.max(0, burstLife - dt * 1.15);
        const attr = burstPoints.geometry.getAttribute("position");
        for (let i = 0; i < attr.count; i++) {
          const v = burstVelocities[i];
          if (v && isFiniteVec3(v)) {
            attr.setXYZ(
              i,
              attr.getX(i) + v.x * dt,
              attr.getY(i) + v.y * dt,
              attr.getZ(i) + v.z * dt
            );
          }
        }
        attr.needsUpdate = true;
        burstPoints.material.opacity = burstLife;
      }
    }
  }

  updateOrbitPositions();

  // Multi-layer mouse parallax on Welcome (subtle diorama depth; layout stays exact!)
  if (sceneMode === "welcome" && !reducedMotion()) {
    const px = Number.isFinite(smoothPointerX) ? smoothPointerX : 0;
    const py = Number.isFinite(smoothPointerY) ? smoothPointerY : 0;

    camera.position.x = px * 0.24;
    camera.position.y = py * 0.16;
    camera.lookAt(0, 0, -0.2);

    if (sunLight) {
      sunLight.position.set(5.8 + px * 3.0, 3.8 + py * 2.4, 6.2);
    }
    if (starPoints) {
      starPoints.position.set(-px * 0.35, -py * 0.22, 0);
    }
    if (distantPlanetsGroup) {
      distantPlanetsGroup.position.set(-px * 0.26, -py * 0.18, 0);
    }
    if (dustPoints) {
      dustPoints.position.x = px * 0.55;
      dustPoints.position.y = Math.sin(animTime * 0.35) * 0.16 + py * 0.38;
    }
    if (flagOrbitTiltGroup) {
      flagOrbitTiltGroup.rotation.set(0.36 + py * 0.12, 0.06 + px * 0.18, -0.2 - px * 0.05);
    }
    if (craftOrbitTiltGroup) {
      craftOrbitTiltGroup.rotation.set(-0.24 - py * 0.1, 0.14 + px * 0.2, 0.26 + px * 0.04);
    }

    if (!welcomeTitleEl) welcomeTitleEl = document.querySelector(".welcome-title-group");
    if (!welcomeActionEl) welcomeActionEl = document.querySelector(".welcome-action-group");
    if (welcomeTitleEl) {
      welcomeTitleEl.style.transform = `translate3d(${(-px * 7).toFixed(2)}px, ${(py * 5).toFixed(2)}px, 0)`;
    }
    if (welcomeActionEl) {
      welcomeActionEl.style.transform = `translate3d(${(-px * 4).toFixed(2)}px, ${(py * 3).toFixed(2)}px, 0)`;
    }
  } else if (sceneMode === "welcome") {
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, 0, lerpK);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, 0, lerpK);
    camera.lookAt(0, 0, -0.2);
  } else if (sceneMode !== "explore" && !reducedMotion()) {
    smoothPointerX += (pointerX - smoothPointerX) * Math.min(1, dt * 3);
    smoothPointerY += (pointerY - smoothPointerY) * Math.min(1, dt * 3);
    camera.position.x = Number.isFinite(smoothPointerX) ? smoothPointerX * 0.28 : 0;
    camera.position.y = Number.isFinite(smoothPointerY) ? 0.2 + smoothPointerY * 0.2 : 0.2;
    camera.lookAt(0, 0, -0.15);
  } else if (sceneMode === "explore" && atlasDetailOpen) {
    // Keep camera strictly centered on axis so slot projection math matches 1:1
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, 0, lerpK);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, 0, lerpK);
    camera.lookAt(0, 0, 0);
  } else {
    const nx = THREE.MathUtils.lerp(camera.position.x, 0, lerpK);
    const ny = THREE.MathUtils.lerp(camera.position.y, 0.12, lerpK);
    camera.position.x = Number.isFinite(nx) ? nx : 0;
    camera.position.y = Number.isFinite(ny) ? ny : 0.12;
    camera.lookAt(0, 0, -0.15);
  }

  renderer.render(scene, camera);
  updateMarkerLabelPosition();
  rafId = requestAnimationFrame(tick);
}

function startLoop() {
  if (rafId !== null || !initialized || webglFailed || contextLost || !isActive || document.hidden) return;
  lastTs = null;
  rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  lastTs = null;
}

function syncMascotDock() {
  const docEl = document.documentElement;
  if (sceneMode !== "explore" || !atlasDetailOpen || window.innerWidth <= 960) {
    docEl.style.removeProperty("--we-dock-left");
    docEl.style.removeProperty("--we-dock-bottom");
    docEl.style.removeProperty("--we-dock-width");
    return;
  }
  const slot = document.getElementById("atlas-detail-mascot-slot");
  if (!slot) return;
  const r = slot.getBoundingClientRect();
  if (r.width > 60 && r.height > 40) {
    docEl.style.setProperty("--we-dock-left", `${Math.round(r.left)}px`);
    docEl.style.setProperty("--we-dock-bottom", `${Math.max(10, Math.round(window.innerHeight - r.bottom))}px`);
    docEl.style.setProperty("--we-dock-width", `${Math.round(r.width)}px`);
  }
}

/* ===================================================
   MODE SWITCHING
   =================================================== */
function setSceneMode(mode, opts = {}) {
  if (!containerEl) containerEl = document.getElementById("welcome-earth-bg");
  if (!canvasEl) canvasEl = document.getElementById("welcome-earth-canvas");

  const valid =
    mode === "welcome" || mode === "dashboard" || mode === "explore" ? mode : "off";
  sceneMode = valid;
  isActive = valid !== "off";
  if (typeof opts.detailOpen === "boolean") atlasDetailOpen = opts.detailOpen;
  if (valid !== "welcome") {
    if (welcomeTitleEl) welcomeTitleEl.style.transform = "";
    if (welcomeActionEl) welcomeActionEl.style.transform = "";
    if (sunLight) sunLight.position.set(5.8, 3.8, 6.2);
    if (starPoints) starPoints.position.set(0, 0, 0);
    if (distantPlanetsGroup) distantPlanetsGroup.position.set(0, 0, 0);
    if (dustPoints) dustPoints.position.x = 0;
    if (flagOrbitTiltGroup) flagOrbitTiltGroup.rotation.set(0.36, 0.06, -0.2);
    if (craftOrbitTiltGroup) craftOrbitTiltGroup.rotation.set(-0.24, 0.14, 0.26);
  }
  if (valid !== "explore") {
    rotAnim = null;
    isDragging = false;
    velYaw = 0;
    velPitch = 0;
  }

  document.body.classList.toggle("is-welcome-space", valid === "welcome");
  document.body.classList.toggle("is-hub-space", valid === "dashboard");
  document.body.classList.toggle("is-atlas-space", valid === "explore");
  document.body.classList.toggle("is-atlas-detail", valid === "explore" && atlasDetailOpen);

  if (containerEl) containerEl.hidden = !isActive;
  if (canvasEl) canvasEl.style.pointerEvents = valid === "explore" ? "auto" : "none";
  if (valid !== "explore") {
    if (pinTooltipEl) pinTooltipEl.hidden = true;
    if (markerLabelEl) markerLabelEl.hidden = true;
    if (regionBannerEl) regionBannerEl.hidden = true;
  }

  if (isActive) {
    if (!initialized) initScene();
    updateRegionBanner();
    syncMascotDock();
    applyLayoutTargets(valid === "explore" && atlasDetailOpen);
    updateOrbitPositions();
    renderNow();
    if (valid === "explore" && atlasDetailOpen) {
      requestAnimationFrame(() => {
        if (!isActive || sceneMode !== "explore" || !atlasDetailOpen) return;
        syncMascotDock();
        applyLayoutTargets(true);
        renderNow();
      });
    }
    if (!reducedMotion()) startLoop();
    else stopLoop();
  } else {
    syncMascotDock();
    stopLoop();
  }
}

function setWelcomeActive(active) {
  setSceneMode(active ? "welcome" : "off");
}

function dispose() {
  stopLoop();
  if (canvasEl) {
    canvasEl.removeEventListener("webglcontextlost", handleContextLost);
    canvasEl.removeEventListener("webglcontextrestored", handleContextRestored);
  }
  if (burstPoints && burstPoints.material && burstPoints.material.map) {
    burstPoints.material.map.dispose();
  }
  [albedoTexRef, bumpTexRef, roughTexRef, cloudTexRef, dotTexRef, highlightTex].forEach((tex) => {
    if (tex && typeof tex.dispose === "function") tex.dispose();
  });
  albedoTexRef = null;
  bumpTexRef = null;
  roughTexRef = null;
  cloudTexRef = null;
  dotTexRef = null;
  highlightTex = null;
  if (renderer) {
    renderer.dispose();
    renderer = null;
  }
  initialized = false;
  contextLost = false;
  lastCanvasW = 0;
  lastCanvasH = 0;
  lastDpr = 0;
}

/* ===================================================
   INIT
   =================================================== */
function init() {
  const welcomeScreen = document.getElementById("screen-welcome");
  const dashScreen = document.getElementById("screen-dashboard");
  const exploreScreen = document.getElementById("screen-explore");
  if (welcomeScreen && !welcomeScreen.hidden) setSceneMode("welcome");
  else if (dashScreen && !dashScreen.hidden) setSceneMode("dashboard");
  else if (exploreScreen && !exploreScreen.hidden) setSceneMode("explore");
  else setSceneMode("off");

  window.addEventListener("resize", () => {
    if (isActive) {
      syncMascotDock();
      applyLayoutTargets(false);
    }
  });

  window.addEventListener(
    "scroll",
    () => {
      if (isActive && sceneMode === "explore" && atlasDetailOpen) {
        syncMascotDock();
        applyLayoutTargets(false);
      }
    },
    { passive: true }
  );

  window.addEventListener(
    "pointermove",
    (e) => {
      if (!isActive || sceneMode === "explore") return;
      pointerX = THREE.MathUtils.clamp((e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2, -1, 1);
      pointerY = THREE.MathUtils.clamp(-(e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2, -1, 1);
    },
    { passive: true }
  );

  // Smoothly return parallax to center when cursor leaves window
  document.addEventListener("pointerleave", () => {
    pointerX = 0;
    pointerY = 0;
  });
  window.addEventListener("blur", () => {
    pointerX = 0;
    pointerY = 0;
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else if (isActive) startLoop();
  });

  window.addEventListener("beforeunload", dispose);
}

window.welcomeEarth = {
  setActive: setWelcomeActive,
  setMode: setSceneMode,
  focusCountry,
  focusContinent,
  clearSelection,
  zoomBy,
  resetView,
  latLonToVec3,
  getSelectedCountryId: () => selectedCountryId,
  getSelectedContinent: () => selectedContinent,
  CONTINENT_META
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

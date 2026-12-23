/**
 * EXPLORO — Main Interactive 3D Game Companion & Adventure Guide
 *
 * Uses the existing GLB model without modification:
 *   ./assets/models/meshy_intelli-82203fa0.glb
 *
 * Verified GLB structure:
 *   - GLB 2.0, 1 combined mesh (30,170 vertices), 1 PBR material, 3 WebP textures
 *   - No skins, morph targets, or built-in animation clips
 *   - Upright along +Y, front faces +Z, bounding size ≈ (1.46, 1.90, 1.24)
 *
 * All animations are smooth whole-model procedural transforms on a pivot Group.
 * No external AI API required — powered directly by window.COUNTRIES_DATA.
 */

import * as THREE from "../assets/vendor/three/three.module.min.js";
import { GLTFLoader } from "../assets/vendor/three/GLTFLoader.js";
import { RoomEnvironment } from "../assets/vendor/three/RoomEnvironment.js";

const MODEL_PATH = "./assets/models/meshy_intelli-82203fa0.glb";
const THUMB_PATH = "./assets/models/buddy-thumb.png";

/* ===================================================
   CHARACTER STATES & EVENTS
   =================================================== */
export const STATES = Object.freeze({
  IDLE: "IDLE",
  GREETING: "GREETING",
  EXPLAINING: "EXPLAINING",
  THINKING: "THINKING",
  HAPPY: "HAPPY",
  SAD_SUPPORTIVE: "SAD_SUPPORTIVE",
  CELEBRATING: "CELEBRATING"
});

export const EVENTS = Object.freeze({
  APP_WELCOME: "APP_WELCOME",
  GAME_STARTED: "GAME_STARTED",
  SCREEN_CHANGED: "SCREEN_CHANGED",
  COUNTRY_SELECTED: "COUNTRY_SELECTED",
  CONTINENT_SELECTED: "CONTINENT_SELECTED",
  CORRECT_MATCH: "CORRECT_MATCH",
  INCORRECT_MATCH: "INCORRECT_MATCH",
  CORRECT_ANSWER: "CORRECT_ANSWER",
  INCORRECT_ANSWER: "INCORRECT_ANSWER",
  HINT_REQUESTED: "HINT_REQUESTED",
  LEVEL_COMPLETED: "LEVEL_COMPLETED",
  GAME_COMPLETED: "GAME_COMPLETED",
  BADGE_UNLOCKED: "BADGE_UNLOCKED"
});

const SUGGESTED_PROMPTS = [
  "Can you help me?",
  "Tell me a fun fact!",
  "Give me a hint!",
  "What should I do next?"
];

const COUNTRY_ALIASES = {
  india: ["india", "bharat"],
  usa: ["united states", "united states of america", "usa", "u.s.a", "u.s.", "america"],
  canada: ["canada"],
  australia: ["australia", "aussie"],
  japan: ["japan", "nippon"],
  china: ["china"],
  brazil: ["brazil", "brasil"],
  france: ["france"],
  uk: ["united kingdom", "uk", "u.k.", "britain", "great britain", "england"],
  "south-africa": ["south africa"]
};

const CORRECT_MATCH_LINES = [
  "Fantastic! You got it right!",
  "Awesome match! Great eyes!",
  "Super job! You matched it!"
];

const INCORRECT_MATCH_LINES = [
  "Not quite! Don't give up. Try again!",
  "Almost there! Give another pair a try!",
  "Good try! Tap Hint if you want a clue."
];

const CORRECT_ANSWER_LINES = [
  "Fantastic! You got it right!",
  "Yay! You nailed that one!",
  "Super smart exploring!"
];

const INCORRECT_ANSWER_LINES = [
  "Not quite! Don't give up. Try again next time!",
  "Good try! Every mistake helps us learn!"
];

/* ===================================================
   AGENT STATE
   =================================================== */
let currentState = STATES.IDLE;
let stateTimer = null;
let bubbleTimer = null;
let delayedSayTimer = null;
let talkOpen = false;
let lineCursor = 0;
let wrongMatchCursor = 0;
let wrongAnsCursor = 0;
let rightAnsCursor = 0;
let factCursor = 0;

// Three.js scene references
let renderer = null;
let scene = null;
let camera = null;
let pmremGenerator = null;
let pivotGroup = null;
let modelLoaded = false;
let modelFailed = false;
let rafId = null;
let animTime = 0;
let lastFrameTs = 0;
let lastIdleRenderTs = 0;
let hasRenderedOnce = false;

// DOM refs
let rootEl, stageEl, canvasEl, fallbackEl, bubbleEl, bubbleTextEl;
let talkPopoverEl, talkInputEl, talkBtnEl, hintBtnEl;

const getCountries = () => window.COUNTRIES_DATA || [];
const getBadges = () => window.BADGES_DATA || [];
const getStatusMeta = () => window.STATUS_META || {};
const getGameCtx = () =>
  typeof window.getWorldGameContext === "function"
    ? window.getWorldGameContext()
    : { screen: "welcome", exploredCountries: [], completedMatches: [], badges: [], totalScore: 0 };

const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ===================================================
   DOM CREATION (Companion Stage — NOT a chatbot box!)
   =================================================== */
function buildCompanionDOM() {
  rootEl = document.createElement("aside");
  rootEl.id = "world-explorer-companion";
  rootEl.className = "we-companion";
  rootEl.setAttribute("aria-label", "Exploro Companion");

  rootEl.innerHTML = `
    <!-- Lightweight TALK popover (hidden until player taps Talk) -->
    <div id="we-talk-popover" class="we-talk-popover" role="dialog" aria-label="Talk to Exploro" hidden>
      <div class="we-talk-head">
        <strong>Talk to Exploro</strong>
        <button id="we-talk-close" class="we-mini-icon" type="button" aria-label="Close talk panel">✕</button>
      </div>
      <div id="we-talk-chips" class="we-talk-chips"></div>
      <form id="we-talk-form" class="we-talk-form" autocomplete="off">
        <input id="we-talk-input" class="we-talk-input" type="text" placeholder="Ask a question…" aria-label="Ask Exploro" maxlength="140" />
        <button class="we-talk-send" type="submit">Ask</button>
      </form>
    </div>

    <!-- Live Speech Bubble -->
    <div id="we-bubble" class="we-bubble is-visible" role="status" aria-live="polite">
      <p id="we-bubble-text" class="we-bubble-text">Hi! I'm Exploro. Ready for an adventure?</p>
    </div>

    <!-- Character Column (transparent 3D stage + subtle ground glow + compact controls) -->
    <div class="we-figure-wrap">
      <button id="we-stage" class="we-stage" type="button" aria-label="Tap Exploro to say hello">
        <canvas id="we-canvas" class="we-canvas"></canvas>
        <div id="we-fallback" class="we-fallback">
          <img src="${THUMB_PATH}" alt="Exploro 3D robot companion" />
        </div>
        <span class="we-ground-shadow" aria-hidden="true"></span>
      </button>

      <div class="we-controls">
        <span class="we-nameplate">Exploro</span>
        <div class="we-btn-row">
          <button id="we-talk-btn" class="we-pill-btn we-btn-talk" type="button" aria-expanded="false" aria-controls="we-talk-popover">
            💬 Talk
          </button>
          <button id="we-hint-btn" class="we-circle-btn we-btn-hint" type="button" title="Get a clue" aria-label="Get a hint" hidden>
            💡
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(rootEl);

  // Cache refs
  stageEl = rootEl.querySelector("#we-stage");
  canvasEl = rootEl.querySelector("#we-canvas");
  fallbackEl = rootEl.querySelector("#we-fallback");
  bubbleEl = rootEl.querySelector("#we-bubble");
  bubbleTextEl = rootEl.querySelector("#we-bubble-text");
  talkPopoverEl = rootEl.querySelector("#we-talk-popover");
  talkInputEl = rootEl.querySelector("#we-talk-input");
  talkBtnEl = rootEl.querySelector("#we-talk-btn");
  hintBtnEl = rootEl.querySelector("#we-hint-btn");

  // Populate suggested prompt chips
  const chipsWrap = rootEl.querySelector("#we-talk-chips");
  SUGGESTED_PROMPTS.forEach((promptText) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "we-prompt-chip";
    btn.textContent = promptText;
    btn.addEventListener("click", () => handlePlayerMessage(promptText));
    chipsWrap.appendChild(btn);
  });

  // Wire events
  stageEl.addEventListener("click", () => {
    triggerGreetingTap();
  });
  bubbleEl.addEventListener("click", () => {
    // Allow dismissing the bubble cleanly on tap
    hideBubble();
  });
  talkBtnEl.addEventListener("click", () => toggleTalkPanel());
  rootEl.querySelector("#we-talk-close").addEventListener("click", () => closeTalkPanel());
  hintBtnEl.addEventListener("click", () => emit(EVENTS.HINT_REQUESTED));

  rootEl.querySelector("#we-talk-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const msg = talkInputEl.value.trim();
    if (!msg) return;
    talkInputEl.value = "";
    handlePlayerMessage(msg);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && talkOpen) closeTalkPanel();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopRenderLoop();
    } else if (modelLoaded && !modelFailed) {
      startRenderLoop();
    }
  });

  window.addEventListener("resize", () => {
    if (renderer && camera) resizeRenderer();
  });

  window.addEventListener("beforeunload", dispose3D);
}

/* ===================================================
   THREE.JS 3D RENDERER & WHOLE-MODEL ANIMATIONS
   =================================================== */
function init3D() {
  if (renderer || modelFailed) return;

  // Keep instant crisp 2D portrait visible until WebGL GLB finishes decoding
  if (canvasEl) canvasEl.hidden = true;
  if (fallbackEl) fallbackEl.hidden = false;

  try {
    renderer = new THREE.WebGLRenderer({
      canvas: canvasEl,
      antialias: true,
      alpha: true,
      powerPreference: "low-power"
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.07;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    // Verified front faces +Z; comfortable margin keeps ears & shoes framed during hops
    camera.position.set(0, 0.08, 3.88);
    camera.lookAt(0, -0.02, 0);

    pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

    scene.add(new THREE.HemisphereLight(0xffffff, 0xcbe8f8, 0.96));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.38);
    keyLight.position.set(1.8, 2.8, 3.4);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffecc0, 0.55);
    rimLight.position.set(-2.2, 1.5, -2.0);
    scene.add(rimLight);

    pivotGroup = new THREE.Group();
    scene.add(pivotGroup);

    resizeRenderer();

    canvasEl.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      activateFallback("WebGL context lost");
    });

    const loader = new GLTFLoader();
    loader.load(
      MODEL_PATH,
      (gltf) => {
        const root = gltf.scene;
        // Center model without altering geometry, proportions, or embedded WebP PBR textures
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        root.position.sub(center);

        const maxDim = Math.max(size.x, size.y, size.z) || 1;
        root.scale.setScalar(1.94 / maxDim);

        pivotGroup.add(root);
        modelLoaded = true;
        fallbackEl.hidden = true;
        canvasEl.hidden = false;
        resizeRenderer();

        renderer.render(scene, camera);
        hasRenderedOnce = true;
        if (!document.hidden) startRenderLoop();
      },
      undefined,
      (err) => {
        console.warn("[World Explorer] Model failed to load:", err);
        activateFallback("Model load failed");
      }
    );
  } catch (err) {
    console.warn("[World Explorer] WebGL unavailable:", err);
    activateFallback("WebGL unavailable");
  }
}

function activateFallback(reason) {
  console.info("[World Explorer] Using 2D fallback portrait:", reason);
  modelFailed = true;
  stopRenderLoop();
  canvasEl.hidden = true;
  fallbackEl.hidden = false;
}

function resizeRenderer() {
  if (!renderer || !camera || !stageEl) return;
  const w = Math.max(stageEl.clientWidth, 1);
  const h = Math.max(stageEl.clientHeight, 1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (modelLoaded) {
    renderer.render(scene, camera);
  }
}

function startRenderLoop() {
  if (rafId || !renderer || !modelLoaded || document.hidden) return;
  lastFrameTs = performance.now();
  lastIdleRenderTs = 0;

  const tick = (now) => {
    if (document.hidden || modelFailed) {
      rafId = null;
      return;
    }

    // Throttle calm IDLE state to ~30fps to save battery/GPU; run full 60fps for active animations!
    const isCalmIdle = currentState === STATES.IDLE;
    if (prefersReducedMotion() && hasRenderedOnce && isCalmIdle) {
      // Static frame under reduced motion — zero unnecessary redraws
      rafId = null;
      return;
    }
    if (isCalmIdle && now - lastIdleRenderTs < 32) {
      rafId = requestAnimationFrame(tick);
      return;
    }
    lastIdleRenderTs = now;

    const dt = Math.min((now - lastFrameTs) / 1000, 0.05);
    lastFrameTs = now;
    animTime += dt;

    applyProceduralAnimation(dt);
    renderer.render(scene, camera);
    hasRenderedOnce = true;

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
}

function stopRenderLoop() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

function clearDelayedSay() {
  if (delayedSayTimer) {
    clearTimeout(delayedSayTimer);
    delayedSayTimer = null;
  }
}

function dispose3D() {
  stopRenderLoop();
  clearDelayedSay();
  if (stateTimer) clearTimeout(stateTimer);
  if (bubbleTimer) clearTimeout(bubbleTimer);
  if (pmremGenerator) {
    pmremGenerator.dispose();
    pmremGenerator = null;
  }
  if (renderer) {
    renderer.dispose();
    renderer = null;
  }
}

/**
 * Smooth whole-model procedural animations for the 7 required character states.
 * Operates strictly on pivotGroup (no skeletal/bone assumptions).
 */
function applyProceduralAnimation(dt) {
  if (!pivotGroup) return;

  if (prefersReducedMotion()) {
    pivotGroup.position.set(0, 0, 0);
    pivotGroup.rotation.set(0, 0, 0);
    pivotGroup.scale.set(1, 1, 1);
    return;
  }

  let tx = 0, ty = 0;
  let rx = 0, ry = 0, rz = 0;
  let sx = 1, sy = 1, sz = 1;
  const t = animTime;

  switch (currentState) {
    case STATES.GREETING: {
      // Friendly body sway greeting + cheerful mini hop
      ty = Math.abs(Math.sin(t * 4.4)) * 0.14;
      ry = Math.sin(t * 4.2) * 0.30;
      rz = Math.sin(t * 6.0) * 0.10;
      rx = -0.05;
      break;
    }
    case STATES.EXPLAINING: {
      // Subtle expressive lean & rhythmic conversational bob
      ty = Math.sin(t * 5.6) * 0.045 + 0.025;
      rx = 0.05 + Math.sin(t * 4.0) * 0.035;
      ry = Math.sin(t * 2.5) * 0.14;
      rz = Math.sin(t * 3.4) * 0.045;
      break;
    }
    case STATES.THINKING: {
      // Gentle curious side tilt + subtle upward look
      ty = Math.sin(t * 2.0) * 0.03 + 0.02;
      rz = 0.16 + Math.sin(t * 1.9) * 0.035;
      ry = Math.sin(t * 1.4) * 0.15;
      rx = -0.07;
      break;
    }
    case STATES.HAPPY: {
      // Excited bouncing movement
      const bounce = Math.abs(Math.sin(t * 7.2));
      ty = bounce * 0.24;
      ry = Math.sin(t * 4.8) * 0.26;
      rz = Math.sin(t * 7.2) * 0.08;
      sy = 1 + (bounce - 0.5) * 0.08;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
    case STATES.SAD_SUPPORTIVE: {
      // Small, gentle comforting nod/sway (warm and encouraging, never harsh)
      ty = -0.04 + Math.sin(t * 2.4) * 0.02;
      rx = 0.08;
      rz = Math.sin(t * 2.6) * 0.09;
      ry = Math.sin(t * 1.8) * 0.08;
      break;
    }
    case STATES.CELEBRATING: {
      // Repeated happy bouncing with joyful twist wiggle
      const hop = Math.abs(Math.sin(t * 7.8));
      ty = hop * 0.30;
      ry = Math.sin(t * 5.6) * 0.44;
      rz = Math.sin(t * 7.8) * 0.12;
      sy = 1 + (hop - 0.5) * 0.11;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
    case STATES.IDLE:
    default: {
      // Gentle floating movement + soft breathing sway
      ty = Math.sin(t * 2.1) * 0.06;
      ry = Math.sin(t * 0.8) * 0.14;
      rz = Math.sin(t * 1.1) * 0.025;
      rx = Math.sin(t * 1.4) * 0.015;
      break;
    }
  }

  const k = 1 - Math.exp(-dt * 9.5);
  pivotGroup.position.x += (tx - pivotGroup.position.x) * k;
  pivotGroup.position.y += (ty - pivotGroup.position.y) * k;
  pivotGroup.rotation.x += (rx - pivotGroup.rotation.x) * k;
  pivotGroup.rotation.y += (ry - pivotGroup.rotation.y) * k;
  pivotGroup.rotation.z += (rz - pivotGroup.rotation.z) * k;
  pivotGroup.scale.x += (sx - pivotGroup.scale.x) * k;
  pivotGroup.scale.y += (sy - pivotGroup.scale.y) * k;
  pivotGroup.scale.z += (sz - pivotGroup.scale.z) * k;
}

export function setState(newState, durationMs = 0) {
  if (!STATES[newState]) return;
  currentState = newState;

  if (rootEl) {
    rootEl.dataset.state = newState;
  }
  if (fallbackEl) {
    fallbackEl.dataset.state = newState;
  }
  if (stateTimer) {
    clearTimeout(stateTimer);
    stateTimer = null;
  }
  if (modelLoaded && !modelFailed && !document.hidden && !rafId) {
    startRenderLoop();
  }
  if (durationMs > 0) {
    stateTimer = setTimeout(() => {
      currentState = STATES.IDLE;
      if (rootEl) rootEl.dataset.state = STATES.IDLE;
      if (fallbackEl) fallbackEl.dataset.state = STATES.IDLE;
    }, durationMs);
  }
}

/* ===================================================
   SPEECH BUBBLE SYSTEM
   =================================================== */
export function say(message, { state = STATES.EXPLAINING, stateMs = 2400, bubbleMs = 6800 } = {}) {
  if (!bubbleEl || !bubbleTextEl || !message) return;

  bubbleTextEl.textContent = message;
  bubbleEl.classList.remove("is-pop");
  void bubbleEl.offsetWidth;
  bubbleEl.classList.add("is-visible", "is-pop");
  bubbleEl.hidden = false;

  setState(state, stateMs);

  if (bubbleTimer) {
    clearTimeout(bubbleTimer);
    bubbleTimer = null;
  }
  if (bubbleMs > 0) {
    bubbleTimer = setTimeout(() => {
      if (!talkOpen) {
        hideBubble();
      }
    }, bubbleMs);
  }
}

function hideBubble() {
  if (!bubbleEl) return;
  bubbleEl.classList.remove("is-visible");
  bubbleEl.hidden = true;
}

/* ===================================================
   LIGHTWEIGHT TALK POPOVER
   =================================================== */
function toggleTalkPanel() {
  if (talkOpen) closeTalkPanel();
  else openTalkPanel();
}

function openTalkPanel() {
  talkOpen = true;
  talkPopoverEl.hidden = false;
  talkBtnEl.setAttribute("aria-expanded", "true");
  setState(STATES.GREETING, 1400);
  if (bubbleTimer) {
    clearTimeout(bubbleTimer);
    bubbleTimer = null;
  }
  bubbleEl.hidden = false;
  bubbleEl.classList.add("is-visible");
  setTimeout(() => talkInputEl.focus(), 60);
}

function closeTalkPanel() {
  talkOpen = false;
  talkPopoverEl.hidden = true;
  talkBtnEl.setAttribute("aria-expanded", "false");
}

function handlePlayerMessage(text) {
  clearDelayedSay();
  setState(STATES.THINKING, 0);
  delayedSayTimer = setTimeout(() => {
    delayedSayTimer = null;
    const reply = answerQuestion(text);
    say(reply, { state: STATES.EXPLAINING, stateMs: 2600, bubbleMs: 8500 });
  }, 320);
}

function triggerGreetingTap() {
  const ctx = getGameCtx();
  const lines = [
    "Hi explorer! Ready for another discovery?",
    "Let's learn something cool about our planet!",
    "Tap Talk if you want to ask me anything!"
  ];
  if (ctx.screen === "country-detail" && ctx.countryName) {
    const c = getCountries().find((x) => x.id === ctx.countryId);
    if (c) {
      const f = c.facts[factCursor++ % c.facts.length];
      say(`Fun fact: ${f}`, { state: STATES.GREETING, stateMs: 2200, bubbleMs: 7200 });
      return;
    }
  }
  say(lines[lineCursor++ % lines.length], { state: STATES.GREETING, stateMs: 2000, bubbleMs: 5200 });
}

/* ===================================================
   GAME EVENT BUS (Reacts to real game events!)
   =================================================== */
function syncHintButton(screen) {
  if (!hintBtnEl) return;
  const showHint = screen === "match-game" || screen === "guess" || screen === "challenge";
  hintBtnEl.hidden = !showHint;
}

export function emit(eventName, detail = {}) {
  if (!rootEl) return;
  clearDelayedSay();
  const ctx = getGameCtx();
  syncHintButton(ctx.screen);

  switch (eventName) {
    case EVENTS.APP_WELCOME:
      say("Hi! I'm Exploro! Ready to explore our amazing world?", {
        state: STATES.GREETING,
        stateMs: 2800,
        bubbleMs: 0
      });
      break;

    case EVENTS.GAME_STARTED:
      say("Ready for an adventure? Let's explore!", {
        state: STATES.HAPPY,
        stateMs: 2400,
        bubbleMs: 0
      });
      break;

    case EVENTS.SCREEN_CHANGED: {
      const scr = detail.screen || ctx.screen;
      syncHintButton(scr);
      if (scr === "welcome") {
        say("Welcome back! Tap Let's Explore whenever you're ready!", {
          state: STATES.GREETING,
          stateMs: 2000,
          bubbleMs: 5500
        });
      } else if (scr === "dashboard") {
        say("Ready for an adventure? Let's explore!", {
          state: STATES.IDLE,
          stateMs: 0,
          bubbleMs: 0
        });
      } else if (scr === "explore") {
        say("Spin the globe and tap any glowing pin or country card!", {
          state: STATES.EXPLAINING,
          stateMs: 2200,
          bubbleMs: 0
        });
      } else if (scr === "match-menu") {
        say("Pick Flags, Animals, Birds, or Flowers to match!", {
          state: STATES.EXPLAINING,
          stateMs: 2200,
          bubbleMs: 6000
        });
      } else if (scr === "match-game") {
        say("Tap a picture, then tap its matching country! Need a clue? Tap 💡!", {
          state: STATES.EXPLAINING,
          stateMs: 2600,
          bubbleMs: 6800
        });
      } else if (scr === "guess") {
        say("Which country owns this symbol? Tap 💡 for a clue!", {
          state: STATES.THINKING,
          stateMs: 2200,
          bubbleMs: 6400
        });
      } else if (scr === "challenge") {
        say("World Challenge time! 10 fun questions—you've got this!", {
          state: STATES.HAPPY,
          stateMs: 2400,
          bubbleMs: 6400
        });
      }
      break;
    }

    case EVENTS.COUNTRY_SELECTED: {
      const c = getCountries().find((x) => x.id === detail.countryId);
      if (c && c.exploroMessage) {
        say(c.exploroMessage, {
          state: STATES.HAPPY,
          stateMs: 2400,
          bubbleMs: 0
        });
      } else if (c) {
        const fact = c.facts[factCursor++ % c.facts.length];
        say(`Let's discover ${c.name}! ${fact}`, {
          state: STATES.EXPLAINING,
          stateMs: 2800,
          bubbleMs: 0
        });
      } else {
        say("Let's discover something amazing about this country!", {
          state: STATES.EXPLAINING,
          stateMs: 2400,
          bubbleMs: 6000
        });
      }
      break;
    }

    case EVENTS.CONTINENT_SELECTED: {
      const cont = detail.continent || "All";
      const CONT_LINES = {
        All: "Back to the whole planet! Spin around or pick any country!",
        Asia: "Wow! We're exploring Asia—the biggest continent on Earth!",
        "North America": "Off to North America! Can you spot Canada and the United States?",
        "South America": "Let's travel to South America! Rainforest adventures await!",
        Europe: "Hello, Europe! Let's find France and the United Kingdom!",
        Africa: "Wow! We're exploring Africa! Look how brightly it glows!",
        Oceania: "G'day, Oceania! Let's check out Australia and its sunny islands!"
      };
      say(CONT_LINES[cont] || `Let's explore ${cont}!`, {
        state: cont === "All" ? STATES.EXPLAINING : STATES.HAPPY,
        stateMs: 2200,
        bubbleMs: 0
      });
      break;
    }

    case EVENTS.CORRECT_MATCH:
      say(CORRECT_MATCH_LINES[lineCursor++ % CORRECT_MATCH_LINES.length], {
        state: STATES.HAPPY,
        stateMs: 2200,
        bubbleMs: 4200
      });
      break;

    case EVENTS.INCORRECT_MATCH:
      say(INCORRECT_MATCH_LINES[wrongMatchCursor++ % INCORRECT_MATCH_LINES.length], {
        state: STATES.SAD_SUPPORTIVE,
        stateMs: 2000,
        bubbleMs: 4500
      });
      break;

    case EVENTS.CORRECT_ANSWER:
      say(CORRECT_ANSWER_LINES[rightAnsCursor++ % CORRECT_ANSWER_LINES.length], {
        state: STATES.HAPPY,
        stateMs: 2200,
        bubbleMs: 4200
      });
      break;

    case EVENTS.INCORRECT_ANSWER:
      say(INCORRECT_ANSWER_LINES[wrongAnsCursor++ % INCORRECT_ANSWER_LINES.length], {
        state: STATES.SAD_SUPPORTIVE,
        stateMs: 2000,
        bubbleMs: 4800
      });
      break;

    case EVENTS.HINT_REQUESTED: {
      say("Let me give you a little clue!", {
        state: STATES.THINKING,
        stateMs: 1200,
        bubbleMs: 0
      });
      delayedSayTimer = setTimeout(() => {
        delayedSayTimer = null;
        const clue = buildContextualHint(getGameCtx());
        say(clue, { state: STATES.EXPLAINING, stateMs: 2600, bubbleMs: 8500 });
      }, 450);
      break;
    }

    case EVENTS.LEVEL_COMPLETED:
      say("Wonderful! Another challenge completed!", {
        state: STATES.CELEBRATING,
        stateMs: 3200,
        bubbleMs: 6500
      });
      break;

    case EVENTS.GAME_COMPLETED:
      say("You did it! You're a true World Explorer!", {
        state: STATES.CELEBRATING,
        stateMs: 3800,
        bubbleMs: 7500
      });
      break;

    case EVENTS.BADGE_UNLOCKED:
      say(`Woohoo! You earned the ${detail.name || "new"} badge!`, {
        state: STATES.CELEBRATING,
        stateMs: 3400,
        bubbleMs: 6800
      });
      break;

    default:
      break;
  }
}

/* ===================================================
   KNOWLEDGE BRAIN & ANTI-SPOILER HINTS
   =================================================== */
function maskCountryName(text, countryName) {
  if (!text || !countryName) return text;
  const escaped = countryName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let out = text.replace(new RegExp(escaped, "gi"), "this country");
  const demonyms = {
    India: /indian/gi,
    "United States": /american|u\.s\./gi,
    Canada: /canadian/gi,
    Australia: /australian/gi,
    Japan: /japanese/gi,
    China: /chinese/gi,
    Brazil: /brazilian/gi,
    France: /french/gi,
    "United Kingdom": /british/gi,
    "South Africa": /south african/gi
  };
  if (demonyms[countryName]) {
    out = out.replace(demonyms[countryName], "its");
  }
  if (countryName === "United Kingdom") {
    out = out.replace(/union jack/gi, "three-cross flag");
  }
  return out;
}

function buildContextualHint(ctx) {
  const countries = getCountries();

  if (ctx.screen === "guess" || ctx.screen === "challenge") {
    if (ctx.quizAnswered) {
      return "You already answered! Tap Next Question to keep going!";
    }
    const q = ctx.quizQuestion;
    if (!q) return "Look closely at the colours and shapes. You can do it!";

    let target = countries.find((c) => c.name === q.answer);
    if (!target && q.categoryLabel === "Capital") {
      target = countries.find((c) => c.capital === q.answer);
    }
    if (!target && q.categoryLabel === "Continent") {
      target = countries.find((c) => q.question && q.question.includes(c.name));
    }
    if (!target) return "Try ruling out the options you know don't match!";

    if (q.categoryLabel === "Capital") {
      return `Clue: Starts with "${target.capital[0]}" and has ${target.capital.length} letters!`;
    }
    if (q.categoryLabel === "Continent") {
      return `Clue: ${maskCountryName(target.facts[0], target.name)}`;
    }
    const clues = [
      `Clue: This country is in ${target.continent}, capital starts with "${target.capital[0]}"!`,
      `Clue: It's in ${target.continent}. You've got this!`,
      `Clue: ${maskCountryName(target.tagline, target.name)}`
    ];
    return clues[factCursor++ % clues.length];
  }

  if (ctx.screen === "match-game") {
    if (ctx.matchCompleted) {
      return "All matched! Tap Play Another Set or pick a new category!";
    }
    const targetId = ctx.matchSelectedPicId || (ctx.matchUnmatchedIds && ctx.matchUnmatchedIds[0]);
    const target = countries.find((c) => c.id === targetId);
    if (!target) return "Tap a picture first, then tap its matching country!";
    const propMap = { flags: "flag", animals: "animal", birds: "bird", flowers: "flower" };
    const prop = propMap[ctx.matchCategory] || "flag";
    const label = prop === "flag" ? "this mystery flag" : `the ${target[prop].name}`;
    return `Clue for ${label}: Its country is in ${target.continent}!`;
  }

  if (ctx.screen === "country-detail" && ctx.countryId) {
    const c = countries.find((x) => x.id === ctx.countryId);
    if (c) return `Fun fact: ${c.facts[factCursor++ % c.facts.length]}`;
  }

  return "Start a Match or Quiz game and tap 💡 whenever you want a clue!";
}

function getNextStepAdvice(ctx) {
  const countries = getCountries();
  if (ctx.screen === "welcome") return "Tap Let's Explore to open our 4 fun games!";
  if (ctx.screen === "match-game") return "Pick a picture card, then tap its country name!";
  if (ctx.screen === "guess" || ctx.screen === "challenge") {
    return ctx.quizAnswered ? "Tap Next Question to keep going!" : "Choose one of the 4 options!";
  }
  const unvisited = countries.find((c) => !(ctx.exploredCountries || []).includes(c.id));
  if (unvisited) return `Next idea: Visit ${unvisited.name} in Explore Countries!`;
  if ((ctx.completedMatches || []).length < 4) return "Next idea: Finish all 4 Match the Symbols games!";
  return "Next idea: Beat your best score in World Challenge!";
}

function findCountryInText(lowText) {
  for (const c of getCountries()) {
    const aliases = COUNTRY_ALIASES[c.id] || [c.name.toLowerCase()];
    for (const alias of aliases) {
      const re = new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
      if (re.test(lowText)) return c;
    }
  }
  return null;
}

function shortSymbolReply(country, prop) {
  const sym = country[prop];
  if (!sym) return `No ${prop} info yet for ${country.name}.`;
  if (sym.status === "none") {
    return `${country.name} has no officially designated national ${prop}!`;
  }
  const label = sym.statusLabel || (getStatusMeta()[sym.status]?.label ?? "");
  return `${country.name}'s ${prop} is the ${sym.name} (${label})!`;
}

function isQuizTargetCountry(ctx, country) {
  if (!ctx || !country || !ctx.quizQuestion) return false;
  const q = ctx.quizQuestion;
  if (q.answer === country.name) return true;
  if (q.categoryLabel === "Capital" && q.answer === country.capital) return true;
  if (q.categoryLabel === "Continent" && q.question && q.question.toLowerCase().includes(country.name.toLowerCase())) {
    return true;
  }
  return false;
}

function answerQuestion(raw) {
  const low = raw.trim().toLowerCase();
  const ctx = getGameCtx();
  const countries = getCountries();
  const badges = getBadges();
  const quizActive = (ctx.screen === "guess" || ctx.screen === "challenge") && !ctx.quizAnswered;

  if (/\b(hint|clue|stuck|don'?t know|dont know|answer|reveal)\b/.test(low)) {
    return buildContextualHint(ctx);
  }
  if (/\b(next|what should i do|where next)\b/.test(low)) {
    return getNextStepAdvice(ctx);
  }
  if (/\b(can you help|help me|how to play|how do i play|rules)\b/.test(low)) {
    if (ctx.screen === "match-game") return "Tap a picture, then tap its matching country! Wrong tries lose 0 points.";
    if (ctx.screen === "guess" || ctx.screen === "challenge") return "Pick 1 of 4 answers! Right answers earn +10 points.";
    return "Explore 10 countries, match symbols, or take a quiz! Ask me for a clue anytime.";
  }
  if (/^(hi|hello|hey|namaste)\b/.test(low)) {
    return "Hello, explorer! Let's discover something amazing together!";
  }
  if (/\b(who are you|your name)\b/.test(low)) {
    return "I'm Exploro, your space-explorer adventure buddy and geography guide!";
  }
  if (/\b(thank|thanks)\b/.test(low)) {
    return "You're welcome! Keep up the awesome exploring!";
  }
  if (/\b(badge|badges|score|points|progress)\b/.test(low)) {
    return `You have ${ctx.totalScore || 0} points, ${(ctx.exploredCountries || []).length}/${countries.length} countries visited, and ${(ctx.badges || []).length}/${badges.length} badges!`;
  }
  if (/\b(fun fact|fact|surprise)\b/.test(low)) {
    if (ctx.screen === "country-detail" && ctx.countryId) {
      const curr = countries.find((x) => x.id === ctx.countryId);
      if (curr) return `${curr.facts[factCursor++ % curr.facts.length]}`;
    }
    const safe = quizActive && ctx.quizQuestion
      ? countries.filter((c) => c.name !== ctx.quizQuestion.answer)
      : countries;
    const pick = safe[factCursor % safe.length] || countries[0];
    const fact = pick.facts[factCursor++ % pick.facts.length];
    return `${pick.name}: ${fact}`;
  }

  // Country lookup
  const country = findCountryInText(low);
  if (country) {
    if (quizActive && isQuizTargetCountry(ctx, country)) {
      return buildContextualHint(ctx);
    }
    if (/\bflag\b/.test(low)) return shortSymbolReply(country, "flag");
    if (/\b(animal|mammal)\b/.test(low)) return shortSymbolReply(country, "animal");
    if (/\bbird\b/.test(low)) return shortSymbolReply(country, "bird");
    if (/\b(flower|blossom|orchid)\b/.test(low)) return shortSymbolReply(country, "flower");
    if (/\bcapital\b/.test(low)) return `${country.name}'s capital is ${country.capital}!`;
    if (/\bcontinent\b/.test(low)) return `${country.name} is in ${country.continent}!`;
    return `${country.name} is in ${country.continent}. Capital: ${country.capital}!`;
  }

  // Reverse symbol lookup (respect user's explicit category word like "bird" first)
  const propOrder = /\bbird\b/.test(low)
    ? ["bird", "animal", "flag", "flower"]
    : ["flag", "animal", "bird", "flower"];
  for (const c of countries) {
    for (const prop of propOrder) {
      const sym = c[prop];
      if (!sym || sym.status === "none") continue;
      const parts = sym.name.toLowerCase().split(/\s+/);
      const terms = [sym.name.toLowerCase()];
      if (parts.length > 1 && parts[parts.length - 1].length >= 4 && !["flag", "rose", "crane"].includes(parts[parts.length - 1])) {
        terms.push(parts[parts.length - 1]);
      }
      if (terms.some((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(low))) {
        if (quizActive && isQuizTargetCountry(ctx, c)) {
          return buildContextualHint(ctx);
        }
        return shortSymbolReply(c, prop);
      }
    }
  }

  return "Great question! Try asking about a country, a capital, a fun fact, or say 'Give me a hint!'";
}

/* ===================================================
   PUBLIC API & INITIALIZATION
   =================================================== */
function bindHubCardPreviews() {
  const CARD_PREVIEWS = {
    explore: { msg: "Let's discover amazing countries!", state: STATES.EXPLAINING },
    "match-menu": { msg: "Can you match all the symbols?", state: STATES.EXPLAINING },
    guess: { msg: "Let's see if you can guess the country!", state: STATES.THINKING },
    challenge: { msg: "Ready for the ultimate challenge?", state: STATES.HAPPY }
  };

  let hoverTimer = null;
  document.querySelectorAll(".mode-card[data-nav]").forEach((card) => {
    const preview = CARD_PREVIEWS[card.dataset.nav];
    if (!preview) return;
    const show = () => {
      if (getGameCtx().screen !== "dashboard") return;
      if (hoverTimer) clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (getGameCtx().screen === "dashboard") {
          say(preview.msg, { state: preview.state, stateMs: 2200, bubbleMs: 0 });
        }
      }, 110);
    };
    const clear = () => {
      if (hoverTimer) {
        clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    };
    card.addEventListener("mouseenter", show);
    card.addEventListener("focus", show);
    card.addEventListener("mouseleave", clear);
    card.addEventListener("blur", clear);
  });
}

function init() {
  buildCompanionDOM();
  init3D();
  bindHubCardPreviews();
  syncHintButton(getGameCtx().screen);
  emit(EVENTS.APP_WELCOME);
}

// Expose global singleton so classic scripts (script.js) can emit events cleanly
window.worldExplorerAgent = {
  name: "Exploro",
  STATES,
  EVENTS,
  emit,
  say,
  setState,
  getState: () => currentState,
  __debug: { answerQuestion, buildContextualHint, getNextStepAdvice }
};
window.exploroAgent = window.worldExplorerAgent;

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

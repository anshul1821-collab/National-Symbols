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
import {
  createExploroVoice,
  buildCountryPreviewMessage,
  VOICE_STATES
} from "./exploro-voice.js";

const MODEL_PATH = "./assets/models/meshy_intelli-82203fa0.glb";
const THUMB_PATH = "./assets/models/buddy-thumb.png";

/* ===================================================
   CHARACTER STATES & EVENTS
   =================================================== */
export const STATES = Object.freeze({
  IDLE: "IDLE",
  GREETING: "GREETING",
  CONNECTING: "CONNECTING",
  LISTENING: "LISTENING",
  EXPLAINING: "EXPLAINING",
  THINKING: "THINKING",
  SPEAKING: "SPEAKING",
  HAPPY: "HAPPY",
  SAD_SUPPORTIVE: "SAD_SUPPORTIVE",
  CELEBRATING: "CELEBRATING",
  ERROR: "ERROR"
});

export const EVENTS = Object.freeze({
  APP_WELCOME: "APP_WELCOME",
  GAME_STARTED: "GAME_STARTED",
  SCREEN_CHANGED: "SCREEN_CHANGED",
  COUNTRY_SELECTED: "COUNTRY_SELECTED",
  CONTINENT_SELECTED: "CONTINENT_SELECTED",
  QUESTION_CHANGED: "QUESTION_CHANGED",
  CORRECT_MATCH: "CORRECT_MATCH",
  INCORRECT_MATCH: "INCORRECT_MATCH",
  CORRECT_ANSWER: "CORRECT_ANSWER",
  INCORRECT_ANSWER: "INCORRECT_ANSWER",
  HINT_REQUESTED: "HINT_REQUESTED",
  LEVEL_COMPLETED: "LEVEL_COMPLETED",
  GAME_COMPLETED: "GAME_COMPLETED",
  BADGE_UNLOCKED: "BADGE_UNLOCKED",
  MODAL_OPENED: "MODAL_OPENED",
  MODAL_CLOSED: "MODAL_CLOSED"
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

// Voice controller ref
let voiceController = null;
let currentVoiceState = VOICE_STATES.IDLE;
let lastVadUiUpdate = 0;
let liveVadLevel = 0;
let smoothedVad = 0;
let tapImpulse = 0;
let baseRy = 0;
let isStageHovered = false;
let shouldFocusChatOnConnect = false;
let pendingIntroCountryId = null;
let pendingHintText = null;
let autoInitDone = false;
let permissionPromptNeeded = false;
let justConnectedReady = false;
let agentGreetedThisSession = false;
let welcomedOnce = false;
let exploreVisitedOnce = false;
let chatMessages = [];
let chatMsgSeq = 0;
let chatSending = false;
const MAX_CHAT_MESSAGES = 80;

// DOM refs
let rootEl, stageEl, canvasEl, fallbackEl, bubbleEl, bubbleTextEl, bubbleHearBtnEl, bubbleTypeBtnEl;
let talkPopoverEl, talkInputEl, talkClearBtnEl, chatSendBtnEl, chatMessagesEl, chatEmptyEl;
let chatNoticeEl, chatStatusChipEl, chatStartBtnEl, chatHintEl, chatToggleBtnEl;
let talkBtnEl, endVoiceBtnEl, hintBtnEl;
let voiceStatusEl, voiceStatusTextEl;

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
    <!-- Compact Unified Voice + Text Chat Panel (uses the SAME ElevenLabs session) -->
    <div id="we-talk-popover" class="we-talk-popover" role="dialog" aria-label="Chat with Exploro" hidden>
      <div class="we-talk-head">
        <div class="we-talk-head-title">
          <strong>Chat with Exploro</strong>
          <span id="we-chat-status-chip" class="we-chat-status-chip" data-voice="idle">Ready</span>
        </div>
        <button id="we-talk-close" class="we-mini-icon" type="button" aria-label="Minimize chat panel">✕</button>
      </div>

      <div id="we-chat-messages" class="we-chat-messages" role="log" aria-live="polite" aria-label="Conversation messages">
        <div id="we-chat-empty" class="we-chat-empty">
          <p>Speak or type to chat with Exploro about countries and symbols! 🌍</p>
          <button id="we-chat-start-btn" class="we-pill-btn we-btn-talk we-chat-start-btn" type="button">
            🎤 Start Conversation
          </button>
        </div>
      </div>

      <div id="we-chat-notice" class="we-chat-notice" role="alert" aria-live="assertive" hidden></div>

      <form id="we-talk-form" class="we-talk-form" autocomplete="off">
        <div class="we-chat-input-wrap">
          <textarea
            id="we-talk-input"
            class="we-talk-input"
            rows="1"
            placeholder="Type something to Exploro..."
            aria-label="Type something to Exploro"
            maxlength="400"
          ></textarea>
          <button id="we-talk-clear" class="we-talk-clear" type="button" aria-label="Clear message" hidden>✕</button>
        </div>
        <button id="we-chat-send-btn" class="we-talk-send" type="submit" disabled>Send</button>
      </form>
      <div id="we-chat-hint" class="we-chat-hint">Tap Talk first to chat · Enter to send · Shift+Enter new line</div>
    </div>

    <!-- Live Speech Bubble (shown when chat panel is minimized) -->
    <div id="we-bubble" class="we-bubble is-visible" role="status" aria-live="polite">
      <p id="we-bubble-text" class="we-bubble-text">Hi! I'm Exploro. Ready for an adventure?</p>
      <div class="we-bubble-actions">
        <button id="we-bubble-hear-btn" class="we-bubble-hear-btn" type="button" hidden>🔊 Hear Exploro</button>
        <button id="we-bubble-type-btn" class="we-bubble-type-btn" type="button" hidden>⌨️ Open Chat</button>
      </div>
    </div>

    <!-- Character Column (transparent 3D stage + subtle ground glow + compact controls) -->
    <div class="we-figure-wrap">
      <button id="we-stage" class="we-stage" type="button" aria-label="Tap Exploro to say hello">
        <span class="we-sparkle we-sparkle-1" aria-hidden="true">✦</span>
        <span class="we-sparkle we-sparkle-2" aria-hidden="true">✧</span>
        <span class="we-sparkle we-sparkle-3" aria-hidden="true">✦</span>
        <span class="we-halo-ring" aria-hidden="true"></span>
        <canvas id="we-canvas" class="we-canvas"></canvas>
        <div id="we-fallback" class="we-fallback">
          <img src="${THUMB_PATH}" alt="Exploro 3D robot companion" />
        </div>
        <span class="we-ground-shadow" aria-hidden="true"></span>
      </button>

      <div class="we-controls">
        <div id="we-voice-status" class="we-voice-status" role="status" aria-live="polite" hidden>
          <span class="we-voice-dot" aria-hidden="true"></span>
          <span id="we-voice-status-text" class="we-voice-status-text">Listening...</span>
        </div>
        <span class="we-nameplate">Exploro</span>
        <div class="we-btn-row">
          <button id="we-talk-btn" class="we-pill-btn we-btn-talk" type="button" aria-label="Start talking to Exploro using your microphone">
            🎤 Start Talking
          </button>
          <button id="we-end-voice-btn" class="we-pill-btn we-btn-end" type="button" aria-label="End voice conversation" hidden>
            ⏹ End Conversation
          </button>
          <button id="we-chat-toggle-btn" class="we-pill-btn we-btn-chat" type="button" title="Open text & voice chat" aria-label="Open chat messages" aria-expanded="false" aria-controls="we-talk-popover">
            <svg class="we-chat-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2" y="5" width="20" height="14" rx="3" />
              <line x1="6" y1="9" x2="6.01" y2="9" />
              <line x1="10" y1="9" x2="10.01" y2="9" />
              <line x1="14" y1="9" x2="14.01" y2="9" />
              <line x1="18" y1="9" x2="18.01" y2="9" />
              <line x1="6" y1="13" x2="6.01" y2="13" />
              <line x1="18" y1="13" x2="18.01" y2="13" />
              <line x1="9" y1="13" x2="15" y2="13" />
            </svg>
            <span>Chat</span>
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
  bubbleHearBtnEl = rootEl.querySelector("#we-bubble-hear-btn");
  bubbleTypeBtnEl = rootEl.querySelector("#we-bubble-type-btn");
  talkPopoverEl = rootEl.querySelector("#we-talk-popover");
  talkInputEl = rootEl.querySelector("#we-talk-input");
  talkClearBtnEl = rootEl.querySelector("#we-talk-clear");
  chatSendBtnEl = rootEl.querySelector("#we-chat-send-btn");
  chatMessagesEl = rootEl.querySelector("#we-chat-messages");
  chatEmptyEl = rootEl.querySelector("#we-chat-empty");
  chatNoticeEl = rootEl.querySelector("#we-chat-notice");
  chatStatusChipEl = rootEl.querySelector("#we-chat-status-chip");
  chatStartBtnEl = rootEl.querySelector("#we-chat-start-btn");
  chatHintEl = rootEl.querySelector("#we-chat-hint");
  chatToggleBtnEl = rootEl.querySelector("#we-chat-toggle-btn");
  talkBtnEl = rootEl.querySelector("#we-talk-btn");
  endVoiceBtnEl = rootEl.querySelector("#we-end-voice-btn");
  hintBtnEl = rootEl.querySelector("#we-hint-btn");
  voiceStatusEl = rootEl.querySelector("#we-voice-status");
  voiceStatusTextEl = rootEl.querySelector("#we-voice-status-text");

  // Wire events
  stageEl.addEventListener("click", () => {
    tapImpulse = 1.0;
    if (modelLoaded && !modelFailed && !document.hidden && !rafId) {
      startRenderLoop();
    }
    triggerGreetingTap();
  });
  stageEl.addEventListener("pointerenter", () => {
    isStageHovered = true;
    if (modelLoaded && !modelFailed && !document.hidden && !rafId) {
      startRenderLoop();
    }
  });
  stageEl.addEventListener("pointerleave", () => {
    isStageHovered = false;
  });
  bubbleEl.addEventListener("click", (e) => {
    if (e.target.closest("#we-bubble-type-btn") || e.target.closest("#we-bubble-hear-btn")) return;
    if (!isVoiceActive()) hideBubble();
  });
  bubbleHearBtnEl.addEventListener("click", () => {
    bubbleHearBtnEl.hidden = true;
    if (pendingHintText) {
      startVoiceSession();
      return;
    }
    const ctx = getGameCtx();
    const targetId = pendingIntroCountryId || ctx.countryId;
    if (targetId) {
      pendingIntroCountryId = targetId;
    }
    startVoiceSession();
  });
  bubbleTypeBtnEl.addEventListener("click", () => {
    bubbleTypeBtnEl.hidden = true;
    openTalkPanel();
  });
  talkBtnEl.addEventListener("click", () => {
    if (isVoiceActive()) {
      stopVoiceSession();
    } else {
      startVoiceSession();
    }
  });
  chatStartBtnEl.addEventListener("click", () => {
    startVoiceSession();
  });
  endVoiceBtnEl.addEventListener("click", () => {
    stopVoiceSession();
  });
  chatToggleBtnEl.addEventListener("click", () => {
    if (currentVoiceState === VOICE_STATES.CONNECTING) {
      return;
    }
    if (!isVoiceActive()) {
      shouldFocusChatOnConnect = true;
      startVoiceSession();
      return;
    }
    if (talkOpen) closeTalkPanel();
    else openTalkPanel();
  });
  rootEl.querySelector("#we-talk-close").addEventListener("click", () => closeTalkPanel());
  hintBtnEl.addEventListener("click", () => emit(EVENTS.HINT_REQUESTED));

  // Composer: auto-grow, clear button, Enter to send, Shift+Enter for newline
  talkInputEl.addEventListener("input", () => {
    syncChatInputControls();
    autoResizeChatInput();
    if (isVoiceConnected()) {
      voiceController.notifyUserActivity();
    }
    if (chatNoticeEl && !chatNoticeEl.hidden) {
      hideChatNotice();
    }
  });

  talkInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submitTypedChatMessage();
    }
  });

  talkClearBtnEl.addEventListener("click", () => {
    talkInputEl.value = "";
    autoResizeChatInput();
    syncChatInputControls();
    hideChatNotice();
    talkInputEl.focus();
  });

  rootEl.querySelector("#we-talk-form").addEventListener("submit", (e) => {
    e.preventDefault();
    submitTypedChatMessage();
  });

  syncChatInputControls();
  syncChatConnectionMeta();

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

  window.addEventListener("pagehide", () => {
    if (voiceController) voiceController.destroy();
  });
  window.addEventListener("beforeunload", () => {
    if (voiceController) voiceController.destroy();
    dispose3D();
  });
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
    // Verified front faces +Z; snugger framing makes Exploro look larger while keeping hops & ears inside view
    camera.position.set(0, 0.04, 3.56);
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

    // Run smooth 60fps for active animations, hover, tap bounce, or calm idle sparkles
    const isCalmIdle = currentState === STATES.IDLE && tapImpulse < 0.02 && !isStageHovered;
    if (prefersReducedMotion() && hasRenderedOnce && isCalmIdle) {
      // Static frame under reduced motion — zero unnecessary redraws
      rafId = null;
      return;
    }
    if (isCalmIdle && now - lastIdleRenderTs < 24) {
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

  // Smoothly decay tap bounce impulse and track live microphone volume
  if (tapImpulse > 0.001) {
    tapImpulse = Math.max(0, tapImpulse - dt * 1.45);
  } else {
    tapImpulse = 0;
  }
  smoothedVad += (liveVadLevel - smoothedVad) * (1 - Math.exp(-dt * 12));

  switch (currentState) {
    case STATES.GREETING: {
      // Joyful double-hop wave with brisk friendly twist & squash-stretch
      const hop = Math.abs(Math.sin(t * 5.4));
      ty = hop * 0.19;
      tx = Math.sin(t * 2.7) * 0.05;
      ry = Math.sin(t * 4.8) * 0.36;
      rz = Math.sin(t * 7.2) * 0.13;
      rx = -0.05 + Math.sin(t * 5.4) * 0.03;
      sy = 1 + (hop - 0.45) * 0.08;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
    case STATES.CONNECTING: {
      // Excited eager waiting bounce + playful anticipation wiggle
      const bob = Math.abs(Math.sin(t * 6.8));
      ty = bob * 0.16 + 0.02;
      tx = Math.sin(t * 3.4) * 0.04;
      ry = Math.sin(t * 4.4) * 0.28;
      rz = Math.sin(t * 6.8) * 0.10;
      rx = -0.06;
      sy = 1 + (bob - 0.5) * 0.07;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
    case STATES.LISTENING: {
      // Attentive slight forward lean + warm rhythmic tilt + subtle mic-reactive nod
      const vadBoost = smoothedVad * 0.06;
      ty = Math.sin(t * 3.0) * 0.04 + 0.025 + vadBoost;
      rx = 0.08 + Math.sin(t * 2.3) * 0.02 + smoothedVad * 0.06;
      rz = Math.sin(t * 2.8) * 0.085;
      ry = Math.sin(t * 1.5) * 0.11;
      const breath = 1 + Math.sin(t * 3.0) * 0.018 + smoothedVad * 0.03;
      sx = sz = breath;
      sy = 1 + Math.sin(t * 3.0 + 0.6) * 0.02 + smoothedVad * 0.035;
      break;
    }
    case STATES.SPEAKING: {
      // Lively multi-harmonic conversational bounce, expressive nod & friendly tilt
      const cadence = Math.abs(Math.sin(t * 7.4));
      const sway = Math.sin(t * 3.7);
      ty = cadence * 0.12 + 0.02;
      tx = sway * 0.035;
      rx = 0.04 + Math.sin(t * 5.8) * 0.065;
      ry = Math.sin(t * 3.1) * 0.22;
      rz = Math.sin(t * 4.6) * 0.085;
      sy = 1 + (cadence - 0.48) * 0.065;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
    case STATES.EXPLAINING: {
      // Expressive lean, curious side-sway & rhythmic conversational bob
      const bob = Math.sin(t * 5.8);
      ty = bob * 0.06 + 0.03;
      tx = Math.sin(t * 2.9) * 0.03;
      rx = 0.055 + Math.sin(t * 4.2) * 0.045;
      ry = Math.sin(t * 2.8) * 0.19;
      rz = Math.sin(t * 3.8) * 0.07;
      sy = 1 + bob * 0.022;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
    case STATES.THINKING: {
      // Gentle curious side tilt + floating ponder orbit + upward look
      ty = Math.sin(t * 2.2) * 0.045 + 0.04;
      tx = Math.cos(t * 1.4) * 0.035;
      rz = 0.19 + Math.sin(t * 2.1) * 0.045;
      ry = Math.sin(t * 1.6) * 0.22;
      rx = -0.09 + Math.sin(t * 1.9) * 0.025;
      break;
    }
    case STATES.ERROR: {
      // Friendly reassuring tilt & gentle side-to-side head-shake (never harsh)
      ty = -0.015 + Math.sin(t * 3.0) * 0.028;
      rx = 0.055;
      ry = Math.sin(t * 5.6) * 0.22 * Math.max(0.25, Math.cos(t * 0.9));
      rz = 0.12 + Math.sin(t * 2.8) * 0.06;
      break;
    }
    case STATES.HAPPY: {
      // Excited bouncing movement with playful wiggle
      const bounce = Math.abs(Math.sin(t * 7.6));
      ty = bounce * 0.26;
      tx = Math.sin(t * 3.8) * 0.045;
      ry = Math.sin(t * 5.2) * 0.34;
      rz = Math.sin(t * 7.6) * 0.11;
      sy = 1 + (bounce - 0.5) * 0.1;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
    case STATES.SAD_SUPPORTIVE: {
      // Small, gentle comforting nod/sway (warm and encouraging, never harsh)
      ty = -0.035 + Math.sin(t * 2.6) * 0.025;
      rx = 0.09;
      rz = Math.sin(t * 2.8) * 0.11;
      ry = Math.sin(t * 2.0) * 0.10;
      break;
    }
    case STATES.CELEBRATING: {
      // Repeated happy bouncing with silky smooth 360° celebratory twirl!
      const hop = Math.abs(Math.sin(t * 8.0));
      ty = hop * 0.30;
      ry = Math.sin(t * 5.8) * 0.44;
      rz = Math.sin(t * 8.0) * 0.14;
      sy = 1 + (hop - 0.5) * 0.12;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
    case STATES.IDLE:
    default: {
      // Lively floating hover + gentle figure-8 drift + curious look-around + playful periodic mini-hop/twirl!
      const cycle = t % 7.5;
      const flare = cycle > 6.3 && cycle < 7.1 ? Math.sin(((cycle - 6.3) / 0.8) * Math.PI) : 0;
      const breath = Math.sin(t * 2.4);
      ty = breath * 0.07 + Math.abs(Math.sin(t * 4.8)) * 0.09 * flare;
      tx = Math.sin(t * 1.15) * 0.045;
      ry = Math.sin(t * 1.05) * 0.24 + Math.sin((cycle - 6.3) * 8) * 0.22 * flare;
      rz = Math.sin(t * 1.55) * 0.055 + flare * 0.08;
      rx = Math.sin(t * 1.7) * 0.03 - flare * 0.04;
      sy = 1 + breath * 0.022 + flare * 0.045;
      sx = sz = 1 / Math.sqrt(sy);
      break;
    }
  }

  // Hover perk-up & playful tap bounce-spin overlay (keeps voice state intact, zero unwind!)
  if (isStageHovered) {
    ty += 0.05;
    sx *= 1.05;
    sy *= 1.05;
    sz *= 1.05;
    rz += Math.sin(t * 6.0) * 0.04;
  }
  let tapSpin = 0;
  if (tapImpulse > 0) {
    const progress = 1 - tapImpulse;
    const pop = Math.sin(tapImpulse * Math.PI);
    ty += pop * 0.20;
    tapSpin = (1 - Math.cos(progress * Math.PI)) * Math.PI;
    sy *= 1 + pop * 0.09;
    sx *= 1 - pop * 0.04;
    sz *= 1 - pop * 0.04;
  }

  let celebSpin = 0;
  if (currentState === STATES.CELEBRATING) {
    const spinPhase = t % 2.2;
    if (spinPhase < 0.85) {
      celebSpin = (1 - Math.cos((spinPhase / 0.85) * Math.PI)) * Math.PI;
    }
  }

  const k = 1 - Math.exp(-dt * 9.5);
  baseRy += (ry - baseRy) * k;
  pivotGroup.position.x += (tx - pivotGroup.position.x) * k;
  pivotGroup.position.y += (ty - pivotGroup.position.y) * k;
  pivotGroup.rotation.x += (rx - pivotGroup.rotation.x) * k;
  pivotGroup.rotation.y = baseRy + tapSpin + celebSpin;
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
  if (stageEl) {
    stageEl.dataset.state = newState;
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
      if (stageEl) stageEl.dataset.state = STATES.IDLE;
      if (fallbackEl) fallbackEl.dataset.state = STATES.IDLE;
    }, durationMs);
  }
}

/* ===================================================
   SPEECH BUBBLE SYSTEM
   =================================================== */
export function say(
  message,
  {
    state = STATES.EXPLAINING,
    stateMs = 2400,
    bubbleMs = 6800,
    showTypeFallback = false,
    showHearBtn = false,
    hearBtnLabel = "🔊 Hear Exploro"
  } = {}
) {
  if (!bubbleEl || !bubbleTextEl || !message) return;

  bubbleTextEl.textContent = message;
  if (bubbleTypeBtnEl) {
    bubbleTypeBtnEl.hidden = !showTypeFallback;
  }
  if (bubbleHearBtnEl) {
    bubbleHearBtnEl.textContent = hearBtnLabel;
    bubbleHearBtnEl.hidden = !showHearBtn;
  }
  if (bubbleEl && !talkOpen) {
    bubbleEl.classList.remove("is-pop");
    void bubbleEl.offsetWidth;
    bubbleEl.classList.add("is-visible", "is-pop");
    bubbleEl.hidden = false;
  }

  setState(state, stateMs);

  if (bubbleTimer) {
    clearTimeout(bubbleTimer);
    bubbleTimer = null;
  }
  if (bubbleMs > 0) {
    bubbleTimer = setTimeout(() => {
      if (!talkOpen && !isVoiceActive()) {
        hideBubble();
      }
    }, bubbleMs);
  }
}

function hideBubble() {
  if (!bubbleEl) return;
  bubbleEl.classList.remove("is-visible");
  bubbleEl.hidden = true;
  if (bubbleTypeBtnEl) bubbleTypeBtnEl.hidden = true;
  if (bubbleHearBtnEl) bubbleHearBtnEl.hidden = true;
}

/* ===================================================
   ELEVENLABS VOICE SESSION UI & STATE SYNC
   =================================================== */
function isVoiceActive() {
  return Boolean(voiceController && voiceController.isActive());
}

function isVoiceConnected() {
  return Boolean(voiceController && voiceController.isConnected());
}

function initVoiceController() {
  voiceController = createExploroVoice({
    getGameContext: getGameCtx,
    getCountries,
    getBadges,
    onStateChange: handleVoiceStateChange,
    onUserMessage: ({ text, eventId, source }) => {
      justConnectedReady = false;
      appendChatMessage({ role: "user", text, source: source || "voice", eventId });
    },
    onAgentStream: ({ text, phase, eventId, responseId, streamKey }) => {
      if (!text) return;
      justConnectedReady = false;
      agentGreetedThisSession = true;
      upsertAgentStreamMessage({ text, phase, eventId, responseId, streamKey });
      // Update minimized speech bubble text instantaneously without re-pop reflow lag!
      if (bubbleTextEl) {
        bubbleTextEl.textContent = text;
      }
      if (bubbleTypeBtnEl) bubbleTypeBtnEl.hidden = true;
      if (bubbleHearBtnEl) bubbleHearBtnEl.hidden = true;
      if (bubbleEl && !talkOpen) {
        bubbleEl.hidden = false;
        bubbleEl.classList.add("is-visible");
      }
      setState(
        currentVoiceState === VOICE_STATES.SPEAKING ? STATES.SPEAKING : STATES.LISTENING,
        0
      );
    },
    onAgentCorrection: ({ eventId, original, corrected }) => {
      if (!corrected) return;
      applyAgentMessageCorrection(eventId, original, corrected);
      if (bubbleTextEl && original && bubbleTextEl.textContent === original) {
        bubbleTextEl.textContent = corrected;
      }
    },
    onVadScore: (score) => {
      const clamped = Math.max(0, Math.min(1, Number(score) || 0));
      liveVadLevel = clamped;
      if (justConnectedReady && clamped > 0.45 && voiceStatusEl && voiceStatusTextEl) {
        justConnectedReady = false;
        voiceStatusEl.dataset.voice = VOICE_STATES.LISTENING;
        voiceStatusTextEl.textContent = "Listening...";
      }
      const now = performance.now();
      if (now - lastVadUiUpdate < 90 || !voiceStatusEl) return;
      lastVadUiUpdate = now;
      voiceStatusEl.style.setProperty("--we-vad", clamped.toFixed(2));
    },
    onAutoInitResult: ({ started, permission }) => {
      if (started) {
        permissionPromptNeeded = false;
        if (talkBtnEl) talkBtnEl.classList.remove("is-needs-permission");
        return;
      }
      // Permission not yet granted / denied / unsupported: stay in friendly IDLE
      permissionPromptNeeded = true;
      if (talkBtnEl) talkBtnEl.classList.add("is-needs-permission");
      if (voiceStatusEl && voiceStatusTextEl && currentVoiceState === VOICE_STATES.IDLE) {
        voiceStatusEl.hidden = false;
        voiceStatusEl.dataset.voice = "permission";
        voiceStatusTextEl.textContent = "Tap to start your adventure!";
      }
      if (currentVoiceState === VOICE_STATES.IDLE) {
        const msg =
          permission === "denied"
            ? "Hey Explorer! 👋 I'm Exploro! Microphone access is blocked right now—allow it in your browser settings, then tap Start Talking!"
            : "Hey Explorer! 👋 I'm Exploro! Ready to discover amazing things about our world? Tap Start Talking to allow your microphone!";
        say(msg, { state: STATES.IDLE, stateMs: 0, bubbleMs: 0 });
      }
    },
    onReconnecting: () => {
      justConnectedReady = false;
      if (voiceStatusEl && voiceStatusTextEl) {
        voiceStatusEl.hidden = false;
        voiceStatusEl.dataset.voice = VOICE_STATES.CONNECTING;
        voiceStatusTextEl.textContent = "Exploro is getting ready...";
      }
      say("Exploro is getting ready...", { state: STATES.CONNECTING, stateMs: 0, bubbleMs: 0 });
    },
    onError: ({ code, message }) => {
      const offerTypeFallback = [
        "MIC_DENIED",
        "MIC_NOT_FOUND",
        "MIC_INSECURE",
        "UNSUPPORTED_BROWSER",
        "MISSING_API_KEY",
        "MISSING_AGENT_ID"
      ].includes(code);
      if (talkOpen) {
        showChatNotice(message);
      }
      say(message, {
        state: STATES.ERROR,
        stateMs: 3800,
        bubbleMs: offerTypeFallback ? 0 : 9500,
        showTypeFallback: offerTypeFallback
      });
    },
    onMusicDuck: (ducked) => {
      if (window.worldAudioControl && typeof window.worldAudioControl.setMusicDucked === "function") {
        window.worldAudioControl.setMusicDucked(ducked);
      }
    }
  });
}

function handleVoiceStateChange(nextVoiceState, detail) {
  const prevVoiceState = currentVoiceState;
  currentVoiceState = nextVoiceState;
  if (rootEl) rootEl.dataset.voice = nextVoiceState;

  const sessionLive =
    nextVoiceState === VOICE_STATES.CONNECTING ||
    nextVoiceState === VOICE_STATES.LISTENING ||
    nextVoiceState === VOICE_STATES.THINKING ||
    nextVoiceState === VOICE_STATES.SPEAKING;

  if (talkBtnEl) {
    talkBtnEl.hidden = sessionLive;
    talkBtnEl.disabled = nextVoiceState === VOICE_STATES.CONNECTING;
    if (sessionLive) {
      talkBtnEl.classList.remove("is-needs-permission");
    }
  }
  if (endVoiceBtnEl) {
    endVoiceBtnEl.hidden = !sessionLive;
  }
  if (voiceStatusEl && voiceStatusTextEl) {
    if (sessionLive) {
      voiceStatusEl.hidden = false;
      const isReadyState = nextVoiceState === VOICE_STATES.LISTENING && justConnectedReady;
      voiceStatusEl.dataset.voice = isReadyState ? "ready" : nextVoiceState;
      const labels = {
        [VOICE_STATES.CONNECTING]: "Exploro is getting ready...",
        [VOICE_STATES.LISTENING]: isReadyState
          ? "Exploro is ready to explore with you!"
          : "Listening...",
        [VOICE_STATES.THINKING]: "Thinking...",
        [VOICE_STATES.SPEAKING]: "Exploro is speaking"
      };
      voiceStatusTextEl.textContent = labels[nextVoiceState] || detail || "Listening...";
    } else if (nextVoiceState === VOICE_STATES.ERROR) {
      voiceStatusEl.hidden = false;
      voiceStatusEl.dataset.voice = VOICE_STATES.ERROR;
      voiceStatusTextEl.textContent = "Try again";
      voiceStatusEl.style.removeProperty("--we-vad");
    } else if (permissionPromptNeeded) {
      voiceStatusEl.hidden = false;
      voiceStatusEl.dataset.voice = "permission";
      voiceStatusTextEl.textContent = "Tap to start your adventure!";
      voiceStatusEl.style.removeProperty("--we-vad");
    } else {
      voiceStatusEl.hidden = true;
      voiceStatusEl.dataset.voice = VOICE_STATES.IDLE;
      voiceStatusEl.style.removeProperty("--we-vad");
    }
  }

  syncChatConnectionMeta();
  syncChatInputControls();

  // Strictly drive Exploro's 3D animation state from actual SDK lifecycle events
  switch (nextVoiceState) {
    case VOICE_STATES.CONNECTING:
      clearDelayedSay();
      hideChatNotice();
      justConnectedReady = false;
      agentGreetedThisSession = false;
      permissionPromptNeeded = false;
      if (talkOpen) closeTalkPanel();
      if (prevVoiceState === VOICE_STATES.IDLE || prevVoiceState === VOICE_STATES.ERROR) {
        clearChatHistory();
      }
      say("Exploro is getting ready...", { state: STATES.CONNECTING, stateMs: 0, bubbleMs: 0 });
      break;
    case VOICE_STATES.LISTENING:
      setState(STATES.LISTENING, 0);
      if (prevVoiceState === VOICE_STATES.CONNECTING) {
        justConnectedReady = true;
        if (voiceStatusEl && voiceStatusTextEl) {
          voiceStatusEl.hidden = false;
          voiceStatusEl.dataset.voice = "ready";
          voiceStatusTextEl.textContent = "Exploro is ready to explore with you!";
        }
        const focusInput = shouldFocusChatOnConnect;
        shouldFocusChatOnConnect = false;
        const autoStarted = Boolean(voiceController && voiceController.wasAutoStarted());
        const ctx = getGameCtx();
        const introId =
          pendingIntroCountryId || (ctx.screen === "country-detail" ? ctx.countryId : null);
        pendingIntroCountryId = null;

        // Open chat panel automatically on explicit Talk/Chat clicks,
        // while keeping the Welcome screen uncluttered on silent auto-start.
        if (!autoStarted || ctx.screen === "country-detail") {
          openTalkPanel({ focusInput });
        }

        // If the child asked to hear a hint before connecting, speak that exact hint first!
        if (pendingHintText) {
          const hintToSpeak = pendingHintText;
          pendingHintText = null;
          justConnectedReady = false;
          triggerActiveHintSpeech(hintToSpeak);
          break;
        }

        // If the child is already on a country page (or clicked "Hear Exploro"),
        // automatically trigger that country's live AI introduction on connect!
        if (introId) {
          const country = getCountries().find((c) => c.id === introId);
          if (country) {
            justConnectedReady = false;
            triggerActiveCountryIntro(country, { immediate: true });
            break;
          }
        }

        // Avoid duplicate greetings: show ready status until the agent speaks its greeting
        if (!agentGreetedThisSession) {
          say("Exploro is ready to explore with you!", {
            state: STATES.LISTENING,
            stateMs: 0,
            bubbleMs: 0
          });
        }
      }
      break;
    case VOICE_STATES.THINKING:
      justConnectedReady = false;
      setState(STATES.THINKING, 0);
      break;
    case VOICE_STATES.SPEAKING:
      justConnectedReady = false;
      setState(STATES.SPEAKING, 0);
      break;
    case VOICE_STATES.ERROR:
      justConnectedReady = false;
      shouldFocusChatOnConnect = false;
      pendingIntroCountryId = null;
      // Speech bubble, notice & ERROR animation already set in onError callback
      break;
    case VOICE_STATES.IDLE:
    default:
      justConnectedReady = false;
      shouldFocusChatOnConnect = false;
      pendingIntroCountryId = null;
      liveVadLevel = 0;
      if (prevVoiceState && prevVoiceState !== VOICE_STATES.IDLE && prevVoiceState !== VOICE_STATES.ERROR) {
        say("Great chatting! Tap Start Talking anytime to continue exploring!", {
          state: STATES.IDLE,
          stateMs: 0,
          bubbleMs: 5200
        });
      }
      break;
  }
}

async function startVoiceSession() {
  if (!voiceController) initVoiceController();
  if (bubbleTypeBtnEl) bubbleTypeBtnEl.hidden = true;
  if (bubbleHearBtnEl) bubbleHearBtnEl.hidden = true;
  hideChatNotice();
  await voiceController.start();
}

function triggerActiveCountryIntro(country, { immediate = false } = {}) {
  if (!country || !voiceController) return;
  // Excited visual reaction right as the child selects the country
  setState(STATES.HAPPY, 750);
  voiceController.requestCountryIntro(country, {
    immediate,
    onDispatched: (selectedCountry) => {
      appendChatMessage({
        role: "user",
        text: `Tell me about ${selectedCountry.name}!`,
        source: "country",
        flagSrc: selectedCountry.flag && selectedCountry.flag.image ? selectedCountry.flag.image : null,
        flagAlt: `${selectedCountry.name} flag`,
        countryLabel: `${selectedCountry.name} · ${selectedCountry.continent}`
      });
    }
  });
}

function triggerActiveHintSpeech(clue) {
  if (!clue || !voiceController) return;
  return voiceController.requestHintSpeech(clue, {
    onDispatched: () => {
      appendChatMessage({
        role: "user",
        text: "💡 Can you give me a hint?",
        source: "hint"
      });
    }
  });
}

async function stopVoiceSession() {
  if (!voiceController) return;
  await voiceController.stop();
}

/* ===================================================
   UNIFIED VOICE + TEXT CHAT UI
   =================================================== */
function autoResizeChatInput() {
  if (!talkInputEl) return;
  talkInputEl.style.height = "auto";
  talkInputEl.style.height = `${Math.min(talkInputEl.scrollHeight, 80)}px`;
}

function syncChatInputControls() {
  if (!talkInputEl || !chatSendBtnEl || !talkClearBtnEl) return;
  const hasText = talkInputEl.value.trim().length > 0;
  talkClearBtnEl.hidden = talkInputEl.value.length === 0;
  chatSendBtnEl.disabled = !hasText || chatSending;
  chatSendBtnEl.textContent = chatSending ? "Sending..." : "Send";
}

function syncChatConnectionMeta() {
  if (!chatStatusChipEl || !chatHintEl || !chatStartBtnEl) return;
  const labels = {
    [VOICE_STATES.IDLE]: "Ready",
    [VOICE_STATES.CONNECTING]: "Connecting...",
    [VOICE_STATES.LISTENING]: "Listening...",
    [VOICE_STATES.THINKING]: "Thinking...",
    [VOICE_STATES.SPEAKING]: "Speaking",
    [VOICE_STATES.ERROR]: "Offline"
  };
  chatStatusChipEl.dataset.voice = currentVoiceState;
  chatStatusChipEl.textContent = labels[currentVoiceState] || "Ready";

  const connected = isVoiceConnected();
  const connecting = currentVoiceState === VOICE_STATES.CONNECTING;
  chatStartBtnEl.hidden = connected || connecting;
  chatStartBtnEl.disabled = connecting;

  if (connected) {
    chatHintEl.textContent = "Same chat for voice & typing · Enter to send · Shift+Enter new line";
  } else if (connecting) {
    chatHintEl.textContent = "Connecting to Exploro... you can type in just a second!";
  } else {
    chatHintEl.textContent = "Tap Talk first to start our conversation!";
  }
}

function showChatNotice(message) {
  if (!chatNoticeEl || !message) return;
  chatNoticeEl.textContent = message;
  chatNoticeEl.hidden = false;
}

function hideChatNotice() {
  if (!chatNoticeEl) return;
  chatNoticeEl.hidden = true;
  chatNoticeEl.textContent = "";
}

function clearChatHistory() {
  chatMessages = [];
  if (!chatMessagesEl) return;
  chatMessagesEl.querySelectorAll(".we-chat-row").forEach((el) => el.remove());
  if (chatEmptyEl) chatEmptyEl.hidden = false;
}

function upsertAgentStreamMessage({
  text,
  phase,
  eventId = null,
  responseId = null,
  streamKey = ""
}) {
  if (!chatMessagesEl || !text) return;
  const cleanText = String(text);
  if (!cleanText.trim()) return;

  // Match the exact existing bubble by streamKey, responseId, or eventId
  let existing = null;
  if (streamKey) {
    existing = chatMessages.find((m) => m.role === "agent" && m.streamKey === streamKey);
  }
  if (!existing && responseId) {
    existing = chatMessages.find((m) => m.role === "agent" && m.responseId === responseId);
  }
  if (!existing && eventId !== null && eventId !== undefined) {
    existing = chatMessages.find((m) => m.role === "agent" && m.eventId === eventId);
  }

  if (existing) {
    // Update existing chat bubble in-place (instant, zero flicker, zero duplicate bubble!)
    existing.text = cleanText;
    if (eventId !== null && eventId !== undefined) existing.eventId = eventId;
    if (responseId) existing.responseId = responseId;
    if (streamKey) existing.streamKey = streamKey;
    existing.isStreaming = phase === "start" || phase === "delta" || phase === "tentative";
    const rowEl = chatMessagesEl.querySelector(`[data-msg-id="${existing.id}"]`);
    if (rowEl) {
      rowEl.classList.toggle("is-streaming", existing.isStreaming);
      const p = rowEl.querySelector(".we-chat-msg-text");
      if (p) p.textContent = cleanText;
    }
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
    return;
  }

  const msg = {
    id: `m${++chatMsgSeq}`,
    role: "agent",
    text: cleanText,
    source: "voice",
    eventId,
    responseId,
    streamKey,
    isStreaming: phase === "start" || phase === "delta" || phase === "tentative"
  };
  chatMessages.push(msg);
  if (chatMessages.length > MAX_CHAT_MESSAGES) {
    const removed = chatMessages.shift();
    const oldEl = chatMessagesEl.querySelector(`[data-msg-id="${removed.id}"]`);
    if (oldEl) oldEl.remove();
  }

  if (chatEmptyEl) chatEmptyEl.hidden = true;

  const row = document.createElement("div");
  row.className = `we-chat-row is-agent${msg.isStreaming ? " is-streaming" : ""}`;
  row.dataset.msgId = msg.id;

  const meta = document.createElement("span");
  meta.className = "we-chat-msg-meta";
  meta.textContent = "Exploro";

  const bubble = document.createElement("div");
  bubble.className = "we-chat-msg-bubble";

  const body = document.createElement("p");
  body.className = "we-chat-msg-text";
  body.textContent = cleanText;

  bubble.appendChild(body);
  row.appendChild(meta);
  row.appendChild(bubble);
  chatMessagesEl.appendChild(row);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

function appendChatMessage({
  role,
  text,
  source = "voice",
  eventId = null,
  flagSrc = null,
  flagAlt = "",
  countryLabel = ""
}) {
  if (!chatMessagesEl || !text) return;
  const cleanText = String(text).trim();
  if (!cleanText) return;

  // Deduplicate by SDK event_id within the same role
  if (eventId !== null && eventId !== undefined) {
    const existing = chatMessages.find((m) => m.role === role && m.eventId === eventId);
    if (existing) {
      if (existing.text !== cleanText) {
        existing.text = cleanText;
        const p = chatMessagesEl.querySelector(`[data-msg-id="${existing.id}"] .we-chat-msg-text`);
        if (p) p.textContent = cleanText;
      }
      return;
    }
  }

  const msg = {
    id: `m${++chatMsgSeq}`,
    role,
    text: cleanText,
    source,
    eventId
  };
  chatMessages.push(msg);
  if (chatMessages.length > MAX_CHAT_MESSAGES) {
    const removed = chatMessages.shift();
    const oldEl = chatMessagesEl.querySelector(`[data-msg-id="${removed.id}"]`);
    if (oldEl) oldEl.remove();
  }

  if (chatEmptyEl) chatEmptyEl.hidden = true;

  const row = document.createElement("div");
  row.className = `we-chat-row ${role === "user" ? "is-user" : "is-agent"}`;
  row.dataset.msgId = msg.id;

  const meta = document.createElement("span");
  meta.className = "we-chat-msg-meta";
  meta.textContent =
    role === "user"
      ? source === "country"
        ? `Selected ${countryLabel || "country"}`
        : source === "hint"
        ? "Hint request"
        : source === "text"
        ? "You · typed"
        : "You · voice"
      : source === "hint"
      ? "Exploro · Hint"
      : "Exploro";

  const bubble = document.createElement("div");
  bubble.className = `we-chat-msg-bubble${source === "country" ? " is-country-chip" : ""}`;

  if (flagSrc) {
    const flagImg = document.createElement("img");
    flagImg.className = "we-chat-country-flag";
    flagImg.src = flagSrc;
    flagImg.alt = flagAlt || "";
    bubble.appendChild(flagImg);
  }

  const body = document.createElement("p");
  body.className = "we-chat-msg-text";
  body.textContent = cleanText;

  bubble.appendChild(body);
  row.appendChild(meta);
  row.appendChild(bubble);
  chatMessagesEl.appendChild(row);
  chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
}

function applyAgentMessageCorrection(eventId, original, corrected) {
  if (!chatMessagesEl || !corrected) return;
  let target = null;
  if (eventId !== null && eventId !== undefined) {
    target = chatMessages.find((m) => m.role === "agent" && m.eventId === eventId);
  }
  if (!target && original) {
    target = [...chatMessages].reverse().find((m) => m.role === "agent" && m.text === original);
  }
  if (!target) return;
  target.text = corrected;
  const p = chatMessagesEl.querySelector(`[data-msg-id="${target.id}"] .we-chat-msg-text`);
  if (p) p.textContent = corrected;
}

async function submitTypedChatMessage() {
  if (!talkInputEl || chatSending) return;
  const text = talkInputEl.value.trim();
  if (!text) {
    showChatNotice("Type something to Exploro first!");
    syncChatInputControls();
    return;
  }

  if (!voiceController) initVoiceController();

  // Never pretend a message was sent if there is no active ElevenLabs conversation
  if (!isVoiceConnected()) {
    const msg =
      currentVoiceState === VOICE_STATES.CONNECTING
        ? "Hold on! Exploro is still connecting..."
        : "Tap Talk first to start our conversation with Exploro!";
    showChatNotice(msg);
    syncChatConnectionMeta();
    return;
  }

  chatSending = true;
  hideChatNotice();
  syncChatInputControls();

  try {
    const result = await voiceController.sendTextMessage(text);
    if (!result.ok) {
      showChatNotice(result.message || "Couldn't send that message. Please try again!");
      return;
    }

    appendChatMessage({ role: "user", text: result.text, source: "text" });
    talkInputEl.value = "";
    autoResizeChatInput();
    talkInputEl.focus();
  } finally {
    chatSending = false;
    syncChatInputControls();
  }
}

function openTalkPanel({ focusInput = true } = {}) {
  talkOpen = true;
  talkPopoverEl.hidden = false;
  if (chatToggleBtnEl) chatToggleBtnEl.setAttribute("aria-expanded", "true");
  if (bubbleEl) bubbleEl.hidden = true;
  if (bubbleTimer) {
    clearTimeout(bubbleTimer);
    bubbleTimer = null;
  }
  syncChatConnectionMeta();
  syncChatInputControls();
  if (chatMessagesEl) chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  if (focusInput && talkInputEl) {
    setTimeout(() => talkInputEl.focus(), 60);
  }
}

function closeTalkPanel() {
  talkOpen = false;
  talkPopoverEl.hidden = true;
  if (chatToggleBtnEl) chatToggleBtnEl.setAttribute("aria-expanded", "false");
  if (bubbleEl && bubbleTextEl && bubbleTextEl.textContent) {
    bubbleEl.hidden = false;
    bubbleEl.classList.add("is-visible");
  }
}

function triggerGreetingTap() {
  // Don't interrupt an active voice conversation with random scripted tap lines
  if (isVoiceActive()) return;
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
  const ctx = getGameCtx();
  syncHintButton(detail.screen || ctx.screen);

  // Record every meaningful game interaction in Exploro's centralized context store
  if (voiceController && typeof voiceController.recordInteraction === "function") {
    const interactionMap = {
      [EVENTS.APP_WELCOME]: "app_welcome",
      [EVENTS.GAME_STARTED]: "game_started",
      [EVENTS.SCREEN_CHANGED]: "screen_changed",
      [EVENTS.COUNTRY_SELECTED]: "country_selected",
      [EVENTS.CONTINENT_SELECTED]: "continent_selected",
      [EVENTS.QUESTION_CHANGED]: "question_changed",
      [EVENTS.CORRECT_MATCH]: "correct_match",
      [EVENTS.INCORRECT_MATCH]: "wrong_match",
      [EVENTS.CORRECT_ANSWER]: "correct_answer",
      [EVENTS.INCORRECT_ANSWER]: "wrong_answer",
      [EVENTS.HINT_REQUESTED]: "hint_clicked",
      [EVENTS.LEVEL_COMPLETED]: "level_completed",
      [EVENTS.GAME_COMPLETED]: "game_completed",
      [EVENTS.BADGE_UNLOCKED]: "badge_unlocked",
      [EVENTS.MODAL_OPENED]: "modal_opened",
      [EVENTS.MODAL_CLOSED]: "modal_closed"
    };
    const interactionType = interactionMap[eventName];
    if (interactionType) {
      voiceController.recordInteraction(interactionType, detail);
    }
  }

  // During an active live voice conversation, keep Exploro's animation and spoken
  // reply driven by the ElevenLabs SDK, push fresh game context, trigger automatic
  // country introductions, AND let the Hint button speak the actual generated clue!
  if (isVoiceActive()) {
    if (eventName === EVENTS.QUESTION_CHANGED) {
      pendingHintText = null;
      voiceController.resetActiveHint();
    }
    voiceController.sendGameContextUpdate();
    if (eventName === EVENTS.HINT_REQUESTED) {
      const clue = buildContextualHint(ctx);
      if (currentVoiceState === VOICE_STATES.CONNECTING) {
        pendingHintText = clue;
        say("Getting your hint ready...", { state: STATES.THINKING, stateMs: 0, bubbleMs: 0 });
      } else {
        triggerActiveHintSpeech(clue);
      }
      return;
    }
    if (eventName === EVENTS.COUNTRY_SELECTED) {
      pendingHintText = null;
      voiceController.resetActiveHint();
      const country = getCountries().find((x) => x.id === detail.countryId);
      if (country) {
        if (currentVoiceState === VOICE_STATES.CONNECTING) {
          pendingIntroCountryId = country.id;
        } else {
          triggerActiveCountryIntro(country);
        }
      }
    } else if (
      eventName === EVENTS.SCREEN_CHANGED &&
      (detail.screen || ctx.screen) !== "country-detail"
    ) {
      pendingIntroCountryId = null;
      pendingHintText = null;
      voiceController.resetActiveHint();
      voiceController.cancelPendingCountryIntro({ restoreAudio: true });
    }
    return;
  }

  if (eventName === EVENTS.SCREEN_CHANGED && (detail.screen || ctx.screen) !== "country-detail") {
    pendingIntroCountryId = null;
    if (!["match-game", "guess", "challenge"].includes(detail.screen || ctx.screen)) {
      pendingHintText = null;
      if (voiceController) voiceController.resetActiveHint();
    }
  }

  if (eventName === EVENTS.QUESTION_CHANGED || eventName === EVENTS.MODAL_OPENED || eventName === EVENTS.MODAL_CLOSED) {
    if (eventName === EVENTS.QUESTION_CHANGED) {
      pendingHintText = null;
      if (voiceController) voiceController.resetActiveHint();
    }
    return;
  }

  clearDelayedSay();

  switch (eventName) {
    case EVENTS.APP_WELCOME:
      if (!welcomedOnce) {
        welcomedOnce = true;
        say("Hey Explorer! 👋 I'm Exploro! Ready to discover amazing things about our world?", {
          state: STATES.IDLE,
          stateMs: 0,
          bubbleMs: 0
        });
      }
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
        // Avoid repeating the exact same initial welcome message!
        say("Welcome back, Explorer! Tap Let's Explore whenever you're ready!", {
          state: STATES.GREETING,
          stateMs: 2000,
          bubbleMs: 5500
        });
      } else if (scr === "dashboard") {
        say("Pick an adventure: Explore Countries, Match, Guess, or World Challenge!", {
          state: STATES.IDLE,
          stateMs: 0,
          bubbleMs: 0
        });
      } else if (scr === "explore") {
        if (!exploreVisitedOnce) {
          exploreVisitedOnce = true;
          say("Spin the 3D globe or pick a continent, then tap any country to discover it!", {
            state: STATES.EXPLAINING,
            stateMs: 2200,
            bubbleMs: 0
          });
        } else {
          say("Which country should we visit next?", {
            state: STATES.THINKING,
            stateMs: 1400,
            bubbleMs: 5200
          });
        }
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
      pendingHintText = null;
      if (voiceController) voiceController.resetActiveHint();
      const c = getCountries().find((x) => x.id === detail.countryId);
      if (c) {
        pendingIntroCountryId = c.id;
        say(buildCountryPreviewMessage(c), {
          state: STATES.HAPPY,
          stateMs: 2400,
          bubbleMs: 0,
          showHearBtn: true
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
      const hintCtx = getGameCtx();
      const clue = buildContextualHint(hintCtx);
      pendingHintText = clue;
      say("Let me give you a little clue!", {
        state: STATES.THINKING,
        stateMs: 900,
        bubbleMs: 0
      });
      delayedSayTimer = setTimeout(() => {
        delayedSayTimer = null;
        appendChatMessage({ role: "agent", text: clue, source: "hint" });
        say(clue, {
          state: STATES.EXPLAINING,
          stateMs: 2600,
          bubbleMs: 0,
          showHearBtn: true,
          hearBtnLabel: "🔊 Hear Hint"
        });
      }, 380);
      break;
    }

    case EVENTS.LEVEL_COMPLETED: {
      const hasScore = Number.isFinite(detail.score) && Number.isFinite(detail.maxScore);
      const scoreLine = hasScore
        ? ` You scored ${detail.score} out of ${detail.maxScore} points!`
        : "";
      say(`Proud of you!${scoreLine} Ready to explore even more?`, {
        state: STATES.CELEBRATING,
        stateMs: 3200,
        bubbleMs: 7200
      });
      break;
    }

    case EVENTS.GAME_COMPLETED: {
      const hasScore = Number.isFinite(detail.score) && Number.isFinite(detail.maxScore);
      const scoreLine = hasScore
        ? ` Awesome score: ${detail.score}/${detail.maxScore} points!`
        : "";
      say(`Woohoo! You finished it!${scoreLine} You're a true World Explorer!`, {
        state: STATES.CELEBRATING,
        stateMs: 3800,
        bubbleMs: 8000
      });
      break;
    }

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
      if (getGameCtx().screen !== "dashboard" || isVoiceActive()) return;
      if (hoverTimer) clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (getGameCtx().screen === "dashboard" && !isVoiceActive()) {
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
  if (autoInitDone) return;
  autoInitDone = true;

  buildCompanionDOM();
  initVoiceController();
  init3D();
  bindHubCardPreviews();
  syncHintButton(getGameCtx().screen);
  emit(EVENTS.APP_WELCOME);

  // Automatically check microphone permission and connect if already granted
  // (never prompts uninvited on first visit!)
  if (voiceController && typeof voiceController.autoInitialize === "function") {
    voiceController.autoInitialize();
  }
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
  startVoice: startVoiceSession,
  endVoice: stopVoiceSession,
  getVoiceState: () => currentVoiceState,
  getContextSnapshot: () =>
    voiceController && typeof voiceController.getContextSnapshot === "function"
      ? voiceController.getContextSnapshot()
      : null,
  __debug: { answerQuestion, buildContextualHint, getNextStepAdvice }
};
window.exploroAgent = window.worldExplorerAgent;

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

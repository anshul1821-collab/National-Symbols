/**
 * Exploro Voice Client — Official ElevenLabs Conversational AI SDK (WebRTC)
 *
 * Wraps window.ElevenLabsClient.Conversation (loaded from
 * assets/vendor/elevenlabs/lib.iife.js, copied from @elevenlabs/client).
 *
 * Security:
 *   - Fetches short-lived WebRTC conversation tokens from GET /api/conversation-token.
 *   - Never holds or sends any ElevenLabs API key in frontend code.
 *   - Never auto-activates the microphone on page load.
 *   - Sends only non-personal, non-spoiling game context (never quiz answers before reveal).
 */

import { buildContextSnapshot, createExploroContextStore } from "./exploro-context.js";

const TOKEN_ENDPOINT = "/api/conversation-token";
const TOKEN_FETCH_TIMEOUT_MS = 12000;
const END_SESSION_TIMEOUT_MS = 5000;
const COUNTRY_INTRO_DEBOUNCE_MS = 320;
const HINT_DUPLICATE_COOLDOWN_MS = 1800;
const MAX_RECONNECT_ATTEMPTS = 2;
const RECONNECT_DELAYS_MS = [1500, 3500];

/**
 * Checks microphone permission safely using the Permissions API where supported.
 * Never triggers a browser permission prompt.
 * Returns: "granted" | "prompt" | "denied" | "unsupported"
 */
export async function queryMicrophonePermission() {
  try {
    if (
      typeof navigator === "undefined" ||
      !navigator.permissions ||
      typeof navigator.permissions.query !== "function"
    ) {
      return "unsupported";
    }
    const status = await navigator.permissions.query({ name: "microphone" });
    if (status && (status.state === "granted" || status.state === "prompt" || status.state === "denied")) {
      return status.state;
    }
    return "unsupported";
  } catch (_err) {
    return "unsupported";
  }
}

export const VOICE_STATES = Object.freeze({
  IDLE: "idle",
  CONNECTING: "connecting",
  LISTENING: "listening",
  THINKING: "thinking",
  SPEAKING: "speaking",
  ERROR: "error"
});

const SCREEN_LABELS = Object.freeze({
  welcome: "Welcome Screen",
  dashboard: "Main Game Hub",
  explore: "Explore Countries (3D World Globe)",
  "country-detail": "Country Passport Page",
  "match-menu": "Match the Symbols — Category Selection",
  "match-game": "Match the Symbols Game",
  guess: "Guess the Country Quiz",
  challenge: "World Challenge Quiz"
});

const MATCH_LABELS = Object.freeze({
  flags: "Matching Flags",
  animals: "Matching Animals",
  birds: "Matching Birds",
  flowers: "Matching Flowers"
});

function stopMediaStreamTracks(stream) {
  if (!stream || typeof stream.getTracks !== "function") return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch (_err) {
      // Ignore already-stopped track errors
    }
  }
}

function getFriendlyMicError(err) {
  const name = (err && err.name) || "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return {
      code: "MIC_DENIED",
      message: "I need your microphone to hear you! Click the lock icon in your browser bar to allow it, or tap Type instead."
    };
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return {
      code: "MIC_NOT_FOUND",
      message: "I couldn't find a microphone on this device. You can plug one in or tap Type to chat with me!"
    };
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return {
      code: "MIC_BUSY",
      message: "Your microphone looks busy in another app. Close it and tap Talk again!"
    };
  }
  if (name === "SecurityError") {
    return {
      code: "MIC_INSECURE",
      message: "Voice chat needs a secure page (https or localhost). You can still tap Type to chat!"
    };
  }
  return {
    code: "MIC_ERROR",
    message: "Oops! I couldn't turn on the microphone. Please try again or tap Type instead!"
  };
}

function describeActivity(ctx) {
  switch (ctx.screen) {
    case "welcome":
      return "On the welcome portal, ready to start exploring.";
    case "dashboard":
      return "Choosing a game activity on the adventure hub.";
    case "explore":
      return ctx.continent && ctx.continent !== "All"
        ? `Spinning the 3D globe and exploring ${ctx.continent}.`
        : "Spinning the 3D globe and browsing countries.";
    case "country-detail":
      return ctx.countryName
        ? `Reading the passport page for ${ctx.countryName}.`
        : "Reading a country passport page.";
    case "match-menu":
      return "Picking a category in Match the Symbols.";
    case "match-game":
      return `${MATCH_LABELS[ctx.matchCategory] || "Playing Match the Symbols"}${
        ctx.matchCompleted ? " (round completed!)" : ""
      }.`;
    case "guess":
      return ctx.quizAnswered
        ? "Just answered a Guess the Country question."
        : "Playing Guess the Country quiz.";
    case "challenge":
      return ctx.quizAnswered
        ? "Just answered a World Challenge question."
        : "Playing the World Challenge quiz.";
    default:
      return "Exploring Symbols of the World.";
  }
}

function formatSymbolBrief(sym) {
  if (!sym) return "Not listed";
  if (sym.status === "none") return "Not officially designated";
  const label = sym.statusLabel ? ` (${sym.statusLabel})` : "";
  return `${sym.name}${label}`;
}

/**
 * Delegates to the centralized Exploro context builder (exploro-context.js)
 * so voice, text chat, and UI share one single source of truth.
 */
export function buildGameContextSnapshot(rawCtx, countries = [], badges = []) {
  return buildContextSnapshot(rawCtx, countries, badges);
}

/**
 * Dynamically builds an AI tour-guide prompt for ANY country in COUNTRIES_DATA
 * (zero hardcoded per-country speech scripts). Instructs the existing ElevenLabs
 * agent to introduce the country naturally in ~20-35 seconds for Classes 2-4.
 */
export function buildCountryIntroPrompt(country) {
  if (!country || !country.name) return "";
  const capitalLine = country.capitalNote
    ? `${country.capital} (${country.capitalNote})`
    : country.capital || "unknown";
  const flagDesc =
    country.flag && country.flag.name
      ? `${country.flag.name}: ${country.flag.description || ""}`.trim()
      : "its national flag";
  const factsText =
    Array.isArray(country.facts) && country.facts.length > 0
      ? country.facts.join(" ")
      : "";

  return [
    `[COUNTRY_INTRO_REQUEST: ${country.name}]`,
    `The child just selected ${country.name} in ${country.continent}.`,
    `Stop talking about any previous country and introduce ${country.name} right now as Exploro, a cheerful educational tour guide for kids aged 7-10 (Classes 2-4).`,
    `Include in 20-35 seconds of short, friendly spoken English:`,
    `1. Country name and flag (${flagDesc}).`,
    `2. Continent (${country.continent}).`,
    `3. Capital city (${capitalLine}).`,
    `4. A couple of interesting facts${factsText ? ` (you may use: ${factsText})` : ""}.`,
    `5. One famous landmark or attraction in ${country.name}.`,
    `6. One cool cultural or geographical fact.`,
    `7. End with a fun question asking if they'd like to discover ${country.name}'s national animal, bird, or flower.`,
    `Speak directly to the child—do NOT read these instructions aloud.`
  ].join(" ");
}

/**
 * Generates a dynamic offline preview for Exploro's speech bubble when no live
 * ElevenLabs session is active yet (works for every country in COUNTRIES_DATA).
 */
export function buildCountryPreviewMessage(country) {
  if (!country || !country.name) return "Tap a country to explore!";
  const capitalText = country.capitalNote
    ? `${country.capital} (${country.capitalNote.split(";")[0]})`
    : country.capital;
  const flagPart = country.flag && country.flag.name ? ` Its flag is the ${country.flag.name}.` : "";
  const factPart =
    Array.isArray(country.facts) && country.facts[0] ? ` Did you know? ${country.facts[0]}` : "";
  return `Wow! You picked ${country.name} in ${country.continent}! Capital: ${capitalText}.${flagPart}${factPart} Tap "Hear Exploro" for my full tour guide intro!`;
}

/**
 * Dynamically builds a child-friendly hint prompt for the active ElevenLabs
 * session using the game's REAL generated hint (never reveals unrevealed answers).
 */
export function buildHintAssistantPrompt(hintText, ctx = {}) {
  const cleanHint = String(hintText || "").trim();
  const hasQuiz = (ctx.screen === "guess" || ctx.screen === "challenge") && ctx.quizQuestion;
  const questionNote = hasQuiz
    ? `Current question (${ctx.quizQuestion.categoryLabel}): "${ctx.quizQuestion.question}".`
    : ctx.screen === "match-game"
    ? `Current activity: ${MATCH_LABELS[ctx.matchCategory] || "Match the Symbols"}.`
    : "";
  const antiSpoiler =
    hasQuiz && !ctx.quizAnswered
      ? "Do NOT reveal the answer directly!"
      : "Keep it encouraging and helpful.";

  return [
    `[HINT_REQUEST]`,
    `The child just clicked the Hint button!`,
    questionNote,
    `Share this exact clue cheerfully in 1-2 short sentences for a child aged 7-10 (Classes 2-4): "${cleanHint}"`,
    `${antiSpoiler}`,
    `Remember this hint in case the child asks a follow-up question about it.`,
    `Speak directly to the child—do NOT read [HINT_REQUEST] or instructions aloud.`
  ]
    .filter(Boolean)
    .join(" ");
}

function getConversationSdk() {
  const sdk = window.ElevenLabsClient;
  if (sdk && sdk.Conversation && typeof sdk.Conversation.startSession === "function") {
    return sdk.Conversation;
  }
  return null;
}

function withTimeout(promise, ms) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("TIMEOUT")), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Creates a singleton controller for Exploro's live WebRTC voice conversations.
 */
export function createExploroVoice({
  getGameContext,
  getCountries,
  getBadges,
  onStateChange,
  onUserMessage,
  onAgentMessage,
  onAgentStream,
  onAgentCorrection,
  onVadScore,
  onError,
  onMusicDuck,
  onAutoInitResult,
  onReconnecting
} = {}) {
  const contextStore = createExploroContextStore({
    getGameContext,
    getCountries,
    getBadges
  });
  let conversation = null;
  let voiceState = VOICE_STATES.IDLE;
  let sessionGeneration = 0;
  let isStarting = false;
  let isStopping = false;
  let isSendingText = false;
  let autoInitAttempted = false;
  let lastStartWasAuto = false;
  let userEndedSession = false;
  let reconnectAttempts = 0;
  let reconnectTimer = null;
  let audioUnlockCleanup = null;
  let fetchController = null;
  let permissionStream = null;
  let lastContextSignature = "";
  let awaitingAgentReply = false;
  let lastUserMessageTs = 0;
  let lastSentText = "";
  let lastSentTextTs = 0;
  let countryIntroTimer = null;
  let pendingIntroCountryId = "";
  let activeIntroCountryId = "";
  let activeIntroCountryName = "";
  let lastDispatchedIntroId = "";
  let lastDispatchedIntroTs = 0;
  let audioMutedForSwitch = false;
  let introDispatchTs = 0;
  let sawPostIntroTurnBreak = false;
  let lastSentPromptText = "";
  let lastSentPromptTs = 0;
  let lastHintKey = "";
  let lastHintTs = 0;
  let activeHintText = "";
  const seenUserEventIds = new Set();
  const seenAgentEventIds = new Set();
  // Real-time streaming state (onAgentChatResponsePart + tentative fallback)
  let activeStreamKey = "";
  let activeStreamEventId = null;
  let activeStreamResponseId = null;
  let activeStreamText = "";
  let activeStreamHasParts = false;
  let activeStreamInterrupted = false;
  let streamTurnCounter = 0;
  let lastAcceptedAgentEventId = -1;
  const finalizedStreamKeys = new Set();

  const setVoiceState = (nextState, detail = "") => {
    voiceState = nextState;
    if (typeof onStateChange === "function") {
      onStateChange(nextState, detail);
    }
  };

  const reportError = (code, message) => {
    setVoiceState(VOICE_STATES.ERROR, message);
    if (typeof onError === "function") {
      onError({ code, message });
    }
  };

  const setMusicDuck = (ducked) => {
    if (typeof onMusicDuck === "function") {
      try {
        onMusicDuck(ducked);
      } catch (_err) {
        // Ignore audio ducking errors
      }
    }
  };

  const releasePermissionStream = () => {
    if (permissionStream) {
      stopMediaStreamTracks(permissionStream);
      permissionStream = null;
    }
  };

  const abortTokenFetch = () => {
    if (fetchController) {
      fetchController.abort();
      fetchController = null;
    }
  };

  const setAgentAudioMuted = (muted) => {
    audioMutedForSwitch = Boolean(muted);
    if (conversation && typeof conversation.setVolume === "function") {
      try {
        conversation.setVolume({ volume: audioMutedForSwitch ? 0 : 1 });
      } catch (_err) {
        // Non-fatal if SDK doesn't support volume adjustment
      }
    }
  };

  const cancelPendingCountryIntro = ({ restoreAudio = true } = {}) => {
    if (countryIntroTimer) {
      clearTimeout(countryIntroTimer);
      countryIntroTimer = null;
    }
    pendingIntroCountryId = "";
    if (restoreAudio && audioMutedForSwitch) {
      setAgentAudioMuted(false);
    }
  };

  const clearReconnectTimer = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const removeAudioUnlockListeners = () => {
    if (audioUnlockCleanup) {
      audioUnlockCleanup();
      audioUnlockCleanup = null;
    }
  };

  const installAudioUnlockListeners = () => {
    removeAudioUnlockListeners();
    if (typeof window === "undefined") return;
    const unlock = () => {
      removeAudioUnlockListeners();
      warmAudioGesture();
      if (conversation) {
        try {
          if (!audioMutedForSwitch && typeof conversation.setVolume === "function") {
            conversation.setVolume({ volume: 1 });
          }
          const room = conversation.connection && typeof conversation.connection.getRoom === "function"
            ? conversation.connection.getRoom()
            : null;
          if (room && typeof room.startAudio === "function") {
            room.startAudio().catch(() => {});
          }
        } catch (_err) {
          // Ignore best-effort autoplay unlock errors
        }
      }
    };
    window.addEventListener("pointerdown", unlock, { once: true, passive: true });
    window.addEventListener("keydown", unlock, { once: true, passive: true });
    audioUnlockCleanup = () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  };

  const resetActiveStream = () => {
    activeStreamKey = "";
    activeStreamEventId = null;
    activeStreamResponseId = null;
    activeStreamText = "";
    activeStreamHasParts = false;
    activeStreamInterrupted = false;
  };

  const makeStreamKey = (eventId, responseId) => {
    if (responseId) return `resp:${responseId}`;
    if (eventId !== null && eventId !== undefined) return `evt:${eventId}`;
    return `turn:${++streamTurnCounter}`;
  };

  const emitStreamUpdate = ({ text, phase, eventId = null, responseId = null, streamKey = "" }) => {
    const cleanText = typeof text === "string" ? text : "";
    if (!cleanText) return;
    if (typeof onAgentStream === "function") {
      onAgentStream({ text: cleanText, phase, eventId, responseId, streamKey });
    } else if (phase === "final" && typeof onAgentMessage === "function") {
      onAgentMessage(cleanText, { eventId, responseId });
    }
  };

  const clearSessionRefs = ({ keepReconnectTimer = false } = {}) => {
    if (!keepReconnectTimer) {
      clearReconnectTimer();
    }
    removeAudioUnlockListeners();
    cancelPendingCountryIntro({ restoreAudio: true });
    conversation = null;
    isStarting = false;
    isSendingText = false;
    awaitingAgentReply = false;
    lastUserMessageTs = 0;
    lastSentText = "";
    lastSentTextTs = 0;
    lastSentPromptText = "";
    lastSentPromptTs = 0;
    lastHintKey = "";
    lastHintTs = 0;
    activeHintText = "";
    activeIntroCountryId = "";
    activeIntroCountryName = "";
    lastDispatchedIntroId = "";
    lastDispatchedIntroTs = 0;
    introDispatchTs = 0;
    sawPostIntroTurnBreak = false;
    lastContextSignature = "";
    contextStore.resetSync();
    contextStore.clearActiveHint();
    resetActiveStream();
    lastAcceptedAgentEventId = -1;
    finalizedStreamKeys.clear();
    seenUserEventIds.clear();
    seenAgentEventIds.clear();
    abortTokenFetch();
    releasePermissionStream();
    setMusicDuck(false);
  };

  async function fetchConversationToken(signal) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const err = new Error("You look offline right now! Check your internet and tap Talk again.");
      err.code = "OFFLINE";
      throw err;
    }

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), TOKEN_FETCH_TIMEOUT_MS);
    const onOuterAbort = () => timeoutController.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timeoutId);
        const abortErr = new Error("CANCELLED");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      signal.addEventListener("abort", onOuterAbort, { once: true });
    }

    try {
      const res = await fetch(TOKEN_ENDPOINT, {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: timeoutController.signal
      });

      let payload = null;
      try {
        payload = await res.json();
      } catch (_err) {
        payload = null;
      }

      if (!res.ok) {
        const message =
          (payload && typeof payload.error === "string" && payload.error) ||
          "Exploro couldn't connect to the voice service right now. Please try again!";
        const err = new Error(message);
        err.code = (payload && payload.code) || `HTTP_${res.status}`;
        throw err;
      }

      if (!payload || typeof payload.token !== "string" || !payload.token.trim()) {
        const err = new Error("Received an unexpected voice token response. Please try again!");
        err.code = "INVALID_TOKEN";
        throw err;
      }

      return payload.token.trim();
    } catch (err) {
      if (signal && signal.aborted) {
        const abortErr = new Error("CANCELLED");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      if (err && err.name === "AbortError") {
        const timeoutErr = new Error("Connecting is taking too long. Please check your internet and try again!");
        timeoutErr.code = "TOKEN_TIMEOUT";
        throw timeoutErr;
      }
      if (err && err.code) throw err;
      const netErr = new Error("Couldn't reach Exploro's voice service. Check your internet and try again!");
      netErr.code = "NETWORK_ERROR";
      throw netErr;
    } finally {
      clearTimeout(timeoutId);
      if (signal) signal.removeEventListener("abort", onOuterAbort);
    }
  }

  /**
   * Checks browser audio autoplay readiness silently inside the user click gesture.
   * Never throws; WebRTC handles actual playback via LiveKit audio elements.
   */
  async function warmAudioGesture() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    let ctx = null;
    try {
      ctx = new AudioCtx();
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
    } catch (_err) {
      // Ignore; LiveKit will handle audio playback or surface restrictions
    } finally {
      if (ctx && typeof ctx.close === "function") {
        ctx.close().catch(() => {});
      }
    }
  }

  async function start({ isAutoStart = false, isReconnect = false } = {}) {
    // Strictly prevent duplicate sessions or rapid double-clicks
    if (isStarting || isStopping || conversation) {
      return false;
    }

    clearReconnectTimer();
    if (!isReconnect) {
      reconnectAttempts = 0;
    }
    userEndedSession = false;
    lastStartWasAuto = Boolean(isAutoStart);

    const ConversationSdk = getConversationSdk();
    if (!ConversationSdk) {
      reportError(
        "SDK_MISSING",
        "Exploro's voice library didn't finish loading. Please refresh the page and try again!"
      );
      return false;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      reportError(
        "UNSUPPORTED_BROWSER",
        "This browser doesn't support voice chat yet. Try Chrome, Edge, or Safari!"
      );
      return false;
    }

    isStarting = true;
    const myGeneration = ++sessionGeneration;
    setVoiceState(VOICE_STATES.CONNECTING, "Exploro is getting ready...");
    setMusicDuck(true);

    try {
      // Warm browser audio when triggered by an explicit click;
      // for auto-start, install a single gesture listener to unlock autoplay on first tap
      if (isAutoStart) {
        installAudioUnlockListeners();
      } else {
        warmAudioGesture();
      }

      // 1. Explicitly request microphone permission first
      let stream = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (micErr) {
        if (myGeneration !== sessionGeneration) return false;
        const friendly = getFriendlyMicError(micErr);
        clearSessionRefs();
        reportError(friendly.code, friendly.message);
        return false;
      }

      if (myGeneration !== sessionGeneration) {
        stopMediaStreamTracks(stream);
        return false;
      }
      // Permission is now confirmed — release the probe stream immediately so
      // ElevenLabs WebRTC doesn't compete with an extra open mic track on Windows.
      stopMediaStreamTracks(stream);
      permissionStream = null;

      // 2. Fetch short-lived WebRTC conversation token from secure backend endpoint
      fetchController = new AbortController();
      let conversationToken;
      try {
        conversationToken = await fetchConversationToken(fetchController.signal);
      } catch (tokenErr) {
        if (myGeneration !== sessionGeneration || (tokenErr && tokenErr.name === "AbortError")) {
          return false;
        }
        clearSessionRefs();
        reportError(
          tokenErr.code || "TOKEN_ERROR",
          tokenErr.message || "Couldn't start voice chat right now. Please try again!"
        );
        return false;
      } finally {
        fetchController = null;
      }

      if (myGeneration !== sessionGeneration) {
        clearSessionRefs();
        return false;
      }

      // 3. Build initial kid-safe game context (no PII, no quiz spoiler)
      const snapshot = contextStore.getSnapshot();
      lastContextSignature = snapshot.signature;
      contextStore.markSynced(snapshot);

      // 4. Start official ElevenLabs WebRTC voice session
      let activeSession = null;
      activeSession = await ConversationSdk.startSession({
        conversationToken,
        connectionType: "webrtc",
        dynamicVariables: snapshot.dynamicVariables,
        onConnect: () => {
          if (myGeneration !== sessionGeneration) {
            if (activeSession && typeof activeSession.endSession === "function") {
              activeSession.endSession().catch(() => {});
            }
            return;
          }
          // Release our preliminary permission stream once WebRTC owns its own audio track
          releasePermissionStream();
          awaitingAgentReply = false;
          reconnectAttempts = 0;
          setVoiceState(VOICE_STATES.LISTENING, "Exploro is ready to explore with you!");

          // Push immediate contextual snapshot so Exploro always knows current country/screen
          const latest = contextStore.getSnapshot();
          lastContextSignature = latest.signature;
          contextStore.markSynced(latest);
          if (activeSession && typeof activeSession.sendContextualUpdate === "function") {
            try {
              activeSession.sendContextualUpdate(latest.summary);
            } catch (_err) {
              // Non-fatal if server ignores initial contextual update
            }
          }
        },
        onDisconnect: (details) => {
          if (myGeneration !== sessionGeneration) return;
          const wasError = details && details.reason === "error";
          if (wasError) {
            console.warn(
              "[Exploro Voice] Disconnected unexpectedly:",
              details.message || details.closeReason || "unknown error",
              details.closeCode || ""
            );
          }
          clearSessionRefs();
          if (
            wasError &&
            !userEndedSession &&
            reconnectAttempts < MAX_RECONNECT_ATTEMPTS &&
            typeof navigator !== "undefined" &&
            navigator.onLine !== false &&
            navigator.permissions &&
            typeof navigator.permissions.query === "function"
          ) {
            scheduleReconnect();
            return;
          }
          if (wasError) {
            reportError(
              "DISCONNECTED",
              "Oops! We lost our connection. Tap Start Talking whenever you want to chat again!"
            );
          } else {
            setVoiceState(VOICE_STATES.IDLE, "");
          }
        },
        onError: (message) => {
          if (myGeneration !== sessionGeneration) return;
          console.warn("[Exploro Voice] SDK error:", message);
          const friendlyMsg =
            typeof message === "string" && /audio|autoplay|play/i.test(message)
              ? "Tap Talk or click anywhere on the screen so I can speak out loud!"
              : "Oops! Something got fuzzy with voice chat. Tap Talk to try again!";
          const active = conversation;
          sessionGeneration += 1;
          clearSessionRefs();
          if (active && typeof active.endSession === "function") {
            active.endSession().catch(() => {});
          }
          reportError("AGENT_ERROR", friendlyMsg);
        },
        onStatusChange: ({ status }) => {
          if (myGeneration !== sessionGeneration) return;
          if (status === "connecting") {
            setVoiceState(VOICE_STATES.CONNECTING, "Connecting...");
          } else if (status === "disconnecting") {
            setVoiceState(VOICE_STATES.IDLE, "");
          }
        },
        onModeChange: ({ mode }) => {
          if (myGeneration !== sessionGeneration) return;
          if (mode === "speaking") {
            if (audioMutedForSwitch) {
              // Only unmute once the previous country's turn finished or was interrupted
              if (sawPostIntroTurnBreak || Date.now() - introDispatchTs > 1400) {
                setAgentAudioMuted(false);
                sawPostIntroTurnBreak = false;
              } else {
                // Suppress trailing SPEAKING updates from the cancelled country
                return;
              }
            }
            awaitingAgentReply = false;
            setVoiceState(VOICE_STATES.SPEAKING, "Exploro is speaking");
          } else if (mode === "listening") {
            if (audioMutedForSwitch) {
              sawPostIntroTurnBreak = true;
            }
            if (!awaitingAgentReply) {
              setVoiceState(VOICE_STATES.LISTENING, "Listening...");
            }
          }
        },
        onMessage: (payload) => {
          if (myGeneration !== sessionGeneration || !payload) return;
          if (payload.role === "user") {
            const eventId = payload.event_id;
            if (eventId !== undefined && eventId !== null) {
              if (seenUserEventIds.has(eventId)) return;
              seenUserEventIds.add(eventId);
            }
            const text = payload.message ? String(payload.message).trim() : "";
            // Skip echoes of typed messages OR internal country-intro tour-guide prompts
            const isRecentTypedEcho =
              text &&
              lastSentText &&
              text.toLowerCase() === lastSentText.toLowerCase() &&
              Date.now() - lastSentTextTs < 2500;
            const isRecentIntroEcho =
              text &&
              (text.startsWith("[COUNTRY_INTRO_REQUEST:") ||
                text.startsWith("[HINT_REQUEST]") ||
                (lastSentPromptText &&
                  text === lastSentPromptText &&
                  Date.now() - lastSentPromptTs < 4000));
            if (isRecentIntroEcho) {
              return;
            }
            // A real spoken user question always restores audio immediately and starts a fresh turn
            if (audioMutedForSwitch) {
              setAgentAudioMuted(false);
              sawPostIntroTurnBreak = false;
            }
            resetActiveStream();
            if (text && !isRecentTypedEcho && typeof onUserMessage === "function") {
              onUserMessage({ text, eventId, source: "voice" });
            }
            if (voiceState !== VOICE_STATES.SPEAKING) {
              awaitingAgentReply = true;
              lastUserMessageTs = Date.now();
              setVoiceState(VOICE_STATES.THINKING, "Thinking...");
            }
          } else if (payload.role === "agent" && payload.message) {
            const msgText = String(payload.message);
            const eventId = payload.event_id ?? null;
            const responseId = payload.response_id || null;

            // Ignore late older responses so previous turns can never overwrite newer ones
            if (
              typeof eventId === "number" &&
              lastAcceptedAgentEventId >= 0 &&
              eventId < lastAcceptedAgentEventId &&
              !(activeStreamEventId === eventId)
            ) {
              return;
            }

            // If we just switched countries, drop stale trailing chunks that still talk about the old country
            if (audioMutedForSwitch && activeIntroCountryName) {
              const lower = msgText.toLowerCase();
              const targetLower = activeIntroCountryName.toLowerCase();
              if (lower.includes(targetLower) || sawPostIntroTurnBreak) {
                setAgentAudioMuted(false);
                sawPostIntroTurnBreak = false;
              } else if (Date.now() - introDispatchTs < 2600) {
                return;
              } else {
                setAgentAudioMuted(false);
                sawPostIntroTurnBreak = false;
              }
            }

            const isDuplicate = eventId !== null && seenAgentEventIds.has(eventId);
            if (eventId !== null) {
              seenAgentEventIds.add(eventId);
              if (typeof eventId === "number" && eventId > lastAcceptedAgentEventId) {
                lastAcceptedAgentEventId = eventId;
              }
            }
            awaitingAgentReply = false;
            if (!isDuplicate) {
              const matchesActive =
                (responseId && responseId === activeStreamResponseId) ||
                (eventId !== null && eventId === activeStreamEventId) ||
                (Boolean(activeStreamKey) && !activeStreamInterrupted);
              const streamKey = matchesActive
                ? activeStreamKey || makeStreamKey(eventId, responseId)
                : makeStreamKey(eventId, responseId);

              finalizedStreamKeys.add(streamKey);
              emitStreamUpdate({
                text: msgText,
                phase: "final",
                eventId,
                responseId,
                streamKey
              });
              // Preserve legacy callback strictly when onAgentStream is not provided
              if (typeof onAgentStream === "function" && typeof onAgentMessage === "function") {
                onAgentMessage(msgText, { eventId, responseId, finalizedStream: true, streamKey });
              }
              resetActiveStream();
            }
          }
        },
        // Primary real-time streaming path: displays text chunks immediately as
        // ElevenLabs emits agent_chat_response_part ("start" | "delta" | "stop"),
        // without waiting for agent_response or audio completion!
        onAgentChatResponsePart: (part) => {
          if (myGeneration !== sessionGeneration || !part) return;
          const type = part.type;
          const chunk = typeof part.text === "string" ? part.text : "";
          const eventId = part.event_id ?? null;
          const responseId = part.response_id || null;
          const key = makeStreamKey(eventId, responseId);

          // Ignore late chunks from an already-finalized or older turn
          if (finalizedStreamKeys.has(key)) return;
          if (
            typeof eventId === "number" &&
            lastAcceptedAgentEventId >= 0 &&
            eventId < lastAcceptedAgentEventId
          ) {
            return;
          }
          if (activeStreamInterrupted && key === activeStreamKey) return;

          if (type === "start") {
            // Upgrade an existing tentative bubble in-place instead of creating a duplicate
            if (activeStreamKey && !activeStreamHasParts && !activeStreamInterrupted) {
              activeStreamEventId = eventId;
              activeStreamResponseId = responseId;
            } else {
              activeStreamKey = key;
              activeStreamEventId = eventId;
              activeStreamResponseId = responseId;
            }
            activeStreamText = chunk;
            activeStreamHasParts = true;
            activeStreamInterrupted = false;
            if (typeof eventId === "number" && eventId > lastAcceptedAgentEventId) {
              lastAcceptedAgentEventId = eventId;
            }
          } else if (type === "delta") {
            if (!chunk) return;
            if (activeStreamKey !== key) {
              if (activeStreamKey && !activeStreamHasParts && !activeStreamInterrupted) {
                activeStreamEventId = eventId;
                activeStreamResponseId = responseId;
                activeStreamText = chunk;
              } else {
                activeStreamKey = key;
                activeStreamEventId = eventId;
                activeStreamResponseId = responseId;
                activeStreamText = chunk;
                activeStreamInterrupted = false;
              }
              if (typeof eventId === "number" && eventId > lastAcceptedAgentEventId) {
                lastAcceptedAgentEventId = eventId;
              }
            } else {
              activeStreamText += chunk;
            }
            activeStreamHasParts = true;
          } else if (type === "stop") {
            if (chunk && activeStreamKey === key) {
              activeStreamText += chunk;
            }
            if (!activeStreamText) return;
          } else {
            return;
          }

          // Country-switch stale suppression for streaming chunks too!
          if (audioMutedForSwitch && activeIntroCountryName) {
            const lower = activeStreamText.toLowerCase();
            const targetLower = activeIntroCountryName.toLowerCase();
            if (lower.includes(targetLower) || sawPostIntroTurnBreak) {
              setAgentAudioMuted(false);
              sawPostIntroTurnBreak = false;
            } else if (Date.now() - introDispatchTs < 2600) {
              return;
            } else {
              setAgentAudioMuted(false);
              sawPostIntroTurnBreak = false;
            }
          }

          if (!activeStreamText) return;
          awaitingAgentReply = false;
          emitStreamUpdate({
            text: activeStreamText,
            phase: type === "stop" ? "stop" : type === "start" ? "start" : "delta",
            eventId: activeStreamEventId,
            responseId: activeStreamResponseId,
            streamKey: activeStreamKey
          });
        },
        // Early fallback: some agent configs emit internal_tentative_agent_response
        // via onDebug before agent_response arrives (and without chat_response_part).
        onDebug: (info) => {
          if (myGeneration !== sessionGeneration || !info) return;
          if (info.type !== "tentative_agent_response") return;
          if (activeStreamHasParts || activeStreamInterrupted) return;
          const tentativeText =
            typeof info.response === "string" ? info.response.trim() : "";
          if (!tentativeText) return;

          if (audioMutedForSwitch && activeIntroCountryName) {
            const lower = tentativeText.toLowerCase();
            const targetLower = activeIntroCountryName.toLowerCase();
            if (lower.includes(targetLower) || sawPostIntroTurnBreak) {
              setAgentAudioMuted(false);
              sawPostIntroTurnBreak = false;
            } else if (Date.now() - introDispatchTs < 2600) {
              return;
            } else {
              setAgentAudioMuted(false);
              sawPostIntroTurnBreak = false;
            }
          }

          if (!activeStreamKey) {
            activeStreamKey = makeStreamKey(null, null);
          }
          activeStreamText = tentativeText;
          awaitingAgentReply = false;
          emitStreamUpdate({
            text: tentativeText,
            phase: "tentative",
            eventId: activeStreamEventId,
            responseId: activeStreamResponseId,
            streamKey: activeStreamKey
          });
        },
        onAgentResponseCorrection: (correction) => {
          if (myGeneration !== sessionGeneration || !correction) return;
          if (typeof onAgentCorrection === "function" && correction.corrected_agent_response) {
            onAgentCorrection({
              eventId: correction.event_id,
              original: correction.original_agent_response || "",
              corrected: String(correction.corrected_agent_response)
            });
          }
        },
        onAgentTyping: () => {
          if (myGeneration !== sessionGeneration) return;
          if (voiceState !== VOICE_STATES.SPEAKING) {
            setVoiceState(VOICE_STATES.THINKING, "Thinking...");
          }
        },
        onInterruption: () => {
          if (myGeneration !== sessionGeneration) return;
          if (audioMutedForSwitch) {
            sawPostIntroTurnBreak = true;
          }
          // Freeze the interrupted stream so late chunks cannot append into the next response
          if (activeStreamKey) {
            finalizedStreamKeys.add(activeStreamKey);
          }
          activeStreamInterrupted = true;
          resetActiveStream();
          awaitingAgentReply = false;
          setVoiceState(VOICE_STATES.LISTENING, "Listening...");
        },
        onVadScore: ({ vadScore }) => {
          if (myGeneration !== sessionGeneration) return;
          if (typeof onVadScore === "function" && Number.isFinite(vadScore)) {
            onVadScore(vadScore);
          }
          // If the child speaks again clearly after a finalized turn before agent audio starts,
          // accurately reflect that Exploro is back to listening to them.
          if (
            awaitingAgentReply &&
            vadScore > 0.72 &&
            Date.now() - lastUserMessageTs > 1200 &&
            voiceState === VOICE_STATES.THINKING
          ) {
            awaitingAgentReply = false;
            setVoiceState(VOICE_STATES.LISTENING, "Listening...");
          }
        }
      });

      // Handle user ending session while startSession() was resolving
      if (myGeneration !== sessionGeneration) {
        releasePermissionStream();
        if (activeSession && typeof activeSession.endSession === "function") {
          await withTimeout(activeSession.endSession(), END_SESSION_TIMEOUT_MS).catch(() => {});
        }
        return false;
      }

      conversation = activeSession;
      isStarting = false;
      releasePermissionStream();

      // Re-sync context in case the child changed country while connecting
      sendGameContextUpdate(true);
      return true;
    } catch (err) {
      if (myGeneration !== sessionGeneration) return false;
      console.warn("[Exploro Voice] Failed to start session:", err);
      clearSessionRefs();

      const errMsg = String((err && err.message) || "").toLowerCase();
      if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
        const friendly = getFriendlyMicError(err);
        reportError(friendly.code, friendly.message);
      } else if (errMsg.includes("timeout")) {
        reportError("CONNECTION_TIMEOUT", "Exploro took too long to join. Please tap Talk to try again!");
      } else if (errMsg.includes("network") || errMsg.includes("websocket") || errMsg.includes("ice")) {
        reportError("NETWORK_ERROR", "Couldn't connect right now. Check your internet and tap Talk again!");
      } else {
        reportError("CONNECTION_FAILED", "Couldn't start our voice chat just now. Tap Talk to try again!");
      }
      return false;
    }
  }

  function scheduleReconnect() {
    if (userEndedSession || reconnectTimer || reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      return false;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      reportError(
        "OFFLINE",
        "You look offline right now! Check your internet and tap Start Talking to reconnect."
      );
      return false;
    }

    const attempt = reconnectAttempts + 1;
    const delayMs = RECONNECT_DELAYS_MS[reconnectAttempts] || 3500;
    reconnectAttempts = attempt;
    if (typeof onReconnecting === "function") {
      onReconnecting({ attempt, maxAttempts: MAX_RECONNECT_ATTEMPTS });
    }
    setVoiceState(VOICE_STATES.CONNECTING, "Exploro is getting ready...");

    reconnectTimer = setTimeout(async () => {
      reconnectTimer = null;
      if (userEndedSession || conversation || isStarting || isStopping) return;

      const perm = await queryMicrophonePermission();
      if (userEndedSession || conversation || isStarting || isStopping) return;
      if (perm !== "granted") {
        reportError(
          "DISCONNECTED",
          "Oops! We lost our connection. Tap Start Talking to allow your microphone and reconnect!"
        );
        return;
      }

      const ok = await start({ isAutoStart: true, isReconnect: true });
      if (!ok && !userEndedSession && voiceState !== VOICE_STATES.ERROR) {
        reportError(
          "DISCONNECTED",
          "Oops! Couldn't reconnect right now. Tap Start Talking to try again!"
        );
      }
    }, delayMs);
    return true;
  }

  /**
   * Runs at most once per page load. Checks microphone permission without
   * prompting: if already granted and online, automatically starts the single
   * WebRTC session; otherwise leaves Exploro in IDLE and informs the UI.
   */
  async function autoInitialize() {
    if (autoInitAttempted) {
      return { started: false, skipped: true, permission: "unknown" };
    }
    autoInitAttempted = true;

    const permission = await queryMicrophonePermission();
    if (
      permission === "granted" &&
      (typeof navigator === "undefined" || navigator.onLine !== false) &&
      getConversationSdk() &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function"
    ) {
      const started = await start({ isAutoStart: true });
      if (typeof onAutoInitResult === "function") {
        onAutoInitResult({ started, permission });
      }
      return { started, permission };
    }

    if (typeof onAutoInitResult === "function") {
      onAutoInitResult({ started: false, permission });
    }
    return { started: false, permission };
  }

  async function stop() {
    userEndedSession = true;
    clearReconnectTimer();
    removeAudioUnlockListeners();
    reconnectAttempts = 0;

    if (isStopping) return;
    const hadAnything = Boolean(conversation || isStarting || fetchController || permissionStream);
    if (!hadAnything) {
      if (voiceState !== VOICE_STATES.IDLE) {
        setVoiceState(VOICE_STATES.IDLE, "");
      }
      return;
    }

    isStopping = true;
    sessionGeneration += 1;
    const active = conversation;
    conversation = null;
    isStarting = false;
    awaitingAgentReply = false;
    lastContextSignature = "";
    abortTokenFetch();
    releasePermissionStream();

    try {
      if (active && typeof active.endSession === "function") {
        await withTimeout(active.endSession(), END_SESSION_TIMEOUT_MS);
      }
    } catch (err) {
      console.warn("[Exploro Voice] Cleanup warning:", err);
    } finally {
      releasePermissionStream();
      setMusicDuck(false);
      isStopping = false;
      setVoiceState(VOICE_STATES.IDLE, "");
    }
  }

  function sendGameContextUpdate(force = false) {
    if (!conversation || typeof conversation.sendContextualUpdate !== "function") {
      return false;
    }
    if (typeof conversation.isOpen === "function" && !conversation.isOpen()) {
      return false;
    }

    const snapshot = contextStore.getSnapshot(
      activeHintText ? { activeHint: activeHintText } : {}
    );

    if (!contextStore.shouldSync(snapshot, force) && snapshot.signature === lastContextSignature) {
      return false;
    }

    try {
      conversation.sendContextualUpdate(snapshot.summary);
      lastContextSignature = snapshot.signature;
      contextStore.markSynced(snapshot);
      return true;
    } catch (_err) {
      return false;
    }
  }

  async function sendTextMessage(rawText) {
    const text = typeof rawText === "string" ? rawText.trim() : "";
    if (!text) {
      return {
        ok: false,
        code: "EMPTY_MESSAGE",
        message: "Type something to Exploro first!"
      };
    }

    if (voiceState === VOICE_STATES.CONNECTING || isStarting) {
      return {
        ok: false,
        code: "CONNECTING",
        message: "Hold on! Exploro is still connecting..."
      };
    }

    if (
      !conversation ||
      voiceState === VOICE_STATES.IDLE ||
      voiceState === VOICE_STATES.ERROR ||
      isStopping
    ) {
      return {
        ok: false,
        code: "NO_ACTIVE_SESSION",
        message: "Tap Talk first to start a conversation with Exploro!"
      };
    }

    if (typeof conversation.isOpen === "function" && !conversation.isOpen()) {
      clearSessionRefs();
      setVoiceState(VOICE_STATES.IDLE, "");
      return {
        ok: false,
        code: "SESSION_CLOSED",
        message: "Our conversation ended. Tap Talk to start a new one!"
      };
    }

    if (typeof conversation.sendUserMessage !== "function") {
      return {
        ok: false,
        code: "UNSUPPORTED",
        message: "Text messages aren't available right now. Try speaking to Exploro!"
      };
    }

    if (isSendingText) {
      return {
        ok: false,
        code: "BUSY",
        message: "Still sending your last message!"
      };
    }

    const now = Date.now();
    if (lastSentText && text.toLowerCase() === lastSentText.toLowerCase() && now - lastSentTextTs < 700) {
      return {
        ok: false,
        code: "DUPLICATE",
        message: "I already got that message!"
      };
    }

    isSendingText = true;
    const myGeneration = sessionGeneration;
    try {
      // Ensure any previous country switch mute is cleared for explicit user messages
      cancelPendingCountryIntro({ restoreAudio: true });
      // Ensure latest country/screen/quiz context is attached before the agent answers
      sendGameContextUpdate();

      // Record before dispatch so fast echo transcripts deduplicate cleanly
      resetActiveStream();
      lastSentText = text;
      lastSentTextTs = Date.now();

      conversation.sendUserMessage(text);

      if (myGeneration === sessionGeneration && conversation) {
        awaitingAgentReply = true;
        lastUserMessageTs = Date.now();
        setVoiceState(VOICE_STATES.THINKING, "Thinking...");
      }
      return { ok: true, text };
    } catch (err) {
      console.warn("[Exploro Voice] Failed to send text message:", err);
      lastSentText = "";
      lastSentTextTs = 0;
      return {
        ok: false,
        code: "SEND_FAILED",
        message: "Oops! I couldn't send that message. Please check your connection and try again!"
      };
    } finally {
      isSendingText = false;
    }
  }

  /**
   * Triggers a live AI tour-guide introduction for any selected country using
   * the EXISTING ElevenLabs WebRTC session. Debounces rapid switches and mutes
   * trailing audio from the previous country so intros never overlap.
   */
  function requestCountryIntro(country, { immediate = false, onDispatched } = {}) {
    if (!country || !country.id || !country.name) {
      return { ok: false, code: "INVALID_COUNTRY" };
    }
    if (
      !conversation ||
      (typeof conversation.isOpen === "function" && !conversation.isOpen()) ||
      voiceState === VOICE_STATES.IDLE ||
      voiceState === VOICE_STATES.ERROR ||
      voiceState === VOICE_STATES.CONNECTING ||
      isStopping
    ) {
      return { ok: false, code: "NO_ACTIVE_SESSION" };
    }
    if (typeof conversation.sendUserMessage !== "function") {
      return { ok: false, code: "UNSUPPORTED" };
    }

    // Deduplicate rapid repeated clicks on the exact same country
    if (
      lastDispatchedIntroId === country.id &&
      Date.now() - lastDispatchedIntroTs < 2000 &&
      !immediate
    ) {
      return { ok: false, code: "DUPLICATE" };
    }

    // Cancel any earlier queued country intro immediately
    if (countryIntroTimer) {
      clearTimeout(countryIntroTimer);
      countryIntroTimer = null;
    }

    // Mute trailing audio ONLY if Exploro is already speaking or an earlier intro was actually dispatched
    const switchingWhileSpeaking =
      voiceState === VOICE_STATES.SPEAKING ||
      Boolean(lastDispatchedIntroId && lastDispatchedIntroId !== country.id);
    if (switchingWhileSpeaking) {
      setAgentAudioMuted(true);
    }

    pendingIntroCountryId = country.id;
    activeIntroCountryId = country.id;
    activeIntroCountryName = country.name;
    sawPostIntroTurnBreak = !switchingWhileSpeaking;
    const myGeneration = sessionGeneration;
    const targetCountryId = country.id;

    const dispatch = () => {
      countryIntroTimer = null;
      if (myGeneration !== sessionGeneration || pendingIntroCountryId !== targetCountryId) {
        return false;
      }
      if (!conversation || (typeof conversation.isOpen === "function" && !conversation.isOpen())) {
        setAgentAudioMuted(false);
        return false;
      }

      const countries = typeof getCountries === "function" ? getCountries() : [];
      const latestCountry = countries.find((c) => c.id === targetCountryId) || country;
      const prompt = buildCountryIntroPrompt(latestCountry);

      try {
        // Always push updated country context right before requesting the introduction
        resetActiveStream();
        sendGameContextUpdate(true);
        lastSentPromptText = prompt;
        lastSentPromptTs = Date.now();
        lastDispatchedIntroId = latestCountry.id;
        lastDispatchedIntroTs = Date.now();
        introDispatchTs = Date.now();
        awaitingAgentReply = true;
        lastUserMessageTs = Date.now();
        sawPostIntroTurnBreak = !switchingWhileSpeaking;
        if (!switchingWhileSpeaking) {
          setAgentAudioMuted(false);
        }

        conversation.sendUserMessage(prompt);
        setVoiceState(VOICE_STATES.THINKING, "Thinking...");
        if (typeof onDispatched === "function") {
          onDispatched(latestCountry);
        }
        return true;
      } catch (err) {
        console.warn("[Exploro Voice] Failed to request country intro:", err);
        setAgentAudioMuted(false);
        return false;
      } finally {
        if (pendingIntroCountryId === targetCountryId) {
          pendingIntroCountryId = "";
        }
      }
    };

    if (immediate) {
      const sent = dispatch();
      return { ok: sent, immediate: true };
    }

    setVoiceState(VOICE_STATES.THINKING, "Thinking...");
    countryIntroTimer = setTimeout(dispatch, COUNTRY_INTRO_DEBOUNCE_MS);
    return { ok: true, queued: true };
  }

  /**
   * Sends the game's actual generated hint through the EXISTING ElevenLabs
   * WebRTC session with duplicate-click protection and zero overlapping audio.
   */
  function requestHintSpeech(hintText, { onDispatched } = {}) {
    const cleanHint = typeof hintText === "string" ? hintText.trim() : "";
    if (!cleanHint) {
      return { ok: false, code: "EMPTY_HINT" };
    }
    if (
      !conversation ||
      (typeof conversation.isOpen === "function" && !conversation.isOpen()) ||
      voiceState === VOICE_STATES.IDLE ||
      voiceState === VOICE_STATES.ERROR ||
      voiceState === VOICE_STATES.CONNECTING ||
      isStopping
    ) {
      return { ok: false, code: "NO_ACTIVE_SESSION" };
    }
    if (typeof conversation.sendUserMessage !== "function") {
      return { ok: false, code: "UNSUPPORTED" };
    }

    const baseCtx = typeof getGameContext === "function" ? getGameContext() : { screen: "welcome" };
    const hintKey = `${baseCtx.screen || ""}|${baseCtx.quizQuestion?.question || ""}|${cleanHint}`;
    const now = Date.now();

    // Prevent spam clicks or overlapping duplicate hint audio
    if (
      (hintKey === lastHintKey && now - lastHintTs < HINT_DUPLICATE_COOLDOWN_MS) ||
      (voiceState === VOICE_STATES.THINKING && now - lastHintTs < 1200) ||
      (voiceState === VOICE_STATES.SPEAKING && hintKey === lastHintKey && now - lastHintTs < 5000)
    ) {
      return { ok: false, code: "DUPLICATE" };
    }

    // Cancel any queued country intro so hints never collide with country audio
    cancelPendingCountryIntro({ restoreAudio: true });

    activeHintText = cleanHint;
    contextStore.recordInteraction("hint_clicked", { hint: cleanHint });
    const ctxWithHint = { ...baseCtx, activeHint: cleanHint };
    const prompt = buildHintAssistantPrompt(cleanHint, ctxWithHint);

    try {
      // Push updated context including activeHint so follow-up questions know the clue
      const snapshot = contextStore.getSnapshot({
        activeHint: cleanHint,
        lastInteraction: "hint_clicked"
      });
      lastContextSignature = snapshot.signature;
      contextStore.markSynced(snapshot);
      if (typeof conversation.sendContextualUpdate === "function") {
        conversation.sendContextualUpdate(snapshot.summary);
      }

      resetActiveStream();
      lastSentPromptText = prompt;
      lastSentPromptTs = now;
      lastHintKey = hintKey;
      lastHintTs = now;
      awaitingAgentReply = true;
      lastUserMessageTs = now;

      conversation.sendUserMessage(prompt);
      setVoiceState(VOICE_STATES.THINKING, "Thinking...");
      if (typeof onDispatched === "function") {
        onDispatched(cleanHint);
      }
      return { ok: true, hint: cleanHint };
    } catch (err) {
      console.warn("[Exploro Voice] Failed to request hint speech:", err);
      return { ok: false, code: "SEND_FAILED" };
    }
  }

  function resetActiveHint() {
    activeHintText = "";
    lastHintKey = "";
    lastHintTs = 0;
    contextStore.clearActiveHint();
  }

  function recordInteraction(type, detail = {}) {
    contextStore.recordInteraction(type, detail);
  }

  function getContextSnapshot() {
    return contextStore.getSnapshot(activeHintText ? { activeHint: activeHintText } : {});
  }

  function notifyUserActivity() {
    if (!conversation || typeof conversation.sendUserActivity !== "function") return;
    if (typeof conversation.isOpen === "function" && !conversation.isOpen()) return;
    try {
      conversation.sendUserActivity();
    } catch (_err) {
      // Non-fatal keepalive hint
    }
  }

  function isActive() {
    return Boolean(
      conversation ||
        isStarting ||
        voiceState === VOICE_STATES.CONNECTING ||
        voiceState === VOICE_STATES.LISTENING ||
        voiceState === VOICE_STATES.THINKING ||
        voiceState === VOICE_STATES.SPEAKING
    );
  }

  return {
    start,
    autoInitialize,
    stop,
    destroy: stop,
    sendTextMessage,
    requestCountryIntro,
    requestHintSpeech,
    resetActiveHint,
    recordInteraction,
    getContextSnapshot,
    cancelPendingCountryIntro,
    notifyUserActivity,
    sendGameContextUpdate,
    wasAutoStarted: () => lastStartWasAuto,
    isActive,
    isConnected: () =>
      Boolean(
        conversation &&
          (typeof conversation.isOpen !== "function" || conversation.isOpen()) &&
          voiceState !== VOICE_STATES.IDLE &&
          voiceState !== VOICE_STATES.ERROR
      ),
    getVoiceState: () => voiceState
  };
}

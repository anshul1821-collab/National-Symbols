/**
 * Symbols of the World — Main Game Engine
 * Clean, modular vanilla JavaScript with Local Storage persistence,
 * sound effects, confetti, and 4 interactive game modes.
 */

(() => {
  "use strict";

  const STORAGE_KEY = "symbolsOfTheWorld_v1";
  const COUNTRIES = window.COUNTRIES_DATA || [];
  const STATUS_META = window.STATUS_META || {};
  const BADGES = window.BADGES_DATA || [];

  const CONTINENTS = ["All", "Asia", "North America", "South America", "Europe", "Africa", "Oceania"];

  const MATCH_CATEGORIES = {
    flags: {
      key: "flags",
      title: "Match the Flags!",
      shortTitle: "Flag",
      prop: "flag",
      badgeId: "flag-master",
      isFlag: true,
      hideSymbolNameBeforeMatch: true
    },
    animals: {
      key: "animals",
      title: "Match the Animals!",
      shortTitle: "Animal",
      prop: "animal",
      badgeId: "animal-expert",
      isFlag: false,
      hideSymbolNameBeforeMatch: false
    },
    birds: {
      key: "birds",
      title: "Match the Birds!",
      shortTitle: "Bird",
      prop: "bird",
      badgeId: "bird-buddy",
      isFlag: false,
      hideSymbolNameBeforeMatch: false
    },
    flowers: {
      key: "flowers",
      title: "Match the Flowers!",
      shortTitle: "Flower",
      prop: "flower",
      badgeId: null,
      isFlag: false,
      hideSymbolNameBeforeMatch: false
    }
  };

  /* ===================================================
     STATE & LOCAL STORAGE
     =================================================== */
  const defaultState = () => ({
    totalScore: 0,
    bestScore: 0,
    exploredCountries: [],
    completedMatches: [],
    completedChallenges: 0,
    bestChallengeScore: 0,
    bestGuessScore: 0,
    badges: [],
    sfxMuted: false,
    musicMuted: true
  });

  let progress = loadProgress();
  let currentScreen = "welcome";
  let screenHistory = [];
  let activeContinent = "All";
  let activeDetailId = null;

  // Match game state
  let matchWrongTimer = null;
  let matchFinishTimer = null;
  let matchState = {
    categoryKey: "flags",
    pairs: [],
    shuffledCountries: [],
    selectedPicId: null,
    selectedCountryId: null,
    matchedIds: new Set(),
    roundScore: 0,
    attempts: 0,
    locked: false
  };

  function clearMatchTimers() {
    if (matchWrongTimer) {
      clearTimeout(matchWrongTimer);
      matchWrongTimer = null;
    }
    if (matchFinishTimer) {
      clearTimeout(matchFinishTimer);
      matchFinishTimer = null;
    }
  }

  // Quiz state (shared engine for Guess the Country & World Challenge)
  let guessState = null;
  let challengeState = null;
  let activeModalId = null;
  let lastAnswerInfo = null;
  let lastResultInfo = null;
  let lastBadgeName = "";

  function toSafeNonNegInt(val) {
    const n = Number(val);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  }

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return defaultState();
      return {
        ...defaultState(),
        ...parsed,
        totalScore: toSafeNonNegInt(parsed.totalScore),
        bestScore: toSafeNonNegInt(parsed.bestScore),
        completedChallenges: toSafeNonNegInt(parsed.completedChallenges),
        bestChallengeScore: toSafeNonNegInt(parsed.bestChallengeScore),
        bestGuessScore: toSafeNonNegInt(parsed.bestGuessScore),
        exploredCountries: Array.isArray(parsed.exploredCountries) ? [...new Set(parsed.exploredCountries)] : [],
        completedMatches: Array.isArray(parsed.completedMatches) ? [...new Set(parsed.completedMatches)] : [],
        badges: Array.isArray(parsed.badges) ? [...new Set(parsed.badges)] : [],
        sfxMuted: Boolean(parsed.sfxMuted),
        musicMuted: parsed.musicMuted === undefined ? true : Boolean(parsed.musicMuted)
      };
    } catch (_err) {
      return defaultState();
    }
  }

  function saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch (_err) {
      // Ignore storage quota/privacy mode errors gracefully
    }
  }

  /* ===================================================
     UTILITY HELPERS
     =================================================== */
  const $ = (id) => document.getElementById(id);

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function pickRandom(arr, count) {
    return shuffle(arr).slice(0, Math.min(count, arr.length));
  }

  function getCountryById(id) {
    return COUNTRIES.find((c) => c.id === id);
  }

  function getStatusPillHtml(symbol) {
    if (!symbol) return "";
    const meta = STATUS_META[symbol.status] || STATUS_META.official;
    const text = symbol.statusLabel || meta.label;
    return `<span class="status-pill ${meta.pillClass}">${meta.icon} ${escapeHtml(text)}</span>`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /* ===================================================
     AUDIO ENGINE (No autoplay before user interaction!)
     =================================================== */
  const soundFiles = {
    click: "assets/sounds/click.wav",
    pop: "assets/sounds/pop.wav",
    correct: "assets/sounds/correct.wav",
    wrong: "assets/sounds/wrong.wav",
    unlock: "assets/sounds/unlock.wav",
    fanfare: "assets/sounds/fanfare.wav"
  };

  let audioUnlocked = false;
  const sfxPool = {};
  let bgMusic = null;
  let musicDucked = false;

  function initAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    Object.entries(soundFiles).forEach(([key, src]) => {
      const a = new Audio(src);
      a.preload = "auto";
      a.volume = key === "click" ? 0.45 : 0.65;
      sfxPool[key] = a;
    });
    bgMusic = new Audio("assets/sounds/bg-music.wav");
    bgMusic.loop = true;
    bgMusic.volume = 0.22;
    syncMusicPlayback();
  }

  function playSound(name) {
    if (!audioUnlocked || progress.sfxMuted) return;
    const base = sfxPool[name];
    if (!base) return;
    try {
      const clone = base.cloneNode();
      clone.volume = base.volume;
      clone.play().catch(() => {});
    } catch (_err) {
      // Ignore blocked audio playback
    }
  }

  function syncMusicPlayback() {
    if (!bgMusic) return;
    if (!progress.musicMuted && audioUnlocked && !musicDucked) {
      bgMusic.play().catch(() => {});
    } else {
      bgMusic.pause();
    }
  }

  // Allow Exploro's live voice chat to politely pause background music while talking
  window.worldAudioControl = {
    setMusicDucked(ducked) {
      musicDucked = Boolean(ducked);
      syncMusicPlayback();
    }
  };

  function updateAudioButtons() {
    const sfxOn = !progress.sfxMuted;
    const musicOn = !progress.musicMuted;

    const sfxBtnIds = ["btn-toggle-sfx", "btn-welcome-sfx"];
    const sfxIcons = ["sfx-icon", "welcome-sfx-icon"];
    sfxBtnIds.forEach((id, idx) => {
      const btn = $(id);
      if (btn) {
        btn.setAttribute("aria-pressed", String(sfxOn));
        btn.title = sfxOn ? "Sounds On" : "Sounds Off";
      }
      const ic = $(sfxIcons[idx]);
      if (ic) ic.textContent = sfxOn ? "🔊" : "🔇";
    });

    const musicBtnIds = ["btn-toggle-music", "btn-welcome-music"];
    const slashIds = ["music-slash", "welcome-music-slash"];
    musicBtnIds.forEach((id, idx) => {
      const btn = $(id);
      if (btn) {
        btn.setAttribute("aria-pressed", String(musicOn));
        btn.title = musicOn ? "Music On" : "Music Off";
      }
      const sl = $(slashIds[idx]);
      if (sl) sl.classList.toggle("is-hidden", musicOn);
    });
  }

  function toggleSfx() {
    initAudio();
    progress.sfxMuted = !progress.sfxMuted;
    saveProgress();
    updateAudioButtons();
    if (!progress.sfxMuted) playSound("click");
  }

  function toggleMusic() {
    initAudio();
    progress.musicMuted = !progress.musicMuted;
    saveProgress();
    updateAudioButtons();
    syncMusicPlayback();
    playSound("click");
  }

  /* ===================================================
     CONFETTI CELEBRATION CANVAS
     =================================================== */
  const confettiCanvas = $("confetti-canvas");
  const confettiCtx = confettiCanvas ? confettiCanvas.getContext("2d") : null;
  let confettiParticles = [];
  let confettiRaf = null;

  function fireConfetti(count = 95) {
    if (!confettiCanvas || !confettiCtx) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;

    const palette = ["#65C7F2", "#FFD166", "#A8E6CF", "#FF8A80", "#CDB4DB", "#2EC27E"];
    for (let i = 0; i < count; i++) {
      confettiParticles.push({
        x: Math.random() * confettiCanvas.width,
        y: -16 - Math.random() * 140,
        vx: (Math.random() - 0.5) * 6.5,
        vy: 3.2 + Math.random() * 4.8,
        size: 7 + Math.random() * 7,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.25,
        color: palette[i % palette.length],
        shape: Math.random() > 0.45 ? "rect" : "circle",
        life: 140 + Math.random() * 80
      });
    }

    if (!confettiRaf) animateConfetti();
  }

  function animateConfetti() {
    confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    confettiParticles = confettiParticles.filter((p) => p.life > 0 && p.y < confettiCanvas.height + 30);

    confettiParticles.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.06;
      p.rot += p.vrot;
      p.life -= 1;

      confettiCtx.save();
      confettiCtx.translate(p.x, p.y);
      confettiCtx.rotate(p.rot);
      confettiCtx.globalAlpha = Math.min(1, p.life / 35);
      confettiCtx.fillStyle = p.color;
      if (p.shape === "rect") {
        confettiCtx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      } else {
        confettiCtx.beginPath();
        confettiCtx.arc(0, 0, p.size / 2.2, 0, Math.PI * 2);
        confettiCtx.fill();
      }
      confettiCtx.restore();
    });

    if (confettiParticles.length > 0) {
      confettiRaf = requestAnimationFrame(animateConfetti);
    } else {
      confettiRaf = null;
      confettiCtx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    }
  }

  window.addEventListener("resize", () => {
    if (confettiCanvas && confettiRaf) {
      confettiCanvas.width = window.innerWidth;
      confettiCanvas.height = window.innerHeight;
    }
  });

  /* ===================================================
     BADGES & REWARDS
     =================================================== */
  let toastQueue = [];
  let toastShowing = false;

  function addPoints(pts) {
    progress.totalScore += pts;
    saveProgress();
    updateHud();
  }

  function updateBestScore(roundScore) {
    if (roundScore > progress.bestScore) {
      progress.bestScore = roundScore;
      saveProgress();
    }
    updateHud();
  }

  function unlockBadge(badgeId) {
    if (progress.badges.includes(badgeId)) return false;
    const badge = BADGES.find((b) => b.id === badgeId);
    if (!badge) return false;
    progress.badges.push(badgeId);
    lastBadgeName = badge.name;
    saveProgress();
    updateHud();
    renderDashboardBadges();
    queueBadgeToast(badge);
    emitCompanion("BADGE_UNLOCKED", { id: badge.id, name: badge.name });
    return true;
  }

  function queueBadgeToast(badge) {
    toastQueue.push(badge);
    if (!toastShowing) showNextToast();
  }

  function showNextToast() {
    if (toastQueue.length === 0) {
      toastShowing = false;
      return;
    }
    toastShowing = true;
    const badge = toastQueue.shift();
    const toast = $("badge-toast");
    $("badge-toast-icon").textContent = badge.icon;
    $("badge-toast-title").textContent = "Badge Unlocked!";
    $("badge-toast-sub").textContent = badge.name;
    toast.hidden = false;
    playSound("unlock");
    fireConfetti(55);

    setTimeout(() => {
      toast.hidden = true;
      setTimeout(showNextToast, 260);
    }, 2800);
  }

  function updateHud() {
    $("hud-score").textContent = String(progress.totalScore);
    $("hud-badges").textContent = `${progress.badges.length}/${BADGES.length}`;

    // Dashboard counters
    $("dash-explored-count").textContent = `${progress.exploredCountries.length}/${COUNTRIES.length}`;
    $("dash-best-score").textContent = String(progress.bestScore);
    $("dash-matches-count").textContent = `${progress.completedMatches.length}/4`;
    $("dash-total-points").textContent = String(progress.totalScore);

    const exploreTag = $("tag-explore");
    if (exploreTag) {
      exploreTag.textContent =
        progress.exploredCountries.length > 0
          ? `${progress.exploredCountries.length}/${COUNTRIES.length} Explored`
          : `${COUNTRIES.length} Countries`;
    }
    const matchTag = $("tag-match");
    if (matchTag) {
      matchTag.textContent =
        progress.completedMatches.length > 0
          ? `${progress.completedMatches.length}/4 Completed`
          : "4 Categories";
    }
    const guessTag = $("tag-guess");
    if (guessTag) {
      guessTag.textContent =
        progress.bestGuessScore > 0 ? `Best: ${progress.bestGuessScore}` : "Quick Quiz";
    }
    const challengeTag = $("tag-challenge");
    if (challengeTag) {
      challengeTag.textContent =
        progress.bestChallengeScore > 0 ? `Best: ${progress.bestChallengeScore}` : "10 Questions";
    }

    // Match menu done pills
    ["flags", "animals", "birds", "flowers"].forEach((key) => {
      const pill = $(`match-done-${key}`);
      if (pill) pill.hidden = !progress.completedMatches.includes(key);
    });
  }

  function renderDashboardBadges() {
    const row = $("dashboard-badges-row");
    if (!row) return;
    row.innerHTML = BADGES.map((b) => {
      const earned = progress.badges.includes(b.id);
      return `
        <div class="badge-mini ${earned ? "is-earned" : ""}" title="${escapeHtml(b.description)}">
          <span class="badge-mini-icon" aria-hidden="true">${b.icon}</span>
          <span class="badge-mini-name">${escapeHtml(b.name)}</span>
        </div>
      `;
    }).join("");
  }

  function renderBadgesModal() {
    $("modal-total-score").textContent = String(progress.totalScore);
    $("modal-best-score").textContent = String(progress.bestScore);
    $("modal-explored-count").textContent = `${progress.exploredCountries.length}/${COUNTRIES.length}`;
    $("modal-challenges-count").textContent = String(progress.completedChallenges);

    $("modal-badges-grid").innerHTML = BADGES.map((b) => {
      const earned = progress.badges.includes(b.id);
      return `
        <div class="badge-tile ${earned ? "is-earned" : ""}">
          <div class="badge-tile-icon" aria-hidden="true">${b.icon}</div>
          <h4>${escapeHtml(b.name)}</h4>
          <p>${escapeHtml(b.description)}</p>
          <span class="badge-state-pill">${earned ? "✓ Earned!" : "Locked"}</span>
        </div>
      `;
    }).join("");

    $("reset-confirm-box").hidden = true;
    $("btn-reset-progress").hidden = false;
  }

  /* ===================================================
     SCREEN NAVIGATION
     =================================================== */
  const SCREEN_MAP = {
    welcome: "screen-welcome",
    dashboard: "screen-dashboard",
    explore: "screen-explore",
    "country-detail": "screen-country-detail",
    "match-menu": "screen-match-menu",
    "match-game": "screen-match-game",
    guess: "screen-guess",
    challenge: "screen-challenge"
  };

  function showScreen(name, pushHistory = true) {
    if (name !== "match-game") clearMatchTimers();
    if (name !== currentScreen) {
      lastAnswerInfo = null;
      lastResultInfo = null;
    }
    if (pushHistory && currentScreen && currentScreen !== name) {
      screenHistory.push(currentScreen);
    }

    Object.entries(SCREEN_MAP).forEach(([key, domId]) => {
      const el = $(domId);
      if (!el) return;
      if (key === name) {
        el.hidden = false;
        el.classList.remove("is-active");
        // Trigger reflow for clean pop-in transition
        void el.offsetWidth;
        el.classList.add("is-active");
      } else {
        el.hidden = true;
        el.classList.remove("is-active");
      }
    });

    currentScreen = name;
    document.body.classList.toggle("is-quiz-screen", name === "guess" || name === "challenge");
    const header = $("app-header");
    header.hidden = name === "welcome";

    // Contextual back label
    const backBtn = $("btn-header-back");
    const backLabel = backBtn.querySelector(".btn-back-label");
    if (name === "dashboard") {
      backLabel.textContent = "Welcome";
    } else if (name === "country-detail") {
      backLabel.textContent = "Countries";
    } else if (name === "match-game") {
      backLabel.textContent = "Categories";
    } else {
      backLabel.textContent = "Home";
    }

    updateHud();
    if (name === "dashboard") renderDashboardBadges();
    if (window.welcomeEarth && typeof window.welcomeEarth.setMode === "function") {
      const earthMode =
        name === "welcome"
          ? "welcome"
          : name === "dashboard"
          ? "dashboard"
          : name === "explore" || name === "country-detail"
          ? "explore"
          : "off";
      window.welcomeEarth.setMode(earthMode, { detailOpen: name === "country-detail" });
    } else if (window.welcomeEarth && typeof window.welcomeEarth.setActive === "function") {
      window.welcomeEarth.setActive(name === "welcome");
    } else {
      document.body.classList.toggle("is-welcome-space", name === "welcome");
      document.body.classList.toggle("is-hub-space", name === "dashboard");
    }
    emitCompanion("SCREEN_CHANGED", { screen: name });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleBack() {
    playSound("click");
    switch (currentScreen) {
      case "country-detail":
        activeDetailId = null;
        if (window.welcomeEarth) {
          if (activeContinent && activeContinent !== "All" && typeof window.welcomeEarth.focusContinent === "function") {
            window.welcomeEarth.focusContinent(activeContinent);
          } else if (typeof window.welcomeEarth.clearSelection === "function") {
            window.welcomeEarth.clearSelection();
          }
        }
        renderCountriesGrid();
        showScreen("explore", false);
        break;
      case "match-game":
        showScreen("match-menu", false);
        break;
      case "explore":
      case "match-menu":
      case "guess":
      case "challenge":
        showScreen("dashboard", false);
        break;
      case "dashboard":
        showScreen("welcome", false);
        break;
      default:
        showScreen("dashboard", false);
    }
  }

  function navigateToMode(mode) {
    initAudio();
    playSound("pop");
    if (mode === "explore") {
      activeContinent = "All";
      activeDetailId = null;
      if (window.welcomeEarth && typeof window.welcomeEarth.clearSelection === "function") {
        window.welcomeEarth.clearSelection();
      }
      renderContinentFilters();
      renderCountriesGrid();
      showScreen("explore");
    } else if (mode === "match-menu") {
      updateHud();
      showScreen("match-menu");
    } else if (mode === "guess") {
      startGuessGame();
      showScreen("guess");
    } else if (mode === "challenge") {
      startWorldChallenge();
      showScreen("challenge");
    }
  }

  /* ===================================================
     MODE 1: EXPLORE COUNTRIES & DETAIL PASSPORT
     =================================================== */
  function renderContinentFilters() {
    const container = $("continent-filters");
    container.innerHTML = CONTINENTS.map((cont) => {
      const active = cont === activeContinent;
      return `
        <button class="filter-pill ${active ? "is-active" : ""}" type="button" data-continent="${escapeHtml(cont)}">
          ${escapeHtml(cont)}
        </button>
      `;
    }).join("");

    container.querySelectorAll(".filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        playSound("click");
        activeContinent = btn.dataset.continent;
        activeDetailId = null;
        renderContinentFilters();
        renderCountriesGrid();
        if (window.welcomeEarth && typeof window.welcomeEarth.focusContinent === "function") {
          window.welcomeEarth.focusContinent(activeContinent);
        }
        emitCompanion("CONTINENT_SELECTED", { continent: activeContinent });
      });
    });
  }

  function renderCountriesGrid() {
    const grid = $("countries-grid");
    const list =
      activeContinent === "All"
        ? COUNTRIES
        : COUNTRIES.filter((c) => c.continent === activeContinent);

    grid.innerHTML = list
      .map((c) => {
        const visited = progress.exploredCountries.includes(c.id);
        const selected = activeDetailId === c.id && currentScreen === "country-detail";
        return `
          <button
            class="country-card ${selected ? "is-selected" : ""}"
            type="button"
            data-country-id="${escapeHtml(c.id)}"
            style="background: linear-gradient(180deg, #ffffff 42%, ${c.cardBg} 100%);"
          >
            ${visited ? `<span class="country-visited-pill">✓ Visited</span>` : ""}
            <div class="country-flag-frame">
              <img src="${c.flag.image}" alt="Flag of ${escapeHtml(c.name)}" />
            </div>
            <h3 class="country-card-name">${escapeHtml(c.name)}</h3>
            <span class="continent-pill">${escapeHtml(c.continent)}</span>
          </button>
        `;
      })
      .join("");

    grid.querySelectorAll(".country-card").forEach((card) => {
      card.addEventListener("click", () => {
        playSound("pop");
        openCountryDetail(card.dataset.countryId);
      });
    });
  }

  function getSymbolMedia(countryId, prop, sym) {
    if (!sym || sym.status === "none") return null;
    const entry = (window.SYMBOL_PHOTOS || {})[`${countryId}-${prop}`];
    if (entry && entry.photo) {
      return {
        src: entry.photo,
        fallback: entry.fallback || sym.image,
        alt: entry.alt || sym.name,
        scientificName: entry.scientificName || "",
        shortFact: entry.shortFact || "",
        credit: entry.credit || "",
        license: entry.license || "",
        sourceUrl: entry.sourceUrl || ""
      };
    }
    return {
      src: sym.image,
      fallback: sym.image,
      alt: sym.name,
      scientificName: "",
      shortFact: "",
      credit: "",
      license: "",
      sourceUrl: ""
    };
  }

  function buildSymbolCardHtml(typeLabel, emojiFallback, symbol, countryId, prop) {
    const isNone = !symbol || symbol.status === "none";
    const media = isNone ? null : getSymbolMedia(countryId, prop, symbol);
    const artHtml = isNone
      ? `<div class="symbol-art-circle symbol-art-empty" aria-hidden="true">${emojiFallback}</div>`
      : `<div class="symbol-art-circle is-photo">
           <img
             src="${escapeHtml(media.src)}"
             data-fb="${escapeHtml(media.fallback)}"
             alt="${escapeHtml(media.alt)}"
             loading="lazy"
             decoding="async"
             onerror="if(this.dataset.fb && this.getAttribute('src')!==this.dataset.fb){this.src=this.dataset.fb;}"
           />
         </div>`;
    const sciHtml =
      media && media.scientificName
        ? `<span class="symbol-sci-name">${escapeHtml(media.scientificName)}</span>`
        : `<span class="symbol-sci-name" aria-hidden="true">&nbsp;</span>`;
    const factHtml =
      media && media.shortFact
        ? `<p class="symbol-short-fact">💡 ${escapeHtml(media.shortFact)}</p>`
        : "";
    const creditHtml =
      media && media.credit && media.sourceUrl
        ? `<a class="symbol-photo-credit" href="${escapeHtml(media.sourceUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(media.credit)} (${escapeHtml(media.license)})">📷 ${escapeHtml(media.license)}</a>`
        : "";

    return `
      <div class="symbol-card">
        <span class="symbol-card-type">${escapeHtml(typeLabel)}</span>
        ${artHtml}
        <h4 class="symbol-name">${escapeHtml(isNone ? "Not officially designated" : symbol.name)}</h4>
        ${sciHtml}
        ${getStatusPillHtml(symbol)}
        <p class="symbol-desc">${escapeHtml(symbol.description)}</p>
        <div class="symbol-card-footer">
          ${factHtml}
          ${creditHtml}
        </div>
      </div>
    `;
  }

  function openCountryDetail(countryId) {
    const idx = COUNTRIES.findIndex((c) => c.id === countryId);
    if (idx === -1) return;
    const country = COUNTRIES[idx];
    activeDetailId = country.id;

    // Record exploration progress
    if (!progress.exploredCountries.includes(country.id)) {
      progress.exploredCountries.push(country.id);
      saveProgress();
      updateHud();
      if (progress.exploredCountries.length >= 5) {
        unlockBadge("world-explorer");
      }
    }

    $("detail-counter").textContent = `${idx + 1} of ${COUNTRIES.length}`;

    const capitalText = country.capitalNote
      ? `${country.capital} <small>(${escapeHtml(country.capitalNote)})</small>`
      : escapeHtml(country.capital);

    $("country-detail-content").innerHTML = `
      <div class="detail-hero-card" style="background: linear-gradient(135deg, #ffffff 15%, ${country.cardBg} 100%); border-color: ${country.accentColor}66;">
        <div class="detail-flag-box">
          <img src="${country.flag.image}" alt="${escapeHtml(country.flag.name)}" />
        </div>
        <div class="detail-hero-body">
          <div class="detail-hero-head">
            <div>
              <h2 class="detail-country-name">${escapeHtml(country.name)}</h2>
              <p class="detail-tagline">${escapeHtml(country.tagline)}</p>
            </div>
            ${getStatusPillHtml(country.flag)}
          </div>
          <div class="detail-meta-chips">
            <span class="meta-chip">🏛️ Capital: ${capitalText}</span>
            <span class="meta-chip">🗺️ ${escapeHtml(country.continent)}</span>
          </div>
          <div class="detail-flag-info">
            <strong>${escapeHtml(country.flag.name)}:</strong> ${escapeHtml(country.flag.description)}
          </div>
        </div>
      </div>

      <div class="detail-symbols-grid">
        ${buildSymbolCardHtml("🐾 Animal", "🐾", country.animal, country.id, "animal")}
        ${buildSymbolCardHtml("🦜 Bird", "🪶", country.bird, country.id, "bird")}
        ${buildSymbolCardHtml("🌸 Flower", "🌿", country.flower, country.id, "flower")}
      </div>

      <div class="facts-card">
        <h3 class="facts-title">✨ Fun Facts About ${escapeHtml(country.name)}</h3>
        <ul class="facts-list">
          ${country.facts
            .map(
              (f) => `
            <li>
              <span class="fact-star" aria-hidden="true">🌟</span>
              <span>${escapeHtml(f)}</span>
            </li>
          `
            )
            .join("")}
        </ul>
      </div>
    `;

    showScreen("country-detail");
    if (window.welcomeEarth && typeof window.welcomeEarth.focusCountry === "function") {
      window.welcomeEarth.focusCountry(country.id, { openDetail: true });
    }
    emitCompanion("COUNTRY_SELECTED", { countryId: country.id, countryName: country.name });
  }

  function stepCountryDetail(delta) {
    const idx = COUNTRIES.findIndex((c) => c.id === activeDetailId);
    if (idx === -1) return;
    const nextIdx = (idx + delta + COUNTRIES.length) % COUNTRIES.length;
    playSound("pop");
    openCountryDetail(COUNTRIES[nextIdx].id);
  }

  /* ===================================================
     MODE 2: MATCH THE SYMBOLS
     =================================================== */
  function startMatchGame(categoryKey) {
    const cat = MATCH_CATEGORIES[categoryKey];
    if (!cat) return;
    clearMatchTimers();
    lastAnswerInfo = null;
    lastResultInfo = null;

    // Strictly exclude countries without verified/assigned symbol in this category
    const eligible = COUNTRIES.filter((c) => {
      const sym = c[cat.prop];
      return sym && sym.status !== "none" && sym.image;
    });

    const selected = pickRandom(eligible, 4);

    matchState = {
      categoryKey,
      pairs: shuffle(selected),
      shuffledCountries: shuffle(selected),
      selectedPicId: null,
      selectedCountryId: null,
      matchedIds: new Set(),
      roundScore: 0,
      attempts: 0,
      locked: false
    };

    $("match-game-title").textContent = `🧩 ${cat.title}`;
    $("match-complete").hidden = true;
    $("match-board").hidden = false;
    setMatchFeedback("Tap a picture card, then tap the matching country!", "");
    updateMatchHud();
    renderMatchBoard();
  }

  function updateMatchHud() {
    const matched = matchState.matchedIds.size;
    const total = matchState.pairs.length;
    $("match-progress-text").textContent = `${matched} / ${total} Matched`;
    $("match-progress-fill").style.width = `${total ? (matched / total) * 100 : 0}%`;
    $("match-round-score").textContent = String(matchState.roundScore);
  }

  function setMatchFeedback(msg, type) {
    const banner = $("match-feedback");
    banner.textContent = msg;
    banner.classList.remove("is-correct", "is-wrong");
    if (type) {
      void banner.offsetWidth;
      banner.classList.add(type);
    }
  }

  function renderMatchBoard() {
    const cat = MATCH_CATEGORIES[matchState.categoryKey];
    const picsEl = $("match-pictures");
    const countriesEl = $("match-countries");

    picsEl.innerHTML = matchState.pairs
      .map((c) => {
        const sym = c[cat.prop];
        const isMatched = matchState.matchedIds.has(c.id);
        const isSelected = matchState.selectedPicId === c.id;
        // For flags, keep crisp SVG flags and never reveal flag name before matching!
        const media = cat.isFlag ? null : getSymbolMedia(c.id, cat.prop, sym);
        const imgSrc = cat.isFlag ? sym.image : media.src;
        const imgFb = cat.isFlag ? sym.image : media.fallback;
        const imgAlt = isMatched
          ? (media ? media.alt : sym.name)
          : `${cat.shortTitle} photograph`;
        const label =
          cat.hideSymbolNameBeforeMatch && !isMatched ? `Mystery Flag` : sym.name;
        const statusHtml = cat.isFlag ? "" : getStatusPillHtml(sym);
        return `
          <button
            class="match-pic-card ${isSelected ? "is-selected" : ""} ${isMatched ? "is-matched" : ""}"
            type="button"
            data-pic-id="${escapeHtml(c.id)}"
            ${isMatched ? "disabled" : ""}
            aria-pressed="${isSelected}"
          >
            ${isMatched ? `<span class="match-check-badge" aria-hidden="true">✓</span>` : ""}
            <div class="match-pic-thumb ${cat.isFlag ? "is-flag" : "is-photo"}">
              <img
                src="${escapeHtml(imgSrc)}"
                data-fb="${escapeHtml(imgFb)}"
                alt="${escapeHtml(imgAlt)}"
                loading="lazy"
                decoding="async"
                onerror="if(this.dataset.fb && this.getAttribute('src')!==this.dataset.fb){this.src=this.dataset.fb;}"
              />
            </div>
            <span class="match-pic-name">${escapeHtml(label)}</span>
            ${statusHtml}
          </button>
        `;
      })
      .join("");

    countriesEl.innerHTML = matchState.shuffledCountries
      .map((c) => {
        const isMatched = matchState.matchedIds.has(c.id);
        const isSelected = matchState.selectedCountryId === c.id;
        return `
          <button
            class="match-country-card ${isSelected ? "is-selected" : ""} ${isMatched ? "is-matched" : ""}"
            type="button"
            data-country-id="${escapeHtml(c.id)}"
            ${isMatched ? "disabled" : ""}
            aria-pressed="${isSelected}"
          >
            ${isMatched ? `<span class="match-check-badge" aria-hidden="true">✓</span>` : ""}
            <span>${escapeHtml(c.name)}</span>
          </button>
        `;
      })
      .join("");

    picsEl.querySelectorAll(".match-pic-card").forEach((btn) => {
      btn.addEventListener("click", () => handleSelectPic(btn.dataset.picId));
    });

    countriesEl.querySelectorAll(".match-country-card").forEach((btn) => {
      btn.addEventListener("click", () => handleSelectCountry(btn.dataset.countryId));
    });
  }

  function handleSelectPic(id) {
    if (matchState.locked || matchState.matchedIds.has(id)) return;
    playSound("pop");
    matchState.selectedPicId = matchState.selectedPicId === id ? null : id;
    renderMatchBoard();
    if (matchState.selectedPicId && matchState.selectedCountryId) {
      checkMatchPair();
    }
  }

  function handleSelectCountry(id) {
    if (matchState.locked || matchState.matchedIds.has(id)) return;
    playSound("pop");
    matchState.selectedCountryId = matchState.selectedCountryId === id ? null : id;
    renderMatchBoard();
    if (matchState.selectedPicId && matchState.selectedCountryId) {
      checkMatchPair();
    }
  }

  function checkMatchPair() {
    const picId = matchState.selectedPicId;
    const countryId = matchState.selectedCountryId;
    if (!picId || !countryId || matchState.matchedIds.has(picId)) return;

    matchState.locked = true;
    matchState.attempts += 1;

    const cat = MATCH_CATEGORIES[matchState.categoryKey];
    const country = getCountryById(picId);
    const sym = country[cat.prop];

    if (picId === countryId) {
      // Prevent duplicate scoring strictly via Set
      matchState.matchedIds.add(picId);
      matchState.roundScore += 10;
      addPoints(10);
      updateBestScore(matchState.roundScore);

      matchState.selectedPicId = null;
      matchState.selectedCountryId = null;

      playSound("correct");
      const encouragements = ["Awesome!", "Brilliant!", "Spot on!", "Super job!"];
      const cheer = encouragements[matchState.matchedIds.size % encouragements.length];
      setMatchFeedback(`${cheer} ${sym.name} belongs to ${country.name}! +10 pts`, "is-correct");

      renderMatchBoard();
      // Bounce animation on newly matched pair
      const pCard = document.querySelector(`[data-pic-id="${picId}"]`);
      const cCard = document.querySelector(`[data-country-id="${countryId}"]`);
      if (pCard) pCard.classList.add("is-just-matched");
      if (cCard) cCard.classList.add("is-just-matched");

      updateMatchHud();
      matchState.locked = false;
      lastAnswerInfo = {
        picked: `${sym.name} → ${country.name}`,
        correct: true,
        explanation: `${sym.name} belongs to ${country.name}!`
      };

      emitCompanion("CORRECT_MATCH", {
        country: country.name,
        category: cat.key,
        symbolName: sym.name
      });

      if (matchState.matchedIds.size === matchState.pairs.length) {
        finishMatchRound();
      }
    } else {
      playSound("wrong");
      setMatchFeedback("Oops! Try Again! No points lost.", "is-wrong");
      const wrongCountry = getCountryById(countryId);
      lastAnswerInfo = {
        picked: `${sym.name} → ${wrongCountry ? wrongCountry.name : countryId}`,
        correct: false,
        explanation: ""
      };
      emitCompanion("INCORRECT_MATCH", {
        category: cat.key,
        symbolName: sym.name,
        pickedCountry: wrongCountry ? wrongCountry.name : countryId
      });

      const pCard = document.querySelector(`[data-pic-id="${picId}"]`);
      const cCard = document.querySelector(`[data-country-id="${countryId}"]`);
      if (pCard) pCard.classList.add("is-wrong");
      if (cCard) cCard.classList.add("is-wrong");

      matchWrongTimer = setTimeout(() => {
        matchWrongTimer = null;
        if (currentScreen !== "match-game") return;
        matchState.selectedPicId = null;
        matchState.selectedCountryId = null;
        matchState.locked = false;
        renderMatchBoard();
      }, 620);
    }
  }

  function finishMatchRound() {
    const cat = MATCH_CATEGORIES[matchState.categoryKey];
    if (!progress.completedMatches.includes(matchState.categoryKey)) {
      progress.completedMatches.push(matchState.categoryKey);
      saveProgress();
    }
    updateHud();

    const roundKey = matchState.categoryKey;
    const roundScore = matchState.roundScore;
    const roundAttempts = matchState.attempts;
    const roundTotal = matchState.pairs.length;

    matchFinishTimer = setTimeout(() => {
      matchFinishTimer = null;
      if (currentScreen !== "match-game" || matchState.matchedIds.size !== matchState.pairs.length) return;
      playSound("fanfare");
      fireConfetti(105);

      const mistakes = roundAttempts - roundTotal;
      const stars = mistakes === 0 ? "⭐⭐⭐" : mistakes <= 2 ? "⭐⭐" : "⭐";
      $("match-complete-stars").textContent = stars;
      $("match-complete-summary").textContent =
        mistakes === 0
          ? `Perfect match! You got all 4 right on the first try (+${roundScore} pts)!`
          : `Great exploring! You matched all 4 pairs and earned +${roundScore} points!`;

      $("match-board").hidden = true;
      $("match-complete").hidden = false;

      lastResultInfo = {
        source: "match",
        modeLabel: cat.title.replace(/!$/, ""),
        score: roundScore,
        maxScore: roundTotal * 10,
        correctCount: roundTotal,
        total: roundTotal,
        mistakes,
        stars,
        isNewBest: false
      };

      const allMatchesDone = progress.completedMatches.length >= 4;
      emitCompanion(allMatchesDone ? "GAME_COMPLETED" : "LEVEL_COMPLETED", {
        source: "match",
        category: roundKey,
        score: roundScore,
        maxScore: roundTotal * 10
      });

      if (cat.badgeId) {
        unlockBadge(cat.badgeId);
      }
    }, 550);
  }

  /* ===================================================
     QUESTION BUILDERS (ZERO DUPLICATES PER ROUND)
     =================================================== */
  function buildDistractorNames(correctCountry, poolCountries = COUNTRIES) {
    const wrong = shuffle(poolCountries.filter((c) => c.id !== correctCountry.id))
      .slice(0, 3)
      .map((c) => c.name);
    return shuffle([correctCountry.name, ...wrong]);
  }

  function makeSymbolQuestion(country, prop) {
    const sym = country[prop];
    const typeMap = {
      flag: { label: "Flag", isFlag: true },
      animal: { label: "Animal", isFlag: false },
      bird: { label: "Bird", isFlag: false },
      flower: { label: "Flower", isFlag: false }
    };
    const t = typeMap[prop];
    const media = prop === "flag" ? null : getSymbolMedia(country.id, prop, sym);
    const caption = prop === "flag" ? "" : sym.name;
    const statusText = sym.statusLabel || (STATUS_META[sym.status] ? STATUS_META[sym.status].label : "");
    return {
      key: `${country.id}-${prop}`,
      categoryLabel: t.label,
      isFlag: t.isFlag,
      isPhoto: !t.isFlag,
      image: media ? media.src : sym.image,
      fallbackImage: media ? media.fallback : sym.image,
      scientificName: media ? media.scientificName : "",
      caption,
      statusSymbol: sym,
      question: "Which country does this symbol belong to?",
      options: buildDistractorNames(country),
      answer: country.name,
      explanation: `${sym.name} (${statusText}) is linked to ${country.name}. ${sym.description}`
    };
  }

  function makeCapitalQuestion(country) {
    const allCaps = COUNTRIES.map((c) => c.capital);
    const wrong = shuffle(allCaps.filter((cap) => cap !== country.capital)).slice(0, 3);
    const promptExtra = country.capitalNote ? " (executive capital)" : "";
    return {
      key: `${country.id}-capital`,
      categoryLabel: "Capital",
      isFlag: true,
      image: country.flag.image,
      caption: country.name,
      statusSymbol: null,
      question: `What is the capital city of ${country.name}${promptExtra}?`,
      options: shuffle([country.capital, ...wrong]),
      answer: country.capital,
      explanation: `The capital of ${country.name} is ${country.capital}${
        country.capitalNote ? ` (${country.capitalNote})` : ""
      }!`
    };
  }

  function makeContinentQuestion(country) {
    const allContinents = [...new Set(COUNTRIES.map((c) => c.continent))];
    const wrong = shuffle(allContinents.filter((ct) => ct !== country.continent)).slice(0, 3);
    return {
      key: `${country.id}-continent`,
      categoryLabel: "Continent",
      isFlag: true,
      image: country.flag.image,
      caption: country.name,
      statusSymbol: null,
      question: `Which continent is ${country.name} in?`,
      options: shuffle([country.continent, ...wrong]),
      answer: country.continent,
      explanation: `${country.name} is located in ${country.continent}!`
    };
  }

  function buildGuessQuestions(count = 8) {
    const allPossible = [];
    COUNTRIES.forEach((c) => {
      ["flag", "animal", "bird", "flower"].forEach((prop) => {
        if (c[prop] && c[prop].status !== "none" && c[prop].image) {
          allPossible.push({ country: c, prop });
        }
      });
    });

    // Guarantee variety: 2 flags, 2 animals, 2 birds, 2 flowers (when count=8)
    const buckets = {
      flag: shuffle(allPossible.filter((x) => x.prop === "flag")),
      animal: shuffle(allPossible.filter((x) => x.prop === "animal")),
      bird: shuffle(allPossible.filter((x) => x.prop === "bird")),
      flower: shuffle(allPossible.filter((x) => x.prop === "flower"))
    };

    const chosen = [];
    const usedKeys = new Set();
    const order = ["flag", "animal", "bird", "flower", "flag", "animal", "bird", "flower"];

    order.slice(0, count).forEach((prop) => {
      const candidate = buckets[prop].find((x) => !usedKeys.has(`${x.country.id}-${x.prop}`));
      if (candidate) {
        usedKeys.add(`${candidate.country.id}-${candidate.prop}`);
        chosen.push(makeSymbolQuestion(candidate.country, candidate.prop));
      }
    });

    // Fill any shortfall uniquely
    shuffle(allPossible).forEach((item) => {
      if (chosen.length >= count) return;
      const k = `${item.country.id}-${item.prop}`;
      if (!usedKeys.has(k)) {
        usedKeys.add(k);
        chosen.push(makeSymbolQuestion(item.country, item.prop));
      }
    });

    return shuffle(chosen);
  }

  function buildWorldChallengeQuestions() {
    // 10 varied questions covering all 6 required topics:
    // 2 Flags, 2 Animals, 1 Bird, 1 Flower, 2 Capitals, 2 Continents
    const flagPool = shuffle(COUNTRIES);
    const animalPool = shuffle(COUNTRIES.filter((c) => c.animal && c.animal.status !== "none"));
    const birdPool = shuffle(COUNTRIES.filter((c) => c.bird && c.bird.status !== "none"));
    const flowerPool = shuffle(COUNTRIES.filter((c) => c.flower && c.flower.status !== "none"));
    const capPool = shuffle(COUNTRIES);
    const contPool = shuffle(COUNTRIES);

    const questions = [];
    const usedKeys = new Set();
    const addUnique = (q) => {
      if (q && !usedKeys.has(q.key)) {
        usedKeys.add(q.key);
        questions.push(q);
      }
    };

    addUnique(makeSymbolQuestion(flagPool[0], "flag"));
    addUnique(makeSymbolQuestion(flagPool[1], "flag"));
    addUnique(makeSymbolQuestion(animalPool[0], "animal"));
    addUnique(makeSymbolQuestion(animalPool[1], "animal"));
    addUnique(makeSymbolQuestion(birdPool[0], "bird"));
    addUnique(makeSymbolQuestion(flowerPool[0], "flower"));
    addUnique(makeCapitalQuestion(capPool[0]));
    addUnique(makeCapitalQuestion(capPool[1]));
    addUnique(makeContinentQuestion(contPool[0]));
    addUnique(makeContinentQuestion(contPool[1]));

    return shuffle(questions);
  }

  /* ===================================================
     SHARED QUIZ RENDERER (Guess & World Challenge)
     =================================================== */
  function startGuessGame() {
    lastAnswerInfo = null;
    lastResultInfo = null;
    guessState = {
      prefix: "guess",
      questions: buildGuessQuestions(8),
      index: 0,
      score: 0,
      correctCount: 0,
      answered: false
    };
    $("guess-stage").hidden = false;
    $("guess-result").hidden = true;
    renderQuizQuestion(guessState);
  }

  function startWorldChallenge() {
    lastAnswerInfo = null;
    lastResultInfo = null;
    challengeState = {
      prefix: "challenge",
      questions: buildWorldChallengeQuestions(),
      index: 0,
      score: 0,
      correctCount: 0,
      answered: false
    };
    $("challenge-stage").hidden = false;
    $("challenge-result").hidden = true;
    renderQuizQuestion(challengeState);
  }

  function renderQuizQuestion(state) {
    const p = state.prefix;
    const q = state.questions[state.index];
    const total = state.questions.length;
    state.answered = false;
    lastAnswerInfo = null;

    $(`${p}-q-num`).textContent = String(state.index + 1);
    const totalEl = $(`${p}-q-total`);
    if (totalEl) totalEl.textContent = String(total);
    $(`${p}-progress-fill`).style.width = `${((state.index + 1) / total) * 100}%`;
    $(`${p}-score`).textContent = String(state.score);

    $(`${p}-category-pill`).textContent = q.categoryLabel;

    const statusPill = $(`${p}-status-pill`);
    if (q.statusSymbol) {
      const meta = STATUS_META[q.statusSymbol.status] || STATUS_META.official;
      statusPill.className = `status-pill ${meta.pillClass}`;
      statusPill.textContent = `${meta.icon} ${q.statusSymbol.statusLabel || meta.label}`;
      statusPill.hidden = false;
    } else {
      statusPill.hidden = true;
    }

    const visual = $(`${p}-visual`);
    visual.className = `quiz-visual-frame ${q.isFlag ? "is-flag" : q.isPhoto ? "is-photo" : ""}`;
    const fbAttr = q.fallbackImage ? ` data-fb="${escapeHtml(q.fallbackImage)}"` : "";
    const showSci =
      q.isPhoto &&
      q.scientificName &&
      (!q.caption || q.scientificName.trim().toLowerCase() !== q.caption.trim().toLowerCase());
    const sciSpan = showSci
      ? `<span class="quiz-visual-sci">${escapeHtml(q.scientificName)}</span>`
      : "";
    visual.innerHTML = `
      <img
        src="${escapeHtml(q.image)}"${fbAttr}
        alt="${escapeHtml(q.caption || q.categoryLabel + " clue")}"
        loading="lazy"
        decoding="async"
        onerror="if(this.dataset.fb && this.getAttribute('src')!==this.dataset.fb){this.src=this.dataset.fb;}"
      />
      ${q.caption ? `<span class="quiz-visual-caption">${escapeHtml(q.caption)}</span>` : ""}
      ${sciSpan}
    `;

    $(`${p}-question-text`).textContent = q.question;

    const optsEl = $(`${p}-options`);
    optsEl.innerHTML = q.options
      .map(
        (opt) => `
        <button class="quiz-option" type="button" data-option="${escapeHtml(opt)}">
          ${escapeHtml(opt)}
        </button>
      `
      )
      .join("");

    optsEl.querySelectorAll(".quiz-option").forEach((btn) => {
      btn.addEventListener("click", () => handleQuizAnswer(state, btn));
    });

    const fb = $(`${p}-feedback`);
    fb.hidden = true;
    fb.className = "quiz-feedback";

    const nextBtn = $(`btn-${p}-next`);
    nextBtn.hidden = true;
    nextBtn.textContent =
      state.index === total - 1 ? "See My Results 🏆" : "Next Question →";

    emitCompanion("QUESTION_CHANGED", { source: p });
  }

  function handleQuizAnswer(state, clickedBtn) {
    if (state.answered) return;
    state.answered = true;

    const p = state.prefix;
    const q = state.questions[state.index];
    const picked = clickedBtn.dataset.option;
    const isCorrect = picked === q.answer;

    const buttons = $(`${p}-options`).querySelectorAll(".quiz-option");
    buttons.forEach((btn) => {
      btn.disabled = true;
      if (btn.dataset.option === q.answer) {
        btn.classList.add("is-correct");
      } else if (btn === clickedBtn && !isCorrect) {
        btn.classList.add("is-wrong");
      } else {
        btn.classList.add("is-dim");
      }
    });

    const fb = $(`${p}-feedback`);
    lastAnswerInfo = {
      picked,
      correct: isCorrect,
      explanation: q.explanation,
      correctAnswer: q.answer
    };
    if (isCorrect) {
      state.score += 10;
      state.correctCount += 1;
      addPoints(10);
      playSound("correct");
      fb.className = "quiz-feedback is-correct";
      fb.innerHTML = `<strong>🎉 Yay! Correct! (+10 pts)</strong>${escapeHtml(q.explanation)}`;
      emitCompanion("CORRECT_ANSWER", {
        source: p,
        picked,
        explanation: q.explanation
      });
    } else {
      playSound("wrong");
      fb.className = "quiz-feedback is-wrong";
      fb.innerHTML = `<strong>😊 Good try! The answer is ${escapeHtml(q.answer)}.</strong>${escapeHtml(q.explanation)}`;
      emitCompanion("INCORRECT_ANSWER", {
        source: p,
        picked,
        explanation: q.explanation
      });
    }

    $(`${p}-score`).textContent = String(state.score);
    fb.hidden = false;
    $(`btn-${p}-next`).hidden = false;
  }

  function advanceQuiz(state) {
    playSound("click");
    if (state.index < state.questions.length - 1) {
      state.index += 1;
      renderQuizQuestion(state);
    } else {
      finishQuiz(state);
    }
  }

  function finishQuiz(state) {
    const p = state.prefix;
    const total = state.questions.length;
    const maxScore = total * 10;
    const pct = Math.round((state.score / maxScore) * 100);
    const stars = pct >= 80 ? "⭐⭐⭐" : pct >= 50 ? "⭐⭐" : "⭐";

    updateBestScore(state.score);

    let isNewBest = false;
    if (p === "guess") {
      if (state.score > progress.bestGuessScore) {
        progress.bestGuessScore = state.score;
        isNewBest = true;
      }
    } else if (p === "challenge") {
      progress.completedChallenges += 1;
      if (state.score > progress.bestChallengeScore) {
        progress.bestChallengeScore = state.score;
        isNewBest = true;
      }
      if (state.score >= 70) {
        unlockBadge("geography-champion");
      }
    }
    saveProgress();
    updateHud();

    playSound("fanfare");
    fireConfetti(pct >= 70 ? 120 : 65);

    const headline =
      pct >= 90
        ? "World Genius!"
        : pct >= 70
        ? "Amazing Explorer!"
        : pct >= 40
        ? "Great Discovering!"
        : "Keep Exploring!";

    const subtitle =
      p === "challenge" && state.score >= 70
        ? "You conquered the World Challenge and earned your Geography Champion badge!"
        : "Every question helps you learn something wonderful about our planet!";

    $(`${p}-stage`).hidden = true;
    const resEl = $(`${p}-result`);
    resEl.hidden = false;
    resEl.innerHTML = `
      <div class="result-trophy" aria-hidden="true">${pct >= 70 ? "🏆" : "🌟"}</div>
      <h3 class="result-title">${headline}</h3>
      <div class="result-stars" aria-label="Stars earned">${stars}</div>
      <div class="result-score-big">${state.score} / ${maxScore} pts</div>
      <p class="result-summary">${subtitle}</p>
      <div class="result-stats-row">
        <span class="result-stat-chip">✓ ${state.correctCount} of ${total} Right</span>
        <span class="result-stat-chip">${isNewBest ? "🎉 New Best Score!" : `Best: ${p === "guess" ? progress.bestGuessScore : progress.bestChallengeScore} pts`}</span>
      </div>
      <div class="result-actions">
        <button id="btn-${p}-again" class="btn btn-mint btn-lg" type="button">↻ Play Again</button>
        <button id="btn-${p}-home" class="btn btn-primary btn-lg" type="button">Dashboard</button>
      </div>
    `;

    $(`btn-${p}-again`).addEventListener("click", () => {
      playSound("pop");
      if (p === "guess") startGuessGame();
      else startWorldChallenge();
    });
    $(`btn-${p}-home`).addEventListener("click", () => {
      playSound("click");
      showScreen("dashboard");
    });

    lastResultInfo = {
      source: p,
      modeLabel: p === "challenge" ? "World Challenge" : "Guess the Country",
      score: state.score,
      maxScore,
      correctCount: state.correctCount,
      total,
      pct,
      stars,
      isNewBest
    };

    emitCompanion(p === "challenge" ? "GAME_COMPLETED" : "LEVEL_COMPLETED", {
      source: p,
      score: state.score,
      maxScore,
      correctCount: state.correctCount,
      total,
      isNewBest
    });
  }

  /* ===================================================
     MODALS
     =================================================== */
  function openModal(id) {
    if (id === "modal-badges") renderBadgesModal();
    $(id).hidden = false;
    activeModalId = id;
    emitCompanion("MODAL_OPENED", { modalId: id });
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.hidden = true;
    if (activeModalId === id) {
      activeModalId = null;
      emitCompanion("MODAL_CLOSED", { modalId: id });
    }
  }

  /* ===================================================
     INITIALIZATION & EVENT WIRING
     =================================================== */
  function bindEvents() {
    // Welcome screen
    $("btn-start-explore").addEventListener("click", () => {
      initAudio();
      playSound("pop");
      showScreen("dashboard");
      emitCompanion("GAME_STARTED");
    });

    $("btn-how-to-play").addEventListener("click", () => {
      initAudio();
      playSound("click");
      openModal("modal-how-to-play");
    });

    $("btn-htp-go").addEventListener("click", () => {
      initAudio();
      playSound("pop");
      closeModal("modal-how-to-play");
      if (currentScreen === "welcome") showScreen("dashboard");
    });

    // Header navigation & audio
    $("btn-header-back").addEventListener("click", handleBack);
    $("btn-logo-home").addEventListener("click", () => {
      playSound("click");
      showScreen("dashboard");
    });
    $("btn-open-badges").addEventListener("click", () => {
      playSound("click");
      openModal("modal-badges");
    });
    $("btn-view-all-badges").addEventListener("click", () => {
      playSound("click");
      openModal("modal-badges");
    });

    $("btn-toggle-sfx").addEventListener("click", toggleSfx);
    $("btn-welcome-sfx").addEventListener("click", toggleSfx);
    $("btn-toggle-music").addEventListener("click", toggleMusic);
    $("btn-welcome-music").addEventListener("click", toggleMusic);

    // Dashboard game mode cards
    document.querySelectorAll(".mode-card[data-nav]").forEach((card) => {
      card.addEventListener("click", () => navigateToMode(card.dataset.nav));
    });

    // Country detail prev/next
    $("btn-detail-prev").addEventListener("click", () => stepCountryDetail(-1));
    $("btn-detail-next").addEventListener("click", () => stepCountryDetail(1));

    // Interactive 3D Globe buttons & clickable marker callback
    const globeZoomIn = () => {
      playSound("click");
      window.welcomeEarth?.zoomBy(-0.75);
    };
    const globeZoomOut = () => {
      playSound("click");
      window.welcomeEarth?.zoomBy(0.75);
    };
    const globeReset = () => {
      playSound("click");
      window.welcomeEarth?.resetView();
    };
    $("btn-globe-zoom-in")?.addEventListener("click", globeZoomIn);
    $("btn-globe-zoom-out")?.addEventListener("click", globeZoomOut);
    $("btn-globe-reset")?.addEventListener("click", globeReset);

    window.onGlobeCountryClick = (countryId) => {
      if (currentScreen !== "explore" && currentScreen !== "country-detail") return;
      playSound("pop");
      openCountryDetail(countryId);
    };

    // Match category menu
    document.querySelectorAll(".cat-card[data-match-cat]").forEach((card) => {
      card.addEventListener("click", () => {
        initAudio();
        playSound("pop");
        startMatchGame(card.dataset.matchCat);
        showScreen("match-game");
      });
    });

    // Match game controls
    $("btn-match-categories").addEventListener("click", () => {
      playSound("click");
      showScreen("match-menu");
    });
    $("btn-match-restart").addEventListener("click", () => {
      playSound("pop");
      startMatchGame(matchState.categoryKey);
    });
    $("btn-match-play-again").addEventListener("click", () => {
      playSound("pop");
      startMatchGame(matchState.categoryKey);
    });
    $("btn-match-back-cats").addEventListener("click", () => {
      playSound("click");
      showScreen("match-menu");
    });
    $("btn-match-home").addEventListener("click", () => {
      playSound("click");
      showScreen("dashboard");
    });

    // Guess quiz controls
    $("btn-guess-restart").addEventListener("click", () => {
      playSound("pop");
      startGuessGame();
    });
    $("btn-guess-next").addEventListener("click", () => advanceQuiz(guessState));

    // World Challenge controls
    $("btn-challenge-restart").addEventListener("click", () => {
      playSound("pop");
      startWorldChallenge();
    });
    $("btn-challenge-next").addEventListener("click", () => advanceQuiz(challengeState));

    // Modal closing (X button, backdrop click, Escape key)
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => {
        playSound("click");
        closeModal(btn.dataset.closeModal);
      });
    });
    document.querySelectorAll(".modal-overlay").forEach((overlay) => {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) {
          playSound("click");
          closeModal(overlay.id);
        }
      });
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-overlay").forEach((m) => {
          if (!m.hidden) closeModal(m.id);
        });
      }
    });

    // Reset progress confirmation inside Badges modal
    $("btn-reset-progress").addEventListener("click", () => {
      playSound("click");
      $("btn-reset-progress").hidden = true;
      $("reset-confirm-box").hidden = false;
    });
    $("btn-reset-no").addEventListener("click", () => {
      playSound("click");
      $("reset-confirm-box").hidden = true;
      $("btn-reset-progress").hidden = false;
    });
    $("btn-reset-yes").addEventListener("click", () => {
      playSound("pop");
      const sfxMuted = progress.sfxMuted;
      const musicMuted = progress.musicMuted;
      progress = defaultState();
      progress.sfxMuted = sfxMuted;
      progress.musicMuted = musicMuted;
      toastQueue = [];
      toastShowing = false;
      $("badge-toast").hidden = true;
      saveProgress();
      updateHud();
      renderDashboardBadges();
      renderBadgesModal();
      if (currentScreen === "explore") renderCountriesGrid();
    });
  }

  // Thin companion event emitter (keeps agent cleanly decoupled from game logic)
  function emitCompanion(eventName, detail = {}) {
    if (window.worldExplorerAgent && typeof window.worldExplorerAgent.emit === "function") {
      window.worldExplorerAgent.emit(eventName, detail);
    }
  }

  // Read-only context bridge for Exploro companion (no mutations!)
  window.getWorldGameContext = function () {
    const detailCountry =
      currentScreen === "country-detail" && activeDetailId
        ? getCountryById(activeDetailId)
        : null;
    const activeQuiz =
      currentScreen === "guess"
        ? guessState
        : currentScreen === "challenge"
        ? challengeState
        : null;
    const unmatched = matchState.pairs
      .filter((c) => !matchState.matchedIds.has(c.id))
      .map((c) => c.id);
    const matchResEl = $("match-complete");
    const guessResEl = $("guess-result");
    const challengeResEl = $("challenge-result");
    const isResultsView = Boolean(
      (currentScreen === "match-game" && matchResEl && !matchResEl.hidden) ||
        (currentScreen === "guess" && guessResEl && !guessResEl.hidden) ||
        (currentScreen === "challenge" && challengeResEl && !challengeResEl.hidden)
    );

    return {
      screen: currentScreen,
      activeModal: activeModalId,
      isResultsView,
      continent: detailCountry ? detailCountry.continent : activeContinent,
      countryId: detailCountry ? detailCountry.id : null,
      countryName: detailCountry ? detailCountry.name : null,
      matchCategory: matchState.categoryKey,
      matchSelectedPicId: matchState.selectedPicId,
      matchUnmatchedIds: unmatched,
      matchMatchedCount: matchState.matchedIds.size,
      matchTotal: matchState.pairs.length,
      matchCompleted:
        matchState.pairs.length > 0 && matchState.matchedIds.size === matchState.pairs.length,
      questionNumber: activeQuiz ? activeQuiz.index + 1 : 0,
      questionTotal: activeQuiz ? activeQuiz.questions.length : 0,
      quizQuestion:
        activeQuiz && activeQuiz.questions[activeQuiz.index] && !isResultsView
          ? {
              categoryLabel: activeQuiz.questions[activeQuiz.index].categoryLabel,
              question: activeQuiz.questions[activeQuiz.index].question,
              answer: activeQuiz.questions[activeQuiz.index].answer
            }
          : null,
      quizAnswered: activeQuiz ? activeQuiz.answered : false,
      lastAnswer: lastAnswerInfo
        ? {
            picked: lastAnswerInfo.picked,
            correct: lastAnswerInfo.correct,
            explanation: lastAnswerInfo.explanation
          }
        : null,
      resultSummary: isResultsView && lastResultInfo ? { ...lastResultInfo } : null,
      totalCountries: COUNTRIES.length,
      totalBadges: BADGES.length,
      latestBadge: lastBadgeName,
      totalScore: progress.totalScore,
      bestScore: progress.bestScore,
      exploredCountries: progress.exploredCountries.slice(),
      completedMatches: progress.completedMatches.slice(),
      badges: progress.badges.slice()
    };
  };

  function init() {
    updateAudioButtons();
    updateHud();
    renderDashboardBadges();
    bindEvents();
  }

  document.addEventListener("DOMContentLoaded", init);
})();

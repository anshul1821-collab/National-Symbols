/**
 * Exploro Centralized Context Engine
 *
 * Single source of truth for understanding where the child is in
 * "Symbols of the World" — without relying on URL changes (all pages,
 * modals, and results screens switch dynamically in the DOM).
 *
 * Security & Educational Rules:
 *   - Sends only non-personal game state (no emails, names, IDs, or secrets).
 *   - Never leaks unrevealed quiz answers while the child is still guessing.
 *   - Never invents scores, counts, or achievements — uses only real game state.
 *   - Clears stale page/question/hint details when navigating away.
 */

const PAGE_LABELS = Object.freeze({
  welcome: "Home Page (Welcome Portal)",
  dashboard: "Main Adventure Hub",
  explore: "World Explorer (Interactive 3D Globe)",
  "country-detail": "Country Selection & National Symbols Learning Page",
  "match-menu": "Match the Symbols — Category Menu",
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

const MODAL_LABELS = Object.freeze({
  "modal-how-to-play": "How to Play Guide",
  "modal-badges": "My Explorer Badges & Progress"
});

function formatSymbolBrief(sym) {
  if (!sym) return "Not listed";
  if (sym.status === "none") return "Not officially designated";
  const label = sym.statusLabel ? ` (${sym.statusLabel})` : "";
  return `${sym.name}${label}`;
}

function resolveSectionInfo(ctx) {
  if (ctx.activeModal && MODAL_LABELS[ctx.activeModal]) {
    return {
      section: ctx.activeModal,
      sectionLabel: MODAL_LABELS[ctx.activeModal],
      gameMode: "guide",
      isResultsView: false
    };
  }

  switch (ctx.screen) {
    case "welcome":
      return {
        section: "hero",
        sectionLabel: "Welcome Hero & 3D Earth Portal",
        gameMode: "home",
        isResultsView: false
      };
    case "dashboard":
      return {
        section: "mode-hub",
        sectionLabel: "Choose Your Adventure Dashboard",
        gameMode: "hub",
        isResultsView: false
      };
    case "explore":
      return {
        section: "world-globe",
        sectionLabel:
          ctx.continent && ctx.continent !== "All"
            ? `3D Globe filtered to ${ctx.continent}`
            : "3D World Globe & Country Cards",
        gameMode: "explore",
        isResultsView: false
      };
    case "country-detail":
      return {
        section: "country-passport-symbols",
        sectionLabel: ctx.countryName
          ? `${ctx.countryName} Passport & National Symbols`
          : "Country Passport & National Symbols",
        gameMode: "learning",
        isResultsView: false
      };
    case "match-menu":
      return {
        section: "match-categories",
        sectionLabel: "Choose a Match Category",
        gameMode: "match",
        isResultsView: false
      };
    case "match-game":
      if (ctx.isResultsView || ctx.matchCompleted) {
        return {
          section: "match-results",
          sectionLabel: `${MATCH_LABELS[ctx.matchCategory] || "Match the Symbols"} — Results`,
          gameMode: "results",
          isResultsView: true
        };
      }
      return {
        section: "match-playing",
        sectionLabel: MATCH_LABELS[ctx.matchCategory] || "Match the Symbols",
        gameMode: "match",
        isResultsView: false
      };
    case "guess":
      if (ctx.isResultsView) {
        return {
          section: "guess-results",
          sectionLabel: "Guess the Country — Results",
          gameMode: "results",
          isResultsView: true
        };
      }
      return {
        section: "guess-question",
        sectionLabel: ctx.questionTotal
          ? `Guess the Country — Question ${ctx.questionNumber || 1} of ${ctx.questionTotal}`
          : "Guess the Country Quiz",
        gameMode: "quiz",
        isResultsView: false
      };
    case "challenge":
      if (ctx.isResultsView) {
        return {
          section: "challenge-results",
          sectionLabel: "World Challenge — Results",
          gameMode: "results",
          isResultsView: true
        };
      }
      return {
        section: "challenge-question",
        sectionLabel: ctx.questionTotal
          ? `World Challenge — Question ${ctx.questionNumber || 1} of ${ctx.questionTotal}`
          : "World Challenge Quiz",
        gameMode: "quiz",
        isResultsView: false
      };
    default:
      return {
        section: "general",
        sectionLabel: "Symbols of the World",
        gameMode: "explore",
        isResultsView: false
      };
  }
}

function getPageBehaviorNote(page, sectionInfo, ctx) {
  if (sectionInfo.isResultsView) {
    return "Congratulate the child warmly, mention their real score/progress, highlight achievements, and suggest concrete ways to improve or explore more. Never invent scores.";
  }
  switch (page) {
    case "welcome":
      return "Warmly welcome the child, briefly explain they can explore countries, match symbols, and play quizzes, and invite them to start. Avoid repeating the welcome greeting.";
    case "dashboard":
      return "Help the child choose between Explore Countries, Match the Symbols, Guess the Country, and World Challenge.";
    case "explore":
      return "Explain they can spin the 3D globe or filter by continent and tap any glowing pin or country card to discover a country.";
    case "country-detail":
      return ctx.countryName
        ? `You are teaching about ${ctx.countryName} and its national symbols. Keep facts simple and fun. When the child says "it", "its", or "this country", they mean ${ctx.countryName}.`
        : "Help the child learn about the displayed country's flag and national symbols.";
    case "match-menu":
      return "Help them pick a matching category: Flags, Animals, Birds, or Flowers.";
    case "match-game":
      return "Encourage matching pictures with countries. Give gentle clues without spoiling the match directly.";
    case "guess":
    case "challenge":
      if (ctx.quizAnswered) {
        return "The child just answered this question. Celebrate if correct or encourage kindly if wrong, and answer follow-up questions about why the answer works.";
      }
      return "The child is actively solving this quiz question. Give helpful clues when asked, and NEVER reveal the correct answer directly.";
    default:
      return "Be cheerful, concise, and helpful about world geography and national symbols.";
  }
}

/**
 * Pure snapshot builder shared across context store, voice client, and chat UI.
 */
export function buildContextSnapshot(rawCtx = {}, countries = [], badges = []) {
  const ctx = rawCtx || { screen: "welcome" };
  const page = ctx.screen || "welcome";
  const pageLabel = PAGE_LABELS[page] || "Symbols of the World";
  const sectionInfo = resolveSectionInfo(ctx);

  // Only expose country details when actually on country-detail (prevents stale country bleed!)
  const selectedCountry =
    page === "country-detail" && ctx.countryId
      ? countries.find((c) => c.id === ctx.countryId) || null
      : null;

  const countryName = selectedCountry ? selectedCountry.name : "None";
  const continent = selectedCountry
    ? selectedCountry.continent
    : page === "explore" && ctx.continent && ctx.continent !== "All"
    ? ctx.continent
    : "All continents";

  // Quiz context (only when actively on guess/challenge and NOT on results view)
  const isQuizPage = (page === "guess" || page === "challenge") && !sectionInfo.isResultsView;
  const hasQuiz = Boolean(isQuizPage && ctx.quizQuestion);
  const quizAnswered = Boolean(hasQuiz && ctx.quizAnswered);

  // CRITICAL ANTI-SPOILER RULE: never expose answer text while !quizAnswered
  const quizQuestionSummary = hasQuiz
    ? `${ctx.quizQuestion.categoryLabel} (Question ${ctx.questionNumber || 1}/${ctx.questionTotal || "?"}): ${ctx.quizQuestion.question}${
        quizAnswered ? " [already answered]" : " [child is still guessing — DO NOT reveal answer!]"
      }`
    : "None";

  const activeHint =
    (isQuizPage || (page === "match-game" && !sectionInfo.isResultsView)) && ctx.activeHint
      ? String(ctx.activeHint).trim()
      : "";

  // Answer outcome (only relevant for current quiz question or match attempt)
  const lastAnswer =
    (isQuizPage || (page === "match-game" && !sectionInfo.isResultsView)) && ctx.lastAnswer
      ? ctx.lastAnswer
      : null;
  const lastSelectedAnswer = lastAnswer && lastAnswer.picked ? String(lastAnswer.picked) : "None";
  const lastAnswerCorrect =
    lastAnswer && typeof lastAnswer.correct === "boolean" ? lastAnswer.correct : null;
  const lastExplanation =
    lastAnswer && lastAnswer.correct !== undefined && quizAnswered && lastAnswer.explanation
      ? String(lastAnswer.explanation)
      : "";

  // Exact real progress & results (never fabricated!)
  const totalCountries = Number.isFinite(ctx.totalCountries) ? ctx.totalCountries : countries.length;
  const totalBadges = Number.isFinite(ctx.totalBadges) ? ctx.totalBadges : badges.length;
  const exploredCount = Array.isArray(ctx.exploredCountries) ? ctx.exploredCountries.length : 0;
  const completedMatchesCount = Array.isArray(ctx.completedMatches) ? ctx.completedMatches.length : 0;
  const earnedBadgesCount = Array.isArray(ctx.badges) ? ctx.badges.length : 0;
  const totalScore = Number.isFinite(ctx.totalScore) ? ctx.totalScore : 0;
  const bestScore = Number.isFinite(ctx.bestScore) ? ctx.bestScore : 0;

  const progressText =
    `Total points: ${totalScore}; Best round score: ${bestScore}; ` +
    `Countries explored: ${exploredCount}/${totalCountries}; ` +
    `Match categories completed: ${completedMatchesCount}/4; ` +
    `Badges earned: ${earnedBadgesCount}/${totalBadges}.`;

  const resultSummary = sectionInfo.isResultsView && ctx.resultSummary ? ctx.resultSummary : null;
  const resultText = resultSummary
    ? `Round finished (${resultSummary.modeLabel || sectionInfo.sectionLabel}): ` +
      `${resultSummary.score}/${resultSummary.maxScore} points` +
      `${resultSummary.total ? `, ${resultSummary.correctCount} of ${resultSummary.total} right` : ""}` +
      `${resultSummary.isNewBest ? " (NEW BEST SCORE!)" : ""}.`
    : "None";

  const lastInteraction = ctx.lastInteraction ? String(ctx.lastInteraction) : "browsing";
  const latestBadge = ctx.latestBadge ? String(ctx.latestBadge) : "";

  const lines = [
    `Game: Symbols of the World (for children ages 7-10, Classes 2-4).`,
    `Current page: ${pageLabel}.`,
    `Current section: ${sectionInfo.sectionLabel}.`,
    `Game mode: ${sectionInfo.gameMode}.`,
    `Selected country: ${countryName}.`,
    `Selected continent: ${continent}.`,
    `Current interaction: ${lastInteraction}.`,
    `Progress: ${progressText}`
  ];

  if (selectedCountry) {
    lines.push(
      `Country details — Capital: ${selectedCountry.capital}` +
        `${selectedCountry.capitalNote ? ` (${selectedCountry.capitalNote})` : ""}; ` +
        `Flag: ${formatSymbolBrief(selectedCountry.flag)}; ` +
        `Animal: ${formatSymbolBrief(selectedCountry.animal)}; ` +
        `Bird: ${formatSymbolBrief(selectedCountry.bird)}; ` +
        `Flower: ${formatSymbolBrief(selectedCountry.flower)}.`
    );
    if (Array.isArray(selectedCountry.facts) && selectedCountry.facts.length > 0) {
      lines.push(`Verified facts: ${selectedCountry.facts.join(" ")}`);
    }
  }

  if (hasQuiz) {
    lines.push(`Current quiz question: ${quizQuestionSummary}`);
  }

  if (page === "match-game" && !sectionInfo.isResultsView) {
    lines.push(
      `Match progress: ${ctx.matchMatchedCount || 0}/${ctx.matchTotal || 4} pairs matched ` +
        `in ${MATCH_LABELS[ctx.matchCategory] || "Symbols"}.`
    );
  }

  if (activeHint) {
    lines.push(`Current hint shown to child: "${activeHint}". Use this exact hint for follow-ups.`);
  }

  if (lastAnswer) {
    lines.push(
      `Last answer submitted: "${lastSelectedAnswer}" — ` +
        `${lastAnswerCorrect ? "CORRECT" : "INCORRECT (be supportive and encourage another try)"}.` +
        `${lastExplanation ? ` Explanation: ${lastExplanation}` : ""}`
    );
  }

  if (resultSummary) {
    lines.push(`Results screen summary: ${resultText}`);
  }

  if (latestBadge) {
    lines.push(`Badge just unlocked: ${latestBadge}!`);
  }

  lines.push(`Behavior guide: ${getPageBehaviorNote(page, sectionInfo, { ...ctx, countryName, quizAnswered })}`);
  lines.push(
    "Keep responses short (1-3 simple sentences), warm, and encouraging. Never ask for personal information."
  );

  const summary = lines.join(" ");

  // Change-detection signature (avoids sending redundant updates to ElevenLabs!)
  const signature = JSON.stringify({
    page,
    section: sectionInfo.section,
    countryId: selectedCountry ? selectedCountry.id : "",
    continent,
    quizCategory: hasQuiz ? ctx.quizQuestion.categoryLabel || "" : "",
    quizQuestion: hasQuiz ? ctx.quizQuestion.question || "" : "",
    quizNumber: hasQuiz ? ctx.questionNumber || 0 : 0,
    quizAnswered,
    matchCategory: page === "match-game" ? ctx.matchCategory || "" : "",
    matchMatchedCount: page === "match-game" ? ctx.matchMatchedCount || 0 : 0,
    activeHint,
    lastSelectedAnswer,
    lastAnswerCorrect,
    resultText,
    lastInteraction,
    latestBadge,
    totalScore,
    exploredCount,
    earnedBadgesCount
  });

  // Dynamic variables strictly primitives (strings/numbers/booleans) for ElevenLabs SDK
  const dynamicVariables = {
    game_page: pageLabel,
    game_section: sectionInfo.sectionLabel,
    game_mode: sectionInfo.gameMode,
    current_activity: sectionInfo.sectionLabel,
    selected_country: countryName,
    selected_continent: continent,
    quiz_question: quizQuestionSummary,
    current_hint: activeHint || "None",
    last_answer: lastAnswer ? `${lastSelectedAnswer} (${lastAnswerCorrect ? "correct" : "incorrect"})` : "None",
    current_score: totalScore,
    game_progress: progressText,
    results_summary: resultText,
    last_interaction: lastInteraction,
    game_context_summary: summary
  };

  return {
    page,
    pageLabel,
    section: sectionInfo.section,
    sectionLabel: sectionInfo.sectionLabel,
    gameMode: sectionInfo.gameMode,
    isResultsView: sectionInfo.isResultsView,
    selectedCountry,
    countryName,
    continent,
    hasQuiz,
    quizAnswered,
    activeHint,
    lastAnswer,
    resultSummary,
    lastInteraction,
    latestBadge,
    summary,
    signature,
    dynamicVariables
  };
}

/**
 * Stateful centralized context tracker for Exploro.
 * Keeps interaction metadata cleanly scoped and clears stale data automatically.
 */
export function createExploroContextStore({ getGameContext, getCountries, getBadges } = {}) {
  let activeHint = "";
  let lastInteraction = "page_loaded";
  let latestBadge = "";
  let lastSyncedSignature = "";
  let lastPage = "";
  let lastQuestionKey = "";

  function clearStaleForScreen(nextPage, nextQuestionKey) {
    if (nextPage !== lastPage) {
      activeHint = "";
      if (nextPage !== "guess" && nextPage !== "challenge" && nextPage !== "match-game") {
        latestBadge = "";
      }
      lastPage = nextPage;
    }
    if (nextQuestionKey !== lastQuestionKey) {
      activeHint = "";
      lastQuestionKey = nextQuestionKey;
    }
  }

  function recordInteraction(type, detail = {}) {
    if (type) lastInteraction = String(type);
    if (type === "hint_clicked" && detail.hint) {
      activeHint = String(detail.hint).trim();
    } else if (
      type === "question_changed" ||
      type === "country_selected" ||
      type === "screen_changed" ||
      type === "level_completed" ||
      type === "game_completed"
    ) {
      activeHint = "";
    }
    if (type === "badge_unlocked" && detail.name) {
      latestBadge = String(detail.name);
    } else if (type === "screen_changed" && detail.screen === "welcome") {
      latestBadge = "";
    }
  }

  function getSnapshot(overrides = {}) {
    const raw =
      typeof getGameContext === "function" ? getGameContext() || {} : { screen: "welcome" };
    const countries = typeof getCountries === "function" ? getCountries() || [] : [];
    const badges = typeof getBadges === "function" ? getBadges() || [] : [];

    const qKey = raw.quizQuestion ? `${raw.screen}:${raw.quizQuestion.question}` : raw.screen || "";
    clearStaleForScreen(raw.screen || "welcome", qKey);

    return buildContextSnapshot(
      {
        ...raw,
        activeHint: overrides.activeHint !== undefined ? overrides.activeHint : activeHint,
        lastInteraction:
          overrides.lastInteraction !== undefined ? overrides.lastInteraction : lastInteraction,
        latestBadge: overrides.latestBadge !== undefined ? overrides.latestBadge : latestBadge
      },
      countries,
      badges
    );
  }

  function shouldSync(snapshot, force = false) {
    if (force) return true;
    return Boolean(snapshot && snapshot.signature !== lastSyncedSignature);
  }

  function markSynced(snapshot) {
    if (snapshot && snapshot.signature) {
      lastSyncedSignature = snapshot.signature;
    }
  }

  function resetSync() {
    lastSyncedSignature = "";
  }

  return {
    getSnapshot,
    recordInteraction,
    setActiveHint: (hint) => {
      activeHint = hint ? String(hint).trim() : "";
    },
    clearActiveHint: () => {
      activeHint = "";
    },
    shouldSync,
    markSynced,
    resetSync
  };
}

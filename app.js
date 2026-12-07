/* ============================================================
   Part5 Slayer — Grammar Trap Detector (app logic)
   - Learner model: per-category mastery AND per-trap falls,
     persisted in localStorage ("part5slayer.v2").
   - Every distractor in questions.js is tagged with the trap
     that makes it tempting (q.dtrap), so a wrong answer records
     WHICH trap the learner fell into — not just a wrong topic.
   - A trap is "defeated" (provisionally) after it has caught
     the learner at least once and they then answer 3 of its
     questions correctly in a row; a fresh fall un-defeats it.
   - Adaptive scheduling is handled by the question engine,
     which receives the learner model and optional trap filters.
   - Pacing coach: Part 5 allows ~20 s/question (30 q / 75 min
     reading section); Test mode enforces it, Practice displays it.
   ============================================================ */

const LS_KEY = "part5slayer.v2";
const TEST_LEN = 10;
const MISSION_LEN = 5;
const PACE_SECONDS = 20;

/* ---------------- learner model ---------------- */
function loadLearner() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      return {
        stats: p.stats || {},
        traps: p.traps || {},
        days: p.days || {},
        totalAnswered: p.totalAnswered || 0,
        demo: !!p.demo
      };
    }
  } catch (e) { /* storage unavailable (e.g. some file:// setups) */ }
  return { stats: {}, traps: {}, days: {}, totalAnswered: 0, demo: false };
}
function saveLearner() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(learner)); } catch (e) {}
}
const learner = loadLearner();

function trapEntry(id) {
  if (!learner.traps[id]) learner.traps[id] = { falls: 0, streak: 0, seen: 0, correct: 0, defeated: false };
  return learner.traps[id];
}

/* Pure-ish state transition: apply one answered question to the
   learner model. chosen = chosen option index, or -1 for a
   timeout (a timeout is wrong but records NO trap fall — the
   learner never actually fell for a lure).
   Returns { correct, fallen } where fallen is the trap id the
   learner fell into, or null. */
function applyAnswerToLearner(q, chosen) {
  const correct = chosen === q.answer;

  if (!learner.stats[q.category]) learner.stats[q.category] = { seen: 0, correct: 0 };
  learner.stats[q.category].seen++;
  if (correct) learner.stats[q.category].correct++;
  learner.totalAnswered++;
  const today = new Date().toISOString().slice(0, 10);
  learner.days[today] = true;

  let fallen = null;
  if (q.trap && TRAPS[q.trap]) {
    const e = trapEntry(q.trap);
    e.seen++;
    if (correct) {
      e.correct++;
      e.streak++;
      if (e.falls >= 1 && e.streak >= 3) e.defeated = true;
    } else {
      e.streak = 0;
      if (chosen >= 0 && Array.isArray(q.dtrap)) {
        const f = q.dtrap[chosen];
        if (f && TRAPS[f]) {
          const fe = trapEntry(f);
          fe.falls++;
          fe.streak = 0;
          fe.defeated = false; // a fresh fall un-defeats the trap
          fallen = f;
        }
      }
    }
  }
  saveLearner();
  return { correct, fallen };
}

/* Trap lifecycle: untested → suspected (1 fall) → active (2+
   falls, a confirmed misconception) → provisionally defeated
   (caught before, then 3 clean answers in a row). A trap never
   fallen into but answered cleanly 3+ times is "holding". */
function trapStatus(entry) {
  if (!entry) return "untested";
  if (entry.defeated) return "defeated";
  if (entry.falls >= 2) return "active";
  if (entry.falls === 1) return "suspected";
  if (entry.falls === 0 && entry.seen >= 3) return "holding";
  return "untested";
}
const TRAP_STATUS_LABELS = {
  defeated: "Provisionally Defeated",
  active: "Active Trap",
  suspected: "Suspected",
  holding: "Holding Strong",
  untested: "Untested"
};
function trapStatusLabel(status) { return TRAP_STATUS_LABELS[status] || status; }

function dayStreak() {
  let streak = 0;
  const d = new Date();
  if (!learner.days[d.toISOString().slice(0, 10)]) d.setDate(d.getDate() - 1);
  while (learner.days[d.toISOString().slice(0, 10)]) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}
function weakestCategories(n) {
  return Object.keys(CATEGORIES)
    .map(cat => {
      const s = learner.stats[cat];
      return { cat, acc: s && s.seen ? s.correct / s.seen : 0, seen: s ? s.seen : 0 };
    })
    .sort((a, b) => (a.acc - b.acc) || (a.seen - b.seen))
    .slice(0, n)
    .map(x => x.cat);
}
function weakestTraps(n) {
  const scored = Object.keys(TRAPS).map(id => {
    const e = learner.traps[id];
    const has = !!(e && (e.seen > 0 || e.falls > 0 || e.correct > 0));
    const score = e ? e.falls * 2 + (e.seen ? (1 - e.correct / e.seen) : 0.5) : 0;
    return { id, has, score };
  });
  const withData = scored.filter(x => x.has).sort((a, b) => b.score - a.score);
  const withoutData = scored.filter(x => !x.has);
  return withData.concat(withoutData).slice(0, n).map(x => x.id);
}
/* Highest-priority trap for the Next Mission banner: falls >= 1,
   not defeated; active (2+ falls) before suspected, ties broken
   by more falls. Returns a trap id or null. */
function nextMissionTrap() {
  const candidates = Object.keys(TRAPS).filter(id => {
    const e = learner.traps[id];
    return e && e.falls >= 1 && !e.defeated;
  });
  candidates.sort((a, b) => {
    const ea = learner.traps[a], eb = learner.traps[b];
    const ra = ea.falls >= 2 ? 0 : 1, rb = eb.falls >= 2 ? 0 : 1;
    return (ra - rb) || (eb.falls - ea.falls);
  });
  return candidates.length ? candidates[0] : null;
}

/* ---------------- demo seed ---------------- */
function seedDemoProfile() {
  learner.stats = {
    by_until:   { seen: 9, correct: 5 },
    set_phrase: { seen: 8, correct: 5 },
    word_form:  { seen: 6, correct: 5 },
    verb_form:  { seen: 6, correct: 4 },
    conj_prep:  { seen: 4, correct: 2 },
    pronoun:    { seen: 2, correct: 1 },
    compare:    { seen: 2, correct: 2 },
    vocab:      { seen: 0, correct: 0 }
  };
  learner.traps = {
    deadline_duration: { falls: 3, streak: 1, seen: 5, correct: 2, defeated: false },
    prep_conj:         { falls: 2, streak: 0, seen: 4, correct: 2, defeated: false },
    set_phrase:        { falls: 1, streak: 2, seen: 4, correct: 3, defeated: false },
    word_form:         { falls: 0, streak: 3, seen: 4, correct: 4, defeated: false },
    voice:             { falls: 0, streak: 1, seen: 3, correct: 2, defeated: false }
  };
  learner.totalAnswered = 37;
  learner.demo = true;
  learner.days = {};
  learner.days[new Date().toISOString().slice(0, 10)] = true;
  saveLearner();
  renderHome();
}

/* ---------------- session state ---------------- */
let session = null; // { mode, trap, count, correct, perCat:{}, perTrap:{}, nextTrap, newlyDefeated:[], current, answered, timerId, qStart, elapsed }

function $(id) { return document.getElementById(id); }
function showScreen(name) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  $("screen-" + name).classList.add("active");
}

/* ---------------- home / radar / trap profile ---------------- */
function barClass(acc) { return acc < 0.5 ? "weak" : acc < 0.8 ? "mid" : "strong"; }

function renderHome() {
  const totalCorrect = Object.values(learner.stats).reduce((a, s) => a + s.correct, 0);
  $("statAnswered").textContent = learner.totalAnswered;
  $("statAccuracy").textContent = learner.totalAnswered ? Math.round(100 * totalCorrect / learner.totalAnswered) + "%" : "–";
  $("statStreak").textContent = dayStreak();

  renderTrapProfile();

  const radar = $("radar");
  radar.innerHTML = "";
  if (!learner.totalAnswered) {
    radar.innerHTML = '<p class="empty-note">No data yet — answer a few questions and your weak patterns will appear here.</p>';
    $("radarNote").textContent = "";
  } else {
    Object.keys(CATEGORIES).forEach(cat => {
      const s = learner.stats[cat] || { seen: 0, correct: 0 };
      const acc = s.seen ? s.correct / s.seen : 0;
      const row = document.createElement("div");
      row.className = "radar-row";
      row.innerHTML = `<span class="rname">${CATEGORIES[cat]}</span>
        <div class="bar"><div class="${s.seen ? barClass(acc) : ""}" style="width:${s.seen ? Math.round(acc * 100) : 0}%"></div></div>
        <span class="rval">${s.seen ? Math.round(acc * 100) + "% · " + s.seen + " q" : "not tried"}</span>`;
      radar.appendChild(row);
    });
    const weak = weakestCategories(2).map(c => CATEGORIES[c]).join(" and ");
    $("radarNote").textContent = "Currently weakest: " + weak + ". The Trap Drill targets the traps behind these misses.";
  }
}

function renderTrapProfile() {
  /* Next Mission banner */
  const banner = $("missionBanner");
  banner.innerHTML = "";
  const mt = nextMissionTrap();
  if (mt) {
    const span = document.createElement("span");
    span.textContent = "Next mission — Defeat the " + TRAPS[mt].name + " trap: 5 targeted questions, about 2 minutes.";
    const btn = document.createElement("button");
    btn.className = "primary";
    btn.textContent = "Start mission →";
    btn.addEventListener("click", () => startSession("mission", { trap: mt }));
    banner.appendChild(span);
    banner.appendChild(btn);
  } else if (learner.totalAnswered === 0) {
    banner.textContent = "No traps detected yet. Answer a few Practice questions — or load the sample profile to see how this works.";
  } else {
    banner.textContent = "No active traps right now. Keep practising and new traps will be detected as they catch you.";
  }

  /* Trap rows: active (falls desc) → suspected → defeated → holding → untested */
  const order = { active: 0, suspected: 1, defeated: 2, holding: 3, untested: 4 };
  const ids = Object.keys(TRAPS).sort((a, b) => {
    const ea = learner.traps[a], eb = learner.traps[b];
    const d = order[trapStatus(ea)] - order[trapStatus(eb)];
    if (d !== 0) return d;
    return ((eb && eb.falls) || 0) - ((ea && ea.falls) || 0);
  });
  const wrap = $("trapProfile");
  wrap.innerHTML = "";
  ids.forEach(id => {
    const e = learner.traps[id];
    const st = trapStatus(e);
    const falls = e ? e.falls : 0;
    const row = document.createElement("div");
    row.className = "trap-row";
    row.innerHTML = `<span class="rname">${TRAPS[id].name}<span class="trap-ja">${TRAPS[id].nameJa}</span></span>
      <span class="tchip ${st}">${trapStatusLabel(st)}</span>
      <span class="trap-falls">${falls} fall${falls === 1 ? "" : "s"}</span>
      <span class="rval">${e && e.seen ? e.correct + "/" + e.seen + " correct" : "not tried"}</span>`;
    wrap.appendChild(row);
  });

  $("trapNote").textContent = learner.demo ? "Sample profile — this is demo data, not your real progress." : "";
  $("sampleBtn").classList.toggle("hidden", learner.totalAnswered !== 0);
}

/* ---------------- quiz flow ---------------- */
function startSession(mode, opts) {
  opts = opts || {};
  session = {
    mode, trap: opts.trap || null, count: 0, correct: 0, perCat: {}, perTrap: {},
    nextTrap: null, newlyDefeated: [],
    current: null, answered: false, timerId: null, qStart: 0, elapsed: 0
  };
  showScreen("quiz");
  nextQuestion();
}

function nextQuestion() {
  if (session.mode === "test" && session.count >= TEST_LEN) return endSession();
  if (session.mode === "mission" && session.count >= MISSION_LEN) return endSession();
  session.answered = false;
  let q;
  if (session.nextTrap) {
    q = QuestionEngine.next(learner, { trap: session.nextTrap });
    session.nextTrap = null;
  } else if (session.mode === "mission") {
    q = QuestionEngine.next(learner, { trap: session.trap });
  } else if (session.mode === "drill") {
    q = QuestionEngine.next(learner, { traps: weakestTraps(3) });
  } else {
    q = QuestionEngine.next(learner);
  }
  session.current = q;
  session.count++;

  $("qCategory").textContent = q.categoryName;
  const qt = $("qTrap");
  if (session.mode === "test") {
    qt.classList.add("hidden");
  } else {
    qt.classList.remove("hidden");
    qt.textContent = "Trap: " + TRAPS[q.trap].name;
  }
  $("qCount").textContent =
    session.mode === "test" ? `Question ${session.count} / ${TEST_LEN}` :
    session.mode === "mission" ? `Question ${session.count} / ${MISSION_LEN}` :
    `Question ${session.count}`;
  $("qSentence").textContent = q.sentence;
  $("progressBar").style.width =
    session.mode === "test" ? (session.count - 1) / TEST_LEN * 100 + "%" :
    session.mode === "mission" ? (session.count - 1) / MISSION_LEN * 100 + "%" :
    Math.min(session.count * 4, 100) + "%";

  const box = $("qOptions");
  box.innerHTML = "";
  q.options.forEach((opt, i) => {
    const b = document.createElement("button");
    b.className = "option";
    b.innerHTML = `<span class="letter">${"ABCD"[i]}</span>${opt}`;
    b.addEventListener("click", () => answer(i));
    box.appendChild(b);
  });
  $("feedback").classList.add("hidden");
  hideTrapBox();
  startTimer();
}

function startTimer() {
  clearInterval(session.timerId);
  session.qStart = Date.now();
  const t = $("timer");
  t.classList.remove("over");
  const tick = () => {
    const s = Math.floor((Date.now() - session.qStart) / 1000);
    session.elapsed = s;
    t.textContent = Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
    if (session.mode === "test") {
      if (s >= PACE_SECONDS) {
        t.classList.add("over");
        if (!session.answered) answer(-1); // timed out = wrong, auto-marked
      }
    } else if (s > PACE_SECONDS) {
      t.classList.add("over"); // pacing coach: visual nudge only
    }
  };
  tick();
  session.timerId = setInterval(tick, 250);
}

function showTrapBox(kind, title, lureJa, lureEn) {
  const box = $("trapBox");
  box.classList.remove("hidden");
  box.classList.toggle("good", kind === "good");
  $("trapTitle").textContent = title;
  $("trapLureJa").textContent = lureJa || "";
  $("trapLureEn").textContent = lureEn || "";
}
function hideTrapBox() {
  $("trapBox").classList.add("hidden");
  $("rematchBtn").classList.add("hidden");
}

function answer(i) {
  if (session.answered) return;
  session.answered = true;
  clearInterval(session.timerId);
  const q = session.current;

  const wasDefeated = !!(learner.traps[q.trap] && learner.traps[q.trap].defeated);
  const { correct, fallen } = applyAnswerToLearner(q, i);
  if (correct) session.correct++;

  if (!session.perCat[q.category]) session.perCat[q.category] = { seen: 0, correct: 0 };
  session.perCat[q.category].seen++;
  if (correct) session.perCat[q.category].correct++;

  if (!session.perTrap[q.trap]) session.perTrap[q.trap] = { seen: 0, correct: 0, falls: 0 };
  session.perTrap[q.trap].seen++;
  if (correct) session.perTrap[q.trap].correct++;
  if (fallen) {
    if (!session.perTrap[fallen]) session.perTrap[fallen] = { seen: 0, correct: 0, falls: 0 };
    session.perTrap[fallen].falls++;
  }

  const justDefeated = correct && !wasDefeated &&
    !!(learner.traps[q.trap] && learner.traps[q.trap].defeated);
  if (justDefeated && !session.newlyDefeated.includes(q.trap)) session.newlyDefeated.push(q.trap);

  [...$("qOptions").children].forEach((b, idx) => {
    b.disabled = true;
    if (idx === q.answer) b.classList.add("correct");
    else if (idx === i) b.classList.add("wrong");
  });

  if (session.mode === "test") {
    // In test mode there is no per-question explanation — move on fast.
    setTimeout(nextQuestion, 650);
    return;
  }
  const ft = $("feedbackTitle");
  ft.textContent = i === -1 ? "Time!" : correct ? "Correct!" : "Not quite — the answer is " + "ABCD"[q.answer] + ".";
  ft.className = correct ? "good" : "bad";
  $("whyEn").textContent = q.why;
  $("whyJa").textContent = q.whyJa;
  $("feedback").classList.remove("hidden");

  /* Trap feedback (practice / drill / mission only) */
  hideTrapBox();
  if (!correct && fallen) {
    let title = "🪤 You fell into the " + TRAPS[fallen].name + " trap";
    if (learner.traps[fallen] && learner.traps[fallen].falls === 2) {
      title += " — that's the second time: this is an Active trap now, not a guess.";
    }
    showTrapBox("bad", title, TRAPS[fallen].lureJa, TRAPS[fallen].lure);
    $("rematchBtn").classList.remove("hidden");
  } else if (correct) {
    const e = learner.traps[q.trap];
    if (e && e.falls >= 1) {
      if (justDefeated) {
        showTrapBox("good", "⚔ Trap provisionally defeated: " + TRAPS[q.trap].name +
          "! It will still come back now and then to check.", "", "");
      } else {
        showTrapBox("good", "Trap avoided: " + TRAPS[q.trap].name +
          " — clean streak " + e.streak + "/3 toward defeating it.", "", "");
      }
    }
  }
}

function endSession() {
  clearInterval(session.timerId);
  const total = session.mode === "test" ? TEST_LEN : session.count;
  const pct = total ? Math.round(100 * session.correct / total) : 0;
  $("resultScore").textContent = session.correct + "/" + total;
  $("resultPct").textContent = pct + "%";
  $("resultTitle").textContent =
    session.mode === "test" ? "Test complete" :
    session.mode === "mission" ? "Mission complete" : "Session complete";
  $("resultMessage").textContent =
    pct >= 80 ? "Excellent — this pace and accuracy are on track for a strong Reading score." :
    pct >= 60 ? "Solid progress. Your remaining misses are concentrated in the patterns below." :
    pct >= 40 ? "Good start. Part 5 rewards pattern recognition — the drill mode below is built for exactly that." :
                "Every expert started here. Focus on one weak pattern at a time and the score will move.";

  const bd = $("resultBreakdown");
  bd.innerHTML = "";
  Object.keys(session.perCat).forEach(cat => {
    const s = session.perCat[cat];
    const acc = s.correct / s.seen;
    const row = document.createElement("div");
    row.className = "radar-row";
    row.innerHTML = `<span class="rname">${CATEGORIES[cat]}</span>
      <div class="bar"><div class="${barClass(acc)}" style="width:${Math.round(acc * 100)}%"></div></div>
      <span class="rval">${s.correct}/${s.seen}</span>`;
    bd.appendChild(row);
  });

  const rt = $("resultTraps");
  rt.innerHTML = "";
  const trapIds = Object.keys(session.perTrap);
  if (!trapIds.length) {
    rt.innerHTML = '<p class="empty-note">No trap data this session.</p>';
  }
  trapIds.forEach(id => {
    const s = session.perTrap[id];
    const acc = s.seen ? s.correct / s.seen : 0;
    const row = document.createElement("div");
    row.className = "radar-row";
    row.innerHTML = `<span class="rname">${TRAPS[id].name}</span>
      <div class="bar"><div class="${s.seen ? barClass(acc) : ""}" style="width:${s.seen ? Math.round(acc * 100) : 0}%"></div></div>
      <span class="rval">${s.correct}/${s.seen} · ${s.falls} fall${s.falls === 1 ? "" : "s"} · ${trapStatusLabel(trapStatus(learner.traps[id]))}</span>`;
    rt.appendChild(row);
  });
  session.newlyDefeated.forEach(id => {
    const p = document.createElement("p");
    p.className = "defeated-callout";
    p.textContent = "⚔ Provisionally defeated: " + TRAPS[id].name;
    rt.appendChild(p);
  });

  const mt = nextMissionTrap();
  if (mt) {
    $("resultAdvice").textContent = "Your most active trap: " + TRAPS[mt].name +
      ". Start its mission from the home screen to defeat it.";
  } else {
    const weak = weakestCategories(2).map(c => CATEGORIES[c]).join(" and ");
    $("resultAdvice").textContent = "Your all-time weakest patterns: " + weak + ". Run the Trap Drill to attack them directly.";
  }
  showScreen("results");
  renderHome();
}

/* ---------------- wiring ---------------- */
document.querySelectorAll(".mode-card").forEach(card => {
  card.addEventListener("click", () => startSession(card.dataset.mode));
});
$("nextBtn").addEventListener("click", nextQuestion);
$("rematchBtn").addEventListener("click", () => {
  if (!session || !session.current) return;
  session.nextTrap = session.current.trap;
  nextQuestion();
});
$("sampleBtn").addEventListener("click", seedDemoProfile);
$("quitBtn").addEventListener("click", () => {
  clearInterval(session.timerId);
  // Mission ends like practice: show results if anything was answered.
  if (session.mode !== "test" && session.count > 1) { endSession(); }
  else { renderHome(); showScreen("home"); }
});
$("againBtn").addEventListener("click", () => startSession(session.mode, { trap: session.trap }));
$("homeBtn").addEventListener("click", () => { renderHome(); showScreen("home"); });
$("resetBtn").addEventListener("click", () => {
  if (confirm("Reset all progress in this browser?")) {
    try { localStorage.removeItem(LS_KEY); } catch (e) {}
    location.reload();
  }
});

renderHome();

/* Demo seed: ?demo=1 on a fresh browser (no stored v2 learner). */
try {
  if (new URLSearchParams(location.search).get("demo") === "1" && !localStorage.getItem(LS_KEY)) {
    seedDemoProfile();
  }
} catch (e) { /* location / storage unavailable */ }

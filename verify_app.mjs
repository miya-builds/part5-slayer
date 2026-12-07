/* Verification for the Grammar Trap Detector learner model in app.js.
   Stubs localStorage and a minimal document, loads questions.js + app.js
   via Node's vm module (same trick as verify.mjs), and asserts the trap
   state machine through applyAnswerToLearner with synthetic questions.
   Run: node verify_app.mjs   (exit code non-zero on any failure) */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const qsrc = readFileSync(join(here, "questions.js"), "utf8");
const asrc = readFileSync(join(here, "app.js"), "utf8");

/* ---------- minimal DOM stub ---------- */
function makeEl(id) {
  const classes = new Set();
  return {
    id, tagName: "DIV", children: [], style: {}, dataset: {},
    textContent: "", innerHTML: "", className: "", disabled: false, value: "",
    classList: {
      add(...cs) { cs.forEach(c => classes.add(c)); },
      remove(...cs) { cs.forEach(c => classes.delete(c)); },
      toggle(c, force) {
        if (force === undefined) { classes.has(c) ? classes.delete(c) : classes.add(c); }
        else if (force) { classes.add(c); } else { classes.delete(c); }
      },
      contains(c) { return classes.has(c); }
    },
    addEventListener() {},
    removeEventListener() {},
    appendChild(child) { this.children.push(child); return child; },
    setAttribute() {},
    getAttribute() { return null; }
  };
}
const byId = new Map();
const documentStub = {
  getElementById(id) {
    if (!byId.has(id)) byId.set(id, makeEl(id));
    return byId.get(id);
  },
  querySelectorAll() { return []; },
  createElement(tag) { return makeEl(tag); }
};

/* ---------- localStorage stub ---------- */
const store = new Map();
const localStorageStub = {
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); }
};

const sandbox = {
  console,
  localStorage: localStorageStub,
  document: documentStub,
  location: { search: "", reload() {} },
  setInterval, clearInterval, setTimeout, clearTimeout,
  URL, URLSearchParams,
  confirm() { return false; }
};
const ctx = vm.createContext(sandbox);
vm.runInContext(
  qsrc + "\n" + asrc +
  "\n;globalThis.__app = { applyAnswerToLearner, trapStatus, TRAP_STATUS_LABELS, seedDemoProfile, weakestTraps, getLearner: () => learner };",
  ctx
);
const A = ctx.__app;
const L = () => A.getLearner();

let failures = 0;
function check(cond, msg) {
  if (cond) { console.log("ok: " + msg); }
  else { failures++; console.error("FAIL: " + msg); }
}

/* ---------- required functions exist ---------- */
check(typeof A.applyAnswerToLearner === "function", "applyAnswerToLearner exists");
check(typeof A.trapStatus === "function", "trapStatus exists");
check(typeof A.seedDemoProfile === "function", "seedDemoProfile exists");
check(typeof A.weakestTraps === "function", "weakestTraps exists");
check(A.trapStatus(undefined) === "untested", "trapStatus(undefined) === 'untested'");
check(A.TRAP_STATUS_LABELS.defeated === "Provisionally Defeated", "label: defeated");
check(A.TRAP_STATUS_LABELS.active === "Active Trap", "label: active");
check(A.TRAP_STATUS_LABELS.suspected === "Suspected", "label: suspected");
check(A.TRAP_STATUS_LABELS.holding === "Holding Strong", "label: holding");
check(A.TRAP_STATUS_LABELS.untested === "Untested", "label: untested");

/* Synthetic question: primary trap deadline_duration, answer index 0,
   option 1 is the deadline_duration lure (mirrors a real variant). */
const qDD = {
  category: "by_until", answer: 0, trap: "deadline_duration",
  dtrap: [null, "deadline_duration", "since_for", "since_for"]
};

/* (a) one fall into deadline_duration -> suspected */
let r = A.applyAnswerToLearner(qDD, 1);
check(r.correct === false && r.fallen === "deadline_duration", "(a) fall reported");
check(L().traps.deadline_duration.falls === 1, "(a) falls === 1");
check(A.trapStatus(L().traps.deadline_duration) === "suspected", "(a) status suspected");

/* (b) second fall -> active */
r = A.applyAnswerToLearner(qDD, 1);
check(r.fallen === "deadline_duration", "(b) fall reported");
check(L().traps.deadline_duration.falls === 2, "(b) falls === 2");
check(A.trapStatus(L().traps.deadline_duration) === "active", "(b) status active");

/* (c) three consecutive correct on deadline_duration-primary -> defeated */
for (let i = 0; i < 3; i++) r = A.applyAnswerToLearner(qDD, 0);
check(r.correct === true && r.fallen === null, "(c) correct, no fall");
check(L().traps.deadline_duration.streak === 3, "(c) streak === 3");
check(L().traps.deadline_duration.defeated === true, "(c) defeated flag set");
check(A.trapStatus(L().traps.deadline_duration) === "defeated", "(c) status defeated");

/* (d) a new fall after defeat -> defeated false, status active */
r = A.applyAnswerToLearner(qDD, 1);
check(r.fallen === "deadline_duration", "(d) fall reported");
check(L().traps.deadline_duration.defeated === false, "(d) defeated cleared");
check(L().traps.deadline_duration.falls === 3, "(d) falls === 3");
check(A.trapStatus(L().traps.deadline_duration) === "active", "(d) status active again");

/* (e) timeout (-1) records NO fall */
const qTense = {
  category: "verb_form", answer: 0, trap: "tense",
  dtrap: [null, "tense", "tense", "word_form"]
};
r = A.applyAnswerToLearner(qTense, -1);
check(r.correct === false && r.fallen === null, "(e) timeout: wrong, fallen null");
check(!L().traps.tense || L().traps.tense.falls === 0, "(e) timeout: tense falls === 0");

/* (f) fall via a distractor whose trap differs from the primary trap
       increments THAT trap's falls (primary gets none) */
const before = L().traps.deadline_duration.falls;
const qSF = {
  category: "by_until", answer: 0, trap: "since_for",
  dtrap: [null, "deadline_duration", "since_for", "deadline_duration"]
};
r = A.applyAnswerToLearner(qSF, 1);
check(r.fallen === "deadline_duration", "(f) fallen is the distractor's trap");
check(L().traps.deadline_duration.falls === before + 1, "(f) deadline_duration falls incremented");
check(!L().traps.since_for || L().traps.since_for.falls === 0, "(f) primary trap since_for got no fall");
check(L().traps.since_for && L().traps.since_for.seen === 1, "(f) primary trap seen incremented");

/* weakestTraps ranks the fallen trap first */
check(A.weakestTraps(1)[0] === "deadline_duration", "weakestTraps(1) is deadline_duration");

/* seedDemoProfile (resets the learner to the sample) */
A.seedDemoProfile();
check(L().demo === true, "demo: flag set");
check(L().totalAnswered === 37, "demo: totalAnswered === 37");
check(L().traps.deadline_duration.falls === 3, "demo: deadline_duration falls === 3");
check(L().traps.prep_conj.falls === 2, "demo: prep_conj falls === 2");
check(A.trapStatus(L().traps.deadline_duration) === "active", "demo: deadline_duration active");
check(A.trapStatus(L().traps.word_form) === "holding", "demo: word_form holding (0 falls, seen >= 3)");
check(store.has("part5slayer.v2"), "demo: persisted under part5slayer.v2");

/* ---------- summary ---------- */
if (failures > 0) {
  console.error(`\nVERIFY_APP FAILED: ${failures} failure(s)`);
  process.exit(1);
}
console.log("\nVERIFY_APP PASSED");

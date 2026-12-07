/* Verification for the Grammar Trap Detector data layer in questions.js.
   Loads questions.js (pure data/logic, no browser globals) via Node's vm
   module, captures its top-level consts, and asserts the trap contract.
   Run: node verify.mjs   (exit code non-zero on any failure) */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "questions.js"), "utf8");

const ctx = vm.createContext({});
vm.runInContext(
  src + "\n;globalThis.__exports = { TEMPLATES, TRAPS, CATEGORIES, LocalTemplateEngine, QuestionEngine };",
  ctx
);
const { TEMPLATES, TRAPS, CATEGORIES, LocalTemplateEngine } = ctx.__exports;

let failures = 0;
function check(cond, msg) {
  if (!cond) { failures++; console.error("FAIL: " + msg); }
}

/* ---------- TRAPS table ---------- */
const EXPECTED_TRAP_IDS = [
  "deadline_duration", "since_for", "prep_conj", "set_phrase", "word_form",
  "voice", "agreement", "tense", "pronoun_form", "count_compare"
];
const trapIds = Object.keys(TRAPS);
check(trapIds.length === 10, `TRAPS should have exactly 10 ids, got ${trapIds.length}`);
for (const id of EXPECTED_TRAP_IDS) {
  check(id in TRAPS, `TRAPS missing id ${id}`);
  if (id in TRAPS) {
    const t = TRAPS[id];
    check(typeof t.name === "string" && t.name.length > 0, `TRAPS.${id}.name missing`);
    check(typeof t.nameJa === "string" && t.nameJa.length > 0, `TRAPS.${id}.nameJa missing`);
    check(typeof t.lure === "string" && t.lure.length > 0, `TRAPS.${id}.lure missing`);
    check(typeof t.lureJa === "string" && t.lureJa.length > 0, `TRAPS.${id}.lureJa missing`);
  }
}
const validTrap = (x) => typeof x === "string" && x in TRAPS;

/* ---------- variant-level contract ---------- */
const EXPECTED_COUNTS = {
  deadline_duration: 5, since_for: 4, prep_conj: 5, set_phrase: 9,
  word_form: 6, voice: 4, agreement: 4, tense: 4,
  pronoun_form: 4, count_compare: 5
};
const counts = {};
let totalVariants = 0;
for (const t of TEMPLATES) {
  check(t.cat in CATEGORIES, `template cat ${t.cat} not in CATEGORIES`);
  for (const v of t.variants) {
    totalVariants++;
    const label = `[${t.cat}] ${v.s.slice(0, 50)}`;
    check(validTrap(v.trap), `${label}: invalid primary trap ${JSON.stringify(v.trap)}`);
    if (validTrap(v.trap)) counts[v.trap] = (counts[v.trap] || 0) + 1;
    check(Array.isArray(v.dtrap) && v.dtrap.length === 4,
      `${label}: dtrap must be an array of length 4`);
    check(Array.isArray(v.opts) && v.opts.length === 4, `${label}: opts must have length 4`);
    check(Number.isInteger(v.a) && v.a >= 0 && v.a < 4, `${label}: answer index out of range`);
    if (Array.isArray(v.dtrap) && v.dtrap.length === 4) {
      v.dtrap.forEach((d, i) => {
        if (i === v.a) check(d === null, `${label}: dtrap[answer] must be null, got ${JSON.stringify(d)}`);
        else check(validTrap(d), `${label}: dtrap[${i}] must be a valid trap id, got ${JSON.stringify(d)}`);
      });
      check(v.dtrap.filter((d) => d === null).length === 1,
        `${label}: dtrap must contain exactly one null`);
    }
  }
}
check(totalVariants === 50, `total variants should be 50, got ${totalVariants}`);
for (const [id, n] of Object.entries(EXPECTED_COUNTS)) {
  check(counts[id] === n, `primary count for ${id}: expected ${n}, got ${counts[id] || 0}`);
}

/* ---------- draw-level contract ---------- */
const learner = { stats: {} };
function checkDraw(q, label, allowedTraps) {
  check(Array.isArray(q.options) && q.options.length === 4, `${label}: options length != 4`);
  check(new Set(q.options).size === 4, `${label}: options not unique: ${JSON.stringify(q.options)}`);
  check(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < 4, `${label}: bad answer index`);
  check(validTrap(q.trap), `${label}: bad trap ${JSON.stringify(q.trap)}`);
  if (allowedTraps) check(allowedTraps.includes(q.trap),
    `${label}: trap ${q.trap} not in requested set ${allowedTraps.join(",")}`);
  check(Array.isArray(q.dtrap) && q.dtrap.length === 4, `${label}: dtrap length != 4`);
  if (Array.isArray(q.dtrap) && q.dtrap.length === 4) {
    check(q.dtrap[q.answer] === null, `${label}: dtrap[answer] must be null after shuffle`);
    q.dtrap.forEach((d, i) => {
      if (i !== q.answer) check(validTrap(d), `${label}: dtrap[${i}] invalid: ${JSON.stringify(d)}`);
    });
  }
  check(!/\{\w+\}/.test(q.sentence), `${label}: unfilled slot in "${q.sentence}"`);
}

for (let i = 0; i < 600; i++) {
  checkDraw(LocalTemplateEngine.next(learner), `unfiltered draw #${i}`, null);
}
for (const id of EXPECTED_TRAP_IDS) {
  for (let i = 0; i < 100; i++) {
    checkDraw(LocalTemplateEngine.next(learner, { trap: id }), `trap-filtered (${id}) draw #${i}`, [id]);
  }
}
/* extra filter shapes: { traps: [...] } and { cats: [...] } */
for (let i = 0; i < 50; i++) {
  checkDraw(LocalTemplateEngine.next(learner, { traps: ["tense", "voice"] }),
    `traps-filtered draw #${i}`, ["tense", "voice"]);
  const q = LocalTemplateEngine.next(learner, { cats: ["compare"] });
  checkDraw(q, `cats-filtered draw #${i}`, null);
  check(q.category === "compare", `cats-filtered draw #${i}: category ${q.category} != compare`);
}
/* unknown trap filter must fall back to a valid unfiltered question */
checkDraw(LocalTemplateEngine.next(learner, { trap: "no_such_trap" }), "fallback draw", null);

/* ---------- summary ---------- */
console.log(`TRAPS: ${trapIds.length} ids`);
console.log(`Variants: ${totalVariants} total`);
console.log("Primary trap counts:");
for (const id of EXPECTED_TRAP_IDS) {
  console.log(`  ${id}: ${counts[id] || 0} (expected ${EXPECTED_COUNTS[id]})`);
}
console.log("Draws checked: 600 unfiltered + 100 per trap (1000) + 100 extra filter-shape + 1 fallback");
if (failures > 0) {
  console.error(`\nVERIFY FAILED: ${failures} failure(s)`);
  process.exit(1);
}
console.log("\nVERIFY PASSED");

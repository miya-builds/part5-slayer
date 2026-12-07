# Part5 Slayer — Grammar Trap Detector for TOEIC® Part 5

**Don't just correct your mistakes. Defeat them.**

Part5 Slayer is an **AI-powered grammar misconception detector** that uses
TOEIC Part 5 as its training ground — built for Japanese learners aiming at
TOEIC 600. It doesn't just mark answers right or wrong: it discovers *why* you
keep choosing the wrong one, names the trap behind it, explains it in Japanese,
and drills that trap with fresh sentences until you defeat it.

## Run it

No build step, no server, no API key. Either:

- open `index.html` directly in a browser, or
- serve the folder: `python3 -m http.server` then visit `http://localhost:8000`

Progress is stored in the browser's localStorage.

**Demo data:** open the app with **`?demo=1`** (e.g. `index.html?demo=1`) to
preload a clearly labelled sample learner profile, so the Grammar Trap Profile
is populated from the first screen.

## What it does

- **Grammar Trap Detector** — every distractor is tagged with the trap that
  makes it tempting. Pick a wrong option and the app names the trap you fell
  into, explains in Japanese why that option tempts a Japanese speaker, then
  why the correct answer works. All four options are explained.
- **Grammar Trap Profile** — weak spots tracked **by trap**, not by topic:
  falls per trap and accuracy on that trap's questions, with a transparent
  status rule:
  - **1 fall = Suspected trap** (could be a guess)
  - **2+ falls = Active trap** (confirmed misconception)
  - **3 consecutive correct answers on distinct questions after falling =
    Provisionally Defeated** (still re-checked later)
- **Trap → Explain → Retest loop** — after a fall, "Rematch this trap" serves
  a *different sentence* testing the same distinction. A "Next Mission" banner
  proposes e.g. *"Defeat the Deadline vs. Duration trap — 5 targeted
  questions, about 2 minutes"* and starts a 5-question **Trap Mission**.
- **Generative question engine** — grammar-rule templates with slot filling
  (names, companies, dates, documents…) produce fresh questions every session;
  50 rule variants expand into 1,000+ surface combinations, so a retest is
  never a sentence you have seen before.
- **Modes** — Practice (untimed, instant bilingual explanations + trap box),
  Test (10 questions at the real 20-seconds-per-question Part 5 pace),
  Trap Drill (focused practice on your weakest traps), plus Trap Missions.
- **Bilingual explanations** — every question carries a rule-based English
  explanation plus a Japanese gloss. Explanations are generated from the same
  rule that generated the question, so they cannot hallucinate.

## The 10 grammar traps

1. **Deadline vs. Duration** — *by* / *until*
2. **Starting Point vs. Length** — *since* / *for*
3. **Noun Phrase or Clause?** — *despite* / *although*
4. **Business Set Phrases** — fixed business expressions
5. **Part-of-Speech Trap** — the right word in the wrong form
6. **Active or Passive?** — verb voice
7. **Subject–Verb Agreement**
8. **Tense Signals** — time expressions that force a tense
9. **Pronoun Form** — subject / object / possessive / reflexive
10. **Count & Compare** — quantity and comparison forms

## Architecture

| File | Role |
|---|---|
| `index.html` | Screens: home / quiz / results |
| `style.css` | Responsive dark UI |
| `questions.js` | Question engine: slot data, rule templates, the 10-trap taxonomy + distractor trap tags, `LocalTemplateEngine`, `LLMEngine` plug-in stub |
| `app.js` | Learner model + misconception model (trap falls, statuses, fall-pattern detection), adaptive scheduler, session flow, pacing coach, Trap Profile |

Answer checking is **100% deterministic**, taken from the validated, original
question bank — no LLM ever judges correctness. The question engine sits
behind a `next(learner)` interface. To plug in an LLM generator, implement
`LLMEngine.next()` returning the same question object shape and set
`LLMEngine.enabled = true` — the misconception model, pacing coach and
analytics are engine-agnostic. The shipped demo makes **no network calls**
and uses **no API key**; the LLM plug-in slot is disabled future work.

## Notes

- TOEIC is a registered trademark of ETS. This is an independent study tool,
  not affiliated with ETS, and contains no official test questions — every
  question is generated from original grammar-rule templates.

/* ============================================================
   Part5 Slayer — Generative Question Engine (local, no API key)
   ------------------------------------------------------------
   Questions are NOT a fixed bank. Each template carries slots
   ({name}, {company}, {day} ...) that are filled at runtime, so
   the same grammar pattern surfaces in hundreds of combinations.
   Every variant encodes its own answer + a rule-based explanation
   (English + Japanese), so explanations can never hallucinate:
   they are generated from the same rule that made the question.

   Grammar Trap Detector layer: every variant also carries a
   primary grammar-trap tag (trap, a key of TRAPS below) naming
   the misconception the question tests, plus dtrap — one tag
   per option (null at the answer) naming the misconception
   that makes THAT distractor tempting. The app can therefore
   record WHICH trap a learner fell into, not just that they
   missed the question, and LocalTemplateEngine.next can be
   filtered by trap(s) or category for targeted drills.

   The engine sits behind a small interface (generateQuestion)
   so an LLM-backed engine can be dropped in later — see
   LLMEngine stub at the bottom of this file.
   ============================================================ */

const SLOTS = {
  name:    ["Ms. Tanaka", "Mr. Garcia", "Ms. O'Brien", "Mr. Kim", "Ms. Patel", "Mr. Novak", "Ms. Suzuki", "Mr. Ahmed"],
  company: ["Northwind Traders", "Kaizen Logistics", "Brightline Media", "Vertex Systems", "Harbor Foods", "Alto Consulting"],
  day:     ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
  date:    ["March 3", "April 15", "June 30", "September 12", "October 20", "November 8"],
  dept:    ["marketing", "human resources", "accounting", "sales", "logistics", "customer service"],
  doc:     ["quarterly report", "sales forecast", "budget proposal", "project plan", "audit summary", "marketing plan"],
  city:    ["Osaka", "Singapore", "Toronto", "Frankfurt", "Sydney", "Chicago"],
  product: ["laptop", "printer", "software package", "office chair", "scanner", "tablet"]
};

/* Categories (id -> display name) */
const CATEGORIES = {
  by_until:   "Time: by / until",
  set_phrase: "Business set phrases",
  word_form:  "Word forms",
  verb_form:  "Verb forms & voice",
  pronoun:    "Pronouns & relatives",
  conj_prep:  "Conjunctions & prepositions",
  vocab:      "Business vocabulary",
  compare:    "Comparisons & quantity"
};

/* Grammar traps (id -> display names + the lure, EN + JA).
   A variant's `trap` is its primary trap; its `dtrap` array is
   aligned with `opts` (pre-shuffle): null at the answer index,
   a trap id at every distractor naming why it tempts. */
const TRAPS = {
  deadline_duration: { name: "Deadline vs. Duration", nameJa: "締切 vs. 継続の罠",
    lure: "In Japanese, both 'by Friday' and 'until Friday' feel like 「金曜まで」. BY marks the deadline of a one-time action; UNTIL marks something that continues up to that point.",
    lureJa: "by も until も日本語では『〜まで』に聞こえるのが罠。by は『その時点までに完了』、until は『その時点までずっと続く』動作・状態に使います。" },
  since_for: { name: "Starting Point vs. Length", nameJa: "起点 vs. 長さの罠",
    lure: "SINCE takes a starting point (since 2019), FOR takes a length (for five years), WITHIN takes a time window (within 30 days). Japanese 「〜から」「〜の間」 does not map one-to-one.",
    lureJa: "『〜から』『〜の間』は英語では起点（since）・長さ（for）・枠（within）で言い分けます。日本語の感覚で選ぶと混ざります。" },
  prep_conj: { name: "Noun Phrase or Clause?", nameJa: "後ろは名詞か文かの罠",
    lure: "DESPITE, BECAUSE OF and DURING are followed by a noun phrase; ALTHOUGH, BECAUSE and WHILE need a full clause. Choosing by meaning alone — without checking what follows — is the trap.",
    lureJa: "意味だけで選ぶと落ちる罠。despite・because of・during の後ろは名詞、although・because・while の後ろは文（主語＋動詞）。まず『後ろの形』を見ましょう。" },
  set_phrase: { name: "Business Set Phrases", nameJa: "ビジネス定型表現の罠",
    lure: "Some expressions only exist as fixed chunks — 'in charge of', 'on behalf of', 'as soon as', 'fill out a form'. Translating word by word from Japanese cannot produce them.",
    lureJa: "単語ごとに訳しても出てこない『かたまり』の表現。in charge of のように、まるごと覚えるしかないのが罠です。" },
  word_form: { name: "Part-of-Speech Trap", nameJa: "品詞の罠",
    lure: "All four options have similar meanings, but the sentence slot only accepts one part of speech. Choosing by meaning instead of by the slot's grammar is the trap.",
    lureJa: "意味は合っているのに品詞が違う選択肢が並びます。空欄が『名詞の席』か『副詞の席』かを見ずに意味で選ぶと落ちます。" },
  voice: { name: "Active or Passive?", nameJa: "能動・受動の罠",
    lure: "Ask whether the subject does the action or receives it. Invoices do not send themselves. Japanese avoids the passive, so learners reach for active forms.",
    lureJa: "主語が『する側』か『される側』か。日本語は受動態を避ける傾向があるので、つい能動態を選んでしまいます。" },
  agreement: { name: "Subject–Verb Agreement", nameJa: "主語と動詞の一致の罠",
    lure: "The verb must agree with the core of the subject ('the number of…' is singular, 'each' is singular, 'neither…nor' follows the nearer subject) — not with the noun right before the verb.",
    lureJa: "動詞の直前の名詞につられて選ぶ罠。主語の『核』（The number は単数、each は単数）を見ることが大切です。" },
  tense: { name: "Tense Signals", nameJa: "時制の合図の罠",
    lure: "Signal phrases choose the tense: 'by the time' → past perfect, 'since' → present perfect, a finished past year → simple past. Ignoring the signal is the trap.",
    lureJa: "by the time や since のような『合図の語句』が時制を決めます。動詞の形だけ見て選ぶと落ちます。" },
  pronoun_form: { name: "Pronoun Form", nameJa: "代名詞の形の罠",
    lure: "Similar-looking pronouns differ in job: THEIR goes before a noun, THEIRS stands alone; object case after verbs (asked HIM); WHO for people, WHICH for things, WHERE for places.",
    lureJa: "their と theirs のように形が似た代名詞が並ぶ罠。『名詞の前に置ける形か』『動詞の後ろの形か』で見分けます。" },
  count_compare: { name: "Count & Compare", nameJa: "数と比較の罠",
    lure: "FEWER for countable nouns, LESS for uncountable; long adjectives compare with MORE; three or more things need THE MOST. Japanese 「もっと」 tempts learners to add 'more' everywhere.",
    lureJa: "『もっと』と聞いて安易に more を付ける、可算名詞に less を使う、などが定番の落ちどころ。名詞が数えられるか、比べる対象の数を見ましょう。" }
};

/* Each template: cat + variants[].
   variant: s = sentence with ___ blank and {slot} placeholders,
            opts = 4 options, a = index of correct option,
            trap = primary grammar-trap id (key of TRAPS),
            dtrap = per-option trap ids aligned with opts,
                    null at the answer index,
            why = English explanation, whyJa = Japanese explanation. */
const TEMPLATES = [
  /* ---------------- by / until ---------------- */
  { cat: "by_until", variants: [
    { s: "Please submit the {doc} ___ {day} at the latest.",
      opts: ["by", "until", "for", "since"], a: 0,
      trap: "deadline_duration", dtrap: [null, "deadline_duration", "since_for", "since_for"],
      why: "'Submit' is a one-time deadline action, so use BY + deadline. UNTIL is for an action that continues up to a point in time.",
      whyJa: "「提出する」は締切までに完了する動作なので by＋期限。until は「〜までずっと続く」動作に使います。" },
    { s: "{name} will stay at the {city} office ___ Friday to finish the training.",
      opts: ["by", "until", "at", "on"], a: 1,
      trap: "deadline_duration", dtrap: ["deadline_duration", null, "deadline_duration", "deadline_duration"],
      why: "'Stay' continues over a period of time, so use UNTIL Friday. BY would mean the staying must be completed before Friday, which makes no sense.",
      whyJa: "「滞在する」は金曜まで続く動作なので until。by は「〜までに完了」の意味なので不自然です。" },
    { s: "The new branch must be ready ___ the end of this month.",
      opts: ["until", "by", "during", "while"], a: 1,
      trap: "deadline_duration", dtrap: ["deadline_duration", null, "prep_conj", "prep_conj"],
      why: "A state ('be ready') must be achieved at or before a deadline: BY the end of the month.",
      whyJa: "「準備ができている」状態を期限までに達成するので by。deadline には by が基本です。" },
    { s: "The help desk is open ___ 9 p.m. on weekdays.",
      opts: ["by", "until", "to until", "for"], a: 1,
      trap: "deadline_duration", dtrap: ["deadline_duration", null, "word_form", "since_for"],
      why: "Being open is a continuing state that lasts up to 9 p.m.: UNTIL 9 p.m.",
      whyJa: "「開いている」状態が夜9時まで続くので until。" }
  ]},
  { cat: "by_until", variants: [
    { s: "Customers may return any {product} ___ 30 days of purchase for a full refund.",
      opts: ["within", "until", "by until", "among"], a: 0,
      trap: "since_for", dtrap: [null, "deadline_duration", "word_form", "word_form"],
      why: "WITHIN + period means 'inside that time limit' — the standard phrase for return windows and deadlines measured in days.",
      whyJa: "within＋期間で「〜以内に」。返品期限のような「期間の枠」を表す定番表現です。" },
    { s: "{name} has been in charge of the {dept} department ___ 2019.",
      opts: ["by", "until", "since", "for"], a: 2,
      trap: "since_for", dtrap: ["deadline_duration", "deadline_duration", null, "since_for"],
      why: "With the present perfect and a starting point in time, use SINCE 2019. FOR is used with a length of time (for five years).",
      whyJa: "現在完了＋「起点」には since。for は「5年間」のような長さに使います。" }
  ]},

  /* ---------------- business set phrases ---------------- */
  { cat: "set_phrase", variants: [
    { s: "Please see the ___ file for the updated price list.",
      opts: ["attached", "attaching", "attachment", "attach"], a: 0,
      trap: "set_phrase", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "The set phrase is 'the attached file'. ATTACHMENT is a noun ('the attachment'), so it cannot sit before 'file' here as naturally as the adjective ATTACHED.",
      whyJa: "the attached file（添付ファイル）が定型表現。attachment は名詞なのでこの位置には attached が自然です。" },
    { s: "{name} is in charge ___ the new {dept} team.",
      opts: ["of", "for", "with", "at"], a: 0,
      trap: "set_phrase", dtrap: [null, "set_phrase", "set_phrase", "set_phrase"],
      why: "The set phrase is 'be in charge OF' (responsible for). Don't confuse it with 'in the charge of' (being looked after by).",
      whyJa: "be in charge of 〜（〜の責任者である）が定型表現です。" },
    { s: "___ behalf of {company}, I would like to thank you for your support.",
      opts: ["On", "In", "At", "By"], a: 0,
      trap: "set_phrase", dtrap: [null, "set_phrase", "set_phrase", "set_phrase"],
      why: "The set phrase is 'ON behalf of' = representing someone or a company.",
      whyJa: "on behalf of 〜（〜を代表して）が定型表現です。" },
    { s: "Please contact us ___ if you have any questions about the invoice.",
      opts: ["at any time", "any times", "on any time", "in any time"], a: 0,
      trap: "set_phrase", dtrap: [null, "word_form", "set_phrase", "set_phrase"],
      why: "The set phrase is 'at any time' — feel free to contact us whenever you like.",
      whyJa: "at any time（いつでもどうぞ）が定型表現です。" }
  ]},
  { cat: "set_phrase", variants: [
    { s: "{name} is responsible ___ processing all travel requests.",
      opts: ["for", "of", "to", "with"], a: 0,
      trap: "set_phrase", dtrap: [null, "set_phrase", "set_phrase", "set_phrase"],
      why: "'Be responsible FOR' + noun / -ing is the set phrase for having a duty.",
      whyJa: "be responsible for 〜（〜を担当する）が定型表現です。" },
    { s: "We will ship your order as soon ___ possible.",
      opts: ["as", "than", "that", "so"], a: 0,
      trap: "set_phrase", dtrap: [null, "set_phrase", "set_phrase", "set_phrase"],
      why: "'As soon AS possible' is a fixed business phrase meaning 'at the earliest possible time'.",
      whyJa: "as soon as possible（できるだけ早く）はビジネス定番の決まり文句です。" }
  ]},

  /* ---------------- word forms ---------------- */
  { cat: "word_form", variants: [
    { s: "The committee will make a ___ about the budget next week.",
      opts: ["decision", "decide", "decisive", "decisively"], a: 0,
      trap: "word_form", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "After 'make a', a NOUN is needed: 'make a decision'. DECIDE is a verb, DECISIVE an adjective, DECISIVELY an adverb.",
      whyJa: "make a の後には名詞が必要 → decision。make a decision は頻出コロケーションです。" },
    { s: "The new software was ___ received by our clients.",
      opts: ["well", "good", "goodness", "welly"], a: 0,
      trap: "word_form", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "The blank modifies the verb 'received', so an ADVERB is needed. The adverb of GOOD is WELL ('was well received' = got a good reaction).",
      whyJa: "動詞 received を修飾するので副詞。good の副詞形は well です（well received＝好評）。" },
    { s: "{company} is known for its ___ customer service.",
      opts: ["excellent", "excellence", "excellently", "excel"], a: 0,
      trap: "word_form", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "Before the noun phrase 'customer service' an ADJECTIVE is needed: EXCELLENT.",
      whyJa: "名詞 customer service の前なので形容詞 excellent。" }
  ]},
  { cat: "word_form", variants: [
    { s: "Applicants must complete the form ___ and sign it at the bottom.",
      opts: ["accurately", "accurate", "accuracy", "accurateness"], a: 0,
      trap: "word_form", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "The blank modifies the verb 'complete', so the ADVERB 'accurately' is correct.",
      whyJa: "動詞 complete を修飾するので副詞 accurately。" },
    { s: "Sales rose ___ after the new advertising campaign began.",
      opts: ["sharply", "sharp", "sharpness", "sharpen"], a: 0,
      trap: "word_form", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "'Rose' is a verb, so it takes the ADVERB 'sharply' (rose sharply = increased a lot, quickly).",
      whyJa: "動詞 rose を修飾する副詞 sharply（急激に）。" }
  ]},

  /* ---------------- verb forms & voice ---------------- */
  { cat: "verb_form", variants: [
    { s: "All invoices ___ to the accounting department yesterday.",
      opts: ["were sent", "sent", "send", "sending"], a: 0,
      trap: "voice", dtrap: [null, "voice", "voice", "word_form"],
      why: "Invoices cannot send themselves, and 'yesterday' needs past tense: passive voice 'WERE SENT'.",
      whyJa: "請求書は「送られる」側で、yesterday があるので過去の受動態 were sent。" },
    { s: "The number of applicants ___ steadily since last year.",
      opts: ["has increased", "have increased", "increase", "increasing"], a: 0,
      trap: "agreement", dtrap: [null, "agreement", "agreement", "word_form"],
      why: "The subject is 'The number' (singular), and 'since last year' calls for the present perfect: HAS INCREASED.",
      whyJa: "主語は The number（単数扱い）。since があるので現在完了 has increased。" },
    { s: "By the time the manager arrived, the team ___ the presentation.",
      opts: ["had finished", "finishes", "finish", "is finishing"], a: 0,
      trap: "tense", dtrap: [null, "tense", "tense", "tense"],
      why: "The finishing happened BEFORE another past event (the arrival), so use the past perfect: HAD FINISHED.",
      whyJa: "過去の出来事（到着）より前に完了しているので過去完了 had finished。" }
  ]},
  { cat: "verb_form", variants: [
    { s: "The conference room ___ for the workshop tomorrow afternoon.",
      opts: ["has been reserved", "reserve", "reserving", "reserves it"], a: 0,
      trap: "voice", dtrap: [null, "voice", "word_form", "voice"],
      why: "The room receives the action (someone reserved it): present perfect passive 'HAS BEEN RESERVED'.",
      whyJa: "会議室は「予約される」側なので受動態。has been reserved が正解です。" },
    { s: "Neither the manager nor the assistants ___ aware of the schedule change.",
      opts: ["were", "was", "is", "be"], a: 0,
      trap: "agreement", dtrap: [null, "agreement", "agreement", "word_form"],
      why: "With 'neither ... nor', the verb agrees with the NEARER subject: 'assistants' is plural, so WERE.",
      whyJa: "neither〜nor では近い方の主語に一致。assistants（複数）なので were。" }
  ]},

  /* ---------------- pronouns & relatives ---------------- */
  { cat: "pronoun", variants: [
    { s: "{name} asked ___ to review the draft before the meeting.",
      opts: ["him", "he", "his", "himself"], a: 0,
      trap: "pronoun_form", dtrap: [null, "pronoun_form", "pronoun_form", "pronoun_form"],
      why: "After 'asked', an OBJECT pronoun is needed: asked HIM to review. 'Himself' would need the same person as the subject.",
      whyJa: "ask の後には目的格が必要 → him。ask 人 to do の形です。" },
    { s: "The consultant ___ designed our website will visit next week.",
      opts: ["who", "which", "whose", "what"], a: 0,
      trap: "pronoun_form", dtrap: [null, "pronoun_form", "pronoun_form", "pronoun_form"],
      why: "The relative pronoun refers to a PERSON and is the subject of 'designed': WHO.",
      whyJa: "先行詞が人で主格なので who。which は物に使います。" },
    { s: "This is the office ___ the new employees will be working.",
      opts: ["where", "which", "that which", "what"], a: 0,
      trap: "pronoun_form", dtrap: [null, "pronoun_form", "word_form", "pronoun_form"],
      why: "The blank introduces a place where an action happens, with a full clause after it: WHERE.",
      whyJa: "場所＋完全な文が続くので関係副詞 where。" }
  ]},
  { cat: "pronoun", variants: [
    { s: "Each employee must submit ___ timesheet by Friday.",
      opts: ["his or her", "their", "theirs", "him- or herself"], a: 0,
      trap: "agreement", dtrap: [null, "agreement", "pronoun_form", "word_form"],
      why: "'Each employee' is singular, so the possessive must be singular too: HIS OR HER timesheet.",
      whyJa: "Each employee は単数扱いなので所有格も単数の his or her。" },
    { s: "The two departments agreed to share ___ resources during the project.",
      opts: ["their", "there", "they're", "theirs"], a: 0,
      trap: "pronoun_form", dtrap: [null, "word_form", "word_form", "pronoun_form"],
      why: "Before the noun 'resources' a possessive ADJECTIVE is needed: THEIR. THEIRS is a pronoun and cannot come before a noun.",
      whyJa: "名詞 resources の前には所有格の their。theirs は名詞の前には置けません。" }
  ]},

  /* ---------------- conjunctions & prepositions ---------------- */
  { cat: "conj_prep", variants: [
    { s: "___ the heavy rain, the outdoor event continued as planned.",
      opts: ["Despite", "Although", "Because", "Unless"], a: 0,
      trap: "prep_conj", dtrap: [null, "prep_conj", "prep_conj", "prep_conj"],
      why: "DESPITE is followed by a noun phrase ('the heavy rain'). ALTHOUGH needs a full clause (subject + verb).",
      whyJa: "後ろが名詞句なので Despite。Although の後には主語＋動詞の文が必要です。" },
    { s: "The meeting was postponed ___ the power outage.",
      opts: ["because of", "because", "although", "despite of"], a: 0,
      trap: "prep_conj", dtrap: [null, "prep_conj", "prep_conj", "word_form"],
      why: "Before a noun phrase ('the power outage'), use BECAUSE OF. BECAUSE must be followed by a clause; 'despite of' is not English.",
      whyJa: "名詞句の前なので because of。because の後は文、despite of という表現はありません。" },
    { s: "___ it was raining, the delivery arrived on time.",
      opts: ["Although", "Despite", "In spite", "Because of"], a: 0,
      trap: "prep_conj", dtrap: [null, "prep_conj", "prep_conj", "prep_conj"],
      why: "A full clause follows ('it was raining'), so the conjunction ALTHOUGH is correct. DESPITE cannot take a clause.",
      whyJa: "後ろに文（it was raining）が続くので接続詞 Although。Despite は文を取れません。" }
  ]},
  { cat: "conj_prep", variants: [
    { s: "Please turn off the lights ___ you leave the office.",
      opts: ["before", "until before", "ago", "since before"], a: 0,
      trap: "prep_conj", dtrap: [null, "word_form", "prep_conj", "word_form"],
      why: "BEFORE + clause expresses 'prior to that time' — the natural choice for a sequence of actions.",
      whyJa: "「退社する前に」の順序関係は before＋文で表します。" },
    { s: "Sales improved significantly ___ the new manager took over.",
      opts: ["since", "for", "during", "while of"], a: 0,
      trap: "since_for", dtrap: [null, "since_for", "prep_conj", "word_form"],
      why: "SINCE + clause with a past-tense verb marks the starting point of a change that continues to now.",
      whyJa: "since＋文（過去形）で「〜して以来ずっと」。変化の起点を表します。" }
  ]},

  /* ---------------- business vocabulary ---------------- */
  { cat: "vocab", variants: [
    { s: "{company} plans to ___ its workforce by 10 percent next year.",
      opts: ["expand", "expanse", "expansion", "expandingly"], a: 0,
      trap: "word_form", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "After 'plans to', the base form of a VERB is needed: EXPAND its workforce = increase the number of employees.",
      whyJa: "plan to の後には動詞の原形 expand（拡大する）。" },
    { s: "Please ___ the application form and return it to our office.",
      opts: ["fill out", "fill up", "full out", "filling up"], a: 0,
      trap: "set_phrase", dtrap: [null, "set_phrase", "word_form", "set_phrase"],
      why: "'Fill out a form' is the standard phrasal verb for completing a form. 'Fill up' is for containers (fill up the tank).",
      whyJa: "フォームに記入するのは fill out。fill up は容器を満たすときに使います。" },
    { s: "The two companies agreed to ___ their marketing departments.",
      opts: ["merge", "emerge", "submerge", "merging of"], a: 0,
      trap: "set_phrase", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "MERGE = combine two organisations into one — a classic TOEIC business verb.",
      whyJa: "merge（合併する・統合する）はTOEIC頻出のビジネス動詞です。" }
  ]},
  { cat: "vocab", variants: [
    { s: "Our supplier offers a 15 percent ___ on orders over 100 units.",
      opts: ["discount", "account", "amount", "discounted"], a: 0,
      trap: "set_phrase", dtrap: [null, "word_form", "word_form", "word_form"],
      why: "A percentage followed by a noun: 'a 15 percent DISCOUNT' (price reduction) is the business collocation.",
      whyJa: "a 15 percent discount（15％割引）がビジネスの定番コロケーション。" },
    { s: "{name} was ___ to regional manager after five years with the company.",
      opts: ["promoted", "promoting", "promotion", "promote"], a: 0,
      trap: "voice", dtrap: [null, "voice", "word_form", "voice"],
      why: "After 'was', the past participle of a passive sentence: was PROMOTED (someone promoted her/him).",
      whyJa: "was の後は受動態の過去分詞 promoted（昇進させられた）。" }
  ]},

  /* ---------------- comparisons & quantity ---------------- */
  { cat: "compare", variants: [
    { s: "This model is ___ than the previous one and uses less electricity.",
      opts: ["more efficient", "efficienter", "most efficient", "efficiency"], a: 0,
      trap: "count_compare", dtrap: [null, "count_compare", "count_compare", "word_form"],
      why: "With 'than', use the comparative. Long adjectives use MORE: 'more efficient than'.",
      whyJa: "than があるので比較級。長い形容詞は more efficient の形になります。" },
    { s: "___ employees attended the seminar than we had expected.",
      opts: ["More", "Most", "Many of", "Much"], a: 0,
      trap: "count_compare", dtrap: [null, "count_compare", "count_compare", "count_compare"],
      why: "The sentence compares quantities ('than we had expected') with a countable noun: MORE employees.",
      whyJa: "than との比較で可算名詞 employees には More。much は不可算名詞用です。" },
    { s: "Of the three proposals, the second one is ___ .",
      opts: ["the most practical", "more practical", "practicaler", "the practicalest"], a: 0,
      trap: "count_compare", dtrap: [null, "count_compare", "word_form", "word_form"],
      why: "Comparing THREE or more items needs the superlative with 'the': THE MOST PRACTICAL.",
      whyJa: "3つ以上の比較は最上級 the most practical。" }
  ]},
  { cat: "compare", variants: [
    { s: "There were ___ applicants this year than last year, so interviews finished early.",
      opts: ["fewer", "less", "fewest", "little"], a: 0,
      trap: "count_compare", dtrap: [null, "count_compare", "count_compare", "count_compare"],
      why: "'Applicants' is countable, so the comparative is FEWER. LESS is for uncountable nouns (less time, less money).",
      whyJa: "可算名詞 applicants には fewer。less は不可算名詞（less time 等）に使います。" },
    { s: "The hotel is ___ from the station than the conference center.",
      opts: ["farther", "more far", "farest", "furtherer"], a: 0,
      trap: "count_compare", dtrap: [null, "count_compare", "word_form", "word_form"],
      why: "The comparative of FAR is FARTHER (physical distance). 'More far' is not used.",
      whyJa: "far の比較級は farther（距離）。more far とは言いません。" }
  ]},

  /* ---------------- trap-detector additions ---------------- */
  { cat: "by_until", variants: [
    { s: "Please make sure the payment arrives ___ Friday.",
      opts: ["by", "until", "during", "while"], a: 0,
      trap: "deadline_duration", dtrap: [null, "deadline_duration", "prep_conj", "prep_conj"],
      why: "'Arrive' is a one-time event, and the sentence sets its deadline: BY Friday. UNTIL needs an action or state that continues up to that point.",
      whyJa: "「到着する」は一度きりの動作で、金曜が締切 → by。until は『金曜までずっと続く』動作・状態に使います。" },
    { s: "{name} has worked in {city} ___ more than ten years.",
      opts: ["for", "since", "by", "until"], a: 0,
      trap: "since_for", dtrap: [null, "since_for", "deadline_duration", "deadline_duration"],
      why: "FOR + a length of time ('more than ten years'). SINCE needs a starting point (since 2015), not a length.",
      whyJa: "『10年以上』は長さ → for。since は『2015年から』のような起点に使います。" }
  ]},
  { cat: "verb_form", variants: [
    { s: "By the time the auditors arrived, the staff ___ all the documents.",
      opts: ["had prepared", "prepares", "prepare", "is preparing"], a: 0,
      trap: "tense", dtrap: [null, "tense", "tense", "tense"],
      why: "'By the time + past event' means the preparing was already complete before the arrival: past perfect HAD PREPARED.",
      whyJa: "By the time＋過去の出来事 ＝ その時点で既に完了 → 過去完了 had prepared。by the time は時制の合図です。" },
    { s: "The company ___ its new headquarters in 2019.",
      opts: ["opened", "has opened", "open", "opening"], a: 0,
      trap: "tense", dtrap: [null, "tense", "tense", "word_form"],
      why: "'In 2019' is a finished point in the past, so the simple past OPENED is required. The present perfect (has opened) cannot be used with a finished past time.",
      whyJa: "in 2019 のように『終わった過去の時点』があるときは過去形 opened。現在完了は終わった時点とは一緒に使えません。" },
    { s: "{name} ___ the final report yet, so the meeting was postponed.",
      opts: ["has not submitted", "did not submitted", "not submit", "submitting"], a: 0,
      trap: "tense", dtrap: [null, "tense", "word_form", "word_form"],
      why: "'Yet' plus a present result (the meeting was postponed) calls for the present perfect: HAS NOT SUBMITTED. After 'did not', the base form would be required — 'did not submitted' is not English.",
      whyJa: "yet と『会議が延期された』という現在の結果 → 現在完了 has not submitted。did not の後ろは原形でなければならず、did not submitted は誤りです。" },
    { s: "The new safety policy ___ by the management team last month.",
      opts: ["was announced", "announced it", "announcing", "announce"], a: 0,
      trap: "voice", dtrap: [null, "voice", "word_form", "voice"],
      why: "The policy receives the action ('by the management team', 'last month'): past passive WAS ANNOUNCED.",
      whyJa: "ポリシーは『発表される』側。by＋人 と last month があるので過去の受動態 was announced。" },
    { s: "The quality of the ingredients ___ very important to our restaurant.",
      opts: ["is", "are", "be", "being"], a: 0,
      trap: "agreement", dtrap: [null, "agreement", "agreement", "word_form"],
      why: "The core of the subject is 'The quality' (singular) — the plural 'ingredients' inside the of-phrase is a decoy: IS.",
      whyJa: "主語の核は The quality（単数）。of の後ろの ingredients（複数）に引っ張られないこと。" }
  ]},
  { cat: "conj_prep", variants: [
    { s: "Please read the safety instructions ___ the flight.",
      opts: ["during", "while", "although", "despite of"], a: 0,
      trap: "prep_conj", dtrap: [null, "prep_conj", "prep_conj", "prep_conj"],
      why: "DURING + noun phrase ('the flight'). WHILE must be followed by a clause (while the plane is flying), and 'despite of' is not English.",
      whyJa: "後ろが名詞（the flight）なので during。while の後ろには文が必要で、despite of という表現はありません。" }
  ]}
];

/* ---------- slot filling ---------- */
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

function fillSlots(text) {
  return text.replace(/\{(\w+)\}/g, (m, key) => SLOTS[key] ? pick(SLOTS[key]) : m);
}

/* ---------- the local generative engine ---------- */
const LocalTemplateEngine = {
  name: "LocalTemplateEngine (rule-based generative templates)",
  /* Build one question object from a template + variant:
     fill slots, shuffle options, remap answer index AND the
     per-option dtrap tags into the shuffled order. */
  build(cat, v) {
    const order = [0, 1, 2, 3].sort(() => Math.random() - 0.5);
    return {
      category: cat,
      categoryName: CATEGORIES[cat],
      sentence: fillSlots(v.s),
      options: order.map(i => v.opts[i]),
      answer: order.indexOf(v.a),
      trap: v.trap,
      dtrap: order.map(i => v.dtrap[i]),
      why: v.why,
      whyJa: v.whyJa,
      source: this.name
    };
  },
  next(learner, filter) {
    /* Optional filter: { trap: id } | { traps: [ids] } | { cats: [ids] }.
       When given, select only from matching variants (templates
       flattened to variants). If nothing matches, fall back to
       the unfiltered adaptive selection below. */
    if (filter) {
      const trapSet = filter.trap ? [filter.trap]
        : (Array.isArray(filter.traps) && filter.traps.length ? filter.traps : null);
      const catSet = (!trapSet && Array.isArray(filter.cats) && filter.cats.length) ? filter.cats : null;
      if (trapSet || catSet) {
        const pool = [];
        for (const t of TEMPLATES) {
          if (catSet && !catSet.includes(t.cat)) continue;
          for (const v of t.variants) {
            if (trapSet && !trapSet.includes(v.trap)) continue;
            pool.push({ cat: t.cat, v });
          }
        }
        if (pool.length) {
          const chosen = pick(pool);
          return this.build(chosen.cat, chosen.v);
        }
        /* no variant matches -> fall through to unfiltered */
      }
    }
    /* Adaptive selection: weight categories by weakness.
       weight = 1 + (1 - accuracy) * 3 for practised categories,
       unseen categories get a discovery boost of 2. */
    const weights = TEMPLATES.map(t => {
      const s = learner.stats[t.cat];
      if (!s || s.seen === 0) return 2;
      const acc = s.correct / s.seen;
      return 1 + (1 - acc) * 3;
    });
    let total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total, idx = 0;
    while (r > weights[idx]) { r -= weights[idx]; idx++; }
    const t = TEMPLATES[idx];
    const v = pick(t.variants);
    return this.build(t.cat, v);
  }
};

/* ---------- LLM plug-in point (disabled in the demo) ----------
   To enable: implement next(learner) by calling your LLM API and
   returning the same question object shape. The rest of the app
   (learner model, pacing coach, analytics) is engine-agnostic.
   The demo ships with NO API key and makes NO network calls.   */
const LLMEngine = {
  name: "LLMEngine (plug-in slot — not configured)",
  enabled: false,
  next() { throw new Error("LLMEngine is not configured in this demo."); }
};

const QuestionEngine = LLMEngine.enabled ? LLMEngine : LocalTemplateEngine;

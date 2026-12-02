/**
 * Shared fuzzy, multilingual (Devanagari Hindi, Hinglish, English), and typo-tolerant
 * UI target matching & numbered candidate builder (B1 + B2).
 *
 * Pure and DOM-free so both server/Vitest and shared planners use the same exact logic.
 */

import type { PageSnapshot, SnapshotElement } from "./page-snapshot";

const DEVANAGARI_WORD_MAP: Record<string, string> = {
  भेजो: "bhejo",
  भेज: "bhej",
  भेजना: "bhejna",
  खोलो: "kholo",
  खोल: "khol",
  खोलना: "kholna",
  नया: "naya",
  नयी: "nayi",
  नई: "nayi",
  नए: "naye",
  लिस्टिंग: "listing",
  सबमिट: "submit",
  बटन: "button",
  टैब: "tab",
  लिंक: "link",
  फॉर्म: "form",
  फार्म: "form",
  फ़ॉर्म: "form",
  फील्ड: "field",
  सर्च: "search",
  खोजो: "khojo",
  ढूंढो: "dhundo",
  लिखो: "likho",
  डालो: "daalo",
  भरो: "bharo",
  क्लिक: "click",
  दबाओ: "dabao",
  आगे: "aage",
  अगला: "agla",
  पीछे: "peeche",
  वापस: "wapas",
  हटाओ: "hatao",
  बदलो: "badlo",
  बंद: "band",
  नाम: "naam",
  ईमेल: "email",
  फोन: "phone",
  फ़ोन: "phone",
  मोबाइल: "mobile",
  नंबर: "number",
  ऑर्डर: "order",
  ऑर्डर्स: "orders",
  पता: "address",
  पेज: "page",
  कहाँ: "kahan",
  कहा: "kaha",
  दिखाओ: "dikhao",
  बताओ: "batao",
  करो: "karo",
  दो: "do",
  पर: "par",
  में: "mein",
  मे: "me",
  सेव: "save",
  रद्द: "cancel",
  कैंसिल: "cancel",
  लॉगिन: "login",
  साइन: "sign",
};

const INDEP_VOWELS: Record<string, string> = {
  अ: "a",
  आ: "aa",
  इ: "i",
  ई: "ee",
  उ: "u",
  ऊ: "oo",
  ऋ: "ri",
  ए: "e",
  ऐ: "ai",
  ओ: "o",
  औ: "au",
};

const MATRAS: Record<string, string> = {
  "ा": "a",
  "ि": "i",
  "ी": "ee",
  "ु": "u",
  "ू": "oo",
  "ृ": "ri",
  "े": "e",
  "ै": "ai",
  "ो": "o",
  "ौ": "au",
  "ॉ": "o",
  "ॅ": "e",
};

const CONSONANTS: Record<string, string> = {
  क: "k",
  ख: "kh",
  ग: "g",
  घ: "gh",
  ङ: "ng",
  च: "ch",
  छ: "chh",
  ज: "j",
  झ: "jh",
  ञ: "ny",
  ट: "t",
  ठ: "th",
  ड: "d",
  ढ: "dh",
  ण: "n",
  त: "t",
  थ: "th",
  द: "d",
  ध: "dh",
  न: "n",
  प: "p",
  फ: "ph",
  ब: "b",
  भ: "bh",
  म: "m",
  य: "y",
  र: "r",
  ल: "l",
  व: "v",
  श: "sh",
  ष: "sh",
  स: "s",
  ह: "h",
  क़: "q",
  ख़: "kh",
  ग़: "g",
  ज़: "z",
  ड़: "d",
  ढ़: "dh",
  फ़: "f",
};

/**
 * Deterministic Devanagari -> Latin transliteration so Hindi voice transcripts
 * (e.g. "भेजो", "नया लिस्टिंग खोलो") match English/Hinglish DOM labels.
 */
export function transliterateDevanagariToLatin(input: string): string {
  const raw = String(input || "");
  if (!/[\u0900-\u097F]/.test(raw)) return raw;

  // Replace Devanagari punctuation danda with space/period
  const normalizedPunct = raw.replace(/[।॥]/g, " ");

  return normalizedPunct
    .split(/(\s+)/)
    .map((segment) => {
      if (!segment || /^\s+$/.test(segment)) return segment;
      if (!/[\u0900-\u097F]/.test(segment)) return segment;

      const cleanSeg = segment.replace(/[^\u0900-\u097Fa-zA-Z0-9_-]/g, "");
      if (DEVANAGARI_WORD_MAP[cleanSeg]) {
        return segment.replace(cleanSeg, DEVANAGARI_WORD_MAP[cleanSeg]);
      }

      let out = "";
      const chars = Array.from(segment);
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i]!;
        const next = chars[i + 1];

        if (ch === "्" || ch === "\u093C") {
          continue;
        }
        if (ch === "ं" || ch === "ँ") {
          out += "n";
          continue;
        }
        if (ch === "ः") {
          out += "h";
          continue;
        }
        if (INDEP_VOWELS[ch]) {
          out += INDEP_VOWELS[ch];
          continue;
        }
        if (CONSONANTS[ch]) {
          const base = CONSONANTS[ch]!;
          if (next === "्") {
            out += base;
          } else if (next && MATRAS[next]) {
            out += base + MATRAS[next];
            i += 1;
          } else if (i === chars.length - 1 || (next && !/[\u0900-\u097F]/.test(next))) {
            // Suppress final schwa in Hindi speech forms unless single consonant
            out += chars.length === 1 ? `${base}a` : base;
          } else {
            out += `${base}a`;
          }
          continue;
        }
        if (MATRAS[ch]) {
          out += MATRAS[ch];
          continue;
        }
        out += ch;
      }
      return out;
    })
    .join("");
}

export const TARGET_SYNONYMS: Record<string, string[]> = {
  send: ["send", "bhejo", "bhej", "bhejna", "post", "reply", "submit"],
  bhejo: ["send", "bhejo", "bhej", "submit", "post", "reply"],
  submit: ["submit", "sabmit", "jama", "save", "apply", "confirm", "done", "send", "proceed"],
  sabmit: ["submit", "jama", "save", "confirm", "send"],
  search: ["search", "khojo", "khoj", "dhundo", "dhoondho", "find", "query", "lookup"],
  khojo: ["search", "find", "dhundo", "dhoondho", "query"],
  dhundo: ["search", "find", "khojo", "locate"],
  open: ["open", "kholo", "khol", "kholna", "view", "launch", "visit"],
  kholo: ["open", "khol", "view", "launch"],
  fill: ["fill", "bharo", "bhar", "bharna", "daalo", "daal", "enter", "type", "likho", "write"],
  bharo: ["fill", "bhar", "enter", "type", "daalo"],
  daalo: ["fill", "enter", "type", "put", "add"],
  likho: ["type", "write", "enter", "fill"],
  new: ["new", "naya", "nayi", "naye", "create", "add"],
  naya: ["new", "create", "add"],
  nayi: ["new", "create", "add"],
  next: ["next", "aage", "agla", "agli", "continue", "proceed", "forward"],
  aage: ["next", "continue", "proceed", "forward"],
  back: ["back", "peeche", "piche", "wapas", "previous", "prev"],
  delete: ["delete", "hatao", "hata", "remove", "clear", "trash"],
  edit: ["edit", "badlo", "badal", "change", "update", "modify"],
  close: ["close", "band", "cancel", "dismiss", "exit"],
  name: ["name", "naam", "full name", "first name"],
  naam: ["name", "full name", "first name"],
  phone: ["phone", "mobile", "phone number", "mobile number", "contact", "number"],
  email: ["email", "e-mail", "mail", "email address"],
  orders: ["orders", "order", "my orders", "order history", "order list"],
  order: ["order", "orders", "my orders"],
  listing: ["listing", "listings", "catalog", "catalogue", "product", "item"],
  login: ["login", "log in", "signin", "sign in", "connect"],
  signup: ["signup", "sign up", "register", "create account"],
  save: ["save", "submit", "confirm", "apply"],
  cart: ["cart", "bag", "basket", "checkout"],
};

const TARGET_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "this",
  "that",
  "it",
  "to",
  "at",
  "on",
  "in",
  "of",
  "for",
  "is",
  "was",
  "par",
  "pe",
  "pr",
  "mein",
  "me",
  "main",
  "ko",
  "ka",
  "ki",
  "ke",
  "hai",
  "hain",
  "ho",
  "tha",
  "the",
  "kahan",
  "kaha",
  "khaa",
  "kha",
  "kidhar",
  "kdr",
  "where",
  "what",
  "which",
  "show",
  "tell",
  "dikhao",
  "batao",
  "click",
  "press",
  "tap",
  "dabao",
  "karo",
  "kro",
  "kar",
  "do",
  "de",
  "dein",
  "please",
  "pls",
  "plz",
  "kripya",
  "bhai",
  "buddy",
  "button",
  "btn",
  "tab",
  "link",
  "field",
  "box",
  "input",
  "option",
  "section",
  "wala",
  "wali",
  "wale",
]);

export function normalizeTargetText(raw: string): string {
  const latin = transliterateDevanagariToLatin(String(raw || ""));
  return latin
    .toLowerCase()
    .replace(/[-_/]+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const s = a;
  const t = b;
  const m = s.length;
  const n = t.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j]!;
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n]!;
}

export function isFuzzyTokenMatch(queryTok: string, targetTok: string): boolean {
  if (!queryTok || !targetTok) return false;
  if (queryTok === targetTok) return true;
  if (queryTok.length >= 3 && targetTok.includes(queryTok)) return true;
  if (targetTok.length >= 3 && queryTok.includes(targetTok)) return true;
  if (queryTok.endsWith("s") && queryTok.slice(0, -1) === targetTok) return true;
  if (targetTok.endsWith("s") && targetTok.slice(0, -1) === queryTok) return true;
  const maxDist = Math.max(queryTok.length, targetTok.length) >= 7 ? 2 : 1;
  if (Math.min(queryTok.length, targetTok.length) < 4) return false;
  const dist = levenshteinDistance(queryTok, targetTok);
  if (dist > maxDist) return false;
  const maxLen = Math.max(queryTok.length, targetTok.length);
  return 1 - dist / maxLen >= 0.72;
}

export function expandQuerySynonyms(tokens: string[]): string[] {
  const expanded = new Set<string>(tokens);
  for (const tok of tokens) {
    if (TARGET_SYNONYMS[tok]) {
      for (const s of TARGET_SYNONYMS[tok]!) expanded.add(normalizeTargetText(s));
    }
    // Also check if tok is a value in TARGET_SYNONYMS
    for (const [k, list] of Object.entries(TARGET_SYNONYMS)) {
      if (list.includes(tok) || (tok.length >= 4 && isFuzzyTokenMatch(tok, k))) {
        expanded.add(k);
        for (const s of list) expanded.add(normalizeTargetText(s));
      }
    }
  }
  return [...expanded].filter(Boolean);
}

export function tokenizeMeaningfulQuery(query: string): {
  normalizedPhrase: string;
  tokens: string[];
  expandedTokens: string[];
} {
  const normalizedPhrase = normalizeTargetText(query);
  const all = normalizedPhrase.split(/\s+/).filter(Boolean);
  const stripped = all.filter((t) => !TARGET_STOPWORDS.has(t));
  const tokens = stripped.length > 0 ? stripped : all;
  return {
    normalizedPhrase: tokens.join(" ") || normalizedPhrase,
    tokens,
    expandedTokens: expandQuerySynonyms(tokens),
  };
}

export interface NumberedControlCandidate {
  index: number;
  ref: string;
  role: string;
  text: string;
  ariaLabel?: string;
  placeholder?: string;
  nearbyLabel?: string;
  selector: string;
  sensitive?: boolean;
  disabled?: boolean;
}

export function buildNumberedControlCandidates(
  snapshot: PageSnapshot | null | undefined,
  maxItems = 40,
): NumberedControlCandidate[] {
  if (!snapshot) return [];
  const raw = [
    ...(snapshot.controls || []),
    ...(snapshot.forms || []),
    ...(snapshot.headings || []),
  ];
  const seenSelectors = new Set<string>();
  const out: NumberedControlCandidate[] = [];
  for (const el of raw) {
    if (!el || !el.selector || seenSelectors.has(el.selector)) continue;
    const text = String(el.name || el.title || "").trim();
    const ariaLabel = String(el.ariaLabel || "").trim();
    const placeholder = String(el.placeholder || "").trim();
    if (!text && !ariaLabel && !placeholder) continue;
    seenSelectors.add(el.selector);
    out.push({
      index: out.length + 1,
      ref: el.ref,
      role: el.role || el.tag || "other",
      text: text || ariaLabel || placeholder || el.role,
      ariaLabel: ariaLabel || undefined,
      placeholder: placeholder || undefined,
      nearbyLabel: el.errorMessage ? `error: ${el.errorMessage}` : undefined,
      selector: el.selector,
      sensitive: Boolean(el.sensitive),
      disabled: Boolean(el.disabled),
    });
    if (out.length >= maxItems) break;
  }
  return out;
}

export function formatNumberedCandidatesForPrompt(candidates: NumberedControlCandidate[]): string {
  if (!candidates.length) return "";
  return candidates
    .map((c) => {
      const attrs = [
        `[${c.index}]`,
        `ref="${c.ref}"`,
        `role=${c.role}`,
        `text="${c.text.slice(0, 70)}"`,
      ];
      if (c.ariaLabel && c.ariaLabel !== c.text) {
        attrs.push(`aria="${c.ariaLabel.slice(0, 50)}"`);
      }
      if (c.placeholder && c.placeholder !== c.text) {
        attrs.push(`placeholder="${c.placeholder.slice(0, 50)}"`);
      }
      if (c.nearbyLabel) attrs.push(`nearby="${c.nearbyLabel.slice(0, 50)}"`);
      if (c.sensitive) attrs.push("sensitive");
      if (c.disabled) attrs.push("disabled");
      return attrs.join(" ");
    })
    .join("\n");
}

export interface TargetMatchCandidate {
  ref: string;
  selector: string;
  role: string;
  name: string;
  score: number;
  element: SnapshotElement;
}

export interface TargetMatchResult {
  best: TargetMatchCandidate | null;
  confidence: "high" | "medium" | "low";
  ambiguous: boolean;
  candidates: TargetMatchCandidate[];
}

export function matchSnapshotTargets(
  query: string,
  snapshot: PageSnapshot | null | undefined,
  opts?: { preferEditable?: boolean },
): TargetMatchResult {
  if (!snapshot || !String(query || "").trim()) {
    return { best: null, confidence: "low", ambiguous: false, candidates: [] };
  }

  const allElements: SnapshotElement[] = [
    ...(snapshot.controls || []),
    ...(snapshot.forms || []),
    ...(snapshot.headings || []),
    ...(snapshot.alerts || []),
  ];

  const { normalizedPhrase, tokens, expandedTokens } = tokenizeMeaningfulQuery(query);
  if (tokens.length === 0 && !normalizedPhrase) {
    return { best: null, confidence: "low", ambiguous: false, candidates: [] };
  }

  const scored: TargetMatchCandidate[] = [];

  for (const el of allElements) {
    if (!el.selector) continue;
    const labelStr = normalizeTargetText(el.name || "");
    const ariaStr = normalizeTargetText(el.ariaLabel || "");
    const phStr = normalizeTargetText(el.placeholder || "");
    const titleStr = normalizeTargetText(el.title || "");
    const combined = [labelStr, ariaStr, phStr, titleStr].filter(Boolean).join(" ");
    if (!combined) continue;

    const combinedTokens = combined.split(/\s+/).filter(Boolean);
    let score = 0;

    // 1. Exact phrase match
    if (
      labelStr === normalizedPhrase ||
      ariaStr === normalizedPhrase ||
      phStr === normalizedPhrase
    ) {
      score = Math.max(score, 100);
    } else if (
      normalizedPhrase &&
      (labelStr.includes(normalizedPhrase) ||
        ariaStr.includes(normalizedPhrase) ||
        phStr.includes(normalizedPhrase))
    ) {
      score = Math.max(score, 78);
    }

    // 2. Token-by-token direct, synonym, or Levenshtein fuzzy matching
    let directHits = 0;
    let fuzzyHits = 0;
    let synonymHits = 0;

    for (const qTok of tokens) {
      if (combinedTokens.includes(qTok)) {
        directHits += 1;
        continue;
      }
      if (combinedTokens.some((cTok) => isFuzzyTokenMatch(qTok, cTok))) {
        fuzzyHits += 1;
        continue;
      }
      const qSyns = expandQuerySynonyms([qTok]);
      if (qSyns.some((syn) => combinedTokens.includes(syn) || combined.includes(syn))) {
        synonymHits += 1;
      }
    }

    if (directHits > 0 || fuzzyHits > 0 || synonymHits > 0) {
      const coverage = (directHits + fuzzyHits * 0.9 + synonymHits * 0.85) / tokens.length;
      const tokenScore = Math.round(
        directHits * 34 + fuzzyHits * 26 + synonymHits * 24 + coverage * 30,
      );
      score = Math.max(score, tokenScore);
    }

    // Whole expanded synonyms against single-word labels (e.g. "bhejo" -> "Send")
    if (score === 0 && expandedTokens.some((syn) => combinedTokens.includes(syn))) {
      score = 62;
    }

    if (score > 0) {
      const isEditable =
        el.role === "textbox" ||
        el.role === "textarea" ||
        el.role === "select" ||
        el.role === "checkbox" ||
        el.role === "radio";
      const isClickable = el.role === "button" || el.role === "link";
      if (opts?.preferEditable && isEditable) score += 12;
      else if (!opts?.preferEditable && isClickable) score += 8;
      if (!el.disabled) score += 4;

      scored.push({
        ref: el.ref,
        selector: el.selector,
        role: el.role,
        name: el.name || el.ariaLabel || el.placeholder || el.role,
        score,
        element: el,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    return { best: null, confidence: "low", ambiguous: false, candidates: [] };
  }

  const top = scored[0]!;
  const runnerUp = scored[1];
  const closeRunnerUps = scored.filter(
    (c, idx) => idx === 0 || (top.score - c.score <= 6 && c.score >= 35),
  );
  const ambiguous =
    closeRunnerUps.length > 1 &&
    (top.score < 95 || (runnerUp !== undefined && runnerUp.score === top.score));

  let confidence: "high" | "medium" | "low" = "low";
  if (top.score >= 82 && !ambiguous) confidence = "high";
  else if (top.score >= 52) confidence = "medium";

  return {
    best: top,
    confidence,
    ambiguous,
    candidates: scored.slice(0, 3),
  };
}

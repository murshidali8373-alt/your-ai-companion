/**
 * Voice turn-taking rules from the master spec (§4, §5), as pure logic so the web
 * app, extension side panel and future Android client share one implementation.
 *
 * - Commit an utterance only after ~1.5 s of silence (adaptive for long speech).
 * - Filler-only utterances ("hmm", "haan", "uh") never trigger a response.
 * - Exactly one TTS item may be active; user speech cancels it (barge-in).
 * - Deterministic conversation state machine.
 */

export const DEFAULT_ENDPOINT_MS = 1500;
export const LONG_UTTERANCE_ENDPOINT_MS = 2000;

const FILLERS = new Set([
  "hmm",
  "hm",
  "hmmm",
  "umm",
  "um",
  "uh",
  "uhh",
  "aaa",
  "aa",
  "ah",
  "haan",
  "haa",
  "han",
  "ok",
  "okay",
  "yes",
  "yeah",
  "right",
  "acha",
  "achha",
  "oh",
  "huh",
]);

export function normalizeUtterance(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the utterance is empty or made only of filler sounds. */
export function isFillerOnly(text: string): boolean {
  const words = normalizeUtterance(text).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  return words.every((w) => FILLERS.has(w) || /^(h+m+|u+m+|a+h*|u+h+)$/.test(w));
}

/** Silence needed before committing: longer utterances get a little more patience. */
export function endpointDelayMs(transcript: string): number {
  const words = normalizeUtterance(transcript).split(" ").filter(Boolean).length;
  return words >= 12 ? LONG_UTTERANCE_ENDPOINT_MS : DEFAULT_ENDPOINT_MS;
}

/** Decide whether a pause should commit the turn. */
export function shouldCommit(transcript: string, silenceMs: number, isFinal: boolean): boolean {
  if (isFillerOnly(transcript)) return false;
  if (!isFinal && silenceMs < endpointDelayMs(transcript) + 500) return false;
  return silenceMs >= endpointDelayMs(transcript);
}

export type ConversationState =
  | "IDLE"
  | "LISTENING"
  | "PROCESSING"
  | "THINKING"
  | "PLANNING"
  | "ASKING_CONFIRMATION"
  | "EXECUTING"
  | "VERIFYING"
  | "SPEAKING"
  | "ERROR"
  | "PAUSED"
  | "DISCONNECTED";

export type ConversationEvent =
  | "START_LISTENING"
  | "USER_SPEECH"
  | "COMMIT"
  | "FILLER"
  | "MODEL_START"
  | "NEEDS_CONFIRMATION"
  | "CONFIRMED"
  | "DECLINED"
  | "EXECUTE"
  | "VERIFY"
  | "REPLY"
  | "TTS_END"
  | "STOP"
  | "FAIL"
  | "PAUSE"
  | "RESUME"
  | "OFFLINE"
  | "ONLINE";

const TRANSITIONS: Partial<
  Record<ConversationState, Partial<Record<ConversationEvent, ConversationState>>>
> = {
  IDLE: { START_LISTENING: "LISTENING", USER_SPEECH: "LISTENING", PAUSE: "PAUSED" },
  LISTENING: { COMMIT: "PROCESSING", FILLER: "LISTENING", USER_SPEECH: "LISTENING" },
  PROCESSING: { MODEL_START: "THINKING", FAIL: "ERROR" },
  THINKING: {
    NEEDS_CONFIRMATION: "ASKING_CONFIRMATION",
    EXECUTE: "EXECUTING",
    REPLY: "SPEAKING",
    FAIL: "ERROR",
    USER_SPEECH: "LISTENING",
  },
  PLANNING: { EXECUTE: "EXECUTING", NEEDS_CONFIRMATION: "ASKING_CONFIRMATION", FAIL: "ERROR" },
  ASKING_CONFIRMATION: { CONFIRMED: "EXECUTING", DECLINED: "SPEAKING", USER_SPEECH: "LISTENING" },
  EXECUTING: { VERIFY: "VERIFYING", NEEDS_CONFIRMATION: "ASKING_CONFIRMATION", FAIL: "ERROR" },
  VERIFYING: { REPLY: "SPEAKING", FAIL: "ERROR" },
  // Barge-in: user speech during SPEAKING cancels TTS and returns to listening.
  SPEAKING: { TTS_END: "IDLE", USER_SPEECH: "LISTENING" },
  ERROR: { START_LISTENING: "LISTENING", USER_SPEECH: "LISTENING", REPLY: "SPEAKING" },
  PAUSED: { RESUME: "IDLE" },
  DISCONNECTED: { ONLINE: "IDLE" },
};

/** Deterministic transition. Unknown events leave the state unchanged. */
export function transition(state: ConversationState, event: ConversationEvent): ConversationState {
  if (event === "STOP") return "IDLE";
  if (event === "OFFLINE") return "DISCONNECTED";
  return TRANSITIONS[state]?.[event] ?? state;
}

/** Strip spoken filler from a reply before TTS (spec: never speak "hmm", "got it", …). */
export function stripSpokenFiller(reply: string): string {
  return reply
    .replace(
      /^(\s*(hmm+|umm+|uh+|aaa+|haan|okay okay|yes yes|right right|got it|i see)[,.!\s]*)+/i,
      "",
    )
    .trim();
}

/** Detects Hindi/Hinglish, Urdu, or Indian English for more natural TTS voice & pronunciation. */
export function detectPreferredSpeechLang(text: string): "hi-IN" | "en-IN" | "ur-PK" {
  const s = String(text || "");
  if (/[\u0600-\u06FF]/.test(s)) return "ur-PK";
  if (/[\u0900-\u097F]/.test(s)) return "hi-IN";
  const hinglishHits = s.match(
    /\b(?:karo|karein|kardo|karna|batao|dikhao|dhoondho|dhundo|kaha|kahan|kidhar|naam|pata|bhai|yaar|hain|hai|hoon|mein|main|aapka|aap|kya|kaise|kripya|namaste|neeche|upar|bharo|bharein|chahiye|nahi|tha|raha|rahi|maine|iske|baad|pehle|phir)\b/gi,
  );
  if (hinglishHits && hinglishHits.length >= 2) return "hi-IN";
  return "en-IN";
}

export function pickBestVoice(
  synth: Pick<SpeechSynthesis, "speak" | "cancel"> & { getVoices?: () => SpeechSynthesisVoice[] },
  lang: string,
): SpeechSynthesisVoice | null {
  try {
    const voices = synth?.getVoices?.() || [];
    if (!voices.length) return null;
    const normLang = lang.toLowerCase();
    const langPrefix = normLang.split("-")[0];
    return (
      voices.find(
        (v) =>
          v.lang?.toLowerCase() === normLang && /natural|google|microsoft|neural/i.test(v.name),
      ) ||
      voices.find((v) => v.lang?.toLowerCase() === normLang) ||
      voices.find((v) => v.lang?.toLowerCase() === "en-in") ||
      voices.find((v) => v.lang?.toLowerCase().startsWith(`${langPrefix}-`)) ||
      voices.find((v) => v.lang?.toLowerCase().startsWith("en-")) ||
      voices[0] ||
      null
    );
  } catch {
    return null;
  }
}

/** A single-slot speech queue: speaking anything new cancels whatever is playing. */
export class SingleSpeaker {
  private active: SpeechSynthesisUtterance | null = null;
  constructor(
    private synth:
      | (Pick<SpeechSynthesis, "speak" | "cancel"> & {
          getVoices?: () => SpeechSynthesisVoice[];
        })
      | null,
  ) {}

  speak(
    text: string,
    langOrAuto?: string,
    onEnd?: () => void,
    onBoundary?: (intensity: number) => void,
  ): boolean {
    const clean = stripSpokenFiller(text);
    if (!this.synth || !clean) return false;
    this.cancel();
    const lang =
      !langOrAuto || langOrAuto === "auto" ? detectPreferredSpeechLang(clean) : langOrAuto;
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = lang;
    u.rate = lang === "hi-IN" ? 0.96 : 1.0;
    const chosenVoice = pickBestVoice(this.synth, lang);
    if (chosenVoice) {
      u.voice = chosenVoice;
    }
    let pulseToggle = false;
    u.onboundary = () => {
      pulseToggle = !pulseToggle;
      onBoundary?.(pulseToggle ? 0.85 : 0.45);
    };
    u.onend = () => {
      if (this.active === u) this.active = null;
      onBoundary?.(0);
      onEnd?.();
    };
    u.onerror = () => {
      if (this.active === u) this.active = null;
      onBoundary?.(0);
      onEnd?.();
    };
    this.active = u;
    this.synth.speak(u);
    return true;
  }

  cancel(): void {
    this.synth?.cancel();
    this.active = null;
  }

  get speaking(): boolean {
    return this.active !== null;
  }
}

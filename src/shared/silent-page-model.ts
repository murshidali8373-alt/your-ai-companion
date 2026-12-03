/**
 * Silent Page Model & Grounded Deterministic Q&A Engine.
 *
 * 1. Builds a compact structured representation of the active page locally
 *    (controls with refs, tables, status tabs/badges with counts, file/label elements).
 *    NEVER narrates/explains the page automatically.
 * 2. Computes deterministic counts directly from DOM tables or status tabs/badges.
 *    Returns explicit "unknown" when count cannot be confirmed. Never guesses via LLM.
 * 3. Locates real elements and builds 2–5 short grounded how-to steps using real buttons
 *    plus declarative JSON playbooks where live DOM signals ALWAYS take precedence.
 */

import type {
  PageFileElementInfo,
  PageSnapshot,
  PageTableSnapshotInfo,
  SnapshotElement,
  StatusTabSnapshotInfo,
} from "./page-snapshot";
import playbooksCatalogJson from "./site-playbooks.json";

export interface SitePlaybookStep {
  id: string;
  label: string;
  buttonLabels: string[];
  optional: boolean;
  skipMessage?: string;
}

export interface SitePlaybook {
  id: string;
  name: string;
  source: string;
  domainPatterns: string[];
  contextTypes?: string[];
  steps: SitePlaybookStep[];
}

export interface EvaluatedPlaybookStep {
  step: SitePlaybookStep;
  status: "available" | "skipped" | "missing";
  matchedLabel?: string;
  matchedSelector?: string;
  message: string;
}

export interface SilentPageModel {
  url: string;
  host: string;
  title: string;
  controls: Array<{
    ref: string;
    role: string;
    name: string;
    selector: string;
    disabled?: boolean;
  }>;
  tables: Array<{ index: number; headers: string[]; rowCount: number }>;
  statusTabs: StatusTabSnapshotInfo[];
  fileElements: PageFileElementInfo[];
  oversizedLabels: PageFileElementInfo[];
  statusCounts: Record<string, number>;
  capturedAt: string;
}

export interface DeterministicCountResult {
  isCountQuestion: boolean;
  confirmed: boolean;
  count: number | null;
  status: "confirmed" | "unknown";
  sourceType?: "status_tab" | "status_badge" | "table_rows" | "pagination";
  sourceLabel?: string;
  targetNoun?: string;
  answer: string;
}

export interface GroundedLocationResult {
  found: boolean;
  exactLabel: string | null;
  selector: string | null;
  ref: string | null;
  role: string | null;
  ambiguous: boolean;
  candidates: Array<{
    index: number;
    label: string;
    selector: string;
    ref: string;
    role: string;
  }>;
}

export interface GroundedHowToResult {
  steps: string[];
  skippedOptionalNotes: string[];
  playbookUsed?: { id: string; name: string; source: string } | null;
  namedControls: string[];
  answer: string;
}

const DEFAULT_PLAYBOOKS: SitePlaybook[] = Array.isArray(
  (playbooksCatalogJson as { playbooks?: unknown }).playbooks,
)
  ? ((playbooksCatalogJson as { playbooks: SitePlaybook[] }).playbooks ?? [])
  : [];

function norm(v: unknown): string {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractHostnameFromUrl(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Parse status tabs/badges such as "Pending (12)", "Approved 4", "Open: 7", "All Orders (25)".
 */
export function extractStatusTabsFromSnapshot(
  snapshot?: PageSnapshot | null,
): StatusTabSnapshotInfo[] {
  if (!snapshot) return [];
  const out: StatusTabSnapshotInfo[] = [];
  const seen = new Set<string>();

  const pushTab = (tab: StatusTabSnapshotInfo) => {
    const labelClean = norm(tab.label);
    const rawClean = norm(tab.rawText || labelClean);
    if (!labelClean || !rawClean) return;
    const key = `${labelClean.toLowerCase()}|${tab.count ?? "null"}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      ...tab,
      label: labelClean,
      rawText: rawClean,
      count: typeof tab.count === "number" && Number.isFinite(tab.count) ? tab.count : null,
    });
  };

  if (Array.isArray(snapshot.statusTabs)) {
    for (const t of snapshot.statusTabs) {
      pushTab(t);
    }
  }

  for (const ctrl of snapshot.controls ?? []) {
    const raw = norm(ctrl.name);
    if (!raw || raw.length > 80) continue;
    // Pattern 1: "Pending (12)" or "Pending [12]"
    const paren = raw.match(
      /^([a-zA-Z][a-zA-Z0-9\s\-/&]{1,40}?)\s*(?:\(|\[)\s*(\d{1,6})\s*(?:\)|\])$/,
    );
    if (paren) {
      pushTab({
        label: paren[1]!,
        rawText: raw,
        count: Number(paren[2]),
        selector: ctrl.selector,
        ref: ctrl.ref,
      });
      continue;
    }
    // Pattern 2: "Pending Orders 12" or "Pending: 12"
    const trailing = raw.match(/^([a-zA-Z][a-zA-Z0-9\s\-/&]{2,35}?)\s*(?::\s*|\s+)(\d{1,6})$/);
    if (
      trailing &&
      !/\b(?:page|step)\b/i.test(trailing[1]!) &&
      !/^(?:19|20)\d\d$/.test(trailing[2]!)
    ) {
      pushTab({
        label: trailing[1]!,
        rawText: raw,
        count: Number(trailing[2]),
        selector: ctrl.selector,
        ref: ctrl.ref,
      });
    }
  }

  return out;
}

export function buildSilentPageModel(snapshot?: PageSnapshot | null): SilentPageModel {
  const url = norm(snapshot?.url || "");
  const controls = (snapshot?.controls ?? []).map((c) => ({
    ref: c.ref,
    role: c.role,
    name: norm(c.name),
    selector: c.selector,
    disabled: c.disabled,
  }));
  const tables = (snapshot?.tables ?? []).map((t: PageTableSnapshotInfo, idx: number) => ({
    index: idx,
    headers: t.headers ?? [],
    rowCount: Array.isArray(t.rows) ? t.rows.length : 0,
  }));
  const statusTabs = extractStatusTabsFromSnapshot(snapshot);
  const fileElements = Array.isArray(snapshot?.fileElements) ? snapshot!.fileElements : [];
  const oversizedLabels = fileElements.filter((f) => f.isShippingLabel && f.isOversized);

  return {
    url,
    host: extractHostnameFromUrl(url),
    title: norm(snapshot?.title || ""),
    controls,
    tables,
    statusTabs,
    fileElements,
    oversizedLabels,
    statusCounts: { ...(snapshot?.statusCounts ?? {}) },
    capturedAt: snapshot?.capturedAt || new Date().toISOString(),
  };
}

const COUNT_QUERY_RE =
  /\b(?:kitn[aei]|how\s+many|count(?:\s+batao|\s+of)?|total\s+(?:number\s+of\s+)?(?:orders?|tickets?|invoices?|items?|rows?|entries?|records?|listings?|tasks?|emails?|messages?|pending|approved|rejected|active|paused|shipped)|number\s+of)\b/i;

const GENERIC_NON_PAGE_COUNT_RE =
  /\b(?:states?\s+in\s+india|days?\s+in\s+a?\s*year|hours?\s+in|baje\s+hain|time\s+kya|age|umr)\b/i;

export function answerDeterministicCountQuery(
  question: string,
  snapshot?: PageSnapshot | null,
): DeterministicCountResult | null {
  const q = norm(question);
  if (!q || GENERIC_NON_PAGE_COUNT_RE.test(q)) return null;
  if (!COUNT_QUERY_RE.test(q)) return null;

  const model = buildSilentPageModel(snapshot);
  const lower = q.toLowerCase();

  // Extract focus status/entity keyword from question
  const statusKeywords = [
    "pending qc",
    "qc pending",
    "under review",
    "ready to ship",
    "in progress",
    "pending",
    "approved",
    "accepted",
    "rejected",
    "completed",
    "paused",
    "active",
    "draft",
    "failed",
    "cancelled",
    "shipped",
    "processing",
    "open",
    "closed",
    "live",
  ];
  const entityKeywords = [
    "orders",
    "order",
    "tickets",
    "ticket",
    "invoices",
    "invoice",
    "listings",
    "listing",
    "items",
    "item",
    "rows",
    "row",
    "entries",
    "entry",
    "records",
    "record",
    "tasks",
    "task",
    "requests",
    "request",
  ];

  const matchedStatusKw = statusKeywords.find((kw) => lower.includes(kw));
  const matchedEntityKw = entityKeywords.find((kw) => lower.includes(kw));
  const targetNoun = matchedStatusKw || matchedEntityKw || "items";

  // 1. Check exact/partial match on statusTabs with numeric count
  const tabsWithCount = model.statusTabs.filter((t) => typeof t.count === "number");
  if (tabsWithCount.length > 0) {
    let bestTab: StatusTabSnapshotInfo | undefined;
    if (matchedStatusKw) {
      bestTab = tabsWithCount.find((t) => t.label.toLowerCase().includes(matchedStatusKw));
    }
    if (!bestTab && matchedEntityKw) {
      const singular = matchedEntityKw.replace(/s$/, "");
      bestTab = tabsWithCount.find(
        (t) =>
          t.label.toLowerCase().includes(singular) ||
          t.label.toLowerCase().includes("pending") ||
          t.label.toLowerCase().includes("all") ||
          t.label.toLowerCase().includes("total"),
      );
    }
    if (!bestTab && tabsWithCount.length === 1) {
      bestTab = tabsWithCount[0];
    }
    if (bestTab && bestTab.count !== null) {
      const paginationNote =
        snapshot?.pagination?.hasNextPage && snapshot.pagination.pageIndicatorText
          ? ` (Pagination: ${snapshot.pagination.pageIndicatorText})`
          : "";
      return {
        isCountQuestion: true,
        confirmed: true,
        count: bestTab.count,
        status: "confirmed",
        sourceType: "status_tab",
        sourceLabel: bestTab.rawText,
        targetNoun: bestTab.label,
        answer: `Page par '${bestTab.rawText}' dikh raha hai — total ${bestTab.count} ${bestTab.label.toLowerCase()} hain.${paginationNote}`,
      };
    }
  }

  // 2. Check deterministic statusCounts badges
  if (matchedStatusKw && Object.keys(model.statusCounts).length > 0) {
    const hit = Object.entries(model.statusCounts).find(([k]) =>
      k.toLowerCase().includes(matchedStatusKw),
    );
    if (hit) {
      const [statusName, cnt] = hit;
      const src = `${statusName} (${cnt})`;
      return {
        isCountQuestion: true,
        confirmed: true,
        count: cnt,
        status: "confirmed",
        sourceType: "status_badge",
        sourceLabel: src,
        targetNoun: statusName,
        answer: `Page par '${src}' status badges dikh rahe hain — total ${cnt} ${statusName} hain.`,
      };
    }
  }

  // 3. Check pagination total ("Showing 1-10 of 42")
  const pagText = norm(snapshot?.pagination?.pageIndicatorText || "");
  const ofMatch = pagText.match(/\bof\s+(\d+)\b/i);
  if (ofMatch && !matchedStatusKw) {
    const totalFromPag = Number(ofMatch[1]);
    return {
      isCountQuestion: true,
      confirmed: true,
      count: totalFromPag,
      status: "confirmed",
      sourceType: "pagination",
      sourceLabel: pagText,
      targetNoun,
      answer: `Page par '${pagText}' dikh raha hai — total ${totalFromPag} ${targetNoun} hain.`,
    };
  }

  // 4. Check non-empty visible table rows (if no specific unmatched status filter was requested, or table has matching column status)
  const nonEmptyTables = (snapshot?.tables ?? []).filter(
    (t) => Array.isArray(t.rows) && t.rows.length > 0,
  );
  if (nonEmptyTables.length > 0) {
    const primaryTable = nonEmptyTables[0]!;
    if (matchedStatusKw) {
      const matchingRows = primaryTable.rows.filter((row) =>
        row.some((cell) => cell.toLowerCase().includes(matchedStatusKw)),
      );
      if (matchingRows.length > 0) {
        const moreNote = snapshot?.pagination?.hasNextPage
          ? " (Note: aur pages bhi hain, yeh sirf current table view ke rows hain.)"
          : "";
        return {
          isCountQuestion: true,
          confirmed: true,
          count: matchingRows.length,
          status: "confirmed",
          sourceType: "table_rows",
          sourceLabel: `table rows matching '${matchedStatusKw}' (${matchingRows.length})`,
          targetNoun: matchedStatusKw,
          answer: `Visible table mein '${matchedStatusKw}' status wale ${matchingRows.length} rows dikh rahe hain.${moreNote}`,
        };
      }
      // Status asked explicitly, but neither tabs nor table rows have that status count -> unconfirmed!
      return {
        isCountQuestion: true,
        confirmed: false,
        count: null,
        status: "unknown",
        targetNoun,
        answer: `unknown — is page par '${matchedStatusKw}' ka confirmed count nahi dikh raha (tab badge ya status rows confirm nahi hue).`,
      };
    }

    const rowCount = primaryTable.rows.length;
    const moreNote = snapshot?.pagination?.hasNextPage
      ? " (Aur pages bhi hain — yeh current visible page ke rows hain.)"
      : "";
    return {
      isCountQuestion: true,
      confirmed: true,
      count: rowCount,
      status: "confirmed",
      sourceType: "table_rows",
      sourceLabel: `${rowCount} visible table row(s)`,
      targetNoun,
      answer: `Page ki table mein abhi ${rowCount} ${targetNoun} rows dikh rahe hain (source: table rows).${moreNote}`,
    };
  }

  // 5. Fallback: count cannot be confirmed deterministically from DOM -> state unknown honestly
  return {
    isCountQuestion: true,
    confirmed: false,
    count: null,
    status: "unknown",
    targetNoun,
    answer: `unknown — is page par ${targetNoun} ka exact count DOM mein confirm nahi ho paaya (koi tab badge number ya visible table rows nahi mile).`,
  };
}

export function answerLocationQuery(
  targetQuery: string,
  snapshot?: PageSnapshot | null,
): GroundedLocationResult {
  const cleanTarget = norm(targetQuery)
    .toLowerCase()
    .replace(
      /\b(?:tab|button|btn|link|icon|menu|field|box|kahan|where|is|hai|hain|find|locate|dikhao)\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();

  if (!cleanTarget || !snapshot) {
    return {
      found: false,
      exactLabel: null,
      selector: null,
      ref: null,
      role: null,
      ambiguous: false,
      candidates: [],
    };
  }

  const pool: SnapshotElement[] = [
    ...(snapshot.controls ?? []),
    ...(snapshot.forms ?? []),
    ...(snapshot.headings ?? []),
  ];

  const scored: Array<{ el: SnapshotElement; score: number }> = [];
  for (const el of pool) {
    const label = norm(el.name || el.placeholder || el.title || el.ariaLabel || "");
    if (!label) continue;
    const lower = label.toLowerCase();
    let score = 0;
    if (lower === cleanTarget) score = 100;
    else if (lower.startsWith(cleanTarget + " ") || lower.startsWith(cleanTarget + "(")) score = 90;
    else if (lower.includes(cleanTarget)) score = 70;
    else {
      const tokens = cleanTarget.split(/\s+/).filter((w) => w.length >= 2);
      if (tokens.length > 0 && tokens.every((tk) => lower.includes(tk))) {
        score = 65;
      }
    }
    if (score > 0) scored.push({ el, score });
  }

  scored.sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    return {
      found: false,
      exactLabel: null,
      selector: null,
      ref: null,
      role: null,
      ambiguous: false,
      candidates: [],
    };
  }

  const top = scored[0]!;
  const tied = scored.filter((s) => s.score >= top.score - 5).slice(0, 3);
  const candidates = tied.map((s, idx) => ({
    index: idx + 1,
    label: norm(s.el.name || s.el.placeholder || s.el.title || s.el.ref),
    selector: s.el.selector,
    ref: s.el.ref,
    role: s.el.role,
  }));

  const exactLabel = norm(top.el.name || top.el.placeholder || top.el.title || top.el.ref);
  return {
    found: true,
    exactLabel,
    selector: top.el.selector,
    ref: top.el.ref,
    role: top.el.role,
    ambiguous: tied.length > 1 && top.score < 95,
    candidates,
  };
}

export function findMatchingPlaybook(
  url: string,
  contextType?: string | null,
  playbooks: SitePlaybook[] = DEFAULT_PLAYBOOKS,
): SitePlaybook | null {
  const host = extractHostnameFromUrl(url);
  // Prefer specific domain regex matches first (excluding catch-all ".*")
  for (const pb of playbooks) {
    for (const pat of pb.domainPatterns ?? []) {
      if (pat === ".*") continue;
      try {
        if (host && new RegExp(pat, "i").test(host)) {
          return pb;
        }
      } catch {
        // Ignore invalid regex in user playbook data
      }
    }
  }
  // Then fallback to contextType or catch-all playbook
  if (contextType) {
    const byCtx = playbooks.find((pb) => pb.contextTypes?.includes(contextType));
    if (byCtx) return byCtx;
  }
  return playbooks[0] ?? null;
}

function matchStepControl(
  step: SitePlaybookStep,
  snapshot: PageSnapshot,
): SnapshotElement | undefined {
  const pool = [...(snapshot.controls ?? []), ...(snapshot.forms ?? [])];
  for (const wanted of step.buttonLabels) {
    const wl = wanted.toLowerCase();
    const hit = pool.find((el) => {
      const n = norm(el.name || el.ariaLabel || el.title || el.placeholder || "").toLowerCase();
      return n === wl || n.startsWith(wl + " ") || n.startsWith(wl + "(") || n.includes(wl);
    });
    if (hit) return hit;
  }
  return undefined;
}

/**
 * Evaluate declarative playbook against live DOM snapshot.
 * Page DOM signals ALWAYS override playbook expectations.
 */
export function evaluatePlaybookForPage(
  playbook: SitePlaybook,
  snapshot: PageSnapshot,
): EvaluatedPlaybookStep[] {
  const out: EvaluatedPlaybookStep[] = [];
  for (const step of playbook.steps ?? []) {
    const matched = matchStepControl(step, snapshot);
    if (matched) {
      const label = norm(matched.name || step.buttonLabels[0] || step.label);
      out.push({
        step,
        status: "available",
        matchedLabel: label,
        matchedSelector: matched.selector,
        message: `${step.label} -> button "${label}" page par dikh raha hai`,
      });
    } else if (step.optional) {
      const skipMsg = step.skipMessage || "yahan iski zaroorat nahi dikh rahi";
      out.push({
        step,
        status: "skipped",
        message: `${step.buttonLabels[0] || step.label} page par nahi mila — ${skipMsg}.`,
      });
    } else {
      out.push({
        step,
        status: "missing",
        message: `"${step.buttonLabels[0] || step.label}" abhi page par visible nahi hai.`,
      });
    }
  }
  return out;
}

export function buildGroundedHowTo(
  _question: string,
  snapshot?: PageSnapshot | null,
  contextType?: string | null,
  playbooks: SitePlaybook[] = DEFAULT_PLAYBOOKS,
): GroundedHowToResult | null {
  if (!snapshot) return null;
  const playbook = findMatchingPlaybook(snapshot.url || "", contextType, playbooks);
  const steps: string[] = [];
  const skippedOptionalNotes: string[] = [];
  const namedControls: string[] = [];

  if (playbook) {
    const evaluated = evaluatePlaybookForPage(playbook, snapshot);
    for (const item of evaluated) {
      if (item.status === "available" && item.matchedLabel) {
        namedControls.push(item.matchedLabel);
        steps.push(`"${item.matchedLabel}" par click/use karein (${item.step.label}).`);
      } else if (item.status === "skipped") {
        skippedOptionalNotes.push(item.message);
      }
    }
  }

  // Always ground extra steps strictly in real buttons/forms on this page if playbook matched <2 controls
  if (steps.length < 2) {
    const realControls = [...(snapshot.controls ?? []), ...(snapshot.forms ?? [])]
      .filter(
        (c) => !c.disabled && norm(c.name).length > 0 && !namedControls.includes(norm(c.name)),
      )
      .slice(0, 5 - steps.length);
    for (const ctrl of realControls) {
      const label = norm(ctrl.name);
      namedControls.push(label);
      if (ctrl.role === "textbox" || ctrl.role === "textarea" || ctrl.role === "select") {
        steps.push(`"${label}" field bhar kar check karein.`);
      } else {
        steps.push(`"${label}" button/tab par click karein.`);
      }
    }
  }

  if (steps.length === 0) return null;

  const trimmedSteps = steps.slice(0, 5);
  const numbered = trimmedSteps.map((s, idx) => `${idx + 1}. ${s}`);
  const lines = [
    ...numbered,
    ...(skippedOptionalNotes.length > 0 ? ["", `Note: ${skippedOptionalNotes.join(" ")}`] : []),
  ];

  return {
    steps: trimmedSteps,
    skippedOptionalNotes,
    playbookUsed: playbook
      ? { id: playbook.id, name: playbook.name, source: playbook.source }
      : null,
    namedControls,
    answer: lines.join("\n"),
  };
}

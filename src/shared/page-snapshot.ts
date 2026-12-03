/**
 * Page snapshot contract + context manager.
 *
 * A snapshot is the structured, privacy-filtered description of what the user is
 * looking at. It is produced in the content script (DOM) and consumed by the AI
 * orchestrator. Nothing here touches the DOM, so it is unit-testable.
 */

export type ElementRole =
  | "button"
  | "link"
  | "textbox"
  | "textarea"
  | "select"
  | "checkbox"
  | "radio"
  | "file"
  | "heading"
  | "table"
  | "image"
  | "alert"
  | "landmark"
  | "other";

export interface SnapshotElement {
  ref: string;
  role: ElementRole;
  name: string;
  tag: string;
  selector: string;
  value?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  options?: string[];
  level?: number;
  sensitive?: boolean;
  errorMessage?: string;
  title?: string;
  ariaLabel?: string;
  controlFramework?:
    | "native"
    | "react_select"
    | "mui"
    | "antd"
    | "aria_combobox"
    | "aria_listbox"
    | "autocomplete"
    | "prosemirror"
    | "quill"
    | "tinymce"
    | "contenteditable"
    | "custom";
  isMulti?: boolean;
  rect?: {
    x: number;
    y: number;
    top: number;
    left: number;
    width: number;
    height: number;
  };
}

export interface PageCompleteness {
  scrollPercent: number;
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  hasMoreBelow: boolean;
  hasMoreAbove: boolean;
}

export interface PaginationInfo {
  currentPage?: number | string;
  totalPages?: number | string;
  hasNextPage?: boolean;
  hasPrevPage?: boolean;
  pageIndicatorText?: string;
  nextSelector?: string;
  prevSelector?: string;
  lastSelector?: string;
}

export interface ScrollableContainerInfo {
  selector: string;
  tag: string;
  ariaLabel?: string;
  scrollHeight: number;
  clientHeight: number;
  scrollWidth?: number;
  clientWidth?: number;
  canScrollDown: boolean;
  canScrollRight?: boolean;
}

export interface ViewportTelemetry {
  width: number;
  height: number;
  devicePixelRatio: number;
  scrollX: number;
  scrollY: number;
  zoomScale: number;
}

export interface ModalOverlayInfo {
  title?: string;
  selector: string;
  isBlocking: boolean;
  textPreview?: string;
}

export interface CustomDropdownSnapshotInfo {
  name: string;
  selector: string;
  framework:
    "react_select" | "mui" | "antd" | "aria_combobox" | "aria_listbox" | "autocomplete" | "custom";
  isMulti?: boolean;
  currentValue?: string;
}

export interface RichTextEditorSnapshotInfo {
  name: string;
  selector: string;
  editorType: "prosemirror" | "quill" | "tinymce" | "contenteditable";
  textPreview?: string;
}

export interface StatusTabSnapshotInfo {
  label: string;
  rawText: string;
  count: number | null;
  active?: boolean;
  selector?: string;
  ref?: string;
}

export interface PageTableSnapshotInfo {
  headers: string[];
  rows: string[][];
}

export interface PageFileElementInfo {
  kind: "pdf" | "image" | "download_link";
  name: string;
  srcOrHref?: string;
  selector?: string;
  ref?: string;
  width?: number;
  height?: number;
  naturalWidth?: number;
  naturalHeight?: number;
  isShippingLabel?: boolean;
  isOversized?: boolean;
  oversizeReason?: string;
}

export interface PageSnapshot {
  url: string;
  origin: string;
  title: string;
  capturedAt: string;
  headings: SnapshotElement[];
  forms: SnapshotElement[];
  controls: SnapshotElement[];
  alerts: SnapshotElement[];
  tables?: PageTableSnapshotInfo[];
  statusTabs?: StatusTabSnapshotInfo[];
  fileElements?: PageFileElementInfo[];
  text: string;
  truncated: boolean;
  pageCompleteness?: PageCompleteness;
  pagination?: PaginationInfo;
  scrollableContainers?: ScrollableContainerInfo[];
  statusCounts?: Record<string, number>;
  viewport?: ViewportTelemetry;
  modals?: ModalOverlayInfo[];
  loadingIndicators?: string[];
  disabledSubmits?: string[];
  customDropdowns?: CustomDropdownSnapshotInfo[];
  richTextEditors?: RichTextEditorSnapshotInfo[];
}

export const MAX_TEXT_CHARS = 6000;
export const MAX_ELEMENTS_PER_GROUP = 60;

/** Rough token estimate — 1 token ≈ 4 characters of English/Hinglish text. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function line(el: SnapshotElement): string {
  const bits = [`${el.ref} ${el.role}`];
  if (el.name) bits.push(`"${el.name}"`);
  if (el.placeholder) bits.push(`placeholder="${el.placeholder}"`);
  if (el.required) bits.push("required");
  if (el.disabled) bits.push("disabled");
  if (el.invalid) bits.push("invalid");
  if (el.errorMessage) bits.push(`error="${el.errorMessage}"`);
  if (el.sensitive) bits.push("sensitive(value hidden)");
  else if (el.value) bits.push(`value="${el.value}"`);
  if (el.options?.length) bits.push(`options=[${el.options.slice(0, 12).join(", ")}]`);
  return bits.join(" ");
}

function section(title: string, elements?: SnapshotElement[]): string[] {
  if (!elements?.length) return [];
  return [`${title}:`, ...elements.map((el) => `- ${line(el)}`)];
}

/**
 * Build the page context sent to the model, inside a token budget.
 * Priority: page identity + completeness → alerts/errors → form fields → controls → headings → body
 * text. Body text is trimmed first because it is the least actionable.
 */
export function buildPageContext(snapshot: PageSnapshot, tokenBudget = 2200): string {
  const head = [`PAGE: ${snapshot.title}`, `URL: ${snapshot.url}`];

  if (snapshot.pageCompleteness) {
    const pc = snapshot.pageCompleteness;
    const completenessStr = pc.hasMoreBelow
      ? `Scroll position: ${pc.scrollPercent}% down. CAUTION: More content exists below the visible viewport (${pc.scrollHeight - (pc.scrollTop + pc.clientHeight)}px unrendered/unscrolled). If the user asks about missing rows or counts, note that scrolling down or pagination may reveal more.`
      : `Scroll position: 100% (Entire page length visible in DOM).`;
    head.push(`PAGE COMPLETENESS: ${completenessStr}`);
  }

  if (snapshot.pagination) {
    const pag = snapshot.pagination;
    head.push(
      `PAGINATION: ${pag.pageIndicatorText || `Page ${pag.currentPage || "?"} of ${pag.totalPages || "?"}`}${pag.hasNextPage ? " (Next page available)" : ""}`,
    );
  }

  if (snapshot.statusCounts && Object.keys(snapshot.statusCounts).length > 0) {
    const countsStr = Object.entries(snapshot.statusCounts)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", ");
    head.push(`EXACT STATUS COUNTS DETECTED ON PAGE: ${countsStr}`);
  }

  if (snapshot.scrollableContainers && snapshot.scrollableContainers.length > 0) {
    head.push(
      `SCROLLABLE CONTAINERS (${snapshot.scrollableContainers.length}): ${snapshot.scrollableContainers
        .map((c) => `${c.selector} (canScrollDown=${c.canScrollDown})`)
        .slice(0, 5)
        .join("; ")}`,
    );
  }

  const candidateControls: string[] = [];
  if ((snapshot.controls?.length || 0) > 0 || (snapshot.forms?.length || 0) > 0) {
    const items = [...(snapshot.controls || []), ...(snapshot.forms || [])].slice(0, 40);
    items.forEach((el, idx) => {
      const text = String(el.name || el.title || el.placeholder || el.role || "").trim();
      if (!text && !el.ariaLabel && !el.placeholder) return;
      const parts = [
        `[${idx + 1}]`,
        `ref="${el.ref}"`,
        `role=${el.role}`,
        `text="${text.slice(0, 60)}"`,
      ];
      if (el.ariaLabel && el.ariaLabel !== text) parts.push(`aria="${el.ariaLabel.slice(0, 40)}"`);
      if (el.placeholder && el.placeholder !== text)
        parts.push(`placeholder="${el.placeholder.slice(0, 40)}"`);
      if (el.errorMessage) parts.push(`nearby="${el.errorMessage.slice(0, 40)}"`);
      candidateControls.push(`- ${parts.join(" ")}`);
    });
  }

  const blocks = [
    ...section("ERRORS / ALERTS", snapshot.alerts),
    ...(candidateControls.length ? ["NUMBERED CANDIDATE CONTROLS:", ...candidateControls] : []),
    ...section("FORM FIELDS", snapshot.forms),
    ...section("CONTROLS", snapshot.controls),
    ...section("HEADINGS", snapshot.headings),
  ];

  let used = estimateTokens([...head, ...blocks].join("\n"));
  const kept: string[] = [];
  for (const block of blocks) {
    const cost = estimateTokens(block);
    if (used - cost > tokenBudget) {
      used -= cost;
      continue;
    }
    kept.push(block);
  }

  const remaining = Math.max(0, tokenBudget - estimateTokens([...head, ...kept].join("\n")));
  const textBudgetChars = remaining * 4;
  let text = snapshot.text.replace(/\s+/g, " ").trim();
  let truncated = snapshot.truncated;
  if (text.length > textBudgetChars) {
    text = text.slice(0, Math.max(0, textBudgetChars - 3)) + "...";
    truncated = true;
  }

  const parts = [...head, ...kept];
  if (text) parts.push("VISIBLE TEXT:", text);
  if (truncated) parts.push("(page content was trimmed to fit)");
  return parts.join("\n");
}

/** Find the element a model referred to, tolerating "el-3" vs "3" vs a name. */
export function resolveRef(snapshot: PageSnapshot, ref: string): SnapshotElement | undefined {
  const all = [...snapshot.alerts, ...snapshot.forms, ...snapshot.controls, ...snapshot.headings];
  const normalized = ref.trim().toLowerCase().replace(/^#/, "");
  return (
    all.find((el) => el.ref.toLowerCase() === normalized) ??
    all.find((el) => el.ref.toLowerCase() === `el-${normalized}`) ??
    all.find((el) => el.name.toLowerCase() === normalized)
  );
}

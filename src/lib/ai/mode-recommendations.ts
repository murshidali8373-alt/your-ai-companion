/**
 * Lightweight, non-intrusive specialist mode recommendation helper.
 * Suggests a better-suited Buddy when a page context or query clearly belongs to a specialist domain,
 * without ever auto-switching, blocking any page, or nagging more than once per task.
 */

import type { PageContextType } from "@/shared/page-context-classifier";

export interface BuddyModeRecommendation {
  slug: string;
  name: string;
  reason: string;
  suggestionText: string;
}

interface DomainRule {
  slug: string;
  name: string;
  reasonHinglish: string;
  reasonEnglish: string;
  pattern: RegExp;
}

const DOMAIN_RULES: DomainRule[] = [
  {
    slug: "ecommerce",
    name: "E-commerce Buddy",
    reasonHinglish: "e-commerce analysis, listing aur pricing",
    reasonEnglish: "e-commerce listings, catalog, and marketplace pricing",
    pattern:
      /\b(?:meesho|amazon|flipkart|shopify|listing|catalog|sku|marketplace|pricing|seller\s*panel|return\s*rate|product\s*title)\b/i,
  },
  {
    slug: "ca",
    name: "CA Buddy",
    reasonHinglish: "GST, tax aur invoice compliance",
    reasonEnglish: "GST, tax rules, and invoice compliance",
    pattern:
      /\b(?:gst|gstr|tds|itr|income\s*tax|hsn|sac|reconcil|balance\s*sheet|tax\s*filing|accounting|invoice\s*audit)\b/i,
  },
  {
    slug: "developer",
    name: "Developer Buddy",
    reasonHinglish: "code debugging aur technical troubleshooting",
    reasonEnglish: "code debugging and technical troubleshooting",
    pattern:
      /\b(?:debug|stack\s*trace|typescript|javascript|python|react|api\s*error|console\s*error|regex|sql|refactor|exception|syntax\s*error)\b/i,
  },
  {
    slug: "legal",
    name: "Legal Buddy",
    reasonHinglish: "contract clauses aur legal review",
    reasonEnglish: "contract clauses and legal document review",
    pattern:
      /\b(?:contract|nda|legal\s*clause|agreement|indemnity|liability|arbitration|terms\s*(?:of|and)\s*conditions)\b/i,
  },
  {
    slug: "data",
    name: "Data Buddy",
    reasonHinglish: "spreadsheets, formulas aur data patterns",
    reasonEnglish: "spreadsheets, formulas, and dataset analysis",
    pattern:
      /\b(?:spreadsheet|excel|csv|pivot\s*table|vlookup|xlookup|duplicate\s*rows|dataset\s*analysis)\b/i,
  },
  {
    slug: "marketing",
    name: "Marketing Buddy",
    reasonHinglish: "ad campaigns, copywriting aur SEO growth",
    reasonEnglish: "ad campaigns, copywriting, and SEO growth",
    pattern:
      /\b(?:ad\s*copy|roas|ctr|meta\s*ads|google\s*ads|campaign\s*strategy|funnel|seo\s*keywords|marketing\s*copy)\b/i,
  },
  {
    slug: "design",
    name: "Design Buddy",
    reasonHinglish: "UI layout, typography aur visual polish",
    reasonEnglish: "UI layout, typography, and visual hierarchy",
    pattern:
      /\b(?:ui\s*\/?\s*ux|typography|color\s*contrast|wireframe|visual\s*hierarchy|spacing\s*polish)\b/i,
  },
  {
    slug: "research",
    name: "Research Buddy",
    reasonHinglish: "multi-source comparison aur verified research",
    reasonEnglish: "multi-source comparison and verified research",
    pattern:
      /\b(?:compare\s*sources|deep\s*research|fact\s*check|literature\s*review|citations)\b/i,
  },
];

const SIMPLE_ACTION_OR_GREETING_RE =
  /^(?:hi+|hello+|hey+|namaste|pranam|hola|scroll\s+(?:up|down)|neeche\s+scroll|upar\s+scroll|page\s+ko\s+(?:neeche|upar)|click\s+|point\s+)/i;

function normalizeActiveBuddySlug(activeSlug?: string | null): string {
  const normalizedActive = (activeSlug || "friendly").toLowerCase().replace(/^custom:/, "");
  if (normalizedActive === "dev" || normalizedActive === "coder") return "developer";
  if (normalizedActive === "tax") return "ca";
  if (normalizedActive === "ecom") return "ecommerce";
  return normalizedActive;
}

/**
 * Pure Buddy-fit advisor (Task 3).
 * Never blocks or restricts any Buddy; returns a one-time non-nagging suggestion when
 * another specialist Buddy matches the detected page context + user goal better.
 */
export function recommendBuddyForContext(
  context:
    | PageContextType
    | { effectiveType?: PageContextType; detectedType?: PageContextType }
    | null
    | undefined,
  goal?: string | null,
  opts?: { activeSlug?: string | null; language?: string | null },
): BuddyModeRecommendation | null {
  const ctxType: PageContextType =
    typeof context === "string"
      ? context
      : (context?.effectiveType ?? context?.detectedType ?? "unknown");
  const g = String(goal || "").trim();
  if (g.length > 0 && SIMPLE_ACTION_OR_GREETING_RE.test(g) && ctxType === "unknown") {
    return null;
  }

  const active = normalizeActiveBuddySlug(opts?.activeSlug);
  const isEnglish = opts?.language === "english";
  const gLower = g.toLowerCase();

  let target: { slug: string; name: string; reasonHi: string; reasonEn: string } | null = null;

  for (const rule of DOMAIN_RULES) {
    if (g && rule.pattern.test(g)) {
      target = {
        slug: rule.slug,
        name: rule.name,
        reasonHi: rule.reasonHinglish,
        reasonEn: rule.reasonEnglish,
      };
      break;
    }
  }

  if (!target) {
    if (ctxType === "seller_listing_panel") {
      target = {
        slug: "ecommerce",
        name: "E-commerce Buddy",
        reasonHi: "seller panel, listings aur orders",
        reasonEn: "seller panels, product listings, and orders",
      };
    } else if (ctxType === "government_tax_portal") {
      if (/\b(?:legal|notice|act|section|compliance)\b/i.test(gLower)) {
        target = {
          slug: "legal",
          name: "Legal Buddy",
          reasonHi: "portal legal compliance",
          reasonEn: "portal legal compliance",
        };
      } else if (/\b(?:gst|gstr|tax|itr|pan|tan|challan|invoice|return)\b/i.test(gLower)) {
        target = {
          slug: "ca",
          name: "CA Buddy",
          reasonHi: "GST, tax aur portal filing",
          reasonEn: "GST, tax, and portal filing",
        };
      } else {
        target = {
          slug: "operations",
          name: "Operations Buddy",
          reasonHi: "step-by-step portal workflows",
          reasonEn: "step-by-step portal workflows",
        };
      }
    } else if (ctxType === "site_app_builder") {
      if (/\b(?:ui|ux|design|layout|theme|color|logo|brand)\b/i.test(gLower)) {
        target = {
          slug: "design",
          name: "Design Buddy",
          reasonHi: "website design aur UI prompts",
          reasonEn: "website design and UI prompts",
        };
      } else {
        target = {
          slug: "developer",
          name: "Developer Buddy",
          reasonHi: "website/app builder prompts aur architecture",
          reasonEn: "website/app builder prompts and architecture",
        };
      }
    } else if (ctxType === "code_editor") {
      target = {
        slug: "developer",
        name: "Developer Buddy",
        reasonHi: "code, commits aur repository workflows",
        reasonEn: "code, commits, and repository workflows",
      };
    } else if (ctxType === "chat_email_thread") {
      if (/\b(?:client|deal|proposal|quote|sales|vendor)\b/i.test(gLower)) {
        target = {
          slug: "business",
          name: "Business Buddy",
          reasonHi: "business emails aur client replies",
          reasonEn: "business emails and client replies",
        };
      } else if (/\b(?:bug|error|code|api|deploy)\b/i.test(gLower)) {
        target = {
          slug: "developer",
          name: "Developer Buddy",
          reasonHi: "technical thread replies",
          reasonEn: "technical thread replies",
        };
      } else {
        target = {
          slug: "content",
          name: "Content Buddy",
          reasonHi: "clear aur natural replies draft karne",
          reasonEn: "drafting clear, natural thread replies",
        };
      }
    } else if (ctxType === "ai_chat_interface") {
      if (/\b(?:research|verify|source|compare|fact|study)\b/i.test(gLower)) {
        target = {
          slug: "research",
          name: "Research Buddy",
          reasonHi: "structured research prompts",
          reasonEn: "structured research prompts",
        };
      } else if (/\b(?:code|website|app|bug|script|sql|prompt)\b/i.test(gLower)) {
        target = {
          slug: "developer",
          name: "Developer Buddy",
          reasonHi: "technical aur prompt engineering",
          reasonEn: "technical and prompt engineering",
        };
      }
    }
  }

  if (!target || active === target.slug) {
    return null;
  }

  const reason = isEnglish ? target.reasonEn : target.reasonHi;
  const suggestionText = isEnglish
    ? `${target.name} would be a better fit for this - should I switch, or should I handle it?`
    : `Iske liye ${target.name} behtar rahega - switch karun, ya main hi kar doon?`;

  return {
    slug: target.slug,
    name: target.name,
    reason,
    suggestionText,
  };
}

export function recommendSpecialistBuddy(params: {
  question: string;
  activeSlug?: string | null;
  language?: string | null;
  contextType?: PageContextType | null;
}): BuddyModeRecommendation | null {
  if (params.contextType && params.contextType !== "unknown") {
    const contextRec = recommendBuddyForContext(params.contextType, params.question, {
      activeSlug: params.activeSlug,
      language: params.language,
    });
    if (contextRec) return contextRec;
  }

  const q = (params.question || "").trim();
  if (q.length < 12 || SIMPLE_ACTION_OR_GREETING_RE.test(q)) {
    return null;
  }

  const aliasResolvedActive = normalizeActiveBuddySlug(params.activeSlug);

  for (const rule of DOMAIN_RULES) {
    if (!rule.pattern.test(q)) continue;
    if (aliasResolvedActive === rule.slug) return null;

    const isEnglish = params.language === "english";
    const reason = isEnglish ? rule.reasonEnglish : rule.reasonHinglish;
    const suggestionText = isEnglish
      ? `${rule.name} would be a better fit for this - should I switch, or should I handle it?`
      : `Iske liye ${rule.name} behtar rahega - switch karun, ya main hi kar doon?`;

    return {
      slug: rule.slug,
      name: rule.name,
      reason,
      suggestionText,
    };
  }

  return null;
}

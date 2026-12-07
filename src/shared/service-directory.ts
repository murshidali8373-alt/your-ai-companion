/**
 * Curated Official Service Directory & Natural-Language Query Mode Helpers.
 * Single source of truth shared between backend TypeScript and MV3 Chrome Extension (via shared-bundle.js).
 * NEVER invent unverified domains or government URLs.
 */

export interface OfficialServiceEntry {
  id: string;
  label: string;
  url: string;
  category: "government" | "search" | "media" | "productivity" | "marketplace" | "ai" | "social";
  aliases: string[];
  matchPattern: RegExp;
}

export interface ServiceDestination {
  url?: string;
  isSearch: boolean;
  label: string;
  serviceId?: string;
  ambiguous?: boolean;
  options?: Array<{ label: string; url: string }>;
}

export type ServiceQueryMode =
  | "how_to_process"
  | "start_process"
  | "open_portal"
  | "research_workflow"
  | "read_page_summary"
  | "other";

export const OFFICIAL_SERVICE_DIRECTORY: OfficialServiceEntry[] = [
  {
    id: "sarathi_parivahan",
    label: "Sarathi Parivahan (Driving & Learner Licence)",
    url: "https://sarathi.parivahan.gov.in",
    category: "government",
    aliases: ["sarathi", "sarathi parivahan", "ll", "dl", "driving licence", "learner licence"],
    matchPattern:
      /\b(?:sarathi(?:\s+parivahan)?|driving\s+licen[cs]e|learner(?:'?s)?\s+licen[cs]e|\bll\b(?:\s+photo|\s+portal)?|\bdl\b(?:\s+photo|\s+portal)?)\b/i,
  },
  {
    id: "parivahan",
    label: "Parivahan Sewa",
    url: "https://parivahan.gov.in",
    category: "government",
    aliases: ["parivahan", "parivahan sewa", "vahan", "vehicle rc"],
    matchPattern: /\b(?:parivahan(?:\s+sewa)?|vahan)\b/i,
  },
  {
    id: "gst_portal",
    label: "GST Portal",
    url: "https://www.gst.gov.in",
    category: "government",
    aliases: ["gst", "gst portal", "gstin", "gst cancellation"],
    matchPattern: /\b(?:gst(?:\s+portal)?)\b/i,
  },
  {
    id: "passport_seva",
    label: "Passport Seva",
    url: "https://www.passportindia.gov.in",
    category: "government",
    aliases: ["passport seva", "passportindia", "passport portal"],
    matchPattern: /\b(?:passport\s*seva|passportindia|passport\s+portal)\b/i,
  },
  {
    id: "income_tax",
    label: "Income Tax e-Filing",
    url: "https://www.incometax.gov.in",
    category: "government",
    aliases: ["income tax", "incometax", "efiling", "itr"],
    matchPattern: /\b(?:income\s*tax|incometax|efiling|e-filing|itr)\b/i,
  },
  {
    id: "myaadhaar",
    label: "myAadhaar Portal",
    url: "https://myaadhaar.uidai.gov.in",
    category: "government",
    aliases: ["myaadhaar", "my aadhaar"],
    matchPattern: /\bmy\s*aadhaa?r\b/i,
  },
  {
    id: "uidai",
    label: "UIDAI / Aadhaar Official Portal",
    url: "https://uidai.gov.in",
    category: "government",
    aliases: ["uidai", "aadhaar", "aadhar", "aadhaar website"],
    matchPattern: /\b(?:uidai|aadhaa?r)\b/i,
  },
  {
    id: "digilocker",
    label: "DigiLocker",
    url: "https://www.digilocker.gov.in",
    category: "government",
    aliases: ["digilocker", "digi locker"],
    matchPattern: /\bdigi\s*locker\b/i,
  },
  {
    id: "epfo",
    label: "EPFO Member Portal",
    url: "https://www.epfindia.gov.in",
    category: "government",
    aliases: ["epfo", "pf portal", "epfindia"],
    matchPattern: /\b(?:epfo|epfindia|pf\s+portal)\b/i,
  },
  {
    id: "mca",
    label: "Ministry of Corporate Affairs (MCA)",
    url: "https://www.mca.gov.in",
    category: "government",
    aliases: ["mca", "mca portal"],
    matchPattern: /\bmca(?:\s+portal)?\b/i,
  },
  {
    id: "irctc",
    label: "IRCTC",
    url: "https://www.irctc.co.in",
    category: "government",
    aliases: ["irctc"],
    matchPattern: /\birctc\b/i,
  },
  {
    id: "amazon_seller",
    label: "Amazon Seller Central",
    url: "https://sellercentral.amazon.in",
    category: "marketplace",
    aliases: ["amazon seller", "seller central", "amazon seller central"],
    matchPattern: /\b(?:amazon\s*seller|seller\s*central)\b/i,
  },
  {
    id: "flipkart_seller",
    label: "Flipkart Seller Hub",
    url: "https://seller.flipkart.com",
    category: "marketplace",
    aliases: ["flipkart seller", "flipkart seller hub", "flipkart dashboard", "seller hub"],
    matchPattern: /\b(?:flipkart\s*seller|flipkart\s*dashboard|seller\s*hub)\b/i,
  },
  {
    id: "meesho_supplier",
    label: "Meesho Supplier Panel",
    url: "https://supplier.meesho.com",
    category: "marketplace",
    aliases: ["meesho", "meesho supplier", "meesho supplier panel"],
    matchPattern: /\bmeesho\b/i,
  },
  {
    id: "flipkart",
    label: "Flipkart",
    url: "https://www.flipkart.com",
    category: "marketplace",
    aliases: ["flipkart"],
    matchPattern: /\bflipkart\b/i,
  },
  {
    id: "amazon",
    label: "Amazon India",
    url: "https://www.amazon.in",
    category: "marketplace",
    aliases: ["amazon"],
    matchPattern: /\bamazon\b/i,
  },
  {
    id: "google_sheets",
    label: "Google Sheets",
    url: "https://docs.google.com/spreadsheets",
    category: "productivity",
    aliases: ["google sheets", "sheets"],
    matchPattern: /\b(?:google\s*sheets?|spreadsheets?)\b/i,
  },
  {
    id: "google_docs",
    label: "Google Docs",
    url: "https://docs.google.com/document",
    category: "productivity",
    aliases: ["google docs", "docs"],
    matchPattern: /\b(?:google\s*docs?|\bdocs\b)\b/i,
  },
  {
    id: "google_drive",
    label: "Google Drive",
    url: "https://drive.google.com",
    category: "productivity",
    aliases: ["google drive", "drive"],
    matchPattern: /\b(?:google\s*drive|\bdrive\b)\b/i,
  },
  {
    id: "gmail",
    label: "Gmail",
    url: "https://mail.google.com",
    category: "productivity",
    aliases: ["gmail", "google mail"],
    matchPattern: /\bgmail\b/i,
  },
  {
    id: "google_calendar",
    label: "Google Calendar",
    url: "https://calendar.google.com",
    category: "productivity",
    aliases: ["google calendar", "calendar"],
    matchPattern: /\b(?:google\s*calendar|\bcalendar\b)\b/i,
  },
  {
    id: "youtube",
    label: "YouTube",
    url: "https://www.youtube.com",
    category: "media",
    aliases: ["youtube", "yt"],
    matchPattern: /\b(?:youtube|yt)\b/i,
  },
  {
    id: "google",
    label: "Google",
    url: "https://www.google.com",
    category: "search",
    aliases: ["google"],
    matchPattern: /\bgoogle\b/i,
  },
  {
    id: "wikipedia",
    label: "Wikipedia",
    url: "https://www.wikipedia.org",
    category: "search",
    aliases: ["wikipedia", "wiki"],
    matchPattern: /\bwikipedia\b/i,
  },
  {
    id: "github",
    label: "GitHub",
    url: "https://github.com",
    category: "productivity",
    aliases: ["github"],
    matchPattern: /\bgithub\b/i,
  },
  {
    id: "chatgpt",
    label: "ChatGPT",
    url: "https://chatgpt.com",
    category: "ai",
    aliases: ["chatgpt", "chat gpt"],
    matchPattern: /\bchat\s*gpt\b/i,
  },
  {
    id: "whatsapp",
    label: "WhatsApp Web",
    url: "https://web.whatsapp.com",
    category: "social",
    aliases: ["whatsapp", "whatsapp web"],
    matchPattern: /\bwhatsapp\b/i,
  },
];

export const SAFE_PORTAL_URL_MAP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const entry of OFFICIAL_SERVICE_DIRECTORY) {
    for (const alias of entry.aliases) {
      map[alias.toLowerCase()] = entry.url;
    }
  }
  return map;
})();

export function resolveOfficialService(query: string, forceSearchOnly = false): ServiceDestination {
  const q = String(query || "").trim();
  const clean = q
    .replace(
      /\b(?:official|ki|ka|ke|wali|wale|wala|website|site|portal|web|page|dashboard|hub)\b/gi,
      " ",
    )
    .replace(/\s+/g, " ")
    .trim();
  const lower = clean.toLowerCase();

  if (!forceSearchOnly && q) {
    if (/\bflipkart\b/i.test(q) && /\b(?:seller|dashboard|hub|merchant)\b/i.test(q)) {
      return {
        url: "https://seller.flipkart.com/",
        isSearch: false,
        label: "Flipkart Seller Hub",
        serviceId: "flipkart_seller",
      };
    }
    if (/\bamazon\b/i.test(q) && /\b(?:seller|dashboard|central|merchant)\b/i.test(q)) {
      return {
        url: "https://sellercentral.amazon.in/",
        isSearch: false,
        label: "Amazon Seller Central",
        serviceId: "amazon_seller",
      };
    }
    if (/^amazon$/i.test(lower)) {
      return {
        ambiguous: true,
        isSearch: false,
        label: "Amazon",
        options: [
          { label: "Amazon India Shopping (amazon.in)", url: "https://www.amazon.in/" },
          {
            label: "Amazon Seller Central (sellercentral.amazon.in)",
            url: "https://sellercentral.amazon.in/",
          },
        ],
      };
    }
    if (/^flipkart$/i.test(lower)) {
      return {
        ambiguous: true,
        isSearch: false,
        label: "Flipkart",
        options: [
          { label: "Flipkart Shopping (flipkart.com)", url: "https://www.flipkart.com/" },
          {
            label: "Flipkart Seller Hub (seller.flipkart.com)",
            url: "https://seller.flipkart.com/",
          },
        ],
      };
    }

    for (const entry of OFFICIAL_SERVICE_DIRECTORY) {
      if (entry.matchPattern.test(lower) || entry.matchPattern.test(q.toLowerCase())) {
        return {
          url: entry.url,
          isSearch: false,
          label: entry.label,
          serviceId: entry.id,
        };
      }
    }
  }

  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
  return { url: searchUrl, isSearch: true, label: q };
}

export function classifyServiceQueryMode(text: string): ServiceQueryMode {
  const lower = String(text || "")
    .trim()
    .toLowerCase();
  if (!lower) return "other";

  // 1. Explicit current-page read & summary requests
  if (
    /\b(?:is|ye|yeh|this|current|active)\s+page\s+(?:ko\s+)?(?:(?:read|open|scan|check)\s+karke\s+|(?:read|padho)\s+(?:karo|kar\s*do)?\s*(?:aur|and)?\s*)?(?:important\s+(?:info|information|details|points?)|summary|summarize|overview|batao|samjhao)\b/i.test(
      lower,
    ) ||
    /\b(?:read|summarize)\s+(?:this|current|active)\s+page\b/i.test(lower)
  ) {
    return "read_page_summary";
  }

  // 2. Compound open + research + summary workflow
  if (
    /\b(?:google|web|internet)\b/i.test(lower) &&
    /\b(?:research|summary|summarize)\b/i.test(lower) &&
    /\b(?:kholo|open|search|karo|do)\b/i.test(lower)
  ) {
    return "research_workflow";
  }

  // 3. Explicit start process / account creation / login assistance
  if (
    /\b(?:process\s+(?:start|shuru)\s*(?:karo|kar\s*do|kro)?|start\s+(?:the\s+)?process|naya\s+account\s+(?:banao|bana\s*do)|new\s+account|create\s+(?:an?\s+)?account|sign\s*up\s*(?:karo|kar\s*do|karwa\s*do)?|register\s*(?:karo|kar\s*do|karwa\s*do)?|login\s+(?:karo|kar\s*do|karwa\s*do)|sign\s*in\s+(?:karo|kar\s*do|karwa\s*do))\b/i.test(
      lower,
    )
  ) {
    return "start_process";
  }

  // 4. How-to / procedural explanation questions (NOT asking to click or start right now)
  if (
    /\b(?:kaise\s+(?:hog[aei]|karein|karna\s+hai|banta\s+hai|milta\s+hai|nikalta\s+hai|badle|change\s+hog[aei])|how\s+(?:to|can\s+i|do\s+i)|ka\s+(?:shortest\s+|sabse\s+short\s+)?process\s*(?:kya\s+hai|batao|samjhao|research)?|shortest\s+(?:process|way|path)|kya\s+process\s+hai|documents?\s+(?:chahiye|lagte\s+hain))\b/i.test(
      lower,
    ) &&
    !/\b(?:kholo|khol\s*do|open\s*(?:karo|kar\s*do)?|click|dabao|start\s*(?:karo|kar\s*do))\b/i.test(
      lower,
    )
  ) {
    return "how_to_process";
  }

  // 5. Direct portal open commands
  if (
    /\b(?:kholo|khol\s*do|open|visit|go\s+to)\b/i.test(lower) &&
    OFFICIAL_SERVICE_DIRECTORY.some((entry) => entry.matchPattern.test(lower))
  ) {
    return "open_portal";
  }

  return "other";
}

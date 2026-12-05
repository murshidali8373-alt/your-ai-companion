/**
 * Public extension endpoint to fetch all available Buddies:
 * Returns the 15 specialist presets and the user's Custom Buddy.
 */

import { createFileRoute } from "@tanstack/react-router";
import { BUDDY_PRESETS } from "@/lib/ai/buddy-personas";
import { BUDDY_VISUALS } from "@/lib/buddy-visuals";
import {
  extensionJsonResponse,
  handleExtensionOptions,
} from "@/lib/extension-cors.server";
import { verifyBearer } from "@/lib/supabase-bearer.server";

export const Route = createFileRoute("/api/public/extension/buddies")({
  server: {
    handlers: {
      OPTIONS: async (ctx?: { request?: Request }) => handleExtensionOptions(ctx?.request),
      GET: async (ctx?: { request?: Request }) => {
        const request = ctx?.request;
        let auth = null;
        try {
          auth = await verifyBearer(request?.headers.get("authorization") ?? null);
        } catch {
          auth = null;
        }

        let customBuddiesList: Array<{
          id: string;
          name: string;
          tagline: string | null;
          personality: string | null;
          expertise: string[] | null;
          accent_color: string | null;
          language: string | null;
          teaching_style: string | null;
        }> = [];

        let selectedSlug = "friendly";
        let selectedCustomId: string | null = null;

        if (auth) {
          try {
            const [profileRes, customRes] = await Promise.all([
              auth.db
                .from("profiles")
                .select("selected_buddy_slug, selected_custom_buddy_id")
                .eq("id", auth.userId)
                .maybeSingle(),
              auth.db
                .from("custom_buddies")
                .select(
                  "id, name, tagline, personality, expertise, accent_color, language, teaching_style",
                )
                .eq("user_id", auth.userId)
                .order("created_at", { ascending: false }),
            ]);

            selectedSlug = profileRes.data?.selected_buddy_slug || "friendly";
            selectedCustomId = profileRes.data?.selected_custom_buddy_id || null;
            customBuddiesList = customRes.data || [];
          } catch {
            // fallback gracefully
          }
        }

        const fallbackCustomBuddy = {
          id: "user_custom_buddy_1",
          name: "My Custom Buddy",
          tagline: "Tailored to my workflow, forms and personal preferences",
          personality: "Attentive, proactive, tailored to my workflow",
          expertise: ["Custom Workflows", "Form Automation", "Document Review", "Specialized Guidance"],
          accent_color: "ecommerce",
          language: "hinglish",
          teaching_style: "step-by-step",
        };
        const sourceCustomBuddies =
          customBuddiesList.length > 0 ? customBuddiesList : [fallbackCustomBuddy];

        const visualMapping: Record<string, string> = {
          friendly: "general",
          developer: "developer",
          ca: "ca",
          legal: "legal",
          ecommerce: "ecommerce",
          business: "business",
          marketing: "marketing",
          research: "research",
          data: "data",
          content: "content",
          design: "design",
          operations: "business",
          professor: "professor",
          dadaji: "general",
          detective: "research",
        };

        const formattedPresets = BUDDY_PRESETS.map((p) => {
          const vKey = visualMapping[p.slug] || "general";
          const visual = BUDDY_VISUALS[vKey as keyof typeof BUDDY_VISUALS] || BUDDY_VISUALS.general;
          return {
            slug: p.slug,
            name: p.name,
            tagline: p.tagline,
            expertise: p.expertise,
            personality: p.personality,
            teachingStyle: p.teaching_style,
            defaultLanguage: p.default_language,
            accentColor: p.accent_color,
            outfit: visual.outfit,
            cue: visual.cue,
            image: visual.image || `/assets/buddy-${vKey}-3d.webp`,
            isCustom: false,
          };
        });

        const formattedCustomBuddies = sourceCustomBuddies.map((cb) => {
          const vKey =
            (cb.accent_color && cb.accent_color in BUDDY_VISUALS ? cb.accent_color : "ecommerce") as keyof typeof BUDDY_VISUALS;
          const visual = BUDDY_VISUALS[vKey] || BUDDY_VISUALS.ecommerce;
          return {
            slug: `custom:${cb.id}`,
            name: cb.name,
            tagline: cb.tagline || "Your personal customized companion",
            expertise: cb.expertise || ["Personalized Assistance"],
            personality: cb.personality || "Attentive and helpful",
            teachingStyle: cb.teaching_style || "practical",
            defaultLanguage: cb.language || "hinglish",
            accentColor: cb.accent_color || "ecommerce",
            outfit: visual.outfit,
            cue: visual.cue,
            image: visual.image || `/assets/buddy-${vKey}-3d.webp`,
            isCustom: true,
            id: cb.id,
          };
        });

        const allBuddies = [...formattedPresets, ...formattedCustomBuddies];

        return extensionJsonResponse(request, {
          ok: true,
          buddies: allBuddies,
          selectedBuddy: selectedCustomId ? `custom:${selectedCustomId}` : selectedSlug,
          count: allBuddies.length,
        });
      },
    },
  },
});

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { getDashboard, updatePermissions, updateProfile } from "@/lib/app.functions";
import {
  PERMISSION_DESCRIPTIONS,
  PERMISSION_LEVELS,
  type PermissionLevel,
} from "@/shared/permissions";

export const Route = createFileRoute("/_authenticated/settings")({
  component: Settings,
});

function Settings() {
  const qc = useQueryClient();
  const load = useServerFn(getDashboard);
  const savePerms = useServerFn(updatePermissions);
  const saveProfile = useServerFn(updateProfile);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => load(),
  });

  const [name, setName] = useState("");
  const [language, setLanguage] = useState<"english" | "hindi" | "hinglish">("hinglish");
  const [graphics, setGraphics] = useState<"low" | "balanced" | "high">("balanced");
  const [blocked, setBlocked] = useState("");
  const [savingPerm, setSavingPerm] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!data) return;
    setName(data.profile?.display_name ?? "");
    setLanguage((data.profile?.language as typeof language) ?? "hinglish");
    setGraphics((data.profile?.graphics_mode as typeof graphics) ?? "balanced");
    setBlocked((data.permissions?.blocked_domains ?? []).join(", "));
  }, [data]);

  const perms = data?.permissions;
  const patch = async (p: {
    level?: PermissionLevel;
    confirm_high_impact?: boolean;
    allow_screenshots?: boolean;
    privacy_mode?: boolean;
    allow_memory?: boolean;
    blocked_domains?: string[];
  }) => {
    if (savingPerm) return;
    setSavingPerm(true);
    try {
      await savePerms({ data: p });
      toast.success("Saved.");
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch {
      toast.error("Could not save that setting.");
    } finally {
      setSavingPerm(false);
    }
  };

  return (
    <AppShell
      title="Settings"
      description="Permissions, privacy and how your Buddy looks and talks."
    >
      {isLoading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl lg:col-span-2" />
        </div>
      ) : isError ? (
        <div className="panel p-6 space-y-3 text-sm">
          <p className="text-destructive font-medium">Could not load your settings right now.</p>
          <Button size="sm" variant="outline" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="panel space-y-4 p-6">
            <h2 className="font-semibold">Permission level</h2>
            <div className="space-y-2">
              {PERMISSION_LEVELS.map((level) => (
                <label
                  key={level}
                  className={`flex cursor-pointer gap-3 rounded-md border p-3 focus-within:ring-1 focus-within:ring-ring ${perms?.level === level ? "border-ring bg-secondary/50" : "border-border"}`}
                >
                  <input
                    type="radio"
                    name="level"
                    checked={perms?.level === level}
                    onChange={() => patch({ level: level as PermissionLevel })}
                  />
                  <span>
                    <span className="font-medium capitalize">{level}</span>
                    <span className="block text-xs text-muted-foreground">
                      {PERMISSION_DESCRIPTIONS[level]}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <Row
              label="Always confirm high-impact actions"
              checked={perms?.confirm_high_impact ?? true}
              disabled={savingPerm}
              onChange={(v) => patch({ confirm_high_impact: v })}
            />
          </section>

          <section className="panel space-y-4 p-6">
            <h2 className="font-semibold">Privacy</h2>
            <Row
              label="Privacy mode (no memory, minimal page capture)"
              checked={perms?.privacy_mode ?? false}
              disabled={savingPerm}
              onChange={(v) => patch({ privacy_mode: v })}
            />
            <Row
              label="Use my approved memory"
              checked={perms?.allow_memory ?? true}
              disabled={savingPerm}
              onChange={(v) => patch({ allow_memory: v })}
            />
            <Row
              label="Allow screenshots when I ask"
              checked={perms?.allow_screenshots ?? false}
              disabled={savingPerm}
              onChange={(v) => patch({ allow_screenshots: v })}
            />
            <div className="space-y-1.5">
              <Label htmlFor="b">Never read these sites (comma separated)</Label>
              <Input
                id="b"
                value={blocked}
                onChange={(e) => setBlocked(e.target.value)}
                placeholder="mybank.com, mail.google.com"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={savingPerm}
                onClick={() =>
                  patch({
                    blocked_domains: blocked
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
              >
                Save blocked sites
              </Button>
            </div>
          </section>

          <section className="panel space-y-4 p-6 lg:col-span-2">
            <h2 className="font-semibold">Profile & experience</h2>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="dn">Name</Label>
                <Input
                  id="dn"
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lang">Language</Label>
                <select
                  id="lang"
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as typeof language)}
                >
                  <option value="hinglish">Hinglish</option>
                  <option value="english">English</option>
                  <option value="hindi">Hindi</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gfx">3D graphics</Label>
                <select
                  id="gfx"
                  className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  value={graphics}
                  onChange={(e) => setGraphics(e.target.value as typeof graphics)}
                >
                  <option value="low">Low (2D, fastest)</option>
                  <option value="balanced">Balanced</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>
            <Button
              disabled={savingProfile}
              onClick={async () => {
                if (savingProfile) return;
                setSavingProfile(true);
                try {
                  await saveProfile({
                    data: { display_name: name, language, graphics_mode: graphics },
                  });
                  toast.success("Profile saved.");
                  qc.invalidateQueries({ queryKey: ["dashboard"] });
                } catch {
                  toast.error("Could not save your profile.");
                } finally {
                  setSavingProfile(false);
                }
              }}
            >
              {savingProfile ? "Saving…" : "Save profile"}
            </Button>
          </section>

          <section className="panel space-y-3 p-6 lg:col-span-2">
            <h2 className="font-semibold">AI Providers &amp; Sync Security</h2>
            <p className="text-sm text-muted-foreground">
              Per-provider API keys added inside the Chrome Extension (Gemini, Groq, OpenRouter,
              OpenAI, GitHub Models, Hugging Face, Cloudflare, or Ollama) are stored locally in an
              AES-GCM encrypted WebCrypto key vault and are never synced to cloud storage or exposed
              to webpage scripts.
            </p>
            <p className="text-xs text-muted-foreground">
              Cloud Sync uses versioned pull-before-push conflict resolution across Chrome storage
              and Supabase so newer cloud updates are never overwritten by stale local state.
            </p>
          </section>
        </div>
      )}
    </AppShell>
  );
}

function Row({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-sm">{label}</span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={label} />
    </div>
  );
}

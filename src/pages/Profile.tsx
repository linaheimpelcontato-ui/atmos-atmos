import { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { User, Globe, Save, CheckCircle } from "lucide-react";
import Layout from "@/components/layout/Layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhoneInput } from "@/components/ui/phone-input";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage, type Language } from "@/contexts/LanguageContext";
import { supabase } from "@/integrations/supabase/client";
import MyTrips from "@/components/trips/MyTrips";
import AfterTrip from "@/components/trips/AfterTrip";
import ProfileHeader from "@/components/profile/ProfileHeader";
import ProfilePhotos from "@/components/profile/ProfilePhotos";
import FavoritesBoard from "@/components/profile/FavoritesBoard";
import { rpc } from "@/components/profile/collections";
import { useTripCards } from "@/components/trips/MyTrips";

const languageOptions: { code: Language; label: string; native: string }[] = [
  { code: "pt", label: "Português", native: "PT" },
  { code: "en", label: "English", native: "EN" },
  { code: "es", label: "Español", native: "ES" },
];

const TABS = { viagens: "Minhas viagens", favoritos: "Favoritos", depois: "Depois da viagem", dados: "Meus dados" } as const;
type TabKey = keyof typeof TABS;

export default function Profile() {
  const [params, setParams] = useSearchParams();
  const { user, loading } = useAuth();
  const { language, setLanguage, t } = useLanguage();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [selectedLanguage, setSelectedLanguage] = useState<Language>(language);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Decisão #39: Meus dados ampliado (preenche a ficha da viagem).
  const [dietary, setDietary] = useState("");
  const [emergencyName, setEmergencyName] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [notifyBy, setNotifyBy] = useState<"" | "whatsapp" | "email">("");
  const [deletionRequestedAt, setDeletionRequestedAt] = useState<string | null>(null);

  const { data: cards, isError: cardsError } = useTripCards(!!user);
  const { data: after } = useQuery<{ trips: unknown[]; passport: { visited_on: string | null }[] } | null>({
    queryKey: ["my-after-trip"], enabled: !!user, queryFn: () => rpc("my_after_trip"),
  });
  const hasAfter = !!after?.trips?.length;
  // Abas do PDF do Perfil: abre em Minhas viagens quando há proposta ou viagem; senão, em Favoritos.
  const asked = params.get("aba") as TabKey | null;
  const tabs = (Object.keys(TABS) as TabKey[]).filter((k) => k !== "depois" || hasAfter);
  const tab: TabKey | null = asked && tabs.includes(asked) ? asked : cards || cardsError ? (cards?.length ? "viagens" : "favoritos") : null;

  // Redirect if not logged in
  useEffect(() => {
    if (!loading && !user) {
      navigate("/");
    }
  }, [user, loading, navigate]);

  // Load profile from DB
  useEffect(() => {
    if (!user) return;
    (supabase as any)
      .from("profiles")
      .select("full_name, phone, language, dietary, emergency_name, emergency_phone, notify_by, deletion_requested_at")
      .eq("id", user.id)
      .single()
      .then(({ data }: { data: any }) => {
        if (data) {
          setFullName(data.full_name ?? "");
          setPhone(data.phone ?? "");
          const d = data as any;
          setDietary(d.dietary ?? ""); setEmergencyName(d.emergency_name ?? ""); setEmergencyPhone(d.emergency_phone ?? "");
          setNotifyBy(d.notify_by ?? ""); setDeletionRequestedAt(d.deletion_requested_at ?? null);
          if (data.language) {
            setSelectedLanguage(data.language as Language);
          }
        }
      });
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setError(null);
    setSaving(true);

    const { error: dbError } = await supabase
      .from("profiles")
      .update({
        full_name: fullName.trim(),
        phone,
        language: selectedLanguage,
        dietary: dietary.trim() || null,
        emergency_name: emergencyName.trim() || null,
        emergency_phone: emergencyPhone.trim() || null,
        notify_by: notifyBy || null,
      } as any)
      .eq("id", user.id);

    setSaving(false);

    if (dbError) {
      setError(t("profile.error.save"));
      return;
    }

    // Apply language change
    setLanguage(selectedLanguage);
    setSaved(true);
    setTimeout(() => setSaved(false), 3000);
  };

  if (loading) {
    return (
      <Layout>
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-pulse text-muted-foreground">{t("auth.loading")}</div>
        </div>
      </Layout>
    );
  }

  if (!user) return null;

  return (
    <Layout>
      <div className="min-h-screen bg-background">
        <ProfileHeader user={user} fullName={fullName} tripsCount={cards?.filter((c) => c.status === "confirmada" || c.status === "realizada").length ?? 0}
          visited={after?.passport?.filter((p) => p.visited_on).length ?? 0} onEdit={() => setParams({ aba: "dados" })} />
        <div className="container max-w-4xl">
          <div role="tablist" aria-label="Perfil" className="flex gap-6 overflow-x-auto border-b border-border">
            {tabs.map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setParams({ aba: k }, { replace: true })}
                className={`shrink-0 border-b-2 py-4 text-sm font-semibold ${tab === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}>{TABS[k]}</button>
            ))}
          </div>
        </div>
        {tab && tab !== "dados" && (
          <div className="container max-w-4xl py-10" role="tabpanel">
            {tab === "viagens" && <MyTrips />}
            {tab === "favoritos" && <FavoritesBoard />}
            {tab === "depois" && <AfterTrip />}
          </div>
        )}

        {/* Form */}
        {tab === "dados" && <div className="container max-w-2xl py-10" role="tabpanel">
          <ProfilePhotos userId={user.id} />
          <form onSubmit={handleSave} className="space-y-6">
            {/* Full Name */}
            <div className="space-y-1.5">
              <Label htmlFor="fullName">{t("auth.field.name")}</Label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="fullName"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="pl-9"
                  placeholder={t("auth.placeholder.name")}
                  autoComplete="name"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="profile-email">E-mail</Label>
              <Input id="profile-email" type="email" value={user.email ?? ""} readOnly disabled />
            </div>

            {/* Phone */}
            <div className="space-y-1.5">
              <Label htmlFor="phone">{t("auth.field.phone")}</Label>
              <PhoneInput
                id="phone"
                value={phone}
                onChange={setPhone}
              />
            </div>

            {/* Language */}
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-muted-foreground" />
                {t("profile.language")}
              </Label>
              <div className="flex gap-3">
                {languageOptions.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => setSelectedLanguage(lang.code)}
                    className={`flex-1 py-3 px-4 rounded-lg border-2 text-sm font-semibold transition-all ${
                      selectedLanguage === lang.code
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground"
                    }`}
                  >
                    <span className="block text-lg mb-0.5">{lang.native}</span>
                    <span className="text-xs font-normal">{lang.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Decisão #39: dados que preenchem a ficha da viagem. */}
            <div className="space-y-3 rounded-xl border border-border p-4">
              <p className="text-sm font-semibold">Para as suas viagens</p>
              <div className="space-y-1"><Label htmlFor="pf-diet">Restrições alimentares</Label><Input id="pf-diet" value={dietary} onChange={e => setDietary(e.target.value)} placeholder="Ex.: vegetariano, sem lactose, nenhuma" /></div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1"><Label htmlFor="pf-ename">Contato de emergência</Label><Input id="pf-ename" value={emergencyName} onChange={e => setEmergencyName(e.target.value)} /></div>
                <div className="space-y-1"><Label htmlFor="pf-ephone">Telefone de emergência</Label><Input id="pf-ephone" type="tel" value={emergencyPhone} onChange={e => setEmergencyPhone(e.target.value)} /></div>
              </div>
              <div className="space-y-1"><Label htmlFor="pf-notify">Como prefere ser avisado</Label>
                <select id="pf-notify" value={notifyBy} onChange={e => setNotifyBy(e.target.value as any)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Tanto faz</option><option value="whatsapp">WhatsApp</option><option value="email">E-mail</option>
                </select></div>
            </div>

            {error && (
              <p className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{error}</p>
            )}

            {saved && (
              <div className="flex items-center gap-2 text-sm text-primary bg-primary/10 rounded-lg px-3 py-2">
                <CheckCircle className="h-4 w-4" />
                {t("profile.saved")}
              </div>
            )}

            <Button type="submit" className="w-full rounded-full gap-2" disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? t("auth.loading") : t("profile.save")}
            </Button>
          </form>
          {/* LGPD (PDF do Perfil): o usuário pode pedir a exclusão da conta; a ATMOS conclui o pedido. */}
          <div className="mt-8 text-sm text-muted-foreground">
            {deletionRequestedAt
              ? <p>Pedido de exclusão da conta feito em {new Date(deletionRequestedAt).toLocaleDateString("pt-BR")}. A ATMOS vai concluir e avisar você.</p>
              : <button type="button" className="underline" onClick={async () => {
                  if (!user || !window.confirm("Pedir a exclusão da sua conta? A ATMOS vai concluir o pedido e avisar você.")) return;
                  const now = new Date().toISOString();
                  const { error: e2 } = await supabase.from("profiles").update({ deletion_requested_at: now } as any).eq("id", user.id);
                  if (!e2) setDeletionRequestedAt(now);
                }}>Pedir a exclusão da minha conta</button>}
          </div>
        </div>}
      </div>
    </Layout>
  );
}

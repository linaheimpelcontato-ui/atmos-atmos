import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** Ficha do participante (decisão #38; campos do PDF "Perfil do usuário", lista final a confirmar com a ATMOS e a Roca). */
export type TripFormData = {
  full_name: string; document_type: "cpf" | "passaporte" | ""; document: string; birth_date: string;
  phone: string; email: string; dietary: string; emergency_name: string; emergency_phone: string;
  health_notes: string; terms_accepted: boolean;
};

const empty: TripFormData = {
  full_name: "", document_type: "cpf", document: "", birth_date: "", phone: "", email: "",
  dietary: "", emergency_name: "", emergency_phone: "", health_notes: "", terms_accepted: false,
};

interface Props {
  proposalId: string;
  slot: number;
  /** Organizador preenchendo por quem não vai criar conta (criança, idoso): telefone e e-mail dispensados. */
  byOrganizer?: boolean;
  onSaved: (status: string) => void;
  onCancel?: () => void;
}

export default function TripForm({ proposalId, slot, byOrganizer = false, onSaved, onCancel }: Props) {
  const [data, setData] = useState<TripFormData>(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { user, profile } = useAuth();

  useEffect(() => {
    let alive = true;
    (supabase as any).rpc("trip_form_get", { p_proposal: proposalId, p_slot: slot }).then(({ data: row, error: e }: any) => {
      if (!alive) return;
      if (e) setError(e.message);
      else if (row) {
        const loaded = { ...empty, ...Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)), terms_accepted: !!row.terms_accepted } as TripFormData;
        // Decisão #39: ficha nova da própria pessoa vem preenchida com "Meus dados".
        const p = (profile ?? {}) as any;
        if (!byOrganizer && !row.full_name) Object.assign(loaded, {
          full_name: loaded.full_name || p.full_name || "", phone: loaded.phone || p.phone || "", email: loaded.email || user?.email || "",
          dietary: loaded.dietary || p.dietary || "", emergency_name: loaded.emergency_name || p.emergency_name || "", emergency_phone: loaded.emergency_phone || p.emergency_phone || "",
        });
        setData(loaded);
      }
      setLoading(false);
    });
    return () => { alive = false; };
  }, [proposalId, slot]);

  const set = (k: keyof TripFormData, v: string | boolean) => setData(prev => ({ ...prev, [k]: v }));
  const missing = [
    !data.full_name.trim() && "nome completo",
    !data.document.trim() && "documento",
    !data.birth_date && "data de nascimento",
    !byOrganizer && !data.phone.trim() && "telefone",
    !byOrganizer && !data.email.trim() && "e-mail",
    !data.dietary.trim() && "restrições alimentares (ou \"Nenhuma\")",
    !data.emergency_name.trim() && "contato de emergência",
    !data.emergency_phone.trim() && "telefone de emergência",
    !data.terms_accepted && "aceite dos termos",
  ].filter(Boolean) as string[];

  const save = async () => {
    setSaving(true); setError(null);
    const { data: res, error: e } = await (supabase as any).rpc("trip_form_save", { p_proposal: proposalId, p_slot: slot, p: data });
    setSaving(false);
    if (e) { setError(e.message); return; }
    onSaved(res?.status ?? "");
  };

  if (loading) return <p className="text-sm text-muted-foreground">Carregando ficha...</p>;
  return (
    <div className="space-y-4" data-trip-form={slot}>
      <p className="text-xs text-muted-foreground">
        {byOrganizer ? "Você está preenchendo a ficha de outra pessoa (aparece como \"Preenchida pelo organizador\")." : "Usamos estes dados para o Seguro Aventura, as restrições dos lanches e refeições e a segurança da viagem."}
      </p>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2 space-y-1"><Label htmlFor="tf-name">Nome completo *</Label><Input id="tf-name" value={data.full_name} onChange={e => set("full_name", e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="tf-doctype">Documento *</Label>
          <select id="tf-doctype" value={data.document_type} onChange={e => set("document_type", e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
            <option value="cpf">CPF</option><option value="passaporte">Passaporte (estrangeiros)</option>
          </select></div>
        <div className="space-y-1"><Label htmlFor="tf-doc">Número *</Label><Input id="tf-doc" value={data.document} onChange={e => set("document", e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="tf-birth">Data de nascimento *</Label><Input id="tf-birth" type="date" value={data.birth_date} onChange={e => set("birth_date", e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="tf-phone">Telefone{byOrganizer ? "" : " *"}</Label><Input id="tf-phone" type="tel" value={data.phone} onChange={e => set("phone", e.target.value)} /></div>
        <div className="sm:col-span-2 space-y-1"><Label htmlFor="tf-email">E-mail{byOrganizer ? "" : " *"}</Label><Input id="tf-email" type="email" value={data.email} onChange={e => set("email", e.target.value)} /></div>
        <div className="sm:col-span-2 space-y-1"><Label htmlFor="tf-diet">Restrições alimentares * <span className="text-muted-foreground font-normal">(escreva "Nenhuma" se não houver)</span></Label>
          <div className="flex gap-2"><Input id="tf-diet" value={data.dietary} onChange={e => set("dietary", e.target.value)} /><Button type="button" variant="outline" onClick={() => set("dietary", "Nenhuma")}>Nenhuma</Button></div></div>
        <div className="space-y-1"><Label htmlFor="tf-ename">Contato de emergência *</Label><Input id="tf-ename" value={data.emergency_name} onChange={e => set("emergency_name", e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="tf-ephone">Telefone de emergência *</Label><Input id="tf-ephone" type="tel" value={data.emergency_phone} onChange={e => set("emergency_phone", e.target.value)} /></div>
        <div className="sm:col-span-2 space-y-1"><Label htmlFor="tf-health">Observações de saúde ou mobilidade</Label><Textarea id="tf-health" rows={2} value={data.health_notes} onChange={e => set("health_notes", e.target.value)} /></div>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={data.terms_accepted} onChange={e => set("terms_accepted", e.target.checked)} className="mt-1" />
        <span>Li e aceito os <a href="/termos" target="_blank" className="underline">termos de uso</a> e a <a href="/privacidade" target="_blank" className="underline">política de privacidade</a>. Documento e dados de saúde ficam visíveis só para a ATMOS.</span>
      </label>
      {missing.length > 0 && <p className="text-xs text-amber-700">Para a ficha ficar completa, falta: {missing.join(", ")}. Dá para salvar e completar depois.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Voltar</Button>}
        <Button type="button" onClick={save} disabled={saving}>{saving ? "Salvando..." : "Salvar ficha"}</Button>
      </div>
    </div>
  );
}

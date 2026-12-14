// Decisão #61: antes de aprovar, o cliente confere os dados do contratante (nome, CPF/CNPJ, endereço).
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type Contractor = {
  full_name: string; document_type: "cpf" | "cnpj"; document: string; address: string;
  email?: string | null; phone?: string | null; complete?: boolean;
};

const digits = (s: string) => (s || "").replace(/\D/g, "");

/** Confere os dígitos verificadores de CPF (11) ou CNPJ (14). */
export function validDocument(type: "cpf" | "cnpj", raw: string): boolean {
  const d = digits(raw);
  if (type === "cpf") {
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
    for (const k of [9, 10]) {
      let s = 0;
      for (let i = 0; i < k; i++) s += Number(d[i]) * (k + 1 - i);
      let r = (s * 10) % 11;
      if (r === 10) r = 0;
      if (r !== Number(d[k])) return false;
    }
    return true;
  }
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const w = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  for (const k of [12, 13]) {
    let s = 0;
    for (let i = 0; i < k; i++) s += Number(d[i]) * w[i + 13 - k];
    const r = s % 11 < 2 ? 0 : 11 - (s % 11);
    if (r !== Number(d[k])) return false;
  }
  return true;
}

const T: Record<string, Record<string, string>> = {
  pt: { title: "Dados do contratante", sub: "Confira os dados que vão no contrato antes de aprovar.", name: "Nome completo ou razão social", cpf: "CPF", cnpj: "CNPJ", address: "Endereço completo", email: "E-mail", phone: "Telefone", save: "Confirmar e aprovar", bad: "Confira o CPF/CNPJ.", missing: "Preencha nome, documento e endereço.", fail: "Não foi possível salvar. Tente de novo." },
  en: { title: "Contracting party", sub: "Check the details that go into the contract before approving.", name: "Full name or company name", cpf: "CPF", cnpj: "CNPJ", address: "Full address", email: "E-mail", phone: "Phone", save: "Confirm and approve", bad: "Check the CPF/CNPJ.", missing: "Fill in name, document and address.", fail: "Could not save. Please try again." },
  es: { title: "Datos del contratante", sub: "Revise los datos que van en el contrato antes de aprobar.", name: "Nombre completo o razón social", cpf: "CPF", cnpj: "CNPJ", address: "Dirección completa", email: "E-mail", phone: "Teléfono", save: "Confirmar y aprobar", bad: "Revise el CPF/CNPJ.", missing: "Complete nombre, documento y dirección.", fail: "No se pudo guardar. Intente de nuevo." },
};

export default function ContractorDialog({ open, onOpenChange, token, lang = "pt", onConfirmed }: {
  open: boolean; onOpenChange: (v: boolean) => void; token: string; lang?: string; onConfirmed: () => void;
}) {
  const t = T[lang] ?? T.pt;
  const [form, setForm] = useState<Contractor>({ full_name: "", document_type: "cpf", document: "", address: "", email: "", phone: "" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    (supabase as any).rpc("public_contractor_get", { p_token: token }).then(({ data }: { data: Contractor | null }) => {
      if (data) setForm((f) => ({ ...f, ...data, email: data.email ?? "", phone: data.phone ?? "", document: data.document ?? "", address: data.address ?? "", full_name: data.full_name ?? "" }));
    });
  }, [open, token]);

  const set = (k: keyof Contractor, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    if (!form.full_name.trim() || !form.address.trim() || !form.document) { setError(t.missing); return; }
    if (!validDocument(form.document_type, form.document)) { setError(t.bad); return; }
    setSaving(true);
    const { error: e } = await (supabase as any).rpc("public_contractor_save", { p_token: token, p: { ...form, document: digits(form.document) } });
    setSaving(false);
    if (e) { setError(t.fail); return; }
    onOpenChange(false);
    onConfirmed();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{t.title}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">{t.sub}</p>
        <div className="space-y-2">
          <Input placeholder={t.name} aria-label={t.name} value={form.full_name} onChange={(e) => set("full_name", e.target.value)} />
          <div className="flex gap-2">
            <select aria-label="Tipo de documento" className="h-10 rounded-md border px-2 text-sm" value={form.document_type}
              onChange={(e) => set("document_type", e.target.value)}>
              <option value="cpf">{t.cpf}</option><option value="cnpj">{t.cnpj}</option>
            </select>
            <Input inputMode="numeric" placeholder={form.document_type === "cpf" ? t.cpf : t.cnpj} aria-label={t.cpf + "/" + t.cnpj}
              value={form.document} onChange={(e) => set("document", e.target.value)} />
          </div>
          <Input placeholder={t.address} aria-label={t.address} value={form.address} onChange={(e) => set("address", e.target.value)} />
          <Input placeholder={t.email} aria-label={t.email} type="email" value={form.email ?? ""} onChange={(e) => set("email", e.target.value)} />
          <Input placeholder={t.phone} aria-label={t.phone} value={form.phone ?? ""} onChange={(e) => set("phone", e.target.value)} />
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button className="w-full" disabled={saving} onClick={submit}>{saving ? "…" : t.save}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

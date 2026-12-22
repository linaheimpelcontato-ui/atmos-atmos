// Decisão #61: dados do contratante e prévia do contrato no editor (modelo provisório de Configurações).
// Enviar à plataforma de assinatura fica para depois da escolha da plataforma (H1.5).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { installmentAmounts } from "@/lib/proposalCalcs";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type ContractInput = {
  segment: "b2c" | "b2b";
  title: string;
  startDate: string;
  endDate: string;
  numPeople: number;
  total: number;
  perPayer: number;
  validUntil: string;
  days: { day: number; items: string[] }[];
  lodging: string[];
  included: string[];
  notIncluded: string;
  installments: { label: string; percent: number }[];
};

export type ContractorData = {
  full_name: string; document_type: "cpf" | "cnpj"; document: string; address: string; email: string | null; phone: string | null; updated_at?: string;
};

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const br = (d: string) => (d ? d.split("-").reverse().join("/") : "a definir");
const fmtDoc = (t: string, d: string) =>
  t === "cpf" ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");

export function contractVars(p: ContractInput, c: ContractorData | null): Record<string, string> {
  const nights = p.startDate && p.endDate ? Math.round((Date.parse(p.endDate) - Date.parse(p.startDate)) / 86400000) : null;
  return {
    contratante: c?.full_name ?? "[CONTRATANTE A PREENCHER]",
    tipo_documento: c ? c.document_type.toUpperCase() : "CPF/CNPJ",
    documento: c ? fmtDoc(c.document_type, c.document) : "[A PREENCHER]",
    endereco: c?.address ?? "[A PREENCHER]",
    email: c?.email ?? "—",
    telefone: c?.phone ?? "—",
    roteiro: p.title || "Roteiro",
    inicio: br(p.startDate),
    fim: br(p.endDate),
    noites_dias: nights == null ? "datas a definir" : `${nights} ${nights === 1 ? "noite" : "noites"} | ${nights + 1} dias`,
    participantes: String(p.numPeople),
    hospedagem: p.lodging.length ? p.lodging.join("; ") : "Não inclusa.",
    dias: p.days.length ? p.days.map((d) => `Dia ${d.day}: ${d.items.join(", ") || "livre"}`).join("\n") : "A definir.",
    incluso: p.included.length ? p.included.map((i) => `- ${i}`).join("\n") : "Conforme a proposta.",
    nao_incluso: p.notIncluded || "Conforme a proposta.",
    total: brl(p.total),
    por_pagante: brl(p.perPayer),
    parcelas: p.installments.length
      ? p.installments.map((i, n) => `- ${i.label || "Parcela"}: ${i.percent}% (${brl(installmentAmounts(p.total, p.installments.map((x) => x.percent))[n])})`).join("\n")
      : "Conforme combinado.",
    validade: p.validUntil ? `Válida até ${br(p.validUntil)}` : "Sem data",
  };
}

export function renderContract(template: string, vars: Record<string, string>): string {
  return template.replace(/\{([a-z_]+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

export default function ContractPreviewPanel({ proposalId, input }: { proposalId: string; input: ContractInput }) {
  const [show, setShow] = useState(false);
  const { data: contractor } = useQuery({
    queryKey: ["proposal-contractor", proposalId],
    queryFn: async () => {
      const { data, error } = await db.from("proposal_contractor").select("*").eq("proposal_id", proposalId).maybeSingle();
      if (error) throw error;
      return (data ?? null) as ContractorData | null;
    },
  });
  const { data: template } = useQuery({
    queryKey: ["contract-template", input.segment],
    queryFn: async () => {
      const { data } = await db.from("site_settings").select("contract_template_b2c, contract_template_b2b").limit(1).maybeSingle();
      return (input.segment === "b2b" ? data?.contract_template_b2b : data?.contract_template_b2c) as string | null;
    },
  });
  const text = template ? renderContract(template, contractVars(input, contractor ?? null)) : "";

  const print = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.title = `Contrato — ${input.title}`;
    const pre = w.document.createElement("pre");
    pre.style.cssText = "white-space:pre-wrap;font:14px/1.5 Georgia,serif;max-width:720px;margin:40px auto";
    pre.textContent = text;
    w.document.body.appendChild(pre);
    w.print();
  };

  return (
    <div className="bg-white p-5 rounded-[2rem] shadow-sm border border-black/[0.04] space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">Contratante e contrato</p>
        <Button type="button" size="sm" variant="outline" className="text-xs" onClick={() => setShow((v) => !v)} disabled={!template}>
          {show ? "Fechar prévia" : "Prévia do contrato"}
        </Button>
      </div>
      {contractor ? (
        <p className="text-xs text-muted-foreground" data-testid="contractor-summary">
          {contractor.full_name} · {contractor.document_type.toUpperCase()} {fmtDoc(contractor.document_type, contractor.document)} · {contractor.address}
        </p>
      ) : (
        <p className="text-xs text-amber-700">O cliente ainda não preencheu os dados do contratante. Eles são pedidos na página da proposta, ao clicar em Aprovar.</p>
      )}
      <p className="text-[11px] text-muted-foreground">O modelo é provisório (Configurações → "Modelo do contrato") até o texto do advogado. O envio para assinatura entra quando a plataforma for escolhida.</p>
      {show && (
        <div className="space-y-2">
          <pre className="whitespace-pre-wrap text-xs bg-muted/40 rounded-lg p-3 max-h-96 overflow-auto" data-testid="contract-preview">{text}</pre>
          <Button type="button" size="sm" onClick={print}>Imprimir</Button>
        </div>
      )}
    </div>
  );
}

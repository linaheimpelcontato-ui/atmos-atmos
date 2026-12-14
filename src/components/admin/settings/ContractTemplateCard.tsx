// Decisão #61: modelo do contrato B2C e B2B (provisório até o texto do advogado).
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export const CONTRACT_FIELDS = "{contratante} {tipo_documento} {documento} {endereco} {email} {telefone} {roteiro} {inicio} {fim} {noites_dias} {participantes} {hospedagem} {dias} {incluso} {nao_incluso} {total} {por_pagante} {parcelas} {validade}";

export default function ContractTemplateCard() {
  const qc = useQueryClient();
  const [seg, setSeg] = useState<"b2c" | "b2b">("b2c");
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const { data } = useQuery({
    queryKey: ["site-settings", "contract-templates"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("site_settings").select("contract_template_b2c, contract_template_b2b").maybeSingle();
      return data as { contract_template_b2c: string | null; contract_template_b2b: string | null } | null;
    },
  });
  useEffect(() => { setText((seg === "b2b" ? data?.contract_template_b2b : data?.contract_template_b2c) ?? ""); setMsg(null); }, [data, seg]);

  const save = async () => {
    const col = seg === "b2b" ? "contract_template_b2b" : "contract_template_b2c";
    const { error } = await (supabase as any).from("site_settings").update({ [col]: text, updated_at: new Date().toISOString() }).eq("singleton", true);
    if (error) { setMsg(error.message); return; }
    setMsg("Modelo salvo.");
    qc.invalidateQueries({ queryKey: ["site-settings", "contract-templates"] });
    qc.invalidateQueries({ queryKey: ["contract-template"] });
  };

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Modelo do contrato</CardTitle></CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">Texto usado na prévia do contrato no editor de propostas. O texto atual é provisório: troque pelo do advogado. Campos: {CONTRACT_FIELDS}</p>
        <div className="flex gap-2">
          {(["b2c", "b2b"] as const).map((s) => (
            <Button key={s} size="sm" variant={seg === s ? "default" : "outline"} onClick={() => setSeg(s)}>{s.toUpperCase()}</Button>
          ))}
        </div>
        <Textarea rows={14} value={text} onChange={(e) => setText(e.target.value)} aria-label={`Modelo ${seg.toUpperCase()}`} className="font-mono text-xs" />
        <div className="flex items-center gap-3">
          <Button size="sm" onClick={save}>Salvar modelo {seg.toUpperCase()}</Button>
          {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Decisão #38: prazo para as fichas dos participantes estarem completas (dias antes da viagem). Em branco até a ATMOS definir. */
export default function TripSettingsCard() {
  const qc = useQueryClient();
  const { data: days = null } = useQuery<number | null>({
    queryKey: ["site-settings", "participant_form_deadline_days"],
    queryFn: async () => {
      const { data } = await (supabase as any).from("site_settings").select("participant_form_deadline_days").maybeSingle();
      return data?.participant_form_deadline_days ?? null;
    },
  });
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setValue(days === null ? "" : String(days)); }, [days]);
  const save = async () => {
    const n = value.trim() === "" ? null : Number(value);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 365)) { setMsg("Use um número de 0 a 365, ou deixe em branco."); return; }
    const { error } = await (supabase as any).from("site_settings").update({ participant_form_deadline_days: n, updated_at: new Date().toISOString() }).eq("singleton", true);
    if (error) { setMsg(error.message); return; }
    setMsg("Prazo salvo."); qc.setQueryData(["site-settings", "participant_form_deadline_days"], n);
  };
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-white p-5" aria-labelledby="trip-settings-title">
      <h2 id="trip-settings-title" className="text-base font-bold">Fichas dos participantes</h2>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        Fichas completas até
        <Input aria-label="Dias antes da viagem" type="number" min={0} max={365} value={value} onChange={(e) => setValue(e.target.value)} className="h-9 w-24" placeholder="a definir" />
        dias antes da viagem
        <Button type="button" size="sm" onClick={save}>Salvar</Button>
      </label>
      <p className="text-xs text-muted-foreground">Depois do prazo, a viagem com ficha pendente aparece em alerta para a equipe. Em branco: sem prazo.</p>
      {msg && <p className="text-xs">{msg}</p>}
    </section>
  );
}

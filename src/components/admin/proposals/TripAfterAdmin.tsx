// Decisão #55: a ATMOS sobe os registros da viagem e vê as avaliações (marca "publicar no site").
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Star, Trash2, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

const sb = supabase as any;
const safeName = (name: string) => name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-");

export default function TripAfterAdmin({ proposalId }: { proposalId: string }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<string | null>(null);

  const { data: files = [] } = useQuery({
    queryKey: ["trip-media", proposalId],
    queryFn: async () => {
      const { data, error } = await sb.storage.from("trip-media").list(proposalId, { limit: 500, sortBy: { column: "name", order: "asc" } });
      if (error) throw error;
      return ((data || []) as { name: string; metadata?: { size?: number } }[]).filter(f => f.name && !f.name.startsWith("."));
    },
  });
  const { data: reviews = [] } = useQuery({
    queryKey: ["trip-reviews", proposalId],
    queryFn: async () => {
      const { data, error } = await sb.from("trip_reviews").select("id, rating, testimonial, publish, updated_at, user_id").eq("proposal_id", proposalId).order("updated_at", { ascending: false });
      if (error) throw error;
      return data as { id: string; rating: number; testimonial: string | null; publish: boolean; updated_at: string }[];
    },
  });

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    for (const file of Array.from(list)) {
      setUploading(file.name);
      const { error } = await sb.storage.from("trip-media").upload(`${proposalId}/${Date.now()}-${safeName(file.name)}`, file, { upsert: false, contentType: file.type });
      if (error) toast.error(`${file.name}: ${error.message}`);
    }
    setUploading(null);
    if (input.current) input.current.value = "";
    qc.invalidateQueries({ queryKey: ["trip-media", proposalId] });
  };
  const remove = async (name: string) => {
    if (!window.confirm(`Apagar ${name} dos registros da viagem?`)) return;
    const { error } = await sb.storage.from("trip-media").remove([`${proposalId}/${name}`]);
    if (error) toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["trip-media", proposalId] });
  };
  const togglePublish = async (id: string, publish: boolean) => {
    const { error } = await sb.from("trip_reviews").update({ publish }).eq("id", id);
    if (error) toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["trip-reviews", proposalId] });
  };

  return (
    <div className="mt-4 space-y-4 border-t pt-4" data-testid="trip-after-admin">
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wide">Registros da viagem ({files.length})</p>
          <input ref={input} type="file" multiple accept="image/*,video/mp4,video/quicktime,video/webm" className="hidden" aria-label="Enviar fotos e vídeos da viagem" onChange={e => upload(e.target.files)} />
          <Button type="button" size="sm" variant="outline" disabled={!!uploading} onClick={() => input.current?.click()}>
            <Upload className="h-3.5 w-3.5 mr-1" />{uploading ? `Enviando ${uploading}…` : "Enviar fotos e vídeos"}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">Todos os participantes com conta veem e baixam no perfil, depois da viagem.</p>
        {files.length > 0 && (
          <ul className="max-h-40 overflow-y-auto text-xs divide-y">
            {files.map(f => (
              <li key={f.name} className="flex items-center justify-between py-1">
                <span className="truncate">{f.name}</span>
                <button type="button" aria-label={`Apagar ${f.name}`} onClick={() => remove(f.name)} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide">Avaliações ({reviews.length})</p>
        {reviews.length === 0 && <p className="text-[11px] text-muted-foreground">As avaliações chegam aqui depois da viagem.</p>}
        {reviews.map(r => (
          <div key={r.id} className="rounded border p-2 text-xs space-y-1">
            <div className="flex items-center gap-0.5">{[1, 2, 3, 4, 5].map(n => <Star key={n} className={`h-3.5 w-3.5 ${n <= r.rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground"}`} />)}</div>
            {r.testimonial && <p className="whitespace-pre-wrap">{r.testimonial}</p>}
            <label className="flex items-center gap-1.5 text-muted-foreground">
              <input type="checkbox" checked={r.publish} onChange={e => togglePublish(r.id, e.target.checked)} /> Publicar no site
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useProfileExtras } from "./photos";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Foto do perfil e capa, em Meus dados (decisão #66). */
export default function ProfilePhotos({ userId }: { userId: string }) {
  const { data } = useProfileExtras(userId);
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = async (kind: "avatar" | "cover", file: File | null) => {
    setError(null);
    if (file && (!TYPES[file.type] || file.size > 8 * 1024 * 1024)) { setError("Use uma foto JPG, PNG ou WEBP de até 8 MB."); return; }
    setBusy(kind);
    const bucket = (supabase as any).storage.from("profile-photos");
    const column = `${kind}_path` as const;
    const old = data?.[column];
    try {
      const path = file ? `${userId}/${kind}-${Date.now()}.${TYPES[file.type]}` : null;
      if (file) { const { error: up } = await bucket.upload(path, file, { contentType: file.type }); if (up) throw up; }
      const { error: db } = await (supabase as any).from("profiles").update({ [column]: path }).eq("id", userId);
      if (db) throw db;
      if (old) await bucket.remove([old]);
      await qc.invalidateQueries({ queryKey: ["profile-extras", userId] });
    } catch { setError("Não foi possível salvar a foto. Tente de novo."); }
    setBusy(null);
  };
  const field = (kind: "avatar" | "cover", label: string, url: string | null | undefined, shape: string) => (
    <div className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <div className={`overflow-hidden bg-muted ${shape}`}>{url && <img src={url} alt="" className="h-full w-full object-cover" />}</div>
      <div className="flex gap-3 text-sm">
        <label className="cursor-pointer underline focus-within:outline">{busy === kind ? "Enviando..." : url ? "Trocar" : "Escolher foto"}
          <input type="file" aria-label={label} accept={Object.keys(TYPES).join(",")} className="sr-only" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void save(kind, f); }} /></label>
        {url && <button type="button" className="text-muted-foreground underline" disabled={!!busy} onClick={() => save(kind, null)}>Remover</button>}
      </div>
    </div>
  );
  return (
    <div className="mb-8 space-y-3">
      <div className="flex flex-wrap gap-8">{field("avatar", "Foto", data?.avatarUrl, "h-24 w-24 rounded-full")}{field("cover", "Capa", data?.coverUrl, "h-24 w-48 rounded-xl")}</div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}

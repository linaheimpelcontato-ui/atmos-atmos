/** Audiovisual: entregáveis e local são de cada proposta (regra da planilha). Ficam no texto da linha, que o cliente vê. */
export type AudiovisualDetail = { deliverables: string; place: string; notes: string };

export function parseAudiovisual(description: string | null | undefined): AudiovisualDetail {
  const out: AudiovisualDetail = { deliverables: "", place: "", notes: "" };
  const rest: string[] = [];
  for (const line of (description ?? "").split("\n")) {
    if (line.startsWith("Entregáveis: ")) out.deliverables = line.slice(13);
    else if (line.startsWith("Local: ")) out.place = line.slice(7);
    else rest.push(line);
  }
  out.notes = rest.join("\n").trim();
  return out;
}

export function composeAudiovisual(d: AudiovisualDetail): string {
  return [d.deliverables.trim() && `Entregáveis: ${d.deliverables.trim()}`, d.place.trim() && `Local: ${d.place.trim()}`, d.notes.trim()].filter(Boolean).join("\n");
}

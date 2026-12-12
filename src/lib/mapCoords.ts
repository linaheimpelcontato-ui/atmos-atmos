// Decisão #47: coordenadas do produto no mapa da proposta, no formato que o Google Maps copia ("-14.1234, -47.5123").

export type LatLng = { lat: number; lng: number };

// Caixa larga em volta da Chapada dos Veadeiros (Alto Paraíso, Cavalcante, Colinas, São João d'Aliança, Teresina…).
const BOUNDS = { latMin: -16.5, latMax: -12.0, lngMin: -50.0, lngMax: -45.5 };

/** Lê "lat, lng" (vírgula, ponto e vírgula ou espaço). null quando vazio, inválido ou fora da região. */
export function parseMapCoords(raw: unknown): LatLng | null {
  if (typeof raw !== "string") return null;
  const parts = raw.trim().split(/[\s;,]+/).filter(Boolean);
  if (parts.length !== 2) return null;
  const [lat, lng] = parts.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < BOUNDS.latMin || lat > BOUNDS.latMax || lng < BOUNDS.lngMin || lng > BOUNDS.lngMax) return null;
  return { lat, lng };
}

/** Mensagem para o cadastro: null = ok (vazio também é ok). */
export function mapCoordsError(raw: unknown): string | null {
  if (raw == null || (typeof raw === "string" && !raw.trim())) return null;
  return parseMapCoords(raw) ? null : 'Coordenadas no mapa: use "latitude, longitude" (ex.: -14.1340, -47.5120), dentro da região da Chapada.';
}

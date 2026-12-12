import { describe, expect, it } from "vitest";
import { mapCoordsError, parseMapCoords } from "./mapCoords";

describe("coordenadas no mapa (decisão #47)", () => {
  it("lê o formato do Google Maps", () => {
    expect(parseMapCoords("-14.1340, -47.5120")).toEqual({ lat: -14.134, lng: -47.512 });
    expect(parseMapCoords(" -13.79 -47.45 ")).toEqual({ lat: -13.79, lng: -47.45 });
  });
  it("recusa vazio, texto e ponto fora da Chapada", () => {
    expect(parseMapCoords("")).toBeNull();
    expect(parseMapCoords("Alto Paraíso")).toBeNull();
    expect(parseMapCoords("-23.55, -46.63")).toBeNull(); // São Paulo
    expect(parseMapCoords("-47.51, -14.13")).toBeNull(); // invertido
  });
  it("só acusa erro quando há algo preenchido e inválido", () => {
    expect(mapCoordsError("")).toBeNull();
    expect(mapCoordsError(undefined)).toBeNull();
    expect(mapCoordsError("-14.13, -47.51")).toBeNull();
    expect(mapCoordsError("abc")).toMatch(/latitude, longitude/);
  });
});

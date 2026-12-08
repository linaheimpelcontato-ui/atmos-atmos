import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AccountingPackage from "./AccountingPackage";

const state = vi.hoisted(() => ({
  get: vi.fn(), command: vi.fn(), patch: vi.fn(), toast: vi.fn(), signed: vi.fn(), role: "admin" as string,
}));
vi.mock("@/lib/financeApi", async importOriginal => ({
  ...await importOriginal<object>(),
  financeApiGet: (...a: unknown[]) => state.get(...a),
  financeApiCommand: (...a: unknown[]) => state.command(...a),
  financeApiPatch: (...a: unknown[]) => state.patch(...a),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: state.toast }) }));
vi.mock("@/hooks/useFinanceRole", () => ({ useFinanceRole: () => ({ role: state.role, sellerName: null, loading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: (bucket: string) => ({ createSignedUrl: (...a: unknown[]) => state.signed(bucket, ...a) }) } },
}));

afterEach(cleanup);
beforeEach(() => {
  for (const f of [state.get, state.command, state.patch, state.toast, state.signed]) f.mockReset();
  state.role = "admin";
});

const row = {
  id: "p1", month: "2026-11-01", version: 1, destination: "zip", storage_path: "pacotes/2026-11/v1-0000aaaa.zip", drive_folder_id: null,
  drive_folder_url: null, file_count: 3, size_bytes: 2048, created_at: "2026-12-04T15:00:00Z", created_by_name: "Lina",
  manifest: { files: ["Notas e comprovantes/a.pdf", "Extratos/b.ofx"], missing: ["Notas e comprovantes/sumiu.pdf"] },
};
const listing = (rows = [row], drive: string | null = null) => ({
  rows, settings: { drive_folder_id: drive, notes: null, version: 3 }, drive_credentials: false,
});

describe("Enviar para a contabilidade (8.4)", () => {
  it("sem Drive: envia o mês escolhido, mostra a versão e baixa o .zip pelo link temporário", async () => {
    state.get.mockResolvedValueOnce(listing([])).mockResolvedValue(listing());
    state.command.mockResolvedValue({ ...row, version: 2 });
    state.signed.mockResolvedValue({ data: { signedUrl: "https://local/zip" }, error: null });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<AccountingPackage />);
    expect((await screen.findByTestId("acc-destination")).textContent).toContain(".zip");
    fireEvent.change(screen.getByLabelText("Mês"), { target: { value: "2026-11" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar para a contabilidade/ }));
    await waitFor(() => expect(state.command).toHaveBeenCalledWith("/accounting/packages", { month: "2026-11-01" }));
    await waitFor(() => expect(state.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Novembro de 2026 · envio 2 pronto" })));
    const history = await screen.findByTestId("acc-history");
    expect(history.textContent).toContain("Lina");
    expect(history.textContent).toContain("1 não encontrado(s): sumiu.pdf");
    fireEvent.click(screen.getByRole("button", { name: /Baixar/ }));
    await waitFor(() => expect(state.signed).toHaveBeenCalledWith("finance-accounting", "pacotes/2026-11/v1-0000aaaa.zip", 300,
      { download: "ATMOS Contabilidade 2026-11 v1.zip" }));
    expect(open).toHaveBeenCalledWith("https://local/zip", "_blank", "noopener,noreferrer");
    open.mockRestore();
  });

  it("pasta do Drive sem conta de serviço avisa; sócio salva a pasta pelo link", async () => {
    state.get.mockResolvedValue(listing([], "1AbCdEfGhIjKlMnOp"));
    state.patch.mockResolvedValue({});
    render(<AccountingPackage />);
    expect((await screen.findByTestId("acc-destination")).textContent).toContain("falta a conta de serviço");
    fireEvent.change(screen.getByLabelText(/Link ou ID da pasta/), { target: { value: " https://drive.google.com/drive/folders/1ZyX " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar pasta" }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledWith("/accounting-settings",
      { expected_version: 3, drive_folder_id: "https://drive.google.com/drive/folders/1ZyX" }));
  });

  it("Contabilidade vê o histórico, sem enviar nem configurar a pasta", async () => {
    state.role = "contabilidade";
    state.get.mockResolvedValue(listing());
    render(<AccountingPackage />);
    await screen.findByTestId("acc-history");
    expect(screen.queryByRole("button", { name: /Enviar para a contabilidade/ })).toBeNull();
    expect(screen.queryByLabelText(/Link ou ID da pasta/)).toBeNull();
    expect(screen.getByRole("button", { name: /Baixar/ })).toBeTruthy();
  });
});

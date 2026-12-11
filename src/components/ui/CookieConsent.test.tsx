import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CookieConsent } from "./CookieConsent";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "./dialog";

describe("CookieConsent com uma janela aberta", () => {
  beforeEach(() => localStorage.clear());

  it("aceita clique mesmo com a página bloqueada pela janela e não fecha a janela", async () => {
    let closed = false;
    render(
      <>
        <Dialog open onOpenChange={(v) => { if (!v) closed = true; }}>
          <DialogContent>
            <DialogTitle>Entrar</DialogTitle>
            <DialogDescription>Login</DialogDescription>
          </DialogContent>
        </Dialog>
        <CookieConsent />
      </>,
    );

    const banner = document.querySelector("[data-cookie-consent]") as HTMLElement;
    expect(banner).not.toBeNull();
    // A janela modal deixa o resto da página sem cliques; o aviso volta a aceitar.
    expect(banner.className).toContain("pointer-events-auto");

    // A janela só passa a ouvir cliques de fora depois do primeiro ciclo.
    await new Promise((r) => setTimeout(r, 0));
    const decline = screen.getByRole("button", { name: "Recusar Opcionais", hidden: true });
    fireEvent.pointerDown(decline);
    fireEvent.click(decline);

    expect(localStorage.getItem("cookie_consent")).toBe("declined");
    expect(document.querySelector("[data-cookie-consent]")).toBeNull();
    expect(closed).toBe(false);
  });
});

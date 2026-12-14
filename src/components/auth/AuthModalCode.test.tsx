import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ otp: vi.fn(), verify: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null, profile: null, session: null, signIn: vi.fn(), signUp: vi.fn(), signInWithGoogle: vi.fn(), updateProfile: vi.fn(), resetPassword: vi.fn(), signOut: vi.fn() }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { signInWithOtp: mocks.otp, verifyOtp: mocks.verify } },
}));
import AuthModal from "./AuthModal";

it("entra com o código do e-mail, sem senha e sem criar conta", async () => {
  mocks.otp.mockResolvedValue({ error: null });
  mocks.verify.mockResolvedValue({ error: null });
  const onSuccess = vi.fn();
  render(<AuthModal open onClose={() => {}} onSuccess={onSuccess} defaultMode="login" />);
  fireEvent.click(screen.getByRole("button", { name: "Entrar com um código no e-mail" }));
  expect(screen.queryByPlaceholderText("Senha")).toBeNull();
  fireEvent.change(screen.getByPlaceholderText("E-mail"), { target: { value: "Pessoa@Example.invalid" } });
  fireEvent.click(screen.getByRole("button", { name: /Enviar código/ }));
  await waitFor(() => expect(mocks.otp).toHaveBeenCalledWith({ email: "pessoa@example.invalid", options: { shouldCreateUser: false } }));
  fireEvent.change(await screen.findByPlaceholderText("Código do e-mail"), { target: { value: "123 456" } });
  fireEvent.click(screen.getByRole("button", { name: /Entrar com o código/ }));
  await waitFor(() => expect(mocks.verify).toHaveBeenCalledWith({ email: "pessoa@example.invalid", token: "123456", type: "email" }));
});

import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { useAuth } from "../auth/auth-context";
import SignIn from "./sign-in";

vi.mock("../auth/auth-context", () => ({ useAuth: vi.fn() }));
vi.mock("../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => children,
}));

type AuthState = ReturnType<typeof useAuth>;

function authState(overrides: Partial<AuthState> = {}): AuthState {
  return {
    status: "unauthenticated",
    user: null,
    signIn: vi.fn().mockResolvedValue(undefined),
    restoreSession: vi.fn().mockResolvedValue(undefined),
    completeCallback: vi.fn(),
    signOut: vi.fn(),
    ...overrides,
  };
}

function renderSignIn(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/" element={<p>Portfolio home</p>} />
        <Route path="/sign-in" element={<SignIn />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("sign-in page", () => {
  it("renders the heading and the Google sign-in button for a visitor", () => {
    vi.mocked(useAuth).mockReturnValue(authState());

    renderSignIn("/sign-in");

    expect(screen.getByText("Sign in to kolibri")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Continue with Google" }),
    ).toBeInTheDocument();
  });

  it("explains a session that ended", () => {
    vi.mocked(useAuth).mockReturnValue(authState());

    renderSignIn("/sign-in?reason=session-expired");

    expect(screen.getByText("Sign in again to continue.")).toBeInTheDocument();
  });

  it("starts sign-in with the return path it was given", () => {
    const signIn = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuth).mockReturnValue(authState({ signIn }));

    renderSignIn("/sign-in?returnTo=%2Fdesign-systems%2Fabc");
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(signIn).toHaveBeenCalledWith("/design-systems/abc");
  });

  it.each([
    ["an absolute URL", "https://evil.example/steal"],
    ["a protocol-relative URL", "//evil.example/steal"],
    ["a missing value", null],
  ])("falls back to the home page for %s", (_label, returnTo) => {
    const signIn = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuth).mockReturnValue(authState({ signIn }));

    renderSignIn(
      returnTo === null
        ? "/sign-in"
        : `/sign-in?returnTo=${encodeURIComponent(returnTo)}`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(signIn).toHaveBeenCalledWith("/");
  });

  it("shows an error when sign-in cannot start", async () => {
    const signIn = vi.fn().mockRejectedValue(new Error("Cognito is unreachable"));
    vi.mocked(useAuth).mockReturnValue(authState({ signIn }));

    renderSignIn("/sign-in");
    fireEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(
      await screen.findByText("Cognito is unreachable"),
    ).toBeInTheDocument();
  });

  it("sends an already signed-in visitor to the home page", () => {
    vi.mocked(useAuth).mockReturnValue(authState({ status: "authenticated" }));

    renderSignIn("/sign-in");

    expect(screen.getByText("Portfolio home")).toBeInTheDocument();
    expect(screen.queryByText("Sign in to kolibri")).not.toBeInTheDocument();
  });
});

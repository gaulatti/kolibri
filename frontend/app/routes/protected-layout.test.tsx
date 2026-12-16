import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { useAuth } from "../auth/auth-context";
import ProtectedLayout from "./protected-layout";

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

function LocationProbe() {
  const location = useLocation();
  return <p>{`location:${location.pathname}${location.search}`}</p>;
}

function renderProtected(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/sign-in" element={<p>Sign-in page</p>} />
        <Route element={<ProtectedLayout />}>
          <Route path="/design-systems" element={<p>Protected content</p>} />
        </Route>
      </Routes>
      <LocationProbe />
    </MemoryRouter>,
  );
}

describe("protected layout guard", () => {
  it("renders protected content without restoring a session when signed in", () => {
    const restoreSession = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuth).mockReturnValue(
      authState({ status: "authenticated", restoreSession }),
    );

    renderProtected("/design-systems");

    expect(screen.getByText("Protected content")).toBeInTheDocument();
    expect(restoreSession).not.toHaveBeenCalled();
  });

  it("tries to restore the session, keeping the requested path, before deciding", () => {
    const restoreSession = vi.fn(() => new Promise<void>(() => {}));
    vi.mocked(useAuth).mockReturnValue(authState({ restoreSession }));

    renderProtected("/design-systems?tab=active");

    expect(screen.getByText("Restoring your session…")).toBeInTheDocument();
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
    expect(restoreSession).toHaveBeenCalledTimes(1);
    expect(restoreSession).toHaveBeenCalledWith("/design-systems?tab=active");
  });

  it("redirects to sign-in with the requested path when the session cannot be restored", async () => {
    const restoreSession = vi.fn().mockRejectedValue(new Error("expired"));
    vi.mocked(useAuth).mockReturnValue(authState({ restoreSession }));

    renderProtected("/design-systems?tab=active");

    expect(await screen.findByText("Sign-in page")).toBeInTheDocument();
    expect(
      screen.getByText("location:/sign-in?returnTo=%2Fdesign-systems%3Ftab%3Dactive"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockFetchViewer,
  mockGetSession,
  mockOnAuthStateChange,
  mockReplace,
  mockSignIn,
  mockFetch,
} = vi.hoisted(() => ({
  mockFetchViewer: vi.fn().mockResolvedValue({
    workspace: { id: "w1" },
    profile: { id: "u1" },
    membership: { workspaceId: "w1", userId: "u1", role: "owner" },
  }),
  mockGetSession: vi.fn(),
  mockOnAuthStateChange: vi.fn(),
  mockReplace: vi.fn(),
  mockSignIn: vi.fn(),
  mockFetch: vi.fn(),
}));

vi.mock("../src/lib/server-api", () => ({
  fetchViewer: mockFetchViewer,
}));

vi.mock("../src/lib/supabase-browser", () => ({
  getSupabaseBrowserClient: vi.fn(() => ({
    auth: {
      signInWithPassword: mockSignIn,
      onAuthStateChange: mockOnAuthStateChange,
      getSession: mockGetSession,
      signOut: vi.fn(),
    },
  })),
}));

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn(), replace: mockReplace })),
}));

import RegisterPage from "../src/app/register/page";
import { AuthProvider } from "../src/lib/auth-context";

// supabase-js emits SIGNED_IN after sign-in; the provider reads the user from it.
let authStateCallback: ((event: string, session: unknown) => void) | null =
  null;

describe("Register page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({}) });
    vi.stubGlobal("fetch", mockFetch);
    mockSignIn.mockResolvedValue({ data: { session: null }, error: null });
    mockGetSession.mockResolvedValue({ data: { session: null }, error: null });
    authStateCallback = null;
    mockOnAuthStateChange.mockImplementation(
      (callback: (event: string, session: unknown) => void) => {
        authStateCallback = callback;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("submits the email verification code before signing in", async () => {
    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>,
    );

    fireEvent.change(await screen.findByLabelText("邮箱"), {
      target: { value: "new-user@example.com" },
    });
    fireEvent.change(screen.getByLabelText("密码（至少 8 位）"), {
      target: { value: "password-123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "password-123" },
    });
    fireEvent.change(screen.getByLabelText("邮箱验证码"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建账号" }));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringMatching(/\/api\/auth\/signup$/),
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            email: "new-user@example.com",
            password: "password-123",
            code: "123456",
          }),
        }),
      );
      expect(mockSignIn).toHaveBeenCalledWith({
        email: "new-user@example.com",
        password: "password-123",
      });
    });

    expect(
      (await screen.findByText(/check your email/i)).textContent,
    ).toContain("Check your email");
    expect(
      screen.getByRole("link", { name: /sign in/i }).getAttribute("href"),
    ).toBe("/login");
  });

  it("bootstraps the viewer after verified registration and sign-in", async () => {
    mockSignIn.mockResolvedValueOnce({
      data: {
        session: {
          access_token: "fresh-token",
          user: { id: "u1", email: "new-user@example.com" },
        },
      },
      error: null,
    });

    render(
      <AuthProvider>
        <RegisterPage />
      </AuthProvider>,
    );

    fireEvent.change(await screen.findByLabelText("邮箱"), {
      target: { value: "new-user@example.com" },
    });
    fireEvent.change(screen.getByLabelText("密码（至少 8 位）"), {
      target: { value: "password-123" },
    });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: "password-123" },
    });
    fireEvent.change(screen.getByLabelText("邮箱验证码"), {
      target: { value: "123456" },
    });
    fireEvent.click(screen.getByRole("button", { name: "创建账号" }));

    await waitFor(() => {
      expect(mockFetchViewer).toHaveBeenCalledWith("fresh-token");
    });

    // The redirect follows the auth event supabase-js emits after sign-in.
    act(() => {
      authStateCallback?.("SIGNED_IN", {
        access_token: "fresh-token",
        user: { id: "u1", email: "new-user@example.com" },
      });
    });

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith("/home");
    });
  });
});

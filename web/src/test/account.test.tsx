import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { App } from "../app";
import type { AuthApi } from "../api/auth";
import { ApiError, type AccountEvent, type Device, type MeResponse } from "../api/types";
import { returnPathFromState } from "../routes/account/AccountCallback";
import { describeUserAgent } from "../routes/account/describe";
import { resetOrganisations } from "../routes/account/organisationMocks";

const ME: MeResponse = {
  user: { id: "u1", email: "ada@tezzeract.com", name: "Ada Lovelace", email_verified: true },
  security: { mfa_enabled: false },
  standing: "active",
  memberships: [{ org_id: "org-1", role: "admin" }],
};

function stubApi(overrides: Partial<AuthApi> = {}): AuthApi {
  return {
    getClientConfig: vi.fn().mockResolvedValue({
      name: "Tezzeract Accounts",
      logoUrl: "/logo.webp",
      accentColor: "#009BE9",
      postLoginWelcome: false,
      postSignOutReturnUrl: "https://accounts.tezzeract.com/",
    }),
    getInteractionStatus: vi.fn().mockResolvedValue({ active: true }),
    getMe: vi.fn().mockResolvedValue(ME),
    getActivity: vi.fn().mockResolvedValue([]),
    getDevices: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as AuthApi;
}

function renderAt(path: string, api: AuthApi) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App api={api} />
    </MemoryRouter>,
  );
}

const state = (value: unknown): string =>
  btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

afterEach(() => {
  vi.restoreAllMocks();
});

describe("account dashboard", () => {
  it("greets the signed-in user on the home page", async () => {
    renderAt("/home", stubApi());
    expect(await screen.findByRole("heading", { name: "Welcome, Ada" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Tezzeract Drive/ })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Account" })).toBeInTheDocument();
  });

  it("starts the dashboard sign-in, keeping the path, when there is no session", async () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });

    const api = stubApi({
      getMe: vi.fn().mockRejectedValue(new ApiError("unauthenticated", "Sign in.", 401)),
    });
    renderAt("/security", api);

    expect(screen.queryByRole("navigation", { name: "Account" })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("/api/account/signin?return_to=%2Fsecurity");
    });
    expect(screen.queryByRole("navigation", { name: "Account" })).not.toBeInTheDocument();
  });

  it("keeps the dashboard off screen when / has no session", async () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });

    const api = stubApi({
      getMe: vi.fn().mockRejectedValue(new ApiError("unauthenticated", "Sign in.", 401)),
    });
    renderAt("/", api);

    expect(screen.queryByRole("navigation", { name: "Account" })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("/api/account/signin?return_to=%2F");
    });
    expect(screen.queryByRole("link", { name: /Tezzeract Drive/ })).not.toBeInTheDocument();
  });

  it("still sends a root URL with sign-in parameters to the login screen", async () => {
    const api = stubApi({
      getSessionStatus: vi.fn().mockResolvedValue({ signed_in: false }),
    });
    renderAt("/?client_id=app&interaction=abc", api);
    expect(await screen.findByLabelText(/email/i)).toBeInTheDocument();
    expect(api.getMe).not.toHaveBeenCalled();
  });

  it.each(["/", "/login", "/signup", "/forgot-password", "/no-such-page", "/?client_id=app"])(
    "sends a signed-in visitor from %s to the home page",
    async (path) => {
      const api = stubApi({
        getSessionStatus: vi.fn().mockResolvedValue({ signed_in: true }),
        getInteractionStatus: vi.fn().mockResolvedValue({ active: false }),
      });
      renderAt(path, api);
      expect(await screen.findByRole("heading", { name: "Welcome, Ada" })).toBeInTheDocument();
    },
  );

  it("sends a signed-in visitor home when the open interaction is the accounts site", async () => {
    const continueInteraction = vi.fn();
    const api = stubApi({
      getSessionStatus: vi.fn().mockResolvedValue({ signed_in: true }),
      getInteractionStatus: vi.fn().mockResolvedValue({ active: true }),
      continueInteraction,
    });
    renderAt("/login?interaction=abc&client_id=accounts", api);

    expect(await screen.findByRole("heading", { name: "Welcome, Ada" })).toBeInTheDocument();
    expect(continueInteraction).not.toHaveBeenCalled();
  });

  it("keeps a signed-in visitor on login while an OIDC interaction is in progress", async () => {
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign });

    const api = stubApi({
      getSessionStatus: vi.fn().mockResolvedValue({ signed_in: true }),
      getInteractionStatus: vi.fn().mockResolvedValue({ active: true }),
      continueInteraction: vi.fn().mockResolvedValue({ redirect_to: "https://app.tezzeract.com/" }),
    });
    renderAt("/login?interaction=abc", api);

    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith("https://app.tezzeract.com/");
    });
    expect(api.getMe).not.toHaveBeenCalled();
  });
});

describe("organisations", () => {
  afterEach(() => {
    resetOrganisations();
  });

  it("lists every organisation with the user's role in each", async () => {
    renderAt("/organisations", stubApi());
    const owner = await screen.findByRole("link", { name: /^Tezzeract\s*4 members\s*owner$/ });
    expect(owner).toHaveAttribute("href", "/organisations/org-tezzeract");
    expect(screen.getByRole("link", { name: /^Contelli Studio.*admin$/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Talk Beta Testers.*member$/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Drive Partners.*viewer$/ })).toBeInTheDocument();
  });

  it("gives an owner every section and control", async () => {
    renderAt("/organisations/org-tezzeract", stubApi());
    await screen.findByRole("heading", { name: "Tezzeract" });
    const tabs = screen.getByRole("tablist", { name: "Organisation sections" });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["Members", "Invitations", "Activity", "Settings"]);
    expect(screen.getByRole("button", { name: "Invite" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Role for Grace Hopper" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Settings" }));
    expect(screen.getByText("Transfer ownership")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Leave" })).not.toBeInTheDocument();
  });

  it("lets an admin manage members and viewers but not the owner", async () => {
    renderAt("/organisations/org-contelli", stubApi());
    await screen.findByRole("heading", { name: "Contelli Studio" });
    expect(screen.getByRole("combobox", { name: "Role for Linus Pauling" })).toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: "Role for Grace Hopper" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove Grace Hopper" })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Settings" }));
    expect(screen.getByLabelText("Organisation name")).toBeInTheDocument();
    expect(screen.queryByText("Transfer ownership")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("shows a viewer the members without emails, and only lets them leave", async () => {
    renderAt("/organisations/org-drive", stubApi());
    await screen.findByRole("heading", { name: "Drive Partners" });
    const tabs = screen.getByRole("tablist", { name: "Organisation sections" });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["Members", "Settings"]);
    expect(screen.queryByRole("button", { name: "Invite" })).not.toBeInTheDocument();
    expect(screen.queryByText("mary@tezzeract.com")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Settings" }));
    expect(screen.getByRole("button", { name: "Leave" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Organisation name")).not.toBeInTheDocument();
  });

  it("invites someone, who then appears under invitations", async () => {
    renderAt("/organisations/org-tezzeract", stubApi());
    await userEvent.click(await screen.findByRole("button", { name: "Invite" }));
    await userEvent.type(screen.getByLabelText(/^email/i), "new@tezzeract.com");
    await userEvent.click(screen.getByRole("button", { name: "Send invite" }));

    await userEvent.click(screen.getByRole("tab", { name: "Invitations" }));
    expect(
      within(screen.getByRole("list", { name: "Invitations" })).getByText("new@tezzeract.com"),
    ).toBeInTheDocument();
  });

  it("creates an organisation and opens it as its owner", async () => {
    renderAt("/organisations", stubApi());
    await userEvent.click(await screen.findByRole("button", { name: "Create organisation" }));
    await userEvent.type(screen.getByLabelText(/^name/i), "Lovelace Labs");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(await screen.findByRole("heading", { name: "Lovelace Labs" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Invitations" })).toBeInTheDocument();
  });
});

describe("account changes", () => {
  it("saves a new name and shows it everywhere", async () => {
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(ME)
      .mockResolvedValue({ ...ME, user: { ...ME.user, name: "Ada King" } });
    const updateProfile = vi.fn().mockResolvedValue(undefined);
    renderAt("/personal-info", stubApi({ getMe, updateProfile }));

    await userEvent.click(await screen.findByRole("button", { name: "Edit" }));
    const field = within(screen.getByRole("dialog")).getByLabelText(/^name/i);
    await userEvent.clear(field);
    await userEvent.type(field, "Ada King");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Your name has been updated.")).toBeInTheDocument();
    expect(updateProfile).toHaveBeenCalledWith({ name: "Ada King" });
    expect(screen.getAllByText("Ada King").length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows the server's message when the current password is wrong", async () => {
    const changePassword = vi
      .fn()
      .mockRejectedValue(new ApiError("invalid_credentials", "Incorrect email or password.", 401));
    renderAt("/security", stubApi({ changePassword }));

    await userEvent.click(await screen.findByRole("button", { name: "Change password" }));
    await userEvent.type(screen.getByLabelText(/^current password/i), "wrong guess");
    await userEvent.type(screen.getByLabelText(/^new password/i), "a brand new passphrase");
    await userEvent.type(screen.getByLabelText(/^confirm new password/i), "a brand new passphrase");
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Change password" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect email or password.");
    expect(changePassword).toHaveBeenCalledWith({
      current_password: "wrong guess",
      new_password: "a brand new passphrase",
    });
  });

  it("turns on two-step verification: password, QR code, then code", async () => {
    const getMe = vi
      .fn()
      .mockResolvedValueOnce(ME)
      .mockResolvedValue({ ...ME, security: { mfa_enabled: true } });
    const beginMfaEnrollment = vi
      .fn()
      .mockResolvedValue({ qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "JBSWY3DP" });
    const verifyMfaEnrollment = vi.fn().mockResolvedValue(undefined);
    renderAt("/security", stubApi({ getMe, beginMfaEnrollment, verifyMfaEnrollment }));

    await userEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await userEvent.type(screen.getByLabelText(/^password/i), "correct horse battery");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByAltText(/qr code/i)).toBeInTheDocument();
    expect(screen.getByText("JBSWY3DP")).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole("textbox")[0] as HTMLElement);
    await userEvent.paste("123456");

    expect(await screen.findByText(/two-step verification is on/i)).toBeInTheDocument();
    expect(verifyMfaEnrollment).toHaveBeenCalledWith({ code: "123456" });
    expect(screen.getByRole("button", { name: "Turn off" })).toBeInTheDocument();
  });
});

const MAC_CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const DEVICES: Device[] = [
  {
    id: "d-1",
    user_agent: MAC_CHROME,
    ip: "203.0.113.7",
    signed_in_at: "2026-12-01T10:00:00Z",
    last_active_at: "2026-12-02T10:00:00Z",
    current: true,
    apps: ["Tezzeract Accounts"],
  },
  {
    id: "d-2",
    user_agent: IPHONE_SAFARI,
    ip: "198.51.100.23",
    signed_in_at: "2026-11-25T10:00:00Z",
    last_active_at: "2026-12-01T10:00:00Z",
    current: false,
    apps: ["Tezzeract Talk"],
  },
];

describe("devices and activity", () => {
  it("lists devices, marks this one, and signs another out", async () => {
    const getDevices = vi
      .fn()
      .mockResolvedValueOnce(DEVICES)
      .mockResolvedValue(DEVICES.slice(0, 1));
    const revokeDevice = vi.fn().mockResolvedValue(undefined);
    renderAt("/devices", stubApi({ getDevices, revokeDevice }));

    expect(await screen.findByText("Chrome on macOS")).toBeInTheDocument();
    expect(screen.getByText("This device")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Sign out Chrome on macOS" }),
    ).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Sign out Safari on iPhone" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Sign out" }),
    );

    expect(await screen.findByText("Signed out Safari on iPhone.")).toBeInTheDocument();
    expect(revokeDevice).toHaveBeenCalledWith("d-2");
    expect(screen.queryByText("Safari on iPhone")).not.toBeInTheDocument();
  });

  it("signs out of every other device", async () => {
    const revokeOtherDevices = vi.fn().mockResolvedValue(undefined);
    renderAt(
      "/devices",
      stubApi({ getDevices: vi.fn().mockResolvedValue(DEVICES), revokeOtherDevices }),
    );

    await userEvent.click(
      await screen.findByRole("button", { name: /sign out of all other devices/i }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Sign out" }),
    );

    expect(await screen.findByText("Signed out of all other devices.")).toBeInTheDocument();
    expect(revokeOtherDevices).toHaveBeenCalledOnce();
  });

  it("shows recent security activity", async () => {
    const getActivity = vi.fn().mockResolvedValue([
      {
        type: "password_changed",
        user_agent: IPHONE_SAFARI,
        ip: "198.51.100.23",
        at: "2026-12-01T10:00:00Z",
      },
    ] satisfies AccountEvent[]);
    renderAt("/security", stubApi({ getActivity }));

    const list = await screen.findByRole("list", { name: "Security activity" });
    expect(within(list).getByText("Password changed")).toBeInTheDocument();
    expect(within(list).getByText(/Safari on iPhone · 198\.51\.100\.23/)).toBeInTheDocument();
  });
});

describe("describeUserAgent", () => {
  it.each([
    [MAC_CHROME, "Chrome", "macOS", "desktop"],
    [IPHONE_SAFARI, "Safari", "iPhone", "phone"],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36 Edg/131.0",
      "Edge",
      "Windows",
      "desktop",
    ],
    [
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0 Mobile Safari/537.36",
      "Chrome",
      "Android",
      "phone",
    ],
    [
      "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
      "Firefox",
      "Linux",
      "desktop",
    ],
    ["", "Unknown browser", "Unknown device", "desktop"],
  ])("reads %s", (userAgent, browser, os, kind) => {
    expect(describeUserAgent(userAgent)).toEqual({ browser, os, kind });
  });
});

describe("returnPathFromState", () => {
  it("returns the stored same-origin path", () => {
    expect(returnPathFromState(state({ return_to: "/devices" }))).toBe("/devices");
  });

  it.each([
    null,
    "not-base64-json",
    state({ return_to: "https://evil.example" }),
    state({ return_to: "//evil.example" }),
    state({ return_to: "/\\evil.example" }),
    state({ return_to: "/account/callback" }),
    state({ return_to: 42 }),
  ])("falls back to home for %s", (value) => {
    expect(returnPathFromState(value)).toBe("/home");
  });
});

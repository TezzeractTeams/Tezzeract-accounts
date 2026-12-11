import type Provider from "oidc-provider";
import { describe, expect, it } from "vitest";
import { notifyRelyingParties } from "../src/services/sessions.js";

describe("notifyRelyingParties", () => {
  it("calls backchannel logout only for clients that have a logout URI", async () => {
    const calls: { clientId: string; sub: string; sid: string | undefined }[] = [];
    const provider = {
      Client: {
        find: async (clientId: string) => {
          if (clientId === "accounts") return {};
          if (clientId !== "drive") return undefined;
          return {
            backchannelLogoutUri: "https://drive.tezzeract.com/auth/backchannel-logout",
            backchannelLogout: async (sub: string, sid?: string) => {
              calls.push({ clientId, sub, sid });
            },
          };
        },
      },
    } as unknown as Provider;

    await notifyRelyingParties(provider, {
      accountId: "user-1",
      authorizations: { drive: {}, accounts: {} },
      sidFor: (clientId) => (clientId === "drive" ? "sid-drive" : undefined),
    });

    expect(calls).toEqual([{ clientId: "drive", sub: "user-1", sid: "sid-drive" }]);
  });

  it("does not fail the logout when a client endpoint errors", async () => {
    const provider = {
      Client: {
        find: async () => ({
          backchannelLogoutUri: "https://drive.tezzeract.com/auth/backchannel-logout",
          backchannelLogout: async () => {
            throw new Error("down");
          },
        }),
      },
    } as unknown as Provider;

    await expect(
      notifyRelyingParties(provider, {
        accountId: "user-1",
        authorizations: { drive: {} },
        sidFor: () => "sid-drive",
      }),
    ).resolves.toBeUndefined();
  });
});

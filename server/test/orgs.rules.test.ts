import { describe, expect, it } from "vitest";
import { applyTestEnv } from "./helpers/env.js";

/**
 * The membership rules, without a database. The SQL that applies them under
 * row locks is exercised in orgs.integration.test.ts.
 */

applyTestEnv();

const { decideInvite, decideRemoval, decideRoleChange, invitationEmailHash } = await import(
  "../src/services/orgs.js"
);

describe("decideInvite", () => {
  it("lets the owner invite to any assignable role", () => {
    expect(decideInvite("owner", "admin")).toBe("ok");
    expect(decideInvite("owner", "member")).toBe("ok");
    expect(decideInvite("owner", "viewer")).toBe("ok");
  });

  it("lets an admin invite only below admin", () => {
    expect(decideInvite("admin", "member")).toBe("ok");
    expect(decideInvite("admin", "viewer")).toBe("ok");
    expect(decideInvite("admin", "admin")).toBe("forbidden");
  });

  it("refuses members and viewers", () => {
    expect(decideInvite("member", "viewer")).toBe("forbidden");
    expect(decideInvite("viewer", "viewer")).toBe("forbidden");
  });
});

describe("decideRoleChange", () => {
  it("never changes the owner's role", () => {
    expect(decideRoleChange("owner", "owner", "admin", true)).toBe("last_owner");
    expect(decideRoleChange("admin", "owner", "member", false)).toBe("last_owner");
  });

  it("refuses changing your own role", () => {
    expect(decideRoleChange("admin", "admin", "member", true)).toBe("forbidden");
  });

  it("lets the owner promote and demote admins", () => {
    expect(decideRoleChange("owner", "member", "admin", false)).toBe("ok");
    expect(decideRoleChange("owner", "admin", "viewer", false)).toBe("ok");
  });

  it("confines an admin to member and viewer", () => {
    expect(decideRoleChange("admin", "member", "viewer", false)).toBe("ok");
    expect(decideRoleChange("admin", "viewer", "member", false)).toBe("ok");
    expect(decideRoleChange("admin", "member", "admin", false)).toBe("forbidden");
    expect(decideRoleChange("admin", "admin", "member", false)).toBe("forbidden");
  });

  it("refuses members and viewers", () => {
    expect(decideRoleChange("member", "viewer", "member", false)).toBe("forbidden");
  });
});

describe("decideRemoval", () => {
  it("never removes the owner, even by their own choice", () => {
    expect(decideRemoval("owner", "owner", true)).toBe("last_owner");
    expect(decideRemoval("admin", "owner", false)).toBe("last_owner");
  });

  it("lets anyone else leave", () => {
    expect(decideRemoval("viewer", "viewer", true)).toBe("ok");
    expect(decideRemoval("admin", "admin", true)).toBe("ok");
  });

  it("lets an admin remove only members and viewers", () => {
    expect(decideRemoval("admin", "member", false)).toBe("ok");
    expect(decideRemoval("admin", "admin", false)).toBe("forbidden");
    expect(decideRemoval("owner", "admin", false)).toBe("ok");
    expect(decideRemoval("member", "viewer", false)).toBe("forbidden");
  });
});

describe("invitationEmailHash", () => {
  it("is case- and whitespace-insensitive and never the address itself", () => {
    const hash = invitationEmailHash("Ada@Tezzeract.com ");
    expect(hash).toBe(invitationEmailHash("ada@tezzeract.com"));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

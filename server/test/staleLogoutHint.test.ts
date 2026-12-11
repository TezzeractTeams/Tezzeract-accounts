import type { Request } from "express";
import { describe, expect, it } from "vitest";
import { stripForeignLogoutHint, unverifiedJwtIssuer } from "../src/oidc/staleLogoutHint.js";

function hint(iss: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iss })).toString("base64url");
  return `${header}.${payload}.sig`;
}

function request(url: string): Request {
  return { path: "/end_session", url, originalUrl: url } as Request;
}

describe("unverifiedJwtIssuer", () => {
  it("reads iss and ignores a token it cannot decode", () => {
    expect(unverifiedJwtIssuer(hint("https://auth.tezzeract.com"))).toBe(
      "https://auth.tezzeract.com",
    );
    expect(unverifiedJwtIssuer("not-a-jwt")).toBeUndefined();
  });
});

describe("stripForeignLogoutHint", () => {
  const issuer = "https://accounts.tezzeract.com";

  it("drops a hint issued by the previous auth host", () => {
    const req = request(
      `/end_session?client_id=drive&id_token_hint=${hint("https://auth.tezzeract.com")}&state=drive`,
    );
    stripForeignLogoutHint(req, issuer);
    expect(req.originalUrl).not.toContain("id_token_hint");
    expect(req.originalUrl).toContain("client_id=drive");
    expect(req.url).toBe(req.originalUrl);
  });

  it("keeps a hint issued by the current issuer", () => {
    const url = `/end_session?id_token_hint=${hint(issuer)}`;
    const req = request(url);
    stripForeignLogoutHint(req, issuer);
    expect(req.originalUrl).toBe(url);
  });

  it("keeps a hint it cannot decode", () => {
    const url = "/end_session?id_token_hint=not-a-jwt";
    const req = request(url);
    stripForeignLogoutHint(req, issuer);
    expect(req.originalUrl).toBe(url);
  });
});

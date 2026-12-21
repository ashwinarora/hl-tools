import { describe, expect, it } from "vitest";
import { buildDefines, buildMode } from "./noContactBuild";
import { securityHeaders } from "./securityHeaders";

/** What a no-contact service copied from the normal one would bring along. */
const COPIED = {
	VITE_ASHDEX_URL: "https://ashdex.app",
	VITE_ASHDEX_TESTNET_URL: "https://testnet.ashdex.app",
	VITE_SUPABASE_URL: "https://example.supabase.co",
	VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
	VITE_CHAIN_1337_RPC_URL: "https://hltools.tech/rpc/1337",
};

describe("the build mode", () => {
	it("is the normal site unless NO_CONTACT is exactly true", () => {
		for (const value of [undefined, "", "false", "1", "TRUE", "yes"]) {
			const mode = buildMode({ ...COPIED, NO_CONTACT: value });
			expect(mode.noContact, String(value)).toBe(false);
			expect(mode.siteOrigin).toBe("https://hltools.tech");
			expect(mode.forcedEnv).toEqual({});
		}
		expect(buildDefines(buildMode({}))).toEqual({
			__NO_CONTACT__: "false",
			__SITE_ORIGIN__: '"https://hltools.tech"',
		});
	});

	it("links the normal docs to the Ashdex the build names, or Ashdex's own site", () => {
		expect(buildMode({}).ashdexOrigin).toBe("https://ashdex.app");
		expect(
			buildMode({ VITE_ASHDEX_URL: "https://trade.example/x" }).ashdexOrigin,
		).toBe("https://trade.example");
	});

	it("forces the showcase sites and no relay in a no-contact build, whatever was copied", () => {
		const mode = buildMode({ ...COPIED, NO_CONTACT: "true" });
		expect(mode.noContact).toBe(true);
		expect(mode.siteOrigin).toBe("https://showcase.hltools.tech");
		expect(mode.ashdexOrigin).toBe("https://showcase.ashdex.app");
		expect(mode.forcedEnv).toEqual({
			VITE_ASHDEX_URL: "https://showcase.ashdex.app",
			VITE_ASHDEX_TESTNET_URL: "",
			VITE_SUPABASE_URL: "",
			VITE_SUPABASE_PUBLISHABLE_KEY: "",
			VITE_CHAIN_1337_RPC_URL: "https://showcase.hltools.tech/rpc/1337",
		});
	});

	it("takes a local origin for a check, and only in a no-contact build", () => {
		const local = { NO_CONTACT_SITE_ORIGIN: "http://127.0.0.1:4811/" };
		expect(buildMode({ ...local, NO_CONTACT: "true" }).siteOrigin).toBe(
			"http://127.0.0.1:4811",
		);
		expect(buildMode(local).siteOrigin).toBe("https://hltools.tech");
	});
});

describe("the noindex header", () => {
	it("is sent only when asked for", () => {
		const base = { nonce: "n", csp: false, html: true };
		expect(securityHeaders(base)["x-robots-tag"]).toBeUndefined();
		expect(securityHeaders({ ...base, noindex: true })["x-robots-tag"]).toBe(
			"noindex, nofollow",
		);
	});
});

import { describe, expect, it } from "vitest";
import { ashdexHandoffLink } from "./ashdex";
import { FORBIDDEN_CLAIMS } from "./relay/copy";
import { TRADING, TRADING_CARD, tradingCardView } from "./trading";
import type { TradingKey } from "./tradingKeys";

const KEY: TradingKey = {
	address: `0x${"aa".repeat(20)}` as never,
	privateKey: `0x${"11".repeat(32)}`,
	network: "testnet",
	treasury: `0x${"bb".repeat(20)}` as never,
	signer: `0x${"cc".repeat(20)}` as never,
	name: "ashdex cccccc",
	createdAt: 1,
	digests: [],
	handedOverAt: null,
	validUntil: null,
	removedAt: null,
};
const view = (over: Partial<Parameters<typeof tradingCardView>[0]>) =>
	tradingCardView({
		trading: true,
		ashdexName: true,
		linked: true,
		phase: "open",
		mine: true,
		key: KEY,
		...over,
	}).kind;

describe("the trading card on a proposal page", () => {
	it("says nothing where Ashdex is not linked, once the proposal is over, or while the key is read", () => {
		expect(view({ linked: false })).toBe("none");
		expect(view({ phase: "over" })).toBe("none");
		expect(view({ key: undefined })).toBe("none");
	});
	it("a co-signer reads whose key it is, never anything about holding it", () => {
		expect(view({ mine: false })).toBe("theirs");
		expect(view({ mine: false, key: null })).toBe("theirs");
		expect(view({ mine: false, phase: "accepted" })).toBe("theirs");
	});
	it("its proposer: held or lost while it waits", () => {
		expect(view({})).toBe("held");
		expect(view({ key: null })).toBe("lost");
		expect(view({ key: { ...KEY, privateKey: null } })).toBe("lost");
	});
	it("its proposer once approved: hand it over, handed, or gone", () => {
		expect(view({ phase: "accepted" })).toBe("handoff");
		expect(
			view({
				phase: "accepted",
				key: { ...KEY, privateKey: null, handedOverAt: 5 },
			}),
		).toBe("handed");
		expect(view({ phase: "accepted", key: null })).toBe("gone");
	});
	it("an approval this site did not make: a plain link once approved, for an Ashdex name only", () => {
		expect(view({ trading: false, phase: "accepted" })).toBe("link");
		expect(view({ trading: false })).toBe("none");
		expect(view({ trading: false, ashdexName: false, phase: "accepted" })).toBe(
			"none",
		);
	});
});

describe("the link that hands a key to Ashdex", () => {
	it("carries the key after # only, and the rest as public identifiers", () => {
		const url = new URL(
			ashdexHandoffLink("https://testnet.ashdex.app", {
				network: "testnet",
				treasury: KEY.treasury,
				agent: KEY.address,
				privateKey: String(KEY.privateKey).toUpperCase().replace("0X", "0x"),
			}),
		);
		expect(url.pathname).toBe("/treasury");
		expect(url.search).not.toContain("11".repeat(32));
		expect(url.searchParams.get("agent")).toBe(KEY.address);
		expect(url.hash).toBe(`#key=${KEY.privateKey}`);
	});
});

describe("every sentence of Enable trading", () => {
	it("makes none of the forbidden claims", () => {
		const all = [
			...Object.values(TRADING),
			...Object.values(TRADING_CARD),
			TRADING_CARD.theirsOpen(null),
			TRADING_CARD.theirsAccepted(null),
		].map((v) => (typeof v === "function" ? v("0xabc") : v));
		for (const text of all)
			for (const claim of FORBIDDEN_CLAIMS) expect(text).not.toMatch(claim);
	});
});

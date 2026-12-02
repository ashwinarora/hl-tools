import { describe, expect, it } from "vitest";
import { ashdexHandoffLink } from "./ashdex";
import { FORBIDDEN_CLAIMS } from "./relay/copy";
import {
	TRADE_BUTTON,
	TRADING,
	TRADING_CARD,
	tradeButton,
	tradingCardView,
} from "./trading";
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
			...Object.values(TRADE_BUTTON),
			TRADING_CARD.theirsOpen(null),
			TRADING_CARD.theirsAccepted(null),
		].map((v) => (typeof v === "function" ? v("0xabc") : v));
		for (const text of all)
			for (const claim of FORBIDDEN_CLAIMS) expect(text).not.toMatch(claim);
	});
});

describe("the Trade button on a treasury's page", () => {
	const WALLET = KEY.signer;
	const base = {
		linked: true,
		wallet: WALLET as string,
		signer: true,
		itself: false,
		frozen: false,
		keys: [] as TradingKey[],
		states: new Map<string, "open" | "accepted" | "over">(),
		agents: [] as { name: string; address: string; validUntil: number }[],
		now: 1000,
	};
	const D = `0x${"d1".repeat(32)}` as const;
	it("is for a signer of a live multi-sig, in a build that links Ashdex", () => {
		for (const over of [
			{ linked: false },
			{ wallet: null },
			{ signer: false },
			{ itself: true },
			{ frozen: true },
		])
			expect(tradeButton({ ...base, ...over }).kind).toBe("hidden");
		expect(tradeButton(base).kind).toBe("enable");
	});
	it("leads to the waiting proposal, then hands the key over once approved", () => {
		const k = { ...KEY, digests: [D] };
		expect(
			tradeButton({ ...base, keys: [k], states: new Map([[D, "open"]]) }),
		).toEqual({ kind: "waiting", digest: D });
		expect(
			tradeButton({ ...base, keys: [k], states: new Map([[D, "accepted"]]) })
				.kind,
		).toBe("handoff");
		// Hyperliquid's list says so before this browser's copy does
		expect(
			tradeButton({
				...base,
				keys: [k],
				states: new Map([[D, "open"]]),
				agents: [{ name: KEY.name, address: KEY.address, validUntil: 5000 }],
			}).kind,
		).toBe("handoff");
	});
	it("a key already handed over and removed here: a plain link while Hyperliquid lists it", () => {
		const note = { ...KEY, privateKey: null, handedOverAt: 1 };
		const agents = [
			{ name: "ashdex cccccc", address: KEY.address, validUntil: 5000 },
		];
		expect(tradeButton({ ...base, keys: [note], agents })).toEqual({
			kind: "open",
			agent: KEY.address,
		});
		// past its end: enable again
		expect(tradeButton({ ...base, keys: [note], agents, now: 6000 }).kind).toBe(
			"enable",
		);
		// another signer's wallet is not this one's
		expect(
			tradeButton({
				...base,
				agents: [
					{ name: "ashdex 123456", address: KEY.address, validUntil: 5000 },
				],
			}).kind,
		).toBe("enable");
	});
	it("a key whose proposals are over does not hold the button", () => {
		const k = { ...KEY, digests: [D] };
		expect(
			tradeButton({ ...base, keys: [k], states: new Map([[D, "over"]]) }).kind,
		).toBe("enable");
	});
});

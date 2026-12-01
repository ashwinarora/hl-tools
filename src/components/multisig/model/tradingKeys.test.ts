import {
	type Address,
	encodeProposal,
	type Hex,
	nonceWindow,
} from "@hl-tools/core";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { A, B, makeProposal, NONCE, NOW, TREASURY } from "#/test/keys";
import { loadProposal, saveProposal, toStored } from "./history";
import {
	keyForForm,
	listTradingKeys,
	loadTradingKey,
	noteHandover,
	noteProposal,
	removeTradingKey,
	sweepTradingKeys,
} from "./tradingKeyStore";
import {
	ending,
	HELD_AFTER_HANDOFF_MS,
	type ProposalState,
	reusableKey,
	storedState,
	type TradingKey,
	tradingKeyName,
	UNUSED_KEPT_MS,
	validUntilOf,
} from "./tradingKeys";

const DAY = 24 * 60 * 60 * 1000;
const D1 = `0x${"d1".repeat(32)}` as Hex;
const D2 = `0x${"d2".repeat(32)}` as Hex;
const at = { network: "testnet" as const, treasury: TREASURY, signer: A };
const key = (over: Partial<TradingKey> = {}): TradingKey => ({
	address: `0x${"aa".repeat(20)}` as Address,
	privateKey: `0x${"11".repeat(32)}`,
	network: "testnet",
	treasury: TREASURY,
	signer: A,
	name: tradingKeyName(A),
	createdAt: NOW,
	digests: [],
	handedOverAt: null,
	validUntil: null,
	removedAt: null,
	...over,
});
const states = (...e: [Hex, ProposalState][]) => new Map(e);

beforeEach(() => {
	globalThis.indexedDB = new IDBFactory();
});

describe("a trading key's name", () => {
	it("is one per signer, six hex digits, within Hyperliquid's 16 characters", () => {
		expect(tradingKeyName("0x7B67A1C2000000000000000000000000000000aa")).toBe(
			"ashdex 7b67a1",
		);
		expect(tradingKeyName(A).length).toBeLessThanOrEqual(16);
		expect(tradingKeyName(A)).not.toBe(tradingKeyName(B));
	});
	it("reads its end from the signed name", () => {
		expect(validUntilOf("ashdex 7b67a1 valid_until 1800000000000")).toBe(
			1800000000000,
		);
		expect(validUntilOf("ashdex 7b67a1")).toBeNull();
	});
});

describe("which key a form reuses", () => {
	it("the newest unapproved one for the same network, treasury and signer", () => {
		const old = key({
			address: `0x${"01".repeat(20)}` as Address,
			createdAt: NOW - 10,
		});
		const fresh = key({ address: `0x${"02".repeat(20)}` as Address });
		expect(reusableKey([old, fresh], at, states())).toBe(fresh);
	});
	it("never one for another signer, treasury or network", () => {
		for (const k of [
			key({ signer: B }),
			key({ treasury: B }),
			key({ network: "mainnet" }),
		])
			expect(reusableKey([k], at, states())).toBeNull();
	});
	it("never one already approved or handed over", () => {
		expect(
			reusableKey([key({ digests: [D1] })], at, states([D1, "accepted"])),
		).toBeNull();
		expect(reusableKey([key({ handedOverAt: NOW })], at, states())).toBeNull();
	});
	it("one whose proposal ran out is used again, so a new proposal approves the same key", () => {
		const k = key({ digests: [D1] });
		expect(reusableKey([k], at, states([D1, "over"]))).toBe(k);
		expect(reusableKey([k], at, states([D1, "open"]))).toBe(k);
	});
});

describe("when a key is deleted", () => {
	it("a day after it was first handed over, not before", () => {
		const k = key({ digests: [D1], handedOverAt: NOW });
		const s = states([D1, "accepted"]);
		expect(ending(k, s, NOW + HELD_AFTER_HANDOFF_MS - 1)).toBeNull();
		expect(ending(k, s, NOW + HELD_AFTER_HANDOFF_MS)).toBe(
			"handed-over-a-day-ago",
		);
	});
	it("a week after it was made when no proposal names it", () => {
		expect(ending(key(), states(), NOW + UNUSED_KEPT_MS - 1)).toBeNull();
		expect(ending(key(), states(), NOW + UNUSED_KEPT_MS)).toBe(
			"never-proposed",
		);
	});
	it("once its approval has ended", () => {
		const k = key({ digests: [D1], validUntil: NOW + DAY });
		expect(ending(k, states([D1, "accepted"]), NOW + DAY - 1)).toBeNull();
		expect(ending(k, states([D1, "accepted"]), NOW + DAY)).toBe(
			"approval-ended",
		);
	});
	it("once every proposal naming it is over, but not while one can still go through", () => {
		const k = key({ digests: [D1, D2] });
		expect(ending(k, states([D1, "over"], [D2, "over"]), NOW)).toBe(
			"nothing-to-approve",
		);
		expect(ending(k, states([D1, "over"], [D2, "open"]), NOW)).toBeNull();
	});
	it("what stays after a handover goes once its approval ends, or after 180 days with none named", () => {
		const note = key({
			privateKey: null,
			handedOverAt: NOW,
			removedAt: NOW + DAY,
			validUntil: NOW + 30 * DAY,
		});
		expect(ending(note, states(), NOW + 30 * DAY - 1)).toBeNull();
		expect(ending(note, states(), NOW + 30 * DAY)).toBe("note-ended");
		const open = { ...note, validUntil: null };
		expect(ending(open, states(), NOW + DAY + 180 * DAY - 1)).toBeNull();
		expect(ending(open, states(), NOW + DAY + 180 * DAY)).toBe("note-ended");
	});
	it("an approved key never handed over is kept, and one this browser holds no proposal of is never guessed away", () => {
		expect(
			ending(key({ digests: [D1] }), states([D1, "accepted"]), NOW + 30 * DAY),
		).toBeNull();
		expect(ending(key({ digests: [D1] }), states(), NOW + 30 * DAY)).toBeNull();
	});
});

describe("a stored proposal's state", () => {
	const stored = (over: Partial<ReturnType<typeof toStored>> = {}) => ({
		...toStored(makeProposal(), NOW),
		...over,
	});
	it("accepted when Hyperliquid took it or its number was used", () => {
		expect(storedState(stored({ submitted: "ok" }), NOW)).toBe("accepted");
		expect(storedState(stored({ submitted: "used" }), NOW)).toBe("accepted");
	});
	it("over when refused, cancelled, or past its window unsent", () => {
		expect(storedState(stored({ submitted: "error" }), NOW)).toBe("over");
		expect(storedState(stored(), NOW, true)).toBe("over");
		const after = nonceWindow(NONCE).validUntil + 1;
		expect(storedState(stored(), after)).toBe("over");
		expect(storedState(stored(), NOW)).toBe("open");
	});
	it("open when its document cannot be read: nothing is deleted on a guess", () => {
		expect(storedState(stored({ doc: "not a document" }), NOW + 99 * DAY)).toBe(
			"open",
		);
	});
});

describe("the store", () => {
	it("a form makes a key once and finds it again, in this browser only", async () => {
		const k = await keyForForm(at, NOW);
		expect(k.address).toMatch(/^0x[0-9a-f]{40}$/);
		expect(k.privateKey).toMatch(/^0x[0-9a-f]{64}$/);
		expect(k.name).toBe(tradingKeyName(A));
		expect(await keyForForm(at, NOW + 1000)).toEqual(k);
		expect(await listTradingKeys()).toHaveLength(1);
		expect(
			(await keyForForm({ ...at, network: "mainnet" }, NOW)).address,
		).not.toBe(k.address);
	});
	it("two forms opened at once share one key", async () => {
		const [a, b] = await Promise.all([
			keyForForm(at, NOW),
			keyForForm(at, NOW),
		]);
		expect(a.address).toBe(b.address);
		expect(await listTradingKeys()).toHaveLength(1);
	});
	it("notes its proposal and its first handover only", async () => {
		const k = await keyForForm(at, NOW);
		expect(await noteProposal(k.address, D1, NOW + DAY)).toBe(true);
		expect(await noteProposal(k.address, D1, NOW + DAY)).toBe(true);
		expect((await loadTradingKey(k.address))?.digests).toEqual([D1]);
		expect((await noteHandover(k.address, NOW + 5))?.handedOverAt).toBe(
			NOW + 5,
		);
		expect((await noteHandover(k.address, NOW + 9))?.handedOverAt).toBe(
			NOW + 5,
		);
		expect(await noteProposal(`0x${"99".repeat(20)}`, D1, null)).toBe(false);
		expect(await noteHandover(`0x${"99".repeat(20)}`)).toBeNull();
	});
	it("a sweep deletes what is over and keeps the rest", async () => {
		const p = makeProposal();
		await saveProposal(p, { now: NOW });
		const kept = await keyForForm(at, NOW);
		await noteProposal(kept.address, p.digest, null);
		const unused = await keyForForm({ ...at, signer: B }, NOW - UNUSED_KEPT_MS);
		expect(await sweepTradingKeys(NOW)).toEqual([unused.address]);
		expect(await sweepTradingKeys(NOW, new Set([p.digest]))).toEqual([
			kept.address,
		]);
		expect(await listTradingKeys()).toEqual([]);
	});
	it("a day after the handover the key goes and its note stays; Remove now does the same at once", async () => {
		const k = await keyForForm(at, NOW);
		await noteHandover(k.address, NOW);
		await sweepTradingKeys(NOW + HELD_AFTER_HANDOFF_MS);
		expect(await loadTradingKey(k.address)).toMatchObject({
			privateKey: null,
			handedOverAt: NOW,
			removedAt: NOW + HELD_AFTER_HANDOFF_MS,
		});
		const other = await keyForForm({ ...at, signer: B }, NOW);
		await noteHandover(other.address, NOW);
		await removeTradingKey(other.address, NOW + 5);
		expect((await loadTradingKey(other.address))?.privateKey).toBeNull();
		// never handed over: nothing of it stays
		const third = await keyForForm({ ...at, network: "mainnet" }, NOW);
		await removeTradingKey(third.address, NOW + 5);
		expect(await loadTradingKey(third.address)).toBeNull();
	});
	it("the key is in no proposal document", async () => {
		const k = await keyForForm(at, NOW);
		const text = encodeProposal(makeProposal({ title: k.address }));
		expect(text.toLowerCase()).not.toContain(String(k.privateKey).slice(2));
	});
	it("a saved Enable trading proposal keeps saying so (found in the browser, 2026-12-01)", async () => {
		const p = makeProposal({
			trading: true,
			action: {
				type: "approveAgent",
				signatureChainId: "0x3e6",
				hyperliquidChain: "Testnet",
				agentAddress: B,
				agentName: "ashdex 7b676e",
				nonce: NONCE,
			},
		});
		expect(p.meta.trading).toBe(true);
		const saved = await saveProposal(p, { now: NOW });
		expect(saved.proposal.meta.trading).toBe(true);
		expect((await loadProposal(p.digest)).proposal?.meta.trading).toBe(true);
	});
});

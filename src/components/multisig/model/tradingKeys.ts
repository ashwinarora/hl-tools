/**
 * A treasury's trading key: the one key this site makes and holds (see
 * DECISIONS.md, "Enable trading"). A signer who wants to trade for a treasury
 * in Ashdex has this browser make an API wallet; the key waits here while the
 * co-signers approve it, is handed to Ashdex by a link once they have, and is
 * deleted a day after it was first handed over.
 *
 * This file is the pure half: what a key looks like, its name, which one a
 * form reuses, and when one is deleted. `tradingKeyStore.ts` keeps them in
 * IndexedDB.
 */
import {
	type Address,
	agentNameParts,
	decodeProposal,
	type Hex,
	type Network,
	nonceWindow,
} from "@hl-tools/core";
import type { StoredProposal } from "./history";

export interface TradingKey {
	/** The API wallet's address, lowercase; the store's key. */
	readonly address: Address;
	/**
	 * Null once it was removed from this browser after a handover: what is
	 * left says when it was handed to Ashdex, so the page can tell that from
	 * a key that was lost.
	 */
	readonly privateKey: Hex | null;
	readonly network: Network;
	readonly treasury: Address;
	/** The signer whose browser made it and who trades with it. */
	readonly signer: Address;
	/** The name it is approved under, without the expiry. */
	readonly name: string;
	readonly createdAt: number;
	/** Proposals that approve it, in the order they were made. */
	readonly digests: readonly Hex[];
	/** When "Trade in Ashdex" first handed it over; the day it stays starts here. */
	readonly handedOverAt: number | null;
	/** The moment its approval ends, once a proposal names one. */
	readonly validUntil: number | null;
	/** When the key itself was removed from this browser (after a handover). */
	readonly removedAt: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long a key stays after it was first handed to Ashdex. */
export const HELD_AFTER_HANDOFF_MS = DAY_MS;
/** How long a key no proposal names stays: a half-filled form's lifetime. */
export const UNUSED_KEPT_MS = 7 * DAY_MS;
/** How long the note of a handed-over key stays when its approval names no end (Hyperliquid's longest). */
export const NOTE_KEPT_MS = 180 * DAY_MS;

/**
 * One name per signer, so a signer's new key replaces their previous one the
 * moment it is approved (Hyperliquid keeps one API wallet per name). Six hex
 * digits of the signer keep two signers of one treasury apart; 13 characters,
 * within the 16 Hyperliquid allows.
 */
export const tradingKeyName = (signer: string): string =>
	`ashdex ${signer.slice(2, 8).toLowerCase()}`;

export interface KeyPlace {
	readonly network: Network;
	readonly treasury: string;
	readonly signer: string;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

export const keyIsFor = (k: TradingKey, at: KeyPlace): boolean =>
	k.network === at.network &&
	same(k.treasury, at.treasury) &&
	same(k.signer, at.signer);

/** What this browser knows of the proposals a key is named in. */
export type ProposalState =
	/** Can still be signed or sent. */
	| "open"
	/** Hyperliquid took it (or said its number was used: most likely it did). */
	| "accepted"
	/** Refused, cancelled, or past its signing window unsent. */
	| "over";

/**
 * A stored proposal's state as far as this browser can tell without asking
 * anyone: a cancellation is known only where the page reads the hl-tools
 * server, so it is passed in.
 */
export function storedState(
	p: StoredProposal,
	now: number,
	cancelled = false,
): ProposalState {
	if (p.submitted === "ok" || p.submitted === "used") return "accepted";
	if (p.submitted === "error" || cancelled) return "over";
	const nonce = decodeProposal(p.doc).proposal?.payload.nonce;
	if (nonce !== undefined && now > nonceWindow(nonce).validUntil) return "over";
	return "open";
}

/**
 * The key a form for this place goes on with: the newest one that is not yet
 * approved, never handed over and not past any end. A reload, a second tab or
 * a draft opened again finds the same key instead of making another, and a
 * proposal made again after its window passed approves the same key.
 */
export function reusableKey(
	keys: readonly TradingKey[],
	at: KeyPlace,
	states: ReadonlyMap<Hex, ProposalState>,
): TradingKey | null {
	const fit = keys.filter(
		(k) =>
			keyIsFor(k, at) &&
			k.handedOverAt === null &&
			!k.digests.some((d) => states.get(d) === "accepted"),
	);
	return fit.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
}

/** Why a key is deleted, or null to keep it. */
export type Ending =
	/** Its key goes; a note of the handover stays (see `privateKey`). */
	| "handed-over-a-day-ago"
	/** The note of a handover, once its approval has ended. */
	| "note-ended"
	| "never-proposed"
	| "approval-ended"
	| "nothing-to-approve";

/**
 * Whether a key is deleted now. Kept while any proposal naming it can still
 * be carried out, while it is approved and was not handed over yet, and for a
 * day after it first was; a proposal this browser does not hold counts as one
 * that can still be carried out, so nothing is deleted on a guess.
 */
export function ending(
	k: TradingKey,
	states: ReadonlyMap<Hex, ProposalState>,
	now: number,
): Ending | null {
	if (k.privateKey === null)
		return (k.validUntil !== null && now >= k.validUntil) ||
			(k.removedAt !== null && now - k.removedAt >= NOTE_KEPT_MS)
			? "note-ended"
			: null;
	if (k.handedOverAt !== null && now - k.handedOverAt >= HELD_AFTER_HANDOFF_MS)
		return "handed-over-a-day-ago";
	if (k.validUntil !== null && now >= k.validUntil) return "approval-ended";
	if (k.digests.length === 0)
		return now - k.createdAt >= UNUSED_KEPT_MS ? "never-proposed" : null;
	if (k.digests.every((d) => states.get(d) === "over"))
		return "nothing-to-approve";
	return null;
}

/** The moment a proposal of this key gives it as its end, from its signed name. */
export function validUntilOf(agentName: string): number | null {
	return agentNameParts(agentName).validUntil;
}

/** The key, now named in one more proposal. */
export function namedIn(
	k: TradingKey,
	digest: Hex,
	validUntil: number | null,
): TradingKey {
	return {
		...k,
		digests: k.digests.includes(digest) ? k.digests : [...k.digests, digest],
		validUntil: validUntil ?? k.validUntil,
	};
}

/** What stays of a key removed after its handover: the dates, not the key. */
export const withoutKey = (k: TradingKey, now: number): TradingKey => ({
	...k,
	privateKey: null,
	removedAt: now,
});

/** The key after "Trade in Ashdex": only the first click starts the day. */
export const handedOver = (k: TradingKey, now: number): TradingKey =>
	k.handedOverAt === null ? { ...k, handedOverAt: now } : k;

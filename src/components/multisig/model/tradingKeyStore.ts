/**
 * Where this browser keeps its trading keys (IndexedDB store `tradingKeys`,
 * keyed by the API wallet's address). The rules are `tradingKeys.ts`; this is
 * reading and writing them. Like proposals, every change is read, decide,
 * write, and takes turns across tabs, so two forms opened at once share one
 * key instead of making two.
 */
import type { Address, Hex } from "@hl-tools/core";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { idbRequest } from "#/lib/idb";
import { listProposals } from "./history";
import {
	ending,
	handedOver,
	type KeyPlace,
	namedIn,
	type ProposalState,
	reusableKey,
	storedState,
	type TradingKey,
	tradingKeyName,
	withoutKey,
} from "./tradingKeys";

let turn: Promise<unknown> = Promise.resolve();

function withKeysLock<T>(fn: () => Promise<T>): Promise<T> {
	const locks =
		typeof navigator === "undefined"
			? undefined
			: (navigator as { locks?: LockManager }).locks;
	// resolves with what `fn` resolves with (the DOM types say a promise of a promise)
	if (locks)
		return locks.request("hl-tools:trading-keys", fn) as unknown as Promise<T>;
	// without Web Locks, at least this tab's writes take turns
	const mine = turn.then(fn, fn);
	turn = mine.catch(() => undefined);
	return mine;
}

export function listTradingKeys(): Promise<TradingKey[]> {
	return idbRequest<TradingKey[]>(
		"tradingKeys",
		"readonly",
		(s) => s.getAll() as IDBRequest<TradingKey[]>,
	);
}

export async function loadTradingKey(
	address: string,
): Promise<TradingKey | null> {
	const k = await idbRequest<TradingKey | undefined>(
		"tradingKeys",
		"readonly",
		(s) => s.get(address.toLowerCase()) as IDBRequest<TradingKey | undefined>,
	);
	return k ?? null;
}

const put = (k: TradingKey) =>
	idbRequest("tradingKeys", "readwrite", (s) => s.put(k));

export function deleteTradingKey(address: string): Promise<undefined> {
	return idbRequest<undefined>(
		"tradingKeys",
		"readwrite",
		(s) => s.delete(address.toLowerCase()) as IDBRequest<undefined>,
	);
}

/** What this browser knows of every proposal it holds, by digest. */
async function proposalStates(
	now: number,
	cancelled: ReadonlySet<string> = new Set(),
): Promise<Map<Hex, ProposalState>> {
	const all = await listProposals();
	return new Map(
		all.map((p) => [p.digest, storedState(p, now, cancelled.has(p.digest))]),
	);
}

/**
 * The key a form for this place uses: the one this browser already holds for
 * it, or a new one made now and kept before it is shown.
 */
export function keyForForm(
	at: KeyPlace,
	now = Date.now(),
): Promise<TradingKey> {
	return withKeysLock(async () => {
		const [keys, states] = await Promise.all([
			listTradingKeys(),
			proposalStates(now),
		]);
		const found = reusableKey(keys, at, states);
		if (found) return found;
		const privateKey = generatePrivateKey();
		const made: TradingKey = {
			address: privateKeyToAccount(privateKey).address.toLowerCase() as Address,
			privateKey,
			network: at.network,
			treasury: at.treasury.toLowerCase() as Address,
			signer: at.signer.toLowerCase() as Address,
			name: tradingKeyName(at.signer),
			createdAt: now,
			digests: [],
			handedOverAt: null,
			validUntil: null,
			removedAt: null,
		};
		await put(made);
		return made;
	});
}

/** Write down that a proposal approves this key; false when it is not here. */
export function noteProposal(
	address: string,
	digest: Hex,
	validUntil: number | null,
): Promise<boolean> {
	return withKeysLock(async () => {
		const k = await loadTradingKey(address);
		if (!k) return false;
		await put(namedIn(k, digest, validUntil));
		return true;
	});
}

/** "Trade in Ashdex" was clicked: the key, with its day started if it was not. */
export function noteHandover(
	address: string,
	now = Date.now(),
): Promise<TradingKey | null> {
	return withKeysLock(async () => {
		const k = await loadTradingKey(address);
		if (!k) return null;
		const next = handedOver(k, now);
		if (next !== k) await put(next);
		return next;
	});
}

/**
 * "Remove from this browser now": a key handed over leaves its note (the page
 * still says it went to Ashdex); one never handed over is deleted outright.
 */
export function removeTradingKey(
	address: string,
	now = Date.now(),
): Promise<void> {
	return withKeysLock(async () => {
		const k = await loadTradingKey(address);
		if (!k) return;
		if (k.handedOverAt !== null) await put(withoutKey(k, now));
		else await deleteTradingKey(k.address);
	});
}

/**
 * Delete every key whose time is over. `cancelled` names proposals the page
 * knows were cancelled for everyone (this browser's copies do not say so).
 * Returns the addresses deleted.
 */
export function sweepTradingKeys(
	now = Date.now(),
	cancelled: ReadonlySet<string> = new Set(),
): Promise<string[]> {
	return withKeysLock(async () => {
		const [keys, states] = await Promise.all([
			listTradingKeys(),
			proposalStates(now, cancelled),
		]);
		const gone: string[] = [];
		for (const k of keys) {
			const why = ending(k, states, now);
			if (why === null) continue;
			// after a handover the key goes and a note of it stays
			if (why === "handed-over-a-day-ago") await put(withoutKey(k, now));
			else await deleteTradingKey(k.address);
			gone.push(k.address);
		}
		return gone;
	});
}

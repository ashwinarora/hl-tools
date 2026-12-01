/**
 * Ashdex, the trading site where a signer trades for a treasury with an API
 * wallet. "Enable trading" makes that wallet's key in this browser (the one
 * key this site makes and holds: model/tradingKeys.ts), proposes its approval,
 * and once the co-signers approved it hands the key to Ashdex in a link: the
 * key after "#", the part of a link a browser does not send to the website.
 * Every other link to Ashdex carries
 * only what Hyperliquid lists for anyone: the network, the treasury, the API
 * wallet's address and name.
 *
 * Ashdex has one site per network. Neither address set at build time: no
 * link to it anywhere, and no "Enable trading".
 */
import type { Network } from "@hl-tools/core";

export interface AshdexEnv {
	readonly VITE_ASHDEX_URL?: string;
	readonly VITE_ASHDEX_TESTNET_URL?: string;
}

/** Ashdex's site for this network, or null when this build names none. */
export function ashdexOrigin(
	network: Network,
	env: AshdexEnv = import.meta.env,
): string | null {
	const raw = (
		network === "testnet" ? env.VITE_ASHDEX_TESTNET_URL : env.VITE_ASHDEX_URL
	)?.trim();
	if (!raw) return null;
	try {
		const url = new URL(raw);
		if (url.protocol !== "https:" && url.protocol !== "http:") return null;
		return url.origin;
	} catch {
		return null;
	}
}

/**
 * Ashdex's page for trading as a treasury: with an API wallet, the one to
 * trade with (Ashdex says so when this browser does not hold its key);
 * without one, the page that makes a key for the treasury.
 */
export function ashdexTreasuryLink(
	origin: string,
	at: {
		readonly network: Network;
		readonly treasury: string;
		readonly agent?: string;
	},
): string {
	const url = new URL("/treasury", origin);
	url.searchParams.set("network", at.network);
	url.searchParams.set("treasury", at.treasury.toLowerCase());
	if (at.agent) url.searchParams.set("agent", at.agent.toLowerCase());
	return url.toString();
}

/**
 * The link that hands a trading key to Ashdex: the treasury's page there,
 * with the key after "#". A browser sends nothing after "#" to any server, and
 * Ashdex takes it out of the address bar as the page opens. Whoever has the
 * link can trade with the key: it is built at the click, never put in the page.
 */
export function ashdexHandoffLink(
	origin: string,
	at: {
		readonly network: Network;
		readonly treasury: string;
		readonly agent: string;
		readonly privateKey: string;
	},
): string {
	const url = new URL(ashdexTreasuryLink(origin, at));
	url.hash = `key=${at.privateKey.toLowerCase()}`;
	return url.toString();
}

/**
 * Whether an API wallet's name is one for trading in Ashdex ("ashdex 7b67a1",
 * or "ashdex 1a2b" from keys Ashdex made before): only those get a link to
 * Ashdex, so a bot's API wallet is not sent there.
 */
export function isAshdexName(name: string): boolean {
	return /^ashdex(\s|$)/i.test(name);
}

/** Every sentence about Ashdex. */
export const ASHDEX = {
	trade: "Trade in Ashdex",
	approved:
		"This API wallet is approved. Whoever holds its key in Ashdex can trade for the treasury there until it expires.",
	expired:
		"Expired. To trade again, enable trading again: your co-signers approve a new key.",
} as const;

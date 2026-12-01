/**
 * "Enable trading": a signer's own API wallet, made in this browser, to trade
 * for the treasury in Ashdex. What the form says while it gets the key, and
 * every sentence of it. The key's rules are `tradingKeys.ts`.
 */
import { isolated } from "@hl-tools/core";
import { API_WALLET_CAN, API_WALLET_CANNOT } from "./apiWallet";
import type { TradingKey } from "./tradingKeys";

/** Where the form stands with its key. */
export type TradingFormKey =
	/** No wallet connected: the key is made for the signer who trades with it. */
	| { readonly kind: "connect" }
	/** The signers are not read yet. */
	| { readonly kind: "reading" }
	/** The connected wallet is not a signer of this treasury. */
	| { readonly kind: "not-signer"; readonly wallet: string }
	/** The wallet is the treasury itself. */
	| { readonly kind: "itself" }
	| { readonly kind: "making" }
	/** This browser could not make or keep it (no storage). */
	| { readonly kind: "failed" }
	| {
			readonly kind: "ready";
			readonly key: TradingKey;
			/** Proposals of this key that can still go through. */
			readonly waiting: readonly string[];
	  };

/** Every sentence of Enable trading. */
export const TRADING = {
	choice: "Enable trading",
	description:
		"Trade for this treasury yourself in Ashdex, with a trading key of your own that your co-signers approve.",
	whatTitle: "A trading key of your own",
	what: `This browser makes a new trading key for you. Once your co-signers approve it, "Trade in Ashdex" hands it to Ashdex, where it can ${API_WALLET_CAN}, with no proposal. ${API_WALLET_CANNOT}`,
	keyLabel: "Trading key",
	keyHint:
		"Made in this browser for you, and kept here until it is handed to Ashdex. Its co-signers see only this address.",
	nameLabel: "Name",
	nameHint:
		"One per signer: approving a new key of yours replaces your previous one.",
	keep: "Keep this site's data in this browser until the key is approved and handed to Ashdex: clearing it loses the key, and the approval with it.",
	making: "Making your trading key…",
	failed:
		"This browser could not make or keep a trading key: its storage is not available here. Nothing was proposed.",
	connect:
		"Connect a signer's wallet: the trading key is made for the signer who will trade with it.",
	reading: "Reading this treasury's signers from Hyperliquid…",
	notSigner: (wallet: string) =>
		`${isolated(wallet)} is not one of this treasury's signers: only a signer can enable trading for it.`,
	itself:
		"The treasury's own account cannot trade with a key of its own here: connect one of its signers.",
	waiting:
		"You already proposed this key: approving it twice changes nothing. Open the waiting proposal instead.",
	waitingLink: "Open the waiting proposal",
	/** On Approve API wallet, for a key made elsewhere. */
	instead: "Enable trading instead",
	insteadHint:
		"to trade for the treasury yourself in Ashdex: this browser makes the key.",
	addressHint: "The address of a key made elsewhere, for a bot for example.",
} as const;

/** Whether the form can propose with its key now. */
export const tradingReady = (
	k: TradingFormKey | null,
): k is Extract<TradingFormKey, { kind: "ready" }> => k?.kind === "ready";

/** Where a proposal stands, for its trading key. */
export type TradingPhase = "open" | "accepted" | "over";

/** What the proposal page says about the key an approval is for. */
export type TradingCardView =
	| { readonly kind: "none" }
	/** An approval of an API wallet named for Ashdex that this site did not make: a plain link. */
	| { readonly kind: "link" }
	/** Another signer's key: who trades with it. */
	| { readonly kind: "theirs"; readonly accepted: boolean }
	/** The proposer's, held here, waiting for signatures. */
	| { readonly kind: "held" }
	/** The proposer's, not held here, waiting for signatures: a stop notice. */
	| { readonly kind: "lost" }
	/** Approved and held here: hand it to Ashdex. */
	| {
			readonly kind: "handoff";
			readonly key: TradingKey;
	  }
	/** Approved, handed over, and removed from this browser since. */
	| { readonly kind: "handed"; readonly at: number }
	/** Approved, and this browser holds nothing of it. */
	| { readonly kind: "gone" };

/**
 * Which of those a page shows. `mine`: the connected wallet proposed it (the
 * hl-tools server's word, or the copy's when the server has none); `key`:
 * what this browser holds of it, null when nothing, undefined while it is
 * read.
 */
export function tradingCardView(input: {
	readonly trading: boolean;
	readonly ashdexName: boolean;
	readonly linked: boolean;
	readonly phase: TradingPhase;
	readonly mine: boolean;
	readonly key: TradingKey | null | undefined;
}): TradingCardView {
	const { trading, phase, mine, key } = input;
	if (!input.linked || phase === "over") return { kind: "none" };
	if (!trading)
		return input.ashdexName && phase === "accepted"
			? { kind: "link" }
			: { kind: "none" };
	if (!mine) return { kind: "theirs", accepted: phase === "accepted" };
	if (key === undefined) return { kind: "none" };
	const held = key?.privateKey ? key : null;
	if (phase === "open") return held ? { kind: "held" } : { kind: "lost" };
	if (held) return { kind: "handoff", key: held };
	if (key?.handedOverAt != null)
		return { kind: "handed", at: key.handedOverAt };
	return { kind: "gone" };
}

/** Every sentence of the trading card on a proposal page. */
export const TRADING_CARD = {
	title: "Trading in Ashdex",
	theirsOpen: (who: string | null) =>
		`${who ? isolated(who) : "The signer who proposed it"} will trade for the treasury with this key in Ashdex once it is approved. Only their browser holds the key.`,
	theirsAccepted: (who: string | null) =>
		`${who ? isolated(who) : "The signer who proposed it"} can now trade for the treasury with this key in Ashdex.`,
	held: "This browser holds your trading key. Keep this site's data here until it is approved and handed to Ashdex: clearing it loses the key.",
	lostTitle: "This browser does not hold the trading key",
	lost: "If you made it in another browser, open this proposal there. Otherwise nobody could trade with it once approved: cancel it, then enable trading again.",
	handoff:
		'Approved. "Trade in Ashdex" opens Ashdex with your trading key. Whoever has that link can trade for the treasury until the key expires or is removed: open it in a browser of your own, and do not pass it on.',
	handedAt: "First handed to Ashdex",
	deletesAt:
		"This browser deletes its copy a day after that; until then you can open Ashdex with it again.",
	removeNow: "Remove from this browser now",
	removeConfirm: "Yes, remove it",
	removeKeep: "Keep it",
	removeNote:
		"Ashdex keeps its own copy. To stop the key itself, propose removing the API wallet.",
	handed:
		"Handed to Ashdex and removed from this browser since. Ashdex holds the key: to stop it, propose removing the API wallet.",
	gone: "This browser does not hold this key, so you cannot trade with it from here. If you made it in another browser, open this proposal there; otherwise propose removing the API wallet.",
	proposeRemoval: "Propose removing it",
	deleteLocal: "Delete this proposal",
} as const;

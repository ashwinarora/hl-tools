import type { Address, AgentInfo, Network } from "@hl-tools/core";
import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import {
	ashdexHandoffLink,
	ashdexOrigin,
	ashdexTreasuryLink,
} from "../model/ashdex";
import { TRADE_BUTTON, tradeButton } from "../model/trading";
import { noteHandover } from "../model/tradingKeyStore";
import { keyIsFor } from "../model/tradingKeys";
import { useTradingKeys } from "../shell/useTradingKeys";

const LOOK =
	"inline-flex h-[34px] items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-border-strong bg-surface px-3.5 text-[13px] font-medium no-underline transition-colors hover:bg-surface-2";

/**
 * "Trade" beside "Propose an action": Enable trading for a signer with no key
 * yet, the waiting proposal while co-signers sign, then Ashdex. Only a
 * signer of a live multi-sig sees it, in a build that links Ashdex
 * (`tradeButton`, model/trading.ts).
 */
export function TradeButton({
	network,
	treasury,
	wallet,
	signer,
	itself,
	frozen,
	agents,
	now,
}: {
	network: Network;
	treasury: Address;
	wallet: string | null;
	signer: boolean;
	itself: boolean;
	frozen: boolean;
	agents: readonly AgentInfo[] | null;
	now: number;
}) {
	const { keys, states, reload } = useTradingKeys();
	const origin = ashdexOrigin(network);
	if (!keys || !origin) return null;
	const button = tradeButton({
		linked: true,
		wallet,
		signer,
		itself,
		frozen,
		keys: wallet
			? keys.filter((k) => keyIsFor(k, { network, treasury, signer: wallet }))
			: [],
		states,
		agents,
		now,
	});
	switch (button.kind) {
		case "hidden":
			return null;
		case "enable":
			return (
				<Link
					to="/multisig/propose"
					search={{ treasury, network, kind: "trade" }}
					title={TRADE_BUTTON.enableTitle}
					className={LOOK}
					data-trade="enable"
				>
					{TRADE_BUTTON.enable}
				</Link>
			);
		case "waiting":
			return (
				<Link
					to="/multisig/proposal"
					search={{ digest: button.digest }}
					className={LOOK}
					data-trade="waiting"
				>
					{TRADE_BUTTON.waiting}
				</Link>
			);
		case "handoff": {
			const { key } = button;
			return (
				<button
					type="button"
					title={TRADE_BUTTON.handoffTitle}
					className={LOOK}
					data-trade="handoff"
					onClick={() => {
						if (!key.privateKey) return;
						// built at the click: the key is never written into the page
						globalThis.open(
							ashdexHandoffLink(origin, {
								network,
								treasury,
								agent: key.address,
								privateKey: key.privateKey,
							}),
							"_blank",
							"noopener,noreferrer",
						);
						void noteHandover(key.address).then(reload);
					}}
				>
					{TRADE_BUTTON.trade}
					<ExternalLink className="size-3.5" aria-hidden />
				</button>
			);
		}
		case "open":
			return (
				<a
					href={ashdexTreasuryLink(origin, {
						network,
						treasury,
						agent: button.agent,
					})}
					target="_blank"
					rel="noopener noreferrer"
					className={LOOK}
					data-trade="open"
				>
					{TRADE_BUTTON.trade}
					<ExternalLink className="size-3.5" aria-hidden />
				</a>
			);
	}
}

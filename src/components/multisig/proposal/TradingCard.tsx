import {
	agentNameParts,
	type Network,
	type PlainObject,
	visibleText,
} from "@hl-tools/core";
import { Link } from "@tanstack/react-router";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import {
	ASHDEX,
	ashdexHandoffLink,
	ashdexOrigin,
	ashdexTreasuryLink,
} from "../model/ashdex";
import { TRADING_CARD, type TradingCardView } from "../model/trading";
import { noteHandover, removeTradingKey } from "../model/tradingKeyStore";
import { HELD_AFTER_HANDOFF_MS } from "../model/tradingKeys";
import { Btn, Card, linkButton, linkButtonSm } from "../shell/kit";
import { When } from "../shell/live";

/**
 * What a proposal page says about the API wallet an approval is for, where
 * that wallet is one to trade with in Ashdex: who trades with it, whether
 * this browser holds its key, and once approved the way to Ashdex. The view
 * is `tradingCardView` (model/trading.ts); nothing here when it is "none".
 */
export function TradingCard({
	view,
	action,
	network,
	treasury,
	proposer,
	onChanged,
}: {
	view: TradingCardView;
	action: PlainObject;
	network: Network;
	treasury: string;
	/** Who proposed it, as the hl-tools server says; null when it does not. */
	proposer: string | null;
	/** The key changed here (handed over, removed): read it again. */
	onChanged: () => void;
}) {
	const [confirming, setConfirming] = useState(false);
	const origin = ashdexOrigin(network);
	if (view.kind === "none" || !origin) return null;
	const agent =
		typeof action.agentAddress === "string" ? action.agentAddress : "";
	const name =
		typeof action.agentName === "string"
			? agentNameParts(action.agentName).name
			: "";
	const plainLink = (
		<a
			href={ashdexTreasuryLink(origin, { network, treasury, agent })}
			target="_blank"
			rel="noopener noreferrer"
			className={`${linkButton} mt-3`}
		>
			{ASHDEX.trade}
			<ExternalLink className="size-3.5" aria-hidden />
		</a>
	);
	const removal = (
		<Link
			to="/multisig/propose"
			search={{ network, treasury, kind: "removeAgent", agent: name }}
			className={`${linkButtonSm} mt-3`}
		>
			{TRADING_CARD.proposeRemoval}
		</Link>
	);
	const body = (() => {
		switch (view.kind) {
			case "link":
				return (
					<>
						<p>{ASHDEX.approved}</p>
						{plainLink}
					</>
				);
			case "theirs":
				return (
					<p>
						{view.accepted
							? TRADING_CARD.theirsAccepted(proposer)
							: TRADING_CARD.theirsOpen(proposer)}
					</p>
				);
			case "held":
				return <p>{TRADING_CARD.held}</p>;
			case "lost":
				return (
					<>
						<p className="font-medium text-warning">{TRADING_CARD.lostTitle}</p>
						<p className="mt-1">{TRADING_CARD.lost}</p>
					</>
				);
			case "handoff": {
				const { key } = view;
				const handOver = () => {
					if (!key.privateKey) return;
					// built at the click: the key is never written into the page
					const url = ashdexHandoffLink(origin, {
						network,
						treasury,
						agent: key.address,
						privateKey: key.privateKey,
					});
					globalThis.open(url, "_blank", "noopener,noreferrer");
					void noteHandover(key.address).then(onChanged);
				};
				return (
					<>
						<p>{TRADING_CARD.handoff}</p>
						<div className="mt-3 flex flex-wrap items-center gap-2">
							<Btn data-handoff onClick={handOver}>
								{ASHDEX.trade}
								<ExternalLink className="size-3.5" aria-hidden />
							</Btn>
						</div>
						{key.handedOverAt !== null && (
							<p className="mt-2 text-xs">
								{TRADING_CARD.handedAt} <When at={key.handedOverAt} />.{" "}
								{TRADING_CARD.deletesAt} (
								<When at={key.handedOverAt + HELD_AFTER_HANDOFF_MS} />)
							</p>
						)}
						<div className="mt-3 text-xs">
							{confirming ? (
								<div className="flex flex-wrap items-center gap-2">
									<span>{TRADING_CARD.removeNote}</span>
									<Btn
										size="sm"
										variant="outline"
										onClick={() =>
											void removeTradingKey(key.address).then(() => {
												setConfirming(false);
												onChanged();
											})
										}
									>
										{TRADING_CARD.removeConfirm}
									</Btn>
									<Btn
										size="sm"
										variant="ghost"
										onClick={() => setConfirming(false)}
									>
										{TRADING_CARD.removeKeep}
									</Btn>
								</div>
							) : (
								<button
									type="button"
									onClick={() => setConfirming(true)}
									className="underline underline-offset-2"
								>
									{TRADING_CARD.removeNow}
								</button>
							)}
						</div>
					</>
				);
			}
			case "handed":
				return (
					<>
						<p>
							{TRADING_CARD.handedAt} <When at={view.at} />.{" "}
							{TRADING_CARD.handed}
						</p>
						<div className="flex flex-wrap gap-2">
							{plainLink}
							{removal}
						</div>
					</>
				);
			case "gone":
				return (
					<>
						<p>{TRADING_CARD.gone}</p>
						{removal}
					</>
				);
		}
	})();
	return (
		<Card title={TRADING_CARD.title}>
			<div
				data-trading={view.kind}
				className="text-[13px] text-muted-foreground"
			>
				{body}
				{name && (view.kind === "handoff" || view.kind === "held") ? (
					<p className="mt-3 font-mono text-xs text-subtle-foreground">
						{visibleText(name)} · {agent}
					</p>
				) : null}
			</div>
		</Card>
	);
}

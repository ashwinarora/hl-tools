import {
	type AccountMode,
	type AgentInfo,
	type Network,
	visibleText,
	withdrawalFrom,
} from "@hl-tools/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import {
	Field,
	Segmented,
	Select,
	TextArea,
	TextInput,
} from "#/components/hub/layout";
import { Callout } from "#/components/hub/status";
import { cn } from "#/lib/utils";
import {
	type ActionForm,
	AGENT_DAY_CHOICES,
	AGENT_EXPIRY,
	type AgentDays,
	modeTargetFor,
	type PocketChoice,
	REMOVE_AGENT,
	type Receiver,
} from "../model/actions";
import { API_WALLET_ACTS, API_WALLET_PROPOSE } from "../model/apiWallet";
import { ashdexOrigin } from "../model/ashdex";
import type { MaxAmount } from "../model/max";
import { modeLabel } from "../model/mode";
import { MODE_SWITCH, type ModeTarget } from "../model/modeSwitch";
import { RELAY_COPY } from "../model/relay/copy";
import type { CostLine } from "../model/send";
import { shortAddress } from "../model/stage";
import { fromNow } from "../model/time";
import { TRADING, type TradingFormKey } from "../model/trading";
import { usdcShown } from "../model/vault";
import { useNames, Who } from "../names/Names";
import { Help } from "../shell/Help";
import { useMax } from "./MaxButton";

export interface TokenOption {
	readonly index: number;
	readonly name: string;
	readonly tokenId: string;
}

/** What the treasury holds first, then every other token by name. Names repeat; the id tells them apart. */
function tokenGroups(
	tokens: readonly TokenOption[],
	held: readonly number[],
): { label: string; tokens: TokenOption[] }[] {
	const mine = tokens.filter((t) => held.includes(t.index));
	const rest = tokens
		.filter((t) => !held.includes(t.index))
		.sort((a, b) => a.name.localeCompare(b.name));
	return [
		{ label: "Held by this account", tokens: mine },
		{ label: "All spot tokens", tokens: rest },
	].filter((g) => g.tokens.length > 0);
}

const ADDRESS = /^0x[0-9a-f]{40}$/;

/**
 * Under the destination field: the treasury's nicknamed addresses to pick
 * from, and, once an address is typed or picked, who it is here. A nickname
 * is a label a signer typed: the whole address is shown with it, and that
 * address is what gets signed.
 */
function DestinationNames({
	value,
	onPick,
}: {
	value: string;
	onPick: (address: string) => void;
}) {
	const names = useNames();
	if (!names) return null;
	const typed = value.trim().toLowerCase();
	const known = ADDRESS.test(typed) ? names.of(typed) : null;
	const choices = [...names.all]
		// the treasury does not pay itself
		.filter(([address]) => address !== names.treasury && address !== typed)
		.sort((a, b) => a[1].name.localeCompare(b[1].name));
	return (
		<div className="mt-2 flex flex-col gap-2">
			{known && (
				<p className="rounded-md border border-border bg-surface-2 px-2.5 py-2 text-xs">
					<Who address={typed} full />
				</p>
			)}
			{choices.length > 0 && (
				<div className="flex flex-wrap items-center gap-1.5">
					<span className="text-xs text-subtle-foreground">
						{RELAY_COPY.nicknamePick}
					</span>
					{choices.map(([address, n]) => (
						<button
							key={address}
							type="button"
							onClick={() => onPick(address)}
							title={address}
							className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2 py-0.5 text-xs transition-colors hover:bg-surface-2"
						>
							<span className="font-medium">{n.name}</span>
							<span className="font-mono text-subtle-foreground">
								{shortAddress(address)}
							</span>
						</button>
					))}
				</div>
			)}
		</div>
	);
}

const COST_TONE: Record<CostLine["tone"], string> = {
	plain: "border-border bg-surface-2 text-muted-foreground",
	fee: "border-info/30 bg-info-soft text-foreground",
	warn: "border-warning/35 bg-warning-soft text-foreground",
	muted: "border-border bg-surface-2 text-subtle-foreground",
};

/** Under a destination: what sending to it costs (see the model's `costLine`). */
export function CostNote({ line }: { line: CostLine | null }) {
	if (!line) return null;
	return (
		<p
			aria-live="polite"
			data-cost={line.tone}
			className={cn(
				"mt-2 rounded-md border px-2.5 py-2 text-xs leading-relaxed",
				COST_TONE[line.tone],
			)}
		>
			{line.text}
			{(line.tone === "fee" || line.tone === "warn") && (
				<>
					{" "}
					<Help k="activationFee" />
				</>
			)}
		</p>
	);
}

/** One amber line per warning about what was typed into the field above. */
function FieldNotes({ texts }: { texts: readonly string[] }) {
	return texts.map((t) => (
		<p key={t} className="text-xs text-warning">
			{t}
		</p>
	));
}

/**
 * How long an API wallet acts: the usual choices at a click, or any whole
 * number of days up to 180 typed under "Other".
 */
function ExpiryField({
	value,
	onChange,
	error,
	notes,
	named,
}: {
	value: AgentDays;
	onChange: (v: AgentDays) => void;
	error: string | undefined;
	notes: readonly string[];
	named: boolean;
}) {
	const preset = (AGENT_DAY_CHOICES as readonly string[]).includes(value);
	const [other, setOther] = useState(!preset);
	const OTHER = "other";
	return (
		<Field
			label={AGENT_EXPIRY.label}
			error={error}
			hint={named ? AGENT_EXPIRY.hint : AGENT_EXPIRY.unnamed}
		>
			{named ? (
				<div className="space-y-2">
					<Segmented<string>
						label={AGENT_EXPIRY.label}
						value={other ? OTHER : value}
						onChange={(v) => {
							if (v === OTHER) {
								setOther(true);
								return;
							}
							setOther(false);
							onChange(v);
						}}
						options={[
							...AGENT_DAY_CHOICES.map((d) => ({
								value: d as string,
								label: AGENT_EXPIRY.day(d),
							})),
							{ value: OTHER, label: AGENT_EXPIRY.custom },
						]}
					/>
					{other ? (
						<div className="flex items-center gap-2 text-sm">
							<TextInput
								id="ms-agent-days"
								mono
								inputMode="numeric"
								className="w-24"
								value={value}
								onChange={(e) => onChange(e.target.value)}
								aria-invalid={!!error}
							/>
							<label htmlFor="ms-agent-days" className="text-muted-foreground">
								{AGENT_EXPIRY.customLabel.toLowerCase()}
							</label>
						</div>
					) : null}
				</div>
			) : null}
			<FieldNotes texts={notes} />
		</Field>
	);
}

/** Enable trading: the key this browser made for the signer, or why there is none yet. */
function TradingKeyField({ state }: { state: TradingFormKey | null }) {
	if (!state || state.kind === "making" || state.kind === "reading")
		return (
			<p className="text-sm text-muted-foreground">
				{state?.kind === "reading" ? TRADING.reading : TRADING.making}
			</p>
		);
	if (state.kind !== "ready")
		return (
			<p
				className={cn(
					"text-sm",
					state.kind === "failed" ? "text-danger" : "text-muted-foreground",
				)}
			>
				{state.kind === "connect"
					? TRADING.connect
					: state.kind === "not-signer"
						? TRADING.notSigner(state.wallet)
						: state.kind === "itself"
							? TRADING.itself
							: TRADING.failed}
			</p>
		);
	return (
		<>
			<Field label={TRADING.keyLabel} hint={TRADING.keyHint}>
				<p
					data-trading-key
					className="break-all rounded-md border border-border bg-surface-2 px-2.5 py-2 font-mono text-sm"
				>
					{state.key.address}
				</p>
			</Field>
			<Field label={TRADING.nameLabel} hint={TRADING.nameHint}>
				<p className="font-mono text-sm">{visibleText(state.key.name)}</p>
			</Field>
			{state.waiting[0] ? (
				<p className="text-xs text-warning">
					{TRADING.waiting}{" "}
					<Link
						to="/multisig/proposal"
						search={{ digest: state.waiting[0] }}
						className="font-medium underline underline-offset-2"
					>
						{TRADING.waitingLink}
					</Link>
				</p>
			) : null}
			<p className="text-xs text-muted-foreground">{TRADING.keep}</p>
		</>
	);
}

/** The inputs of the chosen action. Errors come from the model, keyed by field. */
export function ActionFields({
	form,
	set,
	error,
	notes,
	network,
	tokens,
	held,
	tokensLoading,
	tokensFailed,
	onRetryTokens,
	mode,
	receiver,
	cost,
	from,
	movable,
	agents,
	agentsFailed,
	modeFailed,
	now,
	max,
	treasury,
	trading = null,
}: {
	form: ActionForm;
	set: <K extends keyof ActionForm>(key: K, value: ActionForm[K]) => void;
	error: (field: keyof ActionForm) => string | undefined;
	/** Warnings about an address as it was typed, said under its field. */
	notes: (field: keyof ActionForm) => readonly string[];
	network: Network;
	tokens: readonly TokenOption[] | null;
	/** Token indexes the treasury holds, listed first: a network can have thousands. */
	held: readonly number[];
	tokensLoading: boolean;
	/** The token list could not be read: said, with a way to ask again (audit F-081). */
	tokensFailed: boolean;
	onRetryTokens: () => void;
	/** The treasury's account mode; null while it is not read. */
	mode: AccountMode | null;
	/** What is known about the destination; null while it is not. */
	receiver: Receiver | null;
	/** What sending to the destination costs. */
	cost: CostLine | null;
	/** The balance a USDC send is taken from, as the model resolved it. */
	from: PocketChoice;
	/** What can be moved now from each balance; null while not read. */
	movable: { readonly perps: string | null; readonly spotUsdc: string | null };
	/** The treasury's API wallets; null while they are not read. */
	agents: readonly AgentInfo[] | null;
	/** The read of the API wallets failed. */
	agentsFailed: boolean;
	/** The read of the account mode failed. */
	modeFailed: boolean;
	/** The page's clock, for what has expired. */
	now: number;
	/** The treasury the form is for. */
	treasury?: string | null;
	/** Enable trading: where the form stands with this browser's key. */
	trading?: TradingFormKey | null;
	/** The amount's Max (`model/max.ts`); null for a kind with no amount. */
	max: MaxAmount | null;
}) {
	const unified = mode?.kind === "unified";
	const expiry = (
		<ExpiryField
			value={form.agentDays}
			onChange={(v) => set("agentDays", v)}
			error={error("agentDays")}
			notes={notes("agentDays")}
			named={!!form.agentName.trim()}
		/>
	);
	const maxUi = useMax(max, form.amount, (a) => set("amount", a));
	const destination = (hint: ReactNode) => (
		<Field
			label="Destination"
			trailing={<Help k="nickname" />}
			htmlFor="ms-destination"
			error={error("destination")}
			hint={hint}
		>
			<TextInput
				id="ms-destination"
				mono
				value={form.destination}
				onChange={(e) => set("destination", e.target.value)}
				// kept as typed: its capitals are what the checksum warning reads
				onBlur={(e) => set("destination", e.target.value.trim())}
				placeholder="0x…"
				aria-invalid={!!error("destination")}
			/>
			<FieldNotes texts={notes("destination")} />
			<DestinationNames
				value={form.destination}
				onPick={(a) => set("destination", a)}
			/>
			<CostNote line={cost} />
		</Field>
	);
	const amount = (unit: string, hint: ReactNode) => (
		<Field
			label={`Amount (${unit})`}
			htmlFor="ms-amount"
			error={error("amount")}
			hint={hint}
			trailing={maxUi.button}
		>
			<TextInput
				id="ms-amount"
				mono
				inputMode="decimal"
				value={form.amount}
				onChange={(e) => set("amount", e.target.value)}
				placeholder="0.0"
				aria-invalid={!!error("amount")}
			/>
			{maxUi.line}
		</Field>
	);

	switch (form.kind) {
		case "sendUsdc":
			return (
				<>
					{destination(
						"Another Hyperliquid account. Not an exchange deposit address.",
					)}
					{/* the balance first: what can be sent, and Max, depend on it */}
					{!unified && (
						<Field
							label="Taken from"
							trailing={<Help k="pockets" />}
							hint="The balance of this treasury the payment leaves."
						>
							<Segmented<PocketChoice>
								label="Taken from"
								value={from}
								onChange={(v) => set("fromPocket", v)}
								options={[
									{
										value: "perps",
										label: `Perps${movable.perps !== null ? ` · ${usdcShown(movable.perps)} USDC` : ""}`,
									},
									{
										value: "spot",
										label: `Spot${movable.spotUsdc !== null ? ` · ${usdcShown(movable.spotUsdc)} USDC` : ""}`,
									},
								]}
							/>
						</Field>
					)}
					{amount(
						"USDC",
						unified
							? `Leaves this treasury's balance${movable.spotUsdc !== null ? ` (${movable.spotUsdc} USDC can be moved now)` : ""}. Written exactly as typed, never rounded.`
							: "Written exactly as typed, never rounded.",
					)}
					{receiver?.mode?.kind !== "unified" && (
						<Field
							label="Arrives in"
							hint="The balance of the receiver the payment lands in."
						>
							<Segmented<PocketChoice>
								label="Arrives in"
								value={form.toPocket}
								onChange={(v) => set("toPocket", v)}
								options={[
									{ value: "perps", label: "Their perps balance" },
									{ value: "spot", label: "Their spot balance" },
								]}
							/>
						</Field>
					)}
				</>
			);
		case "withdraw3":
			return (
				<>
					{destination(
						`The address that receives USDC on Arbitrum${network === "testnet" ? " Sepolia" : ""}. Whoever holds its key there controls the money: not a contract or an exchange that does not credit USDC on Arbitrum.`,
					)}
					{amount(
						"USDC",
						`${withdrawalFrom(mode) === "balance" ? "Leaves the treasury's one USDC balance" : "Leaves the perps balance"} through the bridge. The bridge keeps 1 USDC of this amount as its fee, so the destination receives 1 USDC less.`,
					)}
				</>
			);
		case "sendToken":
			return (
				<>
					{destination("Another Hyperliquid account.")}
					<Field
						label="Token"
						htmlFor="ms-token"
						error={error("token")}
						hint={
							tokensLoading ? (
								`Loading the spot tokens of ${network}…`
							) : tokensFailed ? (
								<span className="text-warning">
									The token list of {network} could not be read from
									Hyperliquid.{" "}
									<button
										type="button"
										onClick={onRetryTokens}
										className="underline underline-offset-2"
									>
										Try again
									</button>
								</span>
							) : (
								"The action carries the token as NAME:tokenId."
							)
						}
					>
						<Select
							id="ms-token"
							value={form.token}
							onChange={(e) => set("token", e.target.value)}
							aria-invalid={!!error("token")}
						>
							<option value="">Choose a token…</option>
							{tokenGroups(tokens ?? [], held).map((g) => (
								<optgroup key={g.label} label={g.label}>
									{g.tokens.map((t) => (
										<option key={t.tokenId} value={`${t.name}:${t.tokenId}`}>
											{t.name} · {t.tokenId.slice(0, 10)}…
										</option>
									))}
								</optgroup>
							))}
						</Select>
					</Field>
					{amount(
						form.token.split(":")[0] || "token",
						unified
							? "Leaves this treasury's balance and arrives in the receiver's spot balance."
							: "Leaves the spot balance and arrives in the receiver's spot balance.",
					)}
				</>
			);
		case "usdClassTransfer":
			return (
				<>
					<Field label="Direction">
						<Segmented
							label="Direction"
							value={form.toPerp}
							onChange={(v) => set("toPerp", v)}
							options={[
								{ value: "perp", label: "Spot → perps" },
								{ value: "spot", label: "Perps → spot" },
							]}
						/>
					</Field>
					{amount("USDC", "Stays inside this account.")}
				</>
			);
		case "approveAgent":
			if (form.trading)
				return (
					<>
						<Callout tone="warning" title={TRADING.whatTitle}>
							{TRADING.what}
						</Callout>
						<TradingKeyField state={trading} />
						{/* what the model says of the key and its name: a key of yours it replaces, a fourth name */}
						{trading?.kind === "ready" ? (
							<FieldNotes
								texts={[...notes("agentAddress"), ...notes("agentName")]}
							/>
						) : null}
						{trading?.kind === "ready" ? expiry : null}
					</>
				);
			return (
				<>
					<Callout tone="warning" title="One key will act for the treasury">
						{API_WALLET_ACTS} {API_WALLET_PROPOSE}
					</Callout>
					<Field
						label="API wallet address"
						htmlFor="ms-agent"
						error={error("agentAddress")}
						hint={TRADING.addressHint}
					>
						<TextInput
							id="ms-agent"
							mono
							value={form.agentAddress}
							onChange={(e) => set("agentAddress", e.target.value)}
							// kept as typed, like a destination
							onBlur={(e) => set("agentAddress", e.target.value.trim())}
							placeholder="0x…"
							aria-invalid={!!error("agentAddress")}
						/>
						<FieldNotes texts={notes("agentAddress")} />
						{!form.agentAddress.trim() && treasury && ashdexOrigin(network) ? (
							<p className="text-xs text-muted-foreground">
								<button
									type="button"
									onClick={() => {
										set("agentName", "");
										set("trading", true);
									}}
									className="font-medium text-brand underline underline-offset-2"
								>
									{TRADING.instead}
								</button>{" "}
								{TRADING.insteadHint}
							</p>
						) : null}
					</Field>
					<Field
						label="Name (optional)"
						htmlFor="ms-agent-name"
						error={error("agentName")}
						hint="A named API wallet sits beside others; the unnamed one replaces the previous unnamed one."
					>
						<TextInput
							id="ms-agent-name"
							value={form.agentName}
							onChange={(e) => set("agentName", e.target.value)}
							placeholder="trading-bot"
							aria-invalid={!!error("agentName")}
						/>
						<FieldNotes texts={notes("agentName")} />
					</Field>
					{expiry}
				</>
			);
		case "accountMode": {
			const target = modeTargetFor(form, mode);
			return (
				<>
					<p className="text-[13px] text-muted-foreground">
						{mode
							? MODE_SWITCH.now(modeLabel(mode).tag)
							: modeFailed
								? MODE_SWITCH.unread
								: MODE_SWITCH.reading}{" "}
						<Help k="accountMode" />
					</p>
					<Field label={MODE_SWITCH.label} error={error("toMode")}>
						<Segmented<ModeTarget>
							label={MODE_SWITCH.label}
							// nothing is lit while the treasury's own mode is not known
							value={(target ?? "") as ModeTarget}
							onChange={(v) => set("toMode", v)}
							options={[
								{ value: "unified", label: MODE_SWITCH.choice.unified },
								{ value: "manual", label: MODE_SWITCH.choice.manual },
							]}
						/>
					</Field>
					{target && (
						<p className="text-[13px] text-muted-foreground">
							{MODE_SWITCH.changes[target]}
						</p>
					)}
				</>
			);
		}
		case "removeAgent":
			return (
				<Field
					label="API wallet to remove"
					trailing={<Help k="apiWallet" />}
					error={error("removeAgent")}
					hint={
						<>
							{REMOVE_AGENT.what} {REMOVE_AGENT.oneAtATime}
						</>
					}
				>
					{agents === null ? (
						<p className="text-[13px] text-muted-foreground">
							{agentsFailed ? REMOVE_AGENT.unread : REMOVE_AGENT.reading}
						</p>
					) : agents.length === 0 ? (
						<p className="text-[13px] text-muted-foreground">
							{REMOVE_AGENT.none}
						</p>
					) : (
						<div
							role="radiogroup"
							aria-label="API wallet to remove"
							className="flex flex-col gap-1.5"
						>
							{agents.map((a) => {
								const on = form.removeAgent === a.name;
								return (
									// biome-ignore lint/a11y/useSemanticElements: the ARIA radio pattern on buttons, as in the hub's Segmented
									<button
										key={a.address}
										type="button"
										role="radio"
										aria-checked={on}
										onClick={() => set("removeAgent", a.name)}
										className={cn(
											"flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-md border px-3 py-2 text-left text-sm transition-colors",
											on
												? "border-brand bg-brand-soft"
												: "border-border-strong bg-surface hover:bg-surface-2",
										)}
									>
										<span className="font-semibold">
											{a.name ? visibleText(a.name) : "(unnamed)"}
										</span>
										<span
											className="font-mono text-xs text-muted-foreground"
											title={a.address}
										>
											{shortAddress(a.address)}
										</span>
										<span className="ml-auto text-xs text-subtle-foreground">
											{a.validUntil <= now
												? "expired"
												: `expires ${fromNow(a.validUntil, now)}`}
										</span>
									</button>
								);
							})}
						</div>
					)}
				</Field>
			);
		case "raw":
			return (
				<Field
					label="Action JSON"
					htmlFor="ms-raw"
					error={error("raw")}
					hint="For experts: paste the action as JSON (for example a sendAsset). This page fills in the network, the signing chain and the time."
				>
					<TextArea
						id="ms-raw"
						value={form.raw}
						onChange={(e) => set("raw", e.target.value)}
						rows={7}
						placeholder='{"type":"approveBuilderFee","maxFeeRate":"0.001%","builder":"0x…"}'
						aria-invalid={!!error("raw")}
						data-private
					/>
					{/* a send written by hand pays somebody too: the same line as under a destination */}
					<CostNote line={cost} />
				</Field>
			);
	}
}

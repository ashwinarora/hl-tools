import {
	type Address,
	createProposal,
	describeAction,
	fromPlain,
	type Issue,
	isZeroAddress,
	type Network,
	nonceWindow,
	ORDERED_ACTION_TYPES,
	orderFloor,
	otherStep,
	type Proposal,
	type ProposalPayload,
	prepareInnerAction,
	signProposal,
	stringifyJson,
	tieSteps,
	ZERO_ADDRESS,
} from "@hl-tools/core";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { FileSignature, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { CodeBlock } from "#/components/hub/CodeBlock";
import {
	EmptyState,
	Field,
	KeyValueGrid,
	Segmented,
	Select,
	TextArea,
	TextInput,
} from "#/components/hub/layout";
import { Callout, IssueList, NetworkBadge } from "#/components/hub/status";
import { AddressLine, short } from "#/components/tools/multisig/AddressLine";
import { FlagPill } from "#/components/tools/multisig/EnvelopeView";
import {
	type AccountTarget,
	ADDRESS_RE,
} from "#/components/tools/multisig/model";
import { errorMessage } from "#/hooks/useHyperliquid";
import { useNetworkHydrated } from "#/store/networkStore";
import { useReceiver } from "../live/useReceiver";
import { useSignerChecks } from "../live/useSignerChecks";
import { useStaking } from "../live/useStaking";
import { useTokenList } from "../live/useTokenList";
import { useVault, useVaultDetails, useVaults } from "../live/useVaults";
import {
	ACTION_KINDS,
	type ActionForm,
	type ActionKind,
	actionTypeOf,
	agentDaysOf,
	buildProposalInputs,
	DEFAULT_FORM,
	destinationOf,
	fieldOf,
	formFromProposal,
	sourcePocket,
} from "../model/actions";
import { ashdexOrigin } from "../model/ashdex";
import { isNonZero } from "../model/chain/columns";
import { type InnerChain, innerChain } from "../model/chains";
import { CHANGE } from "../model/change";
import {
	DRAFT_COPY,
	draftKey,
	formWorthKeeping,
	proposeDraftFor,
} from "../model/drafts";
import { likeWaiting } from "../model/duplicates";
import { listProposals, loadProposal, saveProposal } from "../model/history";
import { maxFor } from "../model/max";
import {
	DATED_AHEAD,
	describeWindow,
	type NonceMode,
	NUMBERED_AFTER,
	proposalNonce,
	WINDOW_EITHER,
} from "../model/nonce";
import { isOutcomeShare } from "../model/outcomes";
import { NUMBERED_HERE, RELAY_COPY } from "../model/relay/copy";
import { reproposeSource } from "../model/repropose";
import { isItself } from "../model/selfTreasury";
import { costLine, shownFlags, spotAvailable } from "../model/send";
import { toLookUp, waitingProposals, wantedSet } from "../model/signerSet";
import {
	CODE_COPY,
	isVaultAction,
	signingChainOf,
	signingNetwork,
} from "../model/signingNetwork";
import { notASigner, stillCounts } from "../model/stage";
import { isStakingKind, planStaking, STAKING } from "../model/staking";
import {
	done as doneToast,
	failed as failedToast,
	TOAST_LINES,
	TOAST_TITLES,
} from "../model/toasts";
import { TRADING, type TradingFormKey } from "../model/trading";
import { keyForForm, noteProposal } from "../model/tradingKeyStore";
import { storedState, validUntilOf } from "../model/tradingKeys";
import { linkTransport } from "../model/transport";
import {
	isVaultKind,
	kindOffered,
	planVault,
	VAULT,
	type VaultRead,
} from "../model/vault";
import { signerFailure } from "../model/walletErrors";
import { TreasuryNames, useNames } from "../names/Names";
import { Sentence } from "../names/Sentence";
import { CodePanel } from "../proposal/CodePanel";
import { LikeWaiting } from "../proposal/LikeWaiting";
import { shareMove } from "../relay/api";
import { useTreasuries } from "../relay/queries";
import { useRelay } from "../relay/useRelay";
import { Help } from "../shell/Help";
import {
	Btn,
	NetTag,
	Panel,
	SignsTag,
	StepTitle,
	backLink as shellBack,
} from "../shell/kit";
import { useNow } from "../shell/live";
import { notify } from "../shell/notify";
import { ShellPage } from "../shell/ShellPage";
import { Split } from "../shell/Split";
import { SwitchToSigner } from "../shell/SwitchToSigner";
import { useDraft } from "../shell/useDraft";
import { usePageNetwork } from "../shell/usePageNetwork";
import { useMounted } from "../shell/WalletBox";
import { TreasuryStrip } from "../TreasuryStrip";
import { useKnownProposals } from "../treasury/useKnownProposals";
import { useTreasuryNames } from "../treasuryName";
import { useLiveTreasuryState } from "../useTreasuryState";
import { useWalletSigner } from "../useWalletSigner";
import { ActionFields } from "./ActionFields";
import { ChangeSignersFields } from "./ChangeSignersFields";
import { StakingFields } from "./StakingFields";
import { VaultFields } from "./VaultFields";

/** Warnings said under the field they are about, not with the general notes. */
const FIELD_NOTES: ReadonlySet<string> = new Set([
	"address.checksum",
	"address.zero",
	"action.self_send",
	"withdraw.own_address",
	"agent.in_use",
	"agent.expiry_window",
	"agent.replaces",
	"agent.limit",
]);

/** Shown only once the user has tried to create: an untouched form is not an error. */
const REQUIRED = new Set(["field.required", "finaliser.required"]);

/** The kinds that can pay another account: a like proposal still waiting is said (decision D4). */
const PAYS: ReadonlySet<string> = new Set([
	"sendUsdc",
	"sendToken",
	"withdraw3",
	"raw",
]);

/** The field behind an input's id, for "required" said once the field was left. */
const FIELD_OF_ID: Readonly<Record<string, keyof ActionForm>> = {
	"ms-destination": "destination",
	"ms-amount": "amount",
	"ms-vault-amount": "amount",
	"ms-stake-amount": "amount",
	"ms-token": "token",
	"ms-agent": "agentAddress",
	"ms-agent-name": "agentName",
	"ms-finaliser": "finaliser",
	"ms-raw": "raw",
	"ms-vault": "vault",
};

const backLink =
	"inline-flex h-8 items-center rounded-md border border-border-strong bg-surface px-3 text-sm hover:bg-surface-2";

/**
 * The propose page. Its link names its network, so a reload shows the same
 * treasury whatever another tab did to the header in the meantime (see
 * `model/pageNetwork`). The form below is keyed by network and treasury:
 * another network is another proposal, and nothing typed or pre-filled is
 * carried across.
 */
export function ProposeScreen(props: {
	treasury?: string;
	supersedes?: string;
	/** The kind of action the form opens on, when a link asks for one. */
	kind?: string;
	/** For Remove API wallet: the wallet's name ("" is the one without a name). */
	agent?: string;
	/** For a vault form: the vault's address. */
	vault?: string;
	/** The network in the link; a link without one takes the header's and is rewritten. */
	network?: string;
	/** For Approve API wallet: the key, name and expiry a link from Ashdex fills in. */
	approve?: ApproveLink;
}) {
	const navigate = useNavigate();
	const page = usePageNetwork(props.network, (network) => {
		void navigate({
			to: "/multisig/propose",
			search: (s) => ({ ...s, network }),
			replace: true,
		});
	});
	return (
		<ProposeForm
			// a link that asks for another kind, or to re-propose another proposal,
			// starts a new form: the form on screen is always the one the link names
			// (and for a removal, another wallet: "remove A" then "remove B")
			// (and for a vault form, another vault)
			key={`${page.network}:${props.treasury ?? ""}:${props.kind ?? ""}:${props.supersedes ?? ""}:${props.agent === undefined ? "" : `agent=${props.agent}`}:${props.vault ?? ""}:${props.approve ? `approve=${props.approve.agentAddress}:${props.approve.agentName ?? ""}:${props.approve.agentDays ?? ""}` : ""}`}
			treasury={props.treasury}
			supersedes={props.supersedes}
			kind={props.kind}
			agent={props.agent}
			vault={props.vault}
			network={page.network}
			approve={props.approve}
		/>
	);
}

/** What a link from Ashdex fills in on Approve API wallet: all of it public. */
export interface ApproveLink {
	readonly agentAddress: string;
	readonly agentName?: string;
	readonly agentDays?: string;
}

/** The form a link opens: empty, or on the kind (and the API wallet or the vault) it asks for. */
function formForLink(
	kind?: string,
	agent?: string,
	vault?: string,
	approve?: ApproveLink,
): ActionForm {
	// the Signers card's "Convert back" opens the same form on that choice
	if (kind === "convertBack")
		return { ...DEFAULT_FORM, kind: "changeSigners", signers: "null" };
	// "Enable trading" is Approve API wallet with this browser's key, where Ashdex is linked
	if (kind === "trade")
		return { ...DEFAULT_FORM, kind: "approveAgent", trading: true };
	const named = ACTION_KINDS.find((k) => k.kind === kind)?.kind;
	// a vault form only where this copy of the app can sign what it makes
	const asked =
		named && kindOffered(named, signingNetwork() !== null) ? named : undefined;
	// the Overview's "Remove" names the wallet; without a name there is one to choose
	if (asked === "removeAgent")
		return { ...DEFAULT_FORM, kind: asked, removeAgent: agent ?? null };
	// a row of the Vaults tab names its vault; anything but an address is not taken
	if (asked && isVaultKind(asked) && vault && ADDRESS_RE.test(vault.trim()))
		return { ...DEFAULT_FORM, kind: asked, vault: vault.trim().toLowerCase() };
	// Ashdex made a key and asks the signers to approve it; anything but an address is not taken
	if (
		asked === "approveAgent" &&
		approve &&
		ADDRESS_RE.test(approve.agentAddress.trim())
	)
		return {
			...DEFAULT_FORM,
			kind: asked,
			agentAddress: approve.agentAddress.trim().toLowerCase(),
			agentName: approve.agentName?.trim() ?? "",
			agentDays: agentDaysOf(approve.agentDays) ?? DEFAULT_FORM.agentDays,
		};
	return asked ? { ...DEFAULT_FORM, kind: asked } : DEFAULT_FORM;
}

/**
 * Build a proposal for one treasury on one network: the action, who
 * finalises it, the chain signers sign under and how long they have. The
 * proposer can sign on the spot. Nothing is sent to Hyperliquid here.
 */
function ProposeForm({
	treasury,
	supersedes,
	kind,
	agent,
	vault,
	network,
	approve,
}: {
	treasury?: string;
	supersedes?: string;
	kind?: string;
	agent?: string;
	vault?: string;
	network: Network;
	approve?: ApproveLink;
}) {
	const hydrated = useNetworkHydrated();
	const navigate = useNavigate();
	const client = useQueryClient();
	const wallet = useWalletSigner();
	const [form, setForm] = useState<ActionForm>(() =>
		formForLink(kind, agent, vault, approve),
	);
	const [attempted, setAttempted] = useState(false);
	/** Fields the reader has been in and left: "required" is said for those only. */
	const [left, setLeft] = useState<ReadonlySet<keyof ActionForm>>(
		() => new Set(),
	);
	const leave = (e: React.FocusEvent) => {
		const field = FIELD_OF_ID[(e.target as HTMLElement).id];
		if (field && !left.has(field)) setLeft(new Set([...left, field]));
	};
	const [failure, setFailure] = useState<{
		title: string;
		issues: readonly Issue[];
	} | null>(null);
	// The preview hashes with a nonce taken when the page opened; the real one is taken on create.
	const [previewNow] = useState(() => Date.now());
	const mounted = useMounted();
	const [superseded, setSuperseded] = useState<Proposal | null>(null);
	// why a proposal named in the link was not used as the starting point
	const [notCopied, setNotCopied] = useState<string | null>(null);
	// "Create and sign" found the wallet without the signing network a vault action needs
	const [needsNetwork, setNeedsNetwork] = useState(false);
	const [addFailed, setAddFailed] = useState<string | null>(null);
	// the vault steps being signed right now, for the code each wallet prompt shows
	const [signingCodes, setSigningCodes] = useState<readonly ProposalPayload[]>(
		[],
	);

	const address =
		treasury && ADDRESS_RE.test(treasury)
			? (treasury.toLowerCase() as `0x${string}`)
			: null;

	// ---- what was filled in here before, kept in this browser (model/drafts.ts)
	const kept = useDraft(address ? draftKey("propose", network, address) : null);
	const [restoredAt, setRestoredAt] = useState<number | null>(null);
	// the form as of the last change, for a setter called twice in one tick
	const latest = useRef(form);
	useEffect(() => {
		latest.current = form;
	}, [form]);
	const touched = useRef(false);
	const restoreTried = useRef(false);
	// Once the stored drafts are read: put this treasury's back, unless the
	// link asks for something else or something was typed in the meantime.
	useEffect(() => {
		if (!kept.hydrated || restoreTried.current) return;
		restoreTried.current = true;
		if (touched.current) return;
		const stored = proposeDraftFor(kept.stored, {
			kind,
			supersedes,
			agent,
			vault,
			agentAddress: approve?.agentAddress,
		});
		if (!stored) return;
		if (!kindOffered(stored.form.kind, signingNetwork() !== null)) return;
		setForm(stored.form);
		setRestoredAt(stored.at);
	}, [kept.hydrated, kept.stored, kind, supersedes, agent, vault, approve]);

	const set = <K extends keyof ActionForm>(key: K, value: ActionForm[K]) => {
		touched.current = true;
		// another kind of action is another form: nothing in it was left empty yet
		if (key === "kind" && value !== latest.current.kind) {
			setAttempted(false);
			setLeft(new Set());
		}
		const next = { ...latest.current, [key]: value };
		latest.current = next;
		setForm((f) => ({ ...f, [key]: value }));
		// Written from the setter, a moment after typing stops, never from an
		// effect on the form: the wallet and the stored values arrive late, and
		// an effect would write the empty form over the draft.
		kept.save(formWorthKeeping(next) ? { form: next } : null);
	};
	const clearDraft = () => {
		kept.clear();
		touched.current = false;
		setRestoredAt(null);
		setForm(formForLink(kind, agent, vault, approve));
	};
	const target = useMemo<AccountTarget | null>(
		() => (hydrated && address ? { address, network } : null),
		[hydrated, address, network],
	);
	const state = useLiveTreasuryState(target);

	// Re-proposing: start from the action, finaliser and label of the proposal being replaced.
	useEffect(() => {
		// not before the stored network is restored: until then a link without a
		// network still shows the default one, and the source would be judged against that
		if (!supersedes || !hydrated) return;
		let cancelled = false;
		void loadProposal(supersedes)
			.then((r) => {
				const old = r.proposal;
				if (cancelled || !old || !address) return;
				// only ever from the same treasury on the same network
				const source = reproposeSource(old, network, address);
				if (!source.ok) {
					setNotCopied(source.text);
					return;
				}
				// a vault proposal, in a copy of the app that cannot sign one
				if (isVaultAction(old.payload) && signingNetwork() === null) {
					setNotCopied(CODE_COPY.absentBody);
					return;
				}
				setSuperseded(old);
				const fill = (fields: Partial<ActionForm>) =>
					setForm((f) => ({
						...f,
						...fields,
						finaliser: old.payload.outerSigner,
						title: old.meta.title ?? "",
						note: old.meta.note ?? "",
					}));
				// one step of a move: from its first step the form names the whole
				// move, where the other step is in this browser too; from its
				// second, only that step (`formFromProposal`)
				const other = otherStep(old);
				if (!other) {
					fill(formFromProposal(old, null));
					return;
				}
				return loadProposal(other).then((o) => {
					if (cancelled) return;
					fill(formFromProposal(old, o.proposal));
				});
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [supersedes, hydrated, network, address]);

	// both sends name their token by its id; Raw JSON is checked against it too
	const universe = useTokenList(
		network,
		hydrated &&
			(form.kind === "sendUsdc" ||
				form.kind === "sendToken" ||
				form.kind === "raw"),
	);

	// Hyperliquid carries out an account's sends and withdrawals only in the
	// order of their numbers, so a new one is numbered after every one on record
	// (one dated ahead yesterday is still ahead of the clock today).
	const actionType = actionTypeOf(form);
	const ordered =
		actionType !== null && ORDERED_ACTION_TYPES.includes(actionType);
	const known = useKnownProposals(
		network,
		(address ?? ZERO_ADDRESS) as Address,
		// a change of signers, and a switch of mode, say which waiting proposals
		// they touch; a payment, whether a like one is already waiting
		hydrated &&
			!!address &&
			(ordered ||
				PAYS.has(form.kind) ||
				form.kind === "changeSigners" ||
				form.kind === "accountMode"),
	);
	// a proposal that can never be carried out numbers nothing (audit F-103)
	const floor =
		ordered && actionType
			? orderFloor(
					actionType,
					known.proposals.filter((k) => stillCounts(k, previewNow)),
				)
			: null;
	const orderUnknown = ordered && known.state === "loading";

	// Who is being paid: new to Hyperliquid (the first send costs 1 USDC) or in
	// use, and which of its balances the money lands in.
	const lookup = useReceiver(network, hydrated ? destinationOf(form) : null);

	// An API wallet approval: is the address named already in use on Hyperliquid?
	const agentTyped = form.agentAddress.trim().toLowerCase();
	const agentLookup = useReceiver(
		network,
		hydrated && form.kind === "approveAgent" && ADDRESS_RE.test(agentTyped)
			? agentTyped
			: null,
	);

	// A change of signers: what Hyperliquid says about the addresses that would
	// be new, asked once each (the signers of now are signers already).
	const wantedSigners = useMemo(
		() =>
			form.kind === "changeSigners" && address && state.policy
				? toLookUp(
						wantedSet(form.signers, state.policy).entries,
						address,
						state.policy.authorizedUsers,
					)
				: NO_SIGNERS,
		[form.kind, form.signers, address, state.policy],
	);
	const signerLookups = useSignerChecks(network, wantedSigners);

	// Staking: what the treasury has in staking and the validators, read only
	// while one of the staking forms is open.
	const stakingOn = isStakingKind(form.kind);
	const now = useNow();
	const spotHype = spotAvailable(state.spot, "HYPE");
	const staking = useStaking(
		stakingOn ? target : null,
		{ stakes: true, validators: true },
		spotHype,
	);
	const stakingRead = stakingOn
		? {
				summary: staking.summary,
				delegations: staking.delegations,
				validators: staking.validators,
				spotAvailable: spotHype,
			}
		: undefined;
	const stakingPlan = isStakingKind(form.kind)
		? planStaking(
				{
					kind: form.kind,
					amount: form.amount,
					validator: form.validator,
					toValidator: form.toValidator,
				},
				stakingRead,
				network,
				now,
			)
		: null;

	// Vaults: the treasury's deposits and the vault the form names, read only
	// while one of the two vault forms is open.
	const vaultOn = isVaultKind(form.kind);
	const vaults = useVaults(vaultOn ? target : null);
	const vaultTyped = form.vault.trim().toLowerCase();
	const vaultAsked =
		vaultOn && hydrated && ADDRESS_RE.test(vaultTyped) ? vaultTyped : null;
	const vaultLookup = useVault(network, vaultAsked, address);
	// the names of the vaults the treasury has money in, for the list to pick from
	const vaultDetails = useVaultDetails(
		network,
		vaultOn && form.kind === "vaultWithdraw"
			? (vaults.deposits?.map((d) => d.vault) ?? [])
			: [],
		address,
	);
	const vaultNames = useMemo(() => {
		const names = new Map<string, string>();
		for (const [vault, l] of vaultDetails)
			if (l.kind === "vault") names.set(vault, l.vault.name);
		return names;
	}, [vaultDetails]);
	const vaultRead: VaultRead | undefined = vaultOn
		? {
				// undefined while it is on its way; null once the read has failed
				mode: !hydrated || state.modePending ? undefined : state.mode,
				perps: state.perp?.withdrawable ?? null,
				spot: spotAvailable(state.spot, "USDC"),
				deposits: vaults.deposits,
				vault: vaultLookup.lookup,
			}
		: undefined;
	const vaultPlan =
		isVaultKind(form.kind) && vaultRead
			? planVault(
					{ kind: form.kind, amount: form.amount, vault: form.vault },
					vaultRead,
					network,
					now,
					// when a proposal made now would close: a lockup that ends later stops it
					nonceWindow(proposalNonce(form.nonceMode, now, floor).nonce)
						.validUntil,
				)
			: null;
	// the Advanced fold opens by itself when what it holds is the reason the form says no
	const [advancedOpen, setAdvancedOpen] = useState(false);
	const windowMatters =
		vaultPlan?.issues?.some((i) => i.code === "vault.lockup_outlasts") ?? false;

	const chain = innerChain(network, form.chain);
	const context = (nonce: number) => ({
		network,
		multiSigUser: address ?? "",
		nonce,
		signatureChainId: chain.hex,
		tokens: universe.data?.tokens,
		balances: {
			perpWithdrawable: state.perp?.withdrawable,
			spot: state.spot ?? undefined,
		},
		// absent while it is on its way; null once the read has failed
		mode: !hydrated || state.modePending ? undefined : state.mode,
		receiver: lookup.receiver,
		agent: agentLookup.receiver,
		// absent while they are on their way; null once the read has failed
		agents: state.agents ?? (state.agentsError ? null : undefined),
		// what a switch back to a manual account is refused for
		open: {
			positions: state.live.perp?.positions.length ?? null,
			orders: state.live.openOrders?.length ?? null,
		},
		waiting:
			form.kind === "accountMode" || form.kind === "withdraw3"
				? waitingProposals(known.proposals, now).map((k) => ({
						action: k.action,
						title: k.title,
					}))
				: undefined,
		signerChecks: signerLookups.checks,
		createdBy: wallet.address,
		supersedes: superseded?.digest ?? null,
		policyAtCreation: state.policy,
		staking: stakingRead,
		vault: vaultRead,
		now,
	});
	const numbered = proposalNonce(form.nonceMode, previewNow, floor);
	const previewNonce = numbered.nonce;
	// one proposal, or the two steps of a staking move
	const drafts = buildProposalInputs(form, context(previewNonce));
	const draft = {
		input: drafts.inputs?.[0] ?? null,
		action: drafts.actions[0] ?? null,
		sketch: drafts.sketch,
		issues: drafts.issues,
	};
	const previews = drafts.inputs?.map((input) =>
		createProposal(input, { now: previewNow }),
	);
	// the same payment proposed twice is paid twice: say so when one is still waiting
	const like =
		draft.action && address
			? likeWaiting(draft.action, known.proposals, { self: address, now })
			: null;
	// The canonical action and its risk flags do not depend on the finaliser, so show them
	// as soon as the action itself builds.
	const prepared = draft.action
		? prepareInnerAction(draft.action, network, previewNonce)
		: null;
	const second = drafts.actions[1]
		? prepareInnerAction(drafts.actions[1], network, previewNonce + 1)
		: null;
	const issues = [
		...draft.issues,
		...(previews
			? previews.flatMap((p) => p.issues)
			: [...(prepared?.issues ?? []), ...(second?.issues ?? [])]),
	].filter(
		// the same note about both steps is said once
		(i, n, all) =>
			all.findIndex((x) => x.code === i.code && x.message === i.message) === n,
	);
	const error = (field: keyof ActionForm) =>
		issues.find(
			(i) =>
				i.severity === "error" &&
				fieldOf(i) === field &&
				(attempted || left.has(field) || !REQUIRED.has(i.code)),
		)?.message;
	// warnings about an address as it was typed stand under its field, where the typo is
	const notes = (field: keyof ActionForm) =>
		issues
			.filter(
				(i) =>
					i.severity === "warning" &&
					FIELD_NOTES.has(i.code) &&
					fieldOf(i) === field,
			)
			.map((i) => i.message);
	// what stops Create, in the form's own sentences
	const blockers = [
		...new Set(
			issues.filter((i) => i.severity === "error").map((i) => i.message),
		),
	];
	// a staking form says its own amber lines, next to the steps they are about
	const saidByForm = new Set(
		[...(stakingPlan?.issues ?? []), ...(vaultPlan?.issues ?? [])]
			.filter((i) => i.severity === "warning")
			.map((i) => i.code),
	);
	const otherIssues = issues.filter(
		(i) =>
			(i.severity !== "error" || fieldOf(i) === null) &&
			// Raw JSON has no field to put a note under: its notes join the others
			(form.kind === "raw" || !FIELD_NOTES.has(i.code)) &&
			!saidByForm.has(i.code),
	);
	const action = prepared?.action ?? null;
	const described = action ? describeAction(action, { network }) : null;
	const secondAction = second?.action ?? null;
	const twoSteps = drafts.actions.length === 2;
	const secondDescribed = secondAction
		? describeAction(secondAction, { network })
		: null;
	const flags = shownFlags(
		prepared?.flags ?? [],
		prepared?.action ?? null,
		address ?? "",
	);
	const unified = state.mode?.kind === "unified";
	const movable = {
		perps: state.perp?.withdrawable ?? null,
		spotUsdc: spotAvailable(state.spot, "USDC"),
	};
	const cost =
		// To the treasury itself, or to the zero address, there is no receiver to
		// describe: the note under the field says what it is.
		lookup.state === "idle" ||
		destinationOf(form) === address ||
		destinationOf(form) === ZERO_ADDRESS
			? null
			: costLine({
					action: draft.sketch,
					receiver: lookup.state === "loading" ? "loading" : lookup.receiver,
					mode: state.mode,
					perpsUsdc: movable.perps,
					spot: state.spot,
				});
	// The Max of the amount field: worked out in the model from what the page
	// has read, never by arithmetic here.
	const tokenId = form.token.split(":")[1] ?? "";
	const coin = form.token.split(":")[0] ?? "";
	const tokenInfo = universe.data?.tokens.find((t) => t.tokenId === tokenId);
	const vaultInfo =
		vaultLookup.lookup?.kind === "vault" &&
		vaultLookup.lookup.vault.address === vaultTyped
			? vaultLookup.lookup.vault
			: null;
	const amountMax = maxFor(form, {
		modeKnown: hydrated && !state.modePending && !!state.mode,
		unified,
		perps: movable.perps,
		spotUsdc: movable.spotUsdc,
		from: sourcePocket(form, context(previewNonce)),
		receiver:
			lookup.state === "idle"
				? null
				: lookup.state === "loading"
					? "loading"
					: lookup.state === "failed"
						? "failed"
						: (lookup.receiver?.status ?? null),
		token:
			form.kind === "sendToken" && coin
				? {
						coin,
						available: spotAvailable(state.spot, coin),
						decimals: tokenInfo?.weiDecimals ?? null,
					}
				: null,
		maxWithdrawable: vaultInfo?.maxWithdrawable ?? null,
		staking: {
			spot: spotHype,
			undelegated: staking.summary?.undelegated ?? null,
			delegations: staking.delegations,
		},
	});
	// what Hyperliquid releases from each vault the treasury has money in
	const releasable = new Map<string, string>();
	for (const [vault, l] of vaultDetails)
		if (l.kind === "vault" && l.vault.maxWithdrawable !== null)
			releasable.set(vault, l.vault.maxWithdrawable);
	// a unified treasury has one balance: nothing to move between perps and spot
	// a vault action is signed as a code: without the signing network this copy cannot sign one
	const canSignCodes = signingNetwork() !== null;
	const ashdex = ashdexOrigin(network) !== null;
	const kinds = ACTION_KINDS.filter(
		(k) =>
			!(unified && k.kind === "usdClassTransfer") &&
			!(k.group === "vault" && !canSignCodes),
	);
	// the three staking forms are one entry here, and so are the two vault
	// forms; the choice between them is inside
	const choices = kinds.flatMap((k) =>
		k.group === "staking"
			? k.kind === "stake"
				? [{ value: "staking", label: STAKING.label }]
				: []
			: k.group === "vault"
				? k.kind === "vaultDeposit"
					? [{ value: "vault", label: VAULT.label }]
					: []
				: k.kind === "changeSigners"
					? // converting back is the same action with no signers: its own choice here
						[
							{ value: k.kind as string, label: k.label },
							{ value: "convertBack", label: CHANGE.backChoice },
						]
					: k.kind === "approveAgent" && ashdex
						? // so is trading with a key of one's own: its own choice, before the plain one
							[
								{ value: "trade", label: TRADING.choice },
								{ value: k.kind as string, label: k.label },
							]
						: [{ value: k.kind as string, label: k.label }],
	);
	const tradingOn = form.kind === "approveAgent" && form.trading && ashdex;
	const converting =
		form.kind === "changeSigners" && form.signers.trim() === "null";
	const window = describeWindow(previewNonce, previewNow);

	// With the relay in use and this wallet in its copy of the signer list, a new
	// proposal is shared as it is created.
	const relay = useRelay();
	const { rows: listed } = useTreasuries();
	const nameOf = useTreasuryNames();
	const inList = listed.some(
		(t) => t.network === network && t.address === address,
	);
	const sharing =
		!!relay.wallet &&
		listed.some(
			(t) =>
				t.network === network &&
				t.address === address &&
				t.frozenAt === null &&
				t.signers.includes(relay.wallet as Address),
		);

	const me = wallet.address?.toLowerCase() ?? null;
	const iAmSigner =
		me !== null && !!state.policy?.authorizedUsers.some((a) => a === me);
	const ready = state.isMultiSig === true;
	// the wallet is the treasury account itself: it can draft, never sign
	const itself = ready && isItself(me, address);

	// Enable trading: this browser's key for this signer, made once and found again
	const [tradingKey, setTradingKey] = useState<TradingFormKey | null>(null);
	const wantsKey = form.kind === "approveAgent" && form.trading && ashdex;
	const keyFor =
		wantsKey && iAmSigner && address && me
			? `${network}:${address}:${me}`
			: null;
	useEffect(() => {
		if (!wantsKey) return setTradingKey(null);
		if (!me) return setTradingKey({ kind: "connect" });
		if (!ready || !state.policy) return setTradingKey({ kind: "reading" });
		if (itself) return setTradingKey({ kind: "itself" });
		if (!iAmSigner) return setTradingKey({ kind: "not-signer", wallet: me });
	}, [wantsKey, me, ready, state.policy, itself, iAmSigner]);
	useEffect(() => {
		if (!keyFor || !address || !me) return;
		let gone = false;
		setTradingKey({ kind: "making" });
		void keyForForm({ network, treasury: address, signer: me })
			.then(async (key) => {
				const now = Date.now();
				const held = await listProposals().catch(() => []);
				const open = new Set(
					held
						.filter((p) => storedState(p, now) === "open")
						.map((p) => p.digest),
				);
				if (gone) return;
				setTradingKey({
					kind: "ready",
					key,
					waiting: key.digests.filter((d) => open.has(d)),
				});
			})
			.catch(() => {
				if (!gone) setTradingKey({ kind: "failed" });
			});
		return () => {
			gone = true;
		};
	}, [keyFor, network, address, me]);
	// the form carries the key's public half, whatever a draft put back: never typed, never the key
	const shownKey = tradingKey?.kind === "ready" ? tradingKey.key : null;
	useEffect(() => {
		if (!shownKey || !form.trading) return;
		if (
			form.agentAddress === shownKey.address &&
			form.agentName === shownKey.name
		)
			return;
		setForm((f) => ({
			...f,
			agentAddress: shownKey.address,
			agentName: shownKey.name,
		}));
	}, [shownKey, form.trading, form.agentAddress, form.agentName]);
	// a trading form proposes only the key this browser holds, and only once it is shown
	const tradingUnready =
		form.kind === "approveAgent" &&
		form.trading &&
		(tradingKey?.kind !== "ready" ||
			form.agentAddress !== tradingKey.key.address);

	// One proposal per press: a second click before the first has finished
	// (a double click, a stuck button) would otherwise make a second proposal.
	const creating = useRef(false);
	const [busyCreating, setBusyCreating] = useState(false);
	const create = async (sign: boolean) => {
		if (creating.current) return;
		creating.current = true;
		setBusyCreating(true);
		try {
			await createOnce(sign);
		} finally {
			creating.current = false;
			setBusyCreating(false);
		}
	};
	const createOnce = async (sign: boolean) => {
		// on the page and in a toast: the button may be far below what it says
		const fail = (f: { title: string; issues: readonly Issue[] }) => {
			setFailure(f);
			notify(failedToast(f.title, f.issues));
		};
		setAttempted(true);
		setFailure(null);
		setSigningCodes([]);
		const now = Date.now();
		const fresh = buildProposalInputs(
			form,
			context(proposalNonce(form.nonceMode, now, floor).nonce),
		);
		if (!fresh.inputs) return;
		const created = fresh.inputs.map((input) => createProposal(input, { now }));
		const made = created.flatMap((c) => (c.proposal ? [c.proposal] : []));
		if (made.length !== created.length) {
			fail({
				title: "The proposal could not be created",
				issues: created.flatMap((c) => c.issues),
			});
			return;
		}
		// the two steps of a move name each other, so every page shows them as one
		const [one, two] = made;
		let proposals: Proposal[] = one && two ? [...tieSteps(one, two)] : made;
		if (sign) {
			setNeedsNetwork(false);
			// A vault step is signed as a code, and its number is fixed only now:
			// the code goes on the page before the wallet is asked, to compare.
			setSigningCodes(
				proposals.filter((p) => p.meta.kind === "l1").map((p) => p.payload),
			);
			// one wallet prompt for each step; nothing is created unless all are signed
			const signedAll: Proposal[] = [];
			for (const proposal of proposals) {
				// Each step under its own network: a readable action under the
				// chain it names, a vault action (a code) under the signing network.
				const under = signingChainOf(proposal.payload.action)?.hex ?? chain.hex;
				const got = await wallet.signerFor(under);
				if (!got.ok) {
					// not a failure: the wallet has to be given the signing network first
					if (got.needsNetwork) setNeedsNetwork(true);
					else
						fail({
							title: "The wallet did not sign",
							issues: [
								{ code: "wallet", severity: "error", message: got.error },
							],
						});
					return;
				}
				const signed = await signProposal(proposal, got.signer, {
					expectedSigner: wallet.address ?? undefined,
				});
				if (!signed.signature) {
					fail({
						title: "The wallet did not sign",
						issues: signerFailure(signed.issues, "Nothing was created."),
					});
					return;
				}
				signedAll.push({ ...proposal, signatures: [signed.signature] });
			}
			proposals = signedAll;
		}
		const first = proposals[0];
		if (!first) return;
		try {
			const saved: Proposal[] = [];
			for (const proposal of proposals)
				saved.push((await saveProposal(proposal)).proposal);
			// the trading key now waits for this proposal (it is deleted once nothing can approve it)
			const tradingFirst = saved[0];
			if (tradingFirst?.meta.trading) {
				const action = tradingFirst.payload.action as {
					agentAddress?: unknown;
					agentName?: unknown;
				};
				await noteProposal(
					String(action.agentAddress),
					tradingFirst.digest,
					validUntilOf(String(action.agentName)),
				);
			}
			// it is a proposal now: nothing half-filled is left to keep
			kept.clear();
			await client.invalidateQueries({ queryKey: ["multisig-proposals"] });
			// Signed in and listed as a signer on the relay: co-signers see it at once.
			// A relay failure does not undo the proposal; its page says "only in this
			// browser" and offers to share it again.
			if (sharing && relay.client && relay.wallet) {
				// both steps of a move in one write: the relay takes both or neither
				await shareMove(relay.client, relay.wallet, saved);
				void client.invalidateQueries({ queryKey: ["relay", relay.wallet] });
			}
			notify(
				doneToast(
					TOAST_TITLES.created,
					sign ? TOAST_LINES.signedOnly : undefined,
				),
			);
			void navigate({
				to: "/multisig/proposal",
				search: { digest: (saved[0] ?? first).digest },
			});
		} catch (e) {
			// No history in this browser: carry the document to the proposal page in the link itself.
			const url = linkTransport(() => globalThis.location.origin).publish(
				first,
				proposals.slice(1),
			).url;
			if (url) globalThis.location.assign(url);
			else
				fail({
					title: "The proposal could not be kept",
					issues: [
						{ code: "history", severity: "error", message: errorMessage(e) },
					],
				});
		}
	};

	if (!address) {
		return (
			<ShellPage title="Propose an action" meta={<SignsTag />}>
				<EmptyState
					icon={FileSignature}
					title="Choose the treasury first"
					description="A proposal is made for one multi-sig account. Enter its address on the start page."
					action={
						<Link to="/multisig/open" className={backLink}>
							Back to the start
						</Link>
					}
				/>
			</ShellPage>
		);
	}

	return (
		<TreasuryNames
			network={network}
			treasury={(address ?? ZERO) as Address}
			signers={state.policy?.authorizedUsers ?? NO_SIGNERS}
		>
			<ShellPage
				title="Propose an action"
				back={
					inList ? (
						<Link
							to="/multisig/t/$network/$address"
							params={{ network, address }}
							className={shellBack}
						>
							◂ {nameOf(network, address as Address)}
						</Link>
					) : (
						<Link to="/multisig/open" className={shellBack}>
							◂ Open or start
						</Link>
					)
				}
				meta={
					<>
						<span className={inList ? undefined : "font-mono"} title={address}>
							{inList ? nameOf(network, address as Address) : short(address)}
						</span>
						{hydrated && <NetTag network={network} />}
						{state.policy && state.policy.authorizedUsers.length > 0 && (
							<span>
								{state.policy.threshold} of{" "}
								{state.policy.authorizedUsers.length} signers
							</span>
						)}
						<SignsTag />
					</>
				}
			>
				{/* biome-ignore lint/a11y/noStaticElementInteractions: it only notes which field was left, for its messages */}
				<div className="contents" onBlur={leave}>
					<div className="flex flex-col gap-4">
						<TreasuryStrip state={state} wallet={wallet.address} />
						{notCopied && (
							<Callout tone="warning" title="Not proposing it again">
								{notCopied}
							</Callout>
						)}
						{superseded && (
							<Callout tone="info" title="Proposing it again">
								Started from the proposal {short(superseded.digest)}. This is a
								new proposal with a new number: signatures do not carry over.
							</Callout>
						)}
						<Split
							from="xl"
							main={
								<>
									<Panel
										title={<StepTitle n={1}>Action</StepTitle>}
										description={
											stakingOn
												? "HYPE between spot, the staking balance and a validator."
												: vaultOn
													? "USDC into a vault, or back out of one."
													: converting
														? // its own line, not Change signers' (audit F-079)
															CHANGE.backDescription
														: tradingOn
															? TRADING.description
															: ACTION_KINDS.find((k) => k.kind === form.kind)
																	?.description
										}
									>
										<div className="space-y-4">
											{restoredAt !== null && (
												<p
													data-draft
													className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-surface-2 px-2.5 py-2 text-xs text-muted-foreground"
												>
													<span>{DRAFT_COPY.restored(restoredAt, now)}</span>
													<button
														type="button"
														onClick={clearDraft}
														className="font-medium text-foreground underline underline-offset-2"
													>
														{DRAFT_COPY.clear}
													</button>
												</p>
											)}
											<Segmented<string>
												label="Action"
												value={
													stakingOn
														? "staking"
														: vaultOn
															? "vault"
															: converting
																? "convertBack"
																: tradingOn
																	? "trade"
																	: form.kind
												}
												onChange={(v) => {
													set(
														"kind",
														v === "staking"
															? "stake"
															: v === "vault"
																? "vaultDeposit"
																: v === "convertBack"
																	? "changeSigners"
																	: v === "trade"
																		? "approveAgent"
																		: (v as ActionKind),
													);
													// the signers field says which of the two it is
													if (v === "convertBack") set("signers", "null");
													else if (converting) set("signers", "");
													// and so does `trading`: the key's address and name are not typed
													if (v === "trade") {
														set("trading", true);
														set("agentName", "");
													} else if (form.trading) {
														set("trading", false);
														set("agentAddress", "");
														set("agentName", "");
													}
												}}
												options={choices}
											/>
											{vaultOn && vaultPlan ? (
												<VaultFields
													form={form}
													set={set}
													error={error}
													network={network}
													vaults={vaults}
													lookup={vaultLookup.lookup}
													lookupLoading={vaultLookup.loading}
													names={vaultNames}
													movable={movable}
													unified={unified}
													plan={vaultPlan}
													now={now}
													max={amountMax}
													releasable={releasable}
												/>
											) : stakingPlan ? (
												<StakingFields
													form={form}
													set={set}
													error={error}
													network={network}
													staking={staking}
													spotAvailable={spotHype}
													plan={stakingPlan}
													now={now}
													max={amountMax}
												/>
											) : form.kind === "changeSigners" ? (
												<ChangeSignersFields
													signers={form.signers}
													onChange={(v) => set("signers", v)}
													current={state.policy}
													treasury={address as Address}
													checks={signerLookups.checks}
													recheck={signerLookups.recheck}
													me={me}
													finaliser={form.finaliser}
													known={known.proposals}
													knownState={known.state}
													relayInUse={relay.mode === "on"}
													agents={state.agents}
												/>
											) : (
												<ActionFields
													form={form}
													set={set}
													error={error}
													notes={notes}
													network={network}
													tokens={universe.data?.tokens ?? null}
													held={
														state.spot
															?.filter(
																(b) => isNonZero(b.total) && !isOutcomeShare(b),
															)
															.map((b) => b.token)
															.filter((t): t is number => t !== null) ?? []
													}
													tokensLoading={universe.isFetching}
													tokensFailed={universe.isError && !universe.data}
													onRetryTokens={() => void universe.refetch()}
													mode={state.mode}
													receiver={lookup.receiver}
													cost={cost}
													from={sourcePocket(form, context(previewNonce))}
													movable={movable}
													agents={state.agents}
													agentsFailed={!!state.agentsError}
													treasury={address}
													trading={tradingOn ? tradingKey : null}
													modeFailed={state.modeFailed}
													now={now}
													max={amountMax}
												/>
											)}
										</div>
									</Panel>
									<Panel
										title={<StepTitle n={2}>Signing</StepTitle>}
										description="Fixed when the proposal is created: every signer signs exactly this."
									>
										{/* who finalises across the panel; the two signing choices side by side under it */}
										<div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-x-6">
											<Field
												className="md:col-span-2"
												label="Who finalises this?"
												trailing={<Help k="finaliser" />}
												htmlFor="ms-finaliser"
												error={error("finaliser")}
												hint="The signer who sends it to Hyperliquid once enough have signed. Only this wallet can send it. Pick someone who will be around before the window closes."
											>
												<Select
													id="ms-finaliser"
													value={form.finaliser}
													onChange={(e) => set("finaliser", e.target.value)}
													aria-invalid={!!error("finaliser")}
													disabled={!state.policy}
												>
													<option value="">Choose a signer…</option>
													<SignerOptions
														signers={
															state.policy?.authorizedUsers ?? NO_SIGNERS
														}
														me={me}
													/>
												</Select>
											</Field>
											{/* fixed defaults most never change: folded, with the choice in its title */}
											<details
												className="group md:col-span-2"
												open={advancedOpen || windowMatters}
												onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
											>
												<summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-[13px] font-medium text-muted-foreground hover:text-foreground sm:min-h-0 [&::-webkit-details-marker]:hidden">
													<span aria-hidden className="group-open:hidden">
														▸
													</span>
													<span
														aria-hidden
														className="hidden group-open:inline"
													>
														▾
													</span>
													Advanced
													<span className="font-normal text-subtle-foreground">
														· {vaultOn ? "finaliser signs for" : "signed for"}{" "}
														{chain.label} ·{" "}
														{form.nonceMode === "extended"
															? "3 days"
															: "2 days"}{" "}
														to sign
													</span>
												</summary>
												<div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-x-6">
													<Field
														// a vault action is signed as a code: the choice is for what the finaliser signs
														label={
															vaultOn
																? CODE_COPY.chainLabel
																: "Signers sign under"
														}
														trailing={<Help k="signingChain" />}
														hint={
															<>
																{vaultOn
																	? CODE_COPY.chainHint(
																			chain.label,
																			vaultPlan?.steps?.length === 2,
																		)
																	: `Signed for ${chain.label}. Your wallet may ask to switch to it. Nothing is sent or paid there.`}
																<span className="mt-0.5 block font-mono text-subtle-foreground">
																	{/* jargon: the exact values, for experts */}
																	Technical: EIP-712 chain {chain.hex} (
																	{chain.id})
																</span>
															</>
														}
													>
														<Segmented<InnerChain>
															label="Signing chain"
															value={form.chain}
															onChange={(v) => set("chain", v)}
															options={[
																{
																	value: "hyperevm",
																	label: innerChain(network, "hyperevm").label,
																},
																{
																	value: "arbitrum",
																	label: innerChain(network, "arbitrum").label,
																},
															]}
														/>
													</Field>
													<Field
														label="Signing window"
														trailing={<Help k="signingWindow" />}
														// The moment in the reader's own time, like everywhere in the
														// section, and so only once the page runs in the browser: the
														// server has another clock and another way of writing a date,
														// and React would have to throw its copy of the form away.
														hint={
															<>
																If created now:{" "}
																{hydrated ? (
																	<Sentence parts={window.parts} />
																) : (
																	"…"
																)}
																. {WINDOW_EITHER}
																{numbered.raised ? ` ${NUMBERED_AFTER}` : ""}
																{actionType === "usdSend" &&
																form.nonceMode === "extended"
																	? ` ${DATED_AHEAD}`
																	: ""}
															</>
														}
													>
														<Segmented<NonceMode>
															label="Signing window"
															value={form.nonceMode}
															onChange={(v) => set("nonceMode", v)}
															options={[
																{ value: "now", label: "2 days" },
																{ value: "extended", label: "3 days" },
															]}
														/>
													</Field>
												</div>
											</details>
										</div>
									</Panel>
									<Panel
										title={<StepTitle n={3}>Label</StepTitle>}
										description="Unsigned: it travels with the document so signers know what this is, and anyone holding the document can change it."
									>
										<div className="space-y-4">
											<Field label="Title" htmlFor="ms-title">
												<TextInput
													id="ms-title"
													value={form.title}
													onChange={(e) => set("title", e.target.value)}
													placeholder="October contributor payout"
												/>
											</Field>
											<Field label="Note" htmlFor="ms-note">
												<TextArea
													id="ms-note"
													mono={false}
													className="min-h-16"
													rows={2}
													value={form.note}
													onChange={(e) => set("note", e.target.value)}
												/>
											</Field>
										</div>
									</Panel>
								</>
							}
							side={
								<>
									<Panel
										title={
											<span className="flex items-center gap-2">
												Preview <NetworkBadge network={network} />
											</span>
										}
										description="What every signer will sign."
										bodyClassName="p-3.5"
									>
										{/* once in the browser: the preview counts from the moment the
										page opened (its number, signing window, an API wallet's
										expiry), which the server's clock does not share */}
										{mounted && action && described ? (
											<div className="space-y-3">
												<div>
													{secondDescribed && (
														<p className="mb-1 text-xs text-muted-foreground">
															Two proposals, signed together and sent one after
															the other. Step 1:
														</p>
													)}
													<p className="text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">
														{described.headline}
													</p>
													{described.lines.length > 0 && (
														// what the proposal's page will say under the headline:
														// which balance it leaves, where it arrives
														<ul className="mt-1 space-y-0.5 text-[13px] text-muted-foreground">
															{described.lines.map((line) => (
																<li
																	key={line}
																	className="[overflow-wrap:anywhere]"
																>
																	{line}
																</li>
															))}
														</ul>
													)}
													{secondDescribed && (
														<>
															<p className="mt-3 mb-1 text-xs text-muted-foreground">
																Step 2:
															</p>
															<p className="text-[15px] font-medium leading-snug [overflow-wrap:anywhere]">
																{secondDescribed.headline}
															</p>
															<ul className="mt-1 space-y-0.5 text-[13px] text-muted-foreground">
																{secondDescribed.lines.map((line) => (
																	<li
																		key={line}
																		className="[overflow-wrap:anywhere]"
																	>
																		{line}
																	</li>
																))}
															</ul>
														</>
													)}
													<div className="mt-2 flex flex-wrap gap-2">
														{flags.map((f) => (
															<FlagPill key={f} flag={f} />
														))}
													</div>
												</div>
												<KeyValueGrid
													columns={2}
													// beside the form: the two addresses across the column, the
													// chain and the window side by side under them
													className="gap-y-2 xl:[&>div:nth-child(-n+2)]:col-span-2"
													items={[
														{
															label: "From (multi-sig user)",
															value: (
																<AddressLine
																	address={address}
																	network={network}
																/>
															),
														},
														{
															label: "Finaliser",
															value: ADDRESS_RE.test(form.finaliser) ? (
																<AddressLine
																	address={form.finaliser}
																	network={network}
																/>
															) : (
																"not chosen"
															),
														},
														{
															label: vaultOn
																? CODE_COPY.chainLabel
																: "Signers sign under",
															value: `${chain.label} · ${chain.hex}`,
															mono: true,
														},
														{
															label: "Signing window",
															value: <Sentence parts={window.parts} />,
														},
													]}
												/>
											</div>
										) : (
											<p className="text-sm text-muted-foreground">
												Fill in the action to see what will be signed.
											</p>
										)}
										{otherIssues.length > 0 && (
											<div className="mt-4">
												<IssueList plain issues={otherIssues} />
											</div>
										)}
										<LikeWaiting like={like} />
									</Panel>
									<Panel title="Create" bodyClassName="p-3.5">
										<div className="space-y-3">
											{ordered &&
												known.state === "unavailable" &&
												(relay.mode === "on" ||
													relay.mode === "unreachable") && (
													<p className="flex items-start gap-1.5 text-[13px] text-warning">
														<span
															className="mt-[0.45em] size-1.5 shrink-0 rounded-full bg-warning"
															aria-hidden
														/>
														<span>{NUMBERED_HERE}</span>
													</p>
												)}
											{!hydrated || state.loading ? (
												<p
													className="flex items-center gap-2 text-sm text-muted-foreground"
													aria-busy="true"
												>
													<Loader2
														className="size-4 animate-spin"
														aria-hidden
													/>{" "}
													Reading the treasury…
												</p>
											) : !ready ? (
												<p className="text-sm text-muted-foreground">
													A proposal needs a multi-sig account on {network}. See
													the treasury panel.
												</p>
											) : null}
											<div className="flex flex-wrap items-center gap-2">
												<Btn
													variant="brand"
													disabled={
														!ready ||
														!iAmSigner ||
														!draft.input ||
														wallet.busy ||
														orderUnknown ||
														busyCreating ||
														tradingUnready
													}
													onClick={() =>
														void wallet.run("Waiting for the wallet…", () =>
															create(true),
														)
													}
												>
													{wallet.address
														? `Create ${twoSteps ? "both " : ""}and sign as ${short(wallet.address)}`
														: `Create ${twoSteps ? "both " : ""}and sign`}
												</Btn>
												<Btn
													variant="outline"
													disabled={
														!ready ||
														!draft.input ||
														wallet.busy ||
														orderUnknown ||
														busyCreating ||
														tradingUnready
													}
													onClick={() => void create(false)}
												>
													{twoSteps
														? "Create both, sign later"
														: "Create, sign later"}
												</Btn>
											</div>
											{/* what stops Create, right under it: the button is off until it is settled */}
											{ready && !draft.input && blockers.length > 0 && (
												<p
													className="-mt-1 flex items-start gap-1.5 text-[13px] text-muted-foreground"
													data-blocked
												>
													<span
														className="mt-[0.45em] size-1.5 shrink-0 rounded-full bg-subtle-foreground"
														aria-hidden
													/>
													{blockers.length === 1
														? blockers[0]
														: `${blockers.length} things to settle first. ${blockers[0]}`}
												</p>
											)}

											{itself ? (
												<SwitchToSigner
													signers={state.policy?.authorizedUsers ?? NO_SIGNERS}
													className="text-xs"
												/>
											) : ready && !iAmSigner ? (
												<p
													data-not-signer
													className={
														wallet.address
															? "text-[13px] text-warning"
															: "text-xs text-muted-foreground"
													}
												>
													{wallet.address
														? `${notASigner(wallet.address.toLowerCase())} It can still draft a proposal and pass it on.`
														: "Connect a signer's wallet to sign on the spot, or create the proposal unsigned and pass it on."}
												</p>
											) : null}
											{/* what Create does, under the buttons and what stops them */}
											{hydrated && !state.loading && ready && (
												<p className="text-[13px] text-muted-foreground">
													Creating fixes what everyone will sign and saves the
													proposal in this browser. Nothing is sent to
													Hyperliquid yet. Next: you sign, your co-signers sign,
													then the finaliser sends it.{" "}
													{sharing
														? RELAY_COPY.createdShared
														: relay.mode === "on"
															? "The hl-tools server does not list your wallet as a signer of this treasury yet, so it stays in this browser until you pass it on."
															: relay.mode === "signed-out"
																? RELAY_COPY.notSignedInLocal
																: relay.mode === "unreachable"
																	? RELAY_COPY.unreachableLocal
																	: ""}
												</p>
											)}
											{/* signed out: the way to share it as it is created, right there */}
											{hydrated && ready && relay.mode === "signed-out" && (
												<div>
													<Btn
														size="sm"
														variant="outline"
														data-sign-in
														onClick={() => relay.signIn()}
													>
														{RELAY_COPY.signInButton}
													</Btn>
												</div>
											)}
											{twoSteps && (
												<p className="text-xs text-muted-foreground">
													Signing asks your wallet twice, once for each step.
												</p>
											)}
											{signingCodes.map((payload) => (
												<CodePanel key={payload.nonce} payload={payload} />
											))}
											{needsNetwork && (
												<div
													data-needs-network
													className="rounded-md border border-border bg-surface-2 px-3 py-2.5 text-[13px]"
												>
													<p className="flex flex-wrap items-center gap-1 text-warning">
														<span>{CODE_COPY.missing}</span>
														<Help k="signingNetwork" />
													</p>
													<p className="mt-1 text-muted-foreground">
														Nothing was created. Add the network, then create
														and sign again.
													</p>
													<div className="mt-2 flex flex-wrap items-center gap-2">
														<Btn
															variant="brand"
															disabled={wallet.busy}
															onClick={() =>
																void wallet.run(
																	"Waiting for the wallet…",
																	async () => {
																		setAddFailed(null);
																		const added =
																			await wallet.addSigningNetwork();
																		if (added.ok) setNeedsNetwork(false);
																		else setAddFailed(added.error);
																	},
																)
															}
														>
															{wallet.busy ? CODE_COPY.adding : CODE_COPY.add}
														</Btn>
													</div>
													{addFailed && (
														<p className="mt-2 text-danger">{addFailed}</p>
													)}
												</div>
											)}
											{failure && (
												<Callout tone="danger" title={failure.title}>
													<IssueList plain issues={failure.issues} />
												</Callout>
											)}
										</div>
									</Panel>
									{mounted && action && (
										<Panel
											title="The exact action (for experts)"
											description="As every signer will sign it. Its time field is set when you create it."
										>
											{/* opt-in: what a newcomer does not need on the way to Create */}
											<details className="group">
												<summary className="inline-flex min-h-11 cursor-pointer list-none items-center text-[13px] font-medium text-muted-foreground hover:text-foreground sm:min-h-0 [&::-webkit-details-marker]:hidden">
													<span className="group-open:hidden">
														▸ Show the exact action
													</span>
													<span className="hidden group-open:inline">
														▾ Hide the exact action
													</span>
												</summary>
												<div className="mt-3">
													<CodeBlock
														content={stringifyJson(fromPlain(action), 2)}
														lang="json"
														maxHeight="18rem"
													/>
													{secondAction && (
														<div className="mt-3">
															<p className="mb-1.5 text-xs text-muted-foreground">
																Step 2, a proposal of its own:
															</p>
															<CodeBlock
																content={stringifyJson(
																	fromPlain(secondAction),
																	2,
																)}
																lang="json"
																maxHeight="18rem"
															/>
														</div>
													)}
												</div>
											</details>
										</Panel>
									)}
								</>
							}
						/>
					</div>
				</div>
			</ShellPage>
		</TreasuryNames>
	);
}

const NO_SIGNERS: readonly Address[] = [];
const ZERO = "0x0000000000000000000000000000000000000000";

/** The treasury's signers as choices: nickname first where there is one, always with the address. */
function SignerOptions({
	signers,
	me,
}: {
	signers: readonly Address[];
	me: string | null;
}) {
	const names = useNames();
	return (
		<>
			{signers
				// nobody holds the zero address's key: it could never send (audit F-088)
				.filter((a) => !isZeroAddress(a))
				.map((a) => {
					const nick = names?.of(a)?.name;
					return (
						<option key={a} value={a}>
							{nick ? `${nick} · ` : ""}
							{a}
							{a === me ? " (you)" : ""}
						</option>
					);
				})}
		</>
	);
}

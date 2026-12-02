import {
	classifySignatures,
	type Policy,
	type Proposal,
	type Receipt,
	readiness,
} from "@hl-tools/core";
import { describe, expect, it } from "vitest";
import {
	A,
	B,
	C,
	makeProposal,
	NONCE,
	NOW,
	OUTSIDER,
	POLICY,
	signAs,
	TREASURY,
	usdSend,
} from "#/test/keys";
import { partsText } from "./parts";
import {
	CANNOT_BE_SENT,
	changeInEffect,
	deriveStage,
	FINISHED,
	finaliserLeft,
	numberUsed,
	refusedForGood,
	type StageInput,
	shortAddress,
	stillCounts,
} from "./stage";

const DAY = 86_400_000;
const SIG = { r: `0x${"11".repeat(32)}`, s: `0x${"22".repeat(32)}`, v: 27 };
const receipt = (response: unknown, httpStatus = 200): Receipt =>
	({
		submittedAt: NOW,
		signatureChainId: "0x3e6",
		outerSignature: SIG,
		httpStatus,
		response,
	}) as Receipt;
const OK = receipt({ status: "ok", response: { type: "default" } });
const ERR = receipt({
	status: "err",
	response: "Invalid multi-sig inner signer",
});

/** Judge like the page does, then derive. */
async function stage(
	p: Proposal,
	over: Partial<StageInput> & { policy?: Policy | null; judged?: boolean } = {},
) {
	const policy = over.policy === undefined ? POLICY : over.policy;
	const now = over.now ?? NOW;
	const classified = await classifySignatures(p, policy);
	return deriveStage({
		proposal: p,
		readiness:
			over.judged === false ? null : readiness(p, policy, classified, { now }),
		policy,
		wallet: null,
		walletChainId: null,
		now,
		...over,
	});
}

describe("deriveStage", () => {
	it("collects signatures: a signer may sign, the finaliser may finish when theirs completes it", async () => {
		const p = await signAs(makeProposal(), 1); // A signed, B leads
		const s = await stage(p);
		expect(s.phase).toBe("collecting");
		expect(s.headline).toBe("Collecting signatures · 1 of 2");
		expect(s.detail).toContain(shortAddress(B));
		expect(s.detail).toContain("can be sent until");
		expect(s.role).toBe("disconnected");
		expect(s.signReason).toBe("Connect a wallet to sign.");
		expect(s.executeReason).toBe("1 of 2 signatures so far.");

		const asA = await stage(p, { wallet: A });
		expect([asA.role, asA.hasSigned, asA.canSign, asA.signReason]).toEqual([
			"signer",
			true,
			false,
			"You signed this.",
		]);
		expect(asA.canExecute).toBe(false);

		const asC = await stage(p, { wallet: C.toUpperCase().replace("0X", "0x") });
		expect([asC.role, asC.hasSigned, asC.canSign, asC.signReason]).toEqual([
			"signer",
			false,
			true,
			null,
		]);
		// C's signature would complete the threshold, but C is not the finaliser
		expect(asC.executeReason).toBe(
			`Only the finaliser ${shortAddress(B)} can send it. If they can't, the proposer can cancel it and propose it again with another finaliser.`,
		);
		expect(asC.executeAddsSignature).toBe(false);

		const asB = await stage(p, { wallet: B });
		expect([
			asB.role,
			asB.canSign,
			asB.canExecute,
			asB.executeAddsSignature,
		]).toEqual(["signer-finaliser", true, true, true]);

		const out = await stage(p, { wallet: OUTSIDER });
		expect(out.role).toBe("outsider");
		expect(out.signReason).toBe(
			`The connected wallet ${OUTSIDER} is not one of this treasury's signers. Switch to a signer's wallet to sign.`,
		);
	});

	it("does not offer the one-step finish while it would still be short", async () => {
		const p = makeProposal(); // nobody signed, need 2
		const asB = await stage(p, { wallet: B });
		expect(asB.canSign).toBe(true);
		expect(asB.canExecute).toBe(false);
		expect(asB.executeReason).toBe("0 of 2 signatures so far.");
		expect((await stage(p)).detail).toMatch(
			/can still sign · can be sent until/,
		);
	});

	it("is ready once the threshold is met: only the finaliser submits", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 3); // A and C
		const s = await stage(p, { wallet: B });
		expect(s.phase).toBe("ready");
		expect(s.headline).toBe("Ready · 2 of 2 signatures");
		// B is the finaliser and is the one looking
		expect(s.detail).toContain("You are the finaliser");
		expect([s.canSign, s.canExecute, s.executeAddsSignature]).toEqual([
			true,
			true,
			false,
		]);
		const asA = await stage(p, { wallet: A });
		expect(asA.executeReason).toBe(
			`Only the finaliser ${shortAddress(B)} can send it. If they can't, the proposer can cancel it and propose it again with another finaliser.`,
		);
		expect((await stage(p)).executeReason).toBe(
			"Connect the finaliser's wallet to send it.",
		);
	});

	it("lets a leader outside the signer set finish but not sign", async () => {
		// a funded agent can lead (lab); readiness reports it as needs-lookup and still ready
		const p = await signAs(
			await signAs(makeProposal({ leader: OUTSIDER }), 1),
			2,
		);
		const s = await stage(p, { wallet: OUTSIDER });
		expect(s.role).toBe("finaliser");
		expect(s.canSign).toBe(false);
		expect(s.canExecute).toBe(true);
	});

	it("names the chain signers sign under and whether the wallet is on it", async () => {
		const p = makeProposal();
		const off = await stage(p, { wallet: A, walletChainId: 1 });
		expect(off.requiredChain).toEqual({
			hex: "0x3e6",
			id: 998,
			label: "HyperEVM testnet (998)",
		});
		expect(off.onRequiredChain).toBe(false);
		expect(
			(await stage(p, { wallet: A, walletChainId: 998 })).onRequiredChain,
		).toBe(true);
		const odd = await stage(
			makeProposal({ action: usdSend({ signatureChainId: "0x5" }) }),
		);
		expect(odd.requiredChain?.label).toBe("chain 5");
	});

	it("waits while the judgement is pending", async () => {
		const s = await stage(makeProposal(), { wallet: A, judged: false });
		expect(s.phase).toBe("judging");
		expect([s.canSign, s.canExecute]).toEqual([false, false]);
		expect(s.signReason).toBe("Checking signatures…");
		expect(s.executeReason).toBe("Checking signatures…");
		expect(s.hasSigned).toBe(false);
	});

	it("stops at expiry, before the window opens, and without a signer set", async () => {
		const p = await signAs(makeProposal(), 1);
		const expired = await stage(p, { wallet: B, now: NONCE + 2 * DAY + 1 });
		expect(expired.phase).toBe("expired");
		expect(expired.detail).toContain("closed");
		expect([expired.canSign, expired.canExecute]).toEqual([false, false]);
		expect(expired.signReason).toBe("Expired");

		const early = await stage(p, { wallet: B, now: NONCE - 2 * DAY });
		expect(early.phase).toBe("not-yet-valid");
		expect(early.headline).toBe("Cannot be sent yet · 1 of 2");
		expect(early.canSign).toBe(true);
		expect(early.canExecute).toBe(false);

		const none = await stage(p, {
			wallet: B,
			policy: { authorizedUsers: [], threshold: 0, observedAt: NOW },
		});
		expect(none.phase).toBe("not-multisig");
		expect(none.headline).toBe("Not a treasury on testnet");
		expect(none.detail).toContain(shortAddress(TREASURY));
		expect(none.role).toBe("finaliser");
		expect([none.canSign, none.canExecute]).toEqual([false, false]);

		const unknown = await stage(p, { wallet: B, policy: null });
		expect(unknown.phase).toBe("unknown");
		expect(unknown.role).toBe("finaliser");
		expect(unknown.canExecute).toBe(false);
	});

	it("is finished once the chain accepted it, and over once the chain refused it", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 2);
		const done = await stage({ ...p, receipt: OK }, { wallet: B });
		expect(done.phase).toBe("submitted");
		expect(done.failedAttempt).toBeNull();
		expect([done.canSign, done.canExecute]).toEqual([false, false]);
		expect(done.executeReason).toBe("Sent · accepted by Hyperliquid");

		// a refused envelope has used up its number: sending it again is answered
		// "duplicate nonce" (measured on testnet), so no button offers it
		const failed = await stage({ ...p, receipt: ERR }, { wallet: B });
		expect(failed.phase).toBe("refused");
		expect(failed.headline).toBe(
			"Refused by Hyperliquid · cannot be sent again",
		);
		expect(failed.detail).toContain("Propose it again");
		expect(failed.failedAttempt?.id).not.toBe("ok");
		expect([failed.canSign, failed.canExecute]).toEqual([false, false]);
		expect(failed.executeReason).toBe(failed.headline);
		expect(refusedForGood({ ...p, receipt: ERR })).toBe(true);
		// known at once, before any signature is checked
		expect(
			deriveStage({
				proposal: { ...p, receipt: ERR },
				readiness: null,
				policy: null,
				wallet: B,
				walletChainId: null,
				now: NOW,
			}).phase,
		).toBe("refused");

		// an answer that was not Hyperliquid's is no attempt at all: it leaves the
		// proposal as it was (pages store none any more; an older copy may hold one)
		const http = await stage(
			{ ...p, receipt: receipt("Bad Gateway", 502) },
			{ wallet: B },
		);
		expect(http.failedAttempt).toBeNull();
		expect(http.phase).toBe("ready");
		expect(http.canExecute).toBe(true);
		expect(refusedForGood({ ...p, receipt: receipt("Bad Gateway", 502) })).toBe(
			false,
		);
		// and so does an envelope whose own signature recovered to another address
		const stray = receipt({
			status: "err",
			response:
				"L1 error: User or API Wallet 0x0123456789012345678901234567890123456789 does not exist.",
		});
		expect((await stage({ ...p, receipt: stray }, { wallet: B })).phase).toBe(
			"ready",
		);
		expect(refusedForGood({ ...p, receipt: OK })).toBe(false);
		expect(refusedForGood(p)).toBe(false);
	});

	it("says what ended it first: accepted elsewhere, withdrawn or declined, before 'refused'", async () => {
		const p = {
			...(await signAs(await signAs(makeProposal(), 1), 2)),
			receipt: ERR,
		};
		expect(
			(await stage(p, { wallet: B, carriedOut: { txHash: null } })).phase,
		).toBe("carried-out");
		expect(
			(await stage(p, { wallet: B, ended: { kind: "withdrawn", by: A } }))
				.phase,
		).toBe("withdrawn");
		expect(
			(await stage(p, { wallet: B, ended: { kind: "declined", by: B } })).phase,
		).toBe("declined");
	});

	it("a vault action is signed as a code where the build has the signing network", async () => {
		const vault = makeProposal({
			action: {
				type: "vaultTransfer",
				vaultAddress: "0xa15099a30bbf2e68942d6f4c43d70d04faeab0a0",
				isDeposit: true,
				usd: 5_000_000,
			},
		});
		expect(vault.meta.kind).toBe("l1");
		const here = { walletChainId: 998, codeSigning: true };
		const s = await stage(vault, { wallet: A, ...here });
		expect([s.phase, s.canSign, s.signsCode]).toEqual([
			"collecting",
			true,
			true,
		]);
		// the wallet has to go to the signing network, whatever chain it is on
		expect([s.requiredChain?.id, s.onRequiredChain]).toEqual([1337, false]);
		expect(
			(await stage(vault, { wallet: A, ...here, walletChainId: 1337 }))
				.onRequiredChain,
		).toBe(true);
		// a code signature counts like any other: the finaliser can finish
		const signed = await signAs(vault, 1);
		const asB = await stage(signed, { wallet: B, ...here });
		expect([asB.canExecute, asB.executeAddsSignature]).toEqual([true, true]);
		// a readable action is not a code
		expect((await stage(makeProposal(), here)).signsCode).toBe(false);

		// a build without the network can read it and check it, not sign it
		const none = await stage(signed, { wallet: B });
		expect([none.phase, none.canSign, none.canExecute]).toEqual([
			"unsupported",
			false,
			false,
		]);
		expect(none.headline).toBe(
			"A vault action: this copy of the app cannot sign it",
		);
		// acting for a vault or a sub-account, or with an expiry, is another use of the family
		for (const payload of [
			{ ...vault.payload, vaultAddress: TREASURY },
			{ ...vault.payload, expiresAfter: NOW + DAY },
		]) {
			const t = await stage({ ...vault, payload }, { wallet: A, ...here });
			expect([t.phase, t.headline, t.canSign]).toEqual([
				"unsupported",
				"A trading action: read only here",
				false,
			]);
		}
		// what was accepted reads as submitted, with or without the network
		expect((await stage({ ...signed, receipt: OK })).phase).toBe("submitted");
	});

	it("refuses L1 actions and documents that set unsigned fields", async () => {
		const base = await signAs(makeProposal(), 1);
		const l1: Proposal = { ...base, meta: { ...base.meta, kind: "l1" } };
		const s = await stage(l1, { wallet: B });
		expect(s.phase).toBe("unsupported");
		expect(s.headline).toBe("A trading action: read only here");
		expect([s.canSign, s.canExecute]).toEqual([false, false]);
		expect(s.requiredChain).not.toBeNull();
		// an accepted L1 document still reads as submitted
		expect((await stage({ ...l1, receipt: OK })).phase).toBe("submitted");

		for (const payload of [
			{ ...base.payload, expiresAfter: NOW + DAY },
			{ ...base.payload, vaultAddress: TREASURY },
		]) {
			const t = await stage({ ...base, payload }, { wallet: B });
			expect(t.phase).toBe("unsupported");
			expect(t.headline).toBe(
				"This document sets a vault address or an expiry",
			);
			expect([t.canSign, t.canExecute]).toEqual([false, false]);
		}
		// an action of the code family is signed under the signing network,
		// whatever chain a wallet is on; a readable one that names no chain has none
		const code = await stage({
			...l1,
			payload: { ...l1.payload, action: { type: "noop" } },
		});
		expect(code.requiredChain).toEqual({
			hex: "0x539",
			id: 1337,
			label: "the signing network (1337)",
		});
		expect(code.onRequiredChain).toBe(false);
		const { signatureChainId: _, ...unnamed } = base.payload.action;
		const noChain = await stage({
			...base,
			payload: { ...base.payload, action: unnamed },
		});
		expect(noChain.requiredChain).toBeNull();
		expect(noChain.onRequiredChain).toBe(false);
	});

	it("notices a signer set that changed since the proposal was made", async () => {
		const p = makeProposal();
		expect((await stage(p)).policyChanged).toBe(false);
		expect(
			(await stage(p, { policy: { ...POLICY, threshold: 3 } })).policyChanged,
		).toBe(true);
		expect(
			(await stage(p, { policy: { ...POLICY, authorizedUsers: [A, B] } }))
				.policyChanged,
		).toBe(true);
		expect(
			(
				await stage(p, {
					policy: { ...POLICY, authorizedUsers: [A, B, OUTSIDER].sort() },
				})
			).policyChanged,
		).toBe(true);
		expect((await stage(p, { policy: null })).policyChanged).toBe(false);
		const noSnapshot: Proposal = {
			...p,
			meta: { ...p.meta, policyAtCreation: null },
		};
		expect((await stage(noSnapshot)).policyChanged).toBe(false);
	});

	it("defaults to the current time", () => {
		const s = deriveStage({
			proposal: makeProposal(),
			readiness: null,
			policy: null,
			wallet: null,
			walletChainId: null,
		});
		expect(s.window.validUntil).toBe(NONCE + 2 * DAY);
	});

	it("tells the finaliser the ready proposal is theirs to submit", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 3); // A and C signed, B leads
		expect((await stage(p, { wallet: B })).detail).toMatch(
			/^You are the finaliser: send it when you are ready · can be sent until/,
		);
		expect((await stage(p, { wallet: A })).detail).toContain(
			`The finaliser ${shortAddress(B)} sends it`,
		);
	});

	it("is over once the proposer withdrew it: nothing to sign, nothing to submit, and the honest caveat", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 3);
		const s = await stage(p, {
			wallet: B,
			ended: { kind: "withdrawn", by: A },
		});
		expect(s.phase).toBe("withdrawn");
		expect(s.headline).toBe(`Cancelled by the proposer, ${shortAddress(A)}`);
		expect(s.detail).toContain(
			"stay valid on Hyperliquid until the window closes",
		);
		expect(s.detail).toContain(
			`only the finaliser ${shortAddress(B)} could still send it`,
		);
		expect([s.canSign, s.canExecute]).toEqual([false, false]);
		expect(s.signReason).toBe(s.headline);
		expect(s.executeReason).toBe(s.headline);
		// still a signer and still shown as having signed
		expect(s.role).toBe("signer-finaliser");
	});

	it("is over once the finaliser declined it", async () => {
		const p = await signAs(makeProposal(), 1);
		const s = await stage(p, { wallet: A, ended: { kind: "declined", by: B } });
		expect(s.phase).toBe("declined");
		expect(s.headline).toBe(
			`The finaliser, ${shortAddress(B)}, will not send it`,
		);
		expect(s.detail).toMatch(/Propose it again with a different finaliser/);
		expect([s.canSign, s.canExecute]).toEqual([false, false]);
	});

	it("shows what happened on chain over what was said on the relay", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 2);
		const s = await stage(
			{ ...p, receipt: OK },
			{ wallet: B, ended: { kind: "withdrawn", by: A } },
		);
		expect(s.phase).toBe("submitted");
	});

	it("refuses to sign or submit while the header is on the other network", async () => {
		const p = await signAs(makeProposal(), 1); // testnet; A signed, B leads and would complete it
		const wrong = await stage(p, { wallet: B, headerNetwork: "mainnet" });
		expect(wrong.networkMismatch).toBe(true);
		expect([wrong.canSign, wrong.canExecute]).toEqual([false, false]);
		expect(wrong.signReason).toBe(
			"This proposal is for testnet; the header is on mainnet. Switch the header to testnet to continue.",
		);
		expect(wrong.executeReason).toBe(wrong.signReason);
		// the phase is still the proposal's own
		expect(wrong.phase).toBe("collecting");

		const right = await stage(p, { wallet: B, headerNetwork: "testnet" });
		expect(right.networkMismatch).toBe(false);
		expect([right.canSign, right.canExecute]).toEqual([true, true]);
		// with no header given (the inspector), nothing is refused
		expect((await stage(p, { wallet: B })).networkMismatch).toBe(false);
	});

	it("keeps saying why a ready proposal cannot be submitted by a non-finaliser on the wrong network", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 3);
		const s = await stage(p, { wallet: A, headerNetwork: "mainnet" });
		expect(s.executeReason).toMatch(/^This proposal is for testnet/);
	});

	it("is closed as carried out outside the tool once the relay has checked the transaction", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 2);
		const s = await stage(p, {
			wallet: B,
			walletChainId: 998,
			carriedOut: { txHash: `0x${"72".repeat(32)}` },
		});
		expect(s.phase).toBe("carried-out");
		expect(s.headline).toBe("Carried out, not reported here");
		expect(s.detail).toContain("Its transaction was found on Hyperliquid");
		// ready on paper, but there is nothing left to do
		expect(s.canSign).toBe(false);
		expect(s.canExecute).toBe(false);
		expect(s.signReason).toBe("Carried out, not reported here");
		expect(s.executeReason).toBe("Carried out, not reported here");
		// it outranks a withdrawal: what happened on chain is what happened
		expect(
			(
				await stage(p, {
					carriedOut: { txHash: null },
					ended: { kind: "withdrawn", by: A },
				})
			).phase,
		).toBe("carried-out");
		// and the finaliser's own accepted result outranks it
		expect(
			(await stage({ ...p, receipt: OK }, { carriedOut: { txHash: null } }))
				.phase,
		).toBe("submitted");
	});

	it("is closed, without a guess, when the relay closed it in a way this version does not know", async () => {
		const s = await stage(await signAs(makeProposal(), 1), {
			wallet: B,
			closedUnknown: true,
		});
		expect(s.phase).toBe("closed");
		expect(s.headline).toBe("Closed");
		expect(s.canSign).toBe(false);
		expect(s.canExecute).toBe(false);
	});

	it("cannot be finished once its finaliser has left the signer set", async () => {
		// B leads; the chain now lists A, C and a newcomer
		const without = {
			...POLICY,
			authorizedUsers: [A, C, OUTSIDER].sort(),
		};
		const ready = await signAs(await signAs(makeProposal(), 1), 3);
		const s = await stage(ready, {
			policy: without,
			wallet: A,
			walletChainId: 998,
		});
		expect(s.phase).toBe("stuck");
		expect(s.headline).toBe("Cannot be finished");
		expect(s.detail).toContain(shortAddress(B));
		expect(s.detail).toContain("propose it again with another finaliser");
		expect(s.canSign).toBe(false);
		expect(s.canExecute).toBe(false);
		// the finaliser themself, reading it
		const own = await stage(ready, {
			policy: without,
			wallet: B,
			walletChainId: 998,
		});
		expect(own.phase).toBe("stuck");
		expect(own.detail).toContain("your wallet is no longer");
		expect(own.canExecute).toBe(false);
		// still collecting: the same, there is no point in signing
		expect(
			(await stage(makeProposal(), { policy: without, wallet: A })).phase,
		).toBe("stuck");
		// an expired one is expired first
		expect(
			(await stage(ready, { policy: without, now: NONCE + 3 * DAY })).phase,
		).toBe("expired");
	});

	it("does not call a wallet 'not a signer' before the signer set has been read", async () => {
		// found in the browser: the proposal page flashed "you: not a signer" while loading
		const p = await signAs(makeProposal(), 1);
		const loading = await stage(p, { wallet: A, policy: null, judged: false });
		expect(loading.role).toBe("unknown");
		expect(loading.canSign).toBe(false);
		// the finaliser is named by the document itself, whatever the signer set
		expect(
			(await stage(p, { wallet: B, policy: null, judged: false })).role,
		).toBe("finaliser");
		// once it is read, the verdict stands
		expect((await stage(p, { wallet: A })).role).toBe("signer");
		expect((await stage(p, { wallet: OUTSIDER })).role).toBe("outsider");
		expect((await stage(p)).role).toBe("disconnected");
	});

	describe("a change of signers that is in effect", () => {
		const change = (signers: string) =>
			makeProposal({
				action: {
					type: "convertToMultiSigUser",
					signatureChainId: "0x3e6",
					hyperliquidChain: "Testnet",
					signers,
					nonce: NONCE,
				},
			});
		const NEXT: Policy = {
			authorizedUsers: [A, C, OUTSIDER].sort(),
			threshold: 2,
			observedAt: NOW,
		};
		const asked = JSON.stringify({
			authorizedUsers: NEXT.authorizedUsers,
			threshold: 2,
		});

		it("reads In effect once Hyperliquid reports the signers it asks for", async () => {
			// signed by A and B under the old set; B (its finaliser) is gone under the new
			const p = await signAs(await signAs(change(asked), 1), 2);
			expect(changeInEffect(p, POLICY)).toBe(false);
			expect((await stage(p)).phase).toBe("ready");
			expect(changeInEffect(p, NEXT)).toBe(true);
			const after = await stage(p, { policy: NEXT, wallet: C });
			expect(after.phase).toBe("in-effect");
			expect(after.headline).toBe("In effect");
			// nothing to sign and nothing to submit, whoever looks
			expect([after.canSign, after.canExecute]).toEqual([false, false]);
			expect(after.signReason).toBe("In effect");
		});

		it("does not take a different number, or a different list, for the same change", () => {
			const p = change(asked);
			expect(changeInEffect(p, { ...NEXT, threshold: 3 })).toBe(false);
			expect(
				changeInEffect(p, { ...NEXT, authorizedUsers: [A, B, C].sort() }),
			).toBe(false);
			expect(changeInEffect(p, null)).toBe(false);
		});

		it("reads the conversion back as in effect when no signers are reported", async () => {
			const p = change("null");
			expect(changeInEffect(p, POLICY)).toBe(false);
			const none = { authorizedUsers: [], threshold: 0, observedAt: NOW };
			const s = await stage(p, { policy: none });
			expect(s.phase).toBe("in-effect");
			expect(s.detail).toContain("a normal account again");
		});

		it("keeps what was recorded: an accepted submission, a withdrawal", async () => {
			const p = change(asked);
			expect((await stage({ ...p, receipt: OK }, { policy: NEXT })).phase).toBe(
				"submitted",
			);
			expect(
				(
					await stage(p, {
						policy: NEXT,
						ended: { kind: "withdrawn", by: A },
					})
				).phase,
			).toBe("withdrawn");
		});

		it("is about signer changes only", () => {
			expect(changeInEffect(makeProposal(), POLICY)).toBe(false);
		});
	});

	it("tells a wallet that is the treasury itself to switch to a signer", async () => {
		const p = await signAs(makeProposal(), 1);
		const self = await stage(p, { wallet: TREASURY });
		expect(self.role).toBe("treasury");
		expect([self.canSign, self.canExecute]).toEqual([false, false]);
		expect(self.signReason).toBe(
			`You are connected as the treasury itself. Switch to one of its signers: ${POLICY.authorizedUsers.map(shortAddress).join(", ")}.`,
		);
		// not before the signer set is read, and not for an account that is no multi-sig
		expect(
			(await stage(p, { wallet: TREASURY, policy: null, judged: false })).role,
		).toBe("unknown");
		expect(
			(
				await stage(p, {
					wallet: TREASURY,
					policy: { ...POLICY, authorizedUsers: [], threshold: 0 },
				})
			).role,
		).toBe("outsider");
	});

	it("says a send cannot be submitted once a newer send of the treasury was carried out", async () => {
		// two signatures, the finaliser's wallet connected: it would be "ready"
		const p = await signAs(await signAs(makeProposal(), 1), 2);
		expect((await stage(p, { wallet: B })).phase).toBe("ready");
		const s = await stage(p, { wallet: B, overtaken: true });
		expect(s.phase).toBe("overtaken");
		expect(s.headline).toBe("Cannot be sent any more");
		expect(s.detail).toMatch(/in the order they were proposed/);
		expect(s.detail).toMatch(/Propose it again/);
		// nobody is asked for anything any more
		expect(s.canExecute).toBe(false);
		expect(s.canSign).toBe(false);
		expect(s.executeReason).toBe("Cannot be sent any more");
		expect(
			(await stage(makeProposal(), { wallet: A, overtaken: true })).canSign,
		).toBe(false);
	});

	it("reads the same from an attempt Hyperliquid refused for that reason", async () => {
		const refused = receipt({ status: "err", response: "Nonce already used." });
		const p = {
			...(await signAs(await signAs(makeProposal(), 1), 2)),
			receipt: refused,
		};
		const s = await stage(p, { wallet: B });
		expect(s.phase).toBe("overtaken");
		expect(s.failedAttempt?.id).toBe("nonce-used");
		// any other refusal ends it too, with its own sentence
		const other = await stage({ ...p, receipt: ERR }, { wallet: B });
		expect(other.phase).toBe("refused");
	});

	it("keeps what ended a proposal ahead of 'overtaken': accepted, withdrawn, expired", async () => {
		const p = await signAs(makeProposal(), 1);
		expect(
			(await stage({ ...p, receipt: OK }, { overtaken: true })).phase,
		).toBe("submitted");
		expect(
			(
				await stage(p, {
					overtaken: true,
					ended: { kind: "withdrawn", by: A },
				})
			).phase,
		).toBe("withdrawn");
		expect(
			(await stage(p, { overtaken: true, now: NONCE + 3 * DAY })).phase,
		).toBe("expired");
	});

	it("does not call it stuck when the finaliser never was a signer, or when that cannot be known", async () => {
		// a document made elsewhere may name a signer's funded API wallet as finaliser
		const led = makeProposal({ leader: OUTSIDER });
		expect(finaliserLeft(led, POLICY)).toBe(false);
		expect((await stage(led)).phase).toBe("collecting");
		const p = makeProposal();
		expect(finaliserLeft(p, POLICY)).toBe(false);
		expect(finaliserLeft(p, null)).toBe(false);
		// not a multi-sig any more is its own state
		expect(
			finaliserLeft(p, { ...POLICY, authorizedUsers: [], threshold: 0 }),
		).toBe(false);
		expect(
			finaliserLeft(
				{ ...p, meta: { ...p.meta, policyAtCreation: null } },
				{
					...POLICY,
					authorizedUsers: [A, C],
				},
			),
		).toBe(false);
		expect(finaliserLeft(p, { ...POLICY, authorizedUsers: [A, C] })).toBe(true);
	});

	it("marks the addresses and moments in its sentences, so a screen can show nicknames and local time", async () => {
		const collecting = await stage(await signAs(makeProposal(), 1));
		// B and C have not signed; the window closes two days after the nonce
		expect(
			collecting.detailParts.filter((p) => p.who).map((p) => p.who),
		).toEqual([B, C].sort());
		expect(collecting.detailParts.find((p) => p.when)?.when).toBe(
			NONCE + 2 * DAY,
		);
		// the plain strings are the parts read as text: nothing else changed
		expect(collecting.detailParts.map((p) => p.text).join("")).toBe(
			collecting.detail,
		);
		expect(collecting.headlineParts.map((p) => p.text).join("")).toBe(
			collecting.headline,
		);

		const withdrawn = await stage(makeProposal(), {
			ended: { kind: "withdrawn", by: A },
		});
		expect(withdrawn.headlineParts).toEqual([
			{ text: "Cancelled by the proposer, " },
			{ text: shortAddress(A), who: A },
		]);
		expect(withdrawn.detailParts.filter((p) => p.who)).toEqual([
			{ text: shortAddress(B), who: B },
		]);

		const done = await stage({ ...makeProposal(), receipt: OK });
		expect(done.detailParts.find((p) => p.when)).toEqual({
			text: new Date(NOW).toISOString(),
			when: NOW,
		});

		// the reader, among those who can still sign, is "you" and comes first
		const mine = await stage(await signAs(makeProposal(), 1), { wallet: C });
		expect(mine.detail).toContain(`you, ${shortAddress(B)} can still sign`);
		expect(mine.detailParts.find((p) => p.text === "you")).toEqual({
			text: "you",
			who: C,
		});

		// "your wallet" is words, not an address to look up
		const stuck = await stage(makeProposal(), {
			policy: { ...POLICY, authorizedUsers: [A, C] },
			wallet: B,
		});
		expect(stuck.detailParts.some((p) => p.who)).toBe(false);
	});
});

describe("an action Hyperliquid would refuse as things stand", () => {
	const WHY = "Cannot be sent while the treasury is a unified account";

	it("can be neither signed nor sent, and says why where the buttons would be", async () => {
		const ready = await signAs(await signAs(makeProposal(), 1), 3); // A and C signed, B leads
		const asB = await stage(ready, { wallet: B, refusal: WHY });
		expect(asB.phase).toBe("ready");
		expect([asB.canSign, asB.canExecute]).toEqual([false, false]);
		expect(asB.executeReason).toBe(`${WHY}.`);
		expect(asB.executeAddsSignature).toBe(false);
		// a signer who has not signed reads the same reason, not "sign"
		const open = await signAs(makeProposal(), 1);
		const asC = await stage(open, { wallet: C, refusal: WHY });
		expect(asC.canSign).toBe(false);
		expect(asC.signReason).toBe(`${WHY}.`);
		// a whole sentence keeps its one full stop
		const sentence =
			"This asks for 3 of 2 signers, which Hyperliquid cannot take.";
		const whole = await stage(open, { wallet: C, refusal: sentence });
		expect(whole.signReason).toBe(sentence);
	});

	it("leaves a closed proposal's own reason in place", async () => {
		const sent = { ...(await signAs(makeProposal(), 1)), receipt: OK };
		const s = await stage(sent, { wallet: C, refusal: WHY });
		expect(s.phase).toBe("submitted");
		expect(s.signReason).toBe(s.headline);
	});

	it("is open again once nothing stands in the way", async () => {
		const ready = await signAs(await signAs(makeProposal(), 1), 3);
		for (const refusal of [null, undefined, ""])
			expect((await stage(ready, { wallet: B, refusal })).canExecute).toBe(
				true,
			);
	});
});

describe("an action Hyperliquid would refuse before a certain moment", () => {
	const HOUR = 3_600_000;
	const until = NOW + 5 * HOUR;

	it("signing is open; Submit waits, and the page says from when", async () => {
		const ready = await signAs(await signAs(makeProposal(), 1), 3); // A and C signed, B leads
		const asB = await stage(ready, { wallet: B, heldUntil: until });
		expect(asB.phase).toBe("ready");
		expect(asB.canExecute).toBe(false);
		expect(asB.executeReason).toBe(
			"The stake this takes from is still locked, and Hyperliquid would refuse it until the lockup has ended.",
		);
		expect(asB.opensAt).toBe(until);
		expect(asB.detail).toMatch(
			/^You are the finaliser\. It can be sent from \d{4}-\d\d-\d\d \d\d:\d\d UTC: the stake it takes from is locked until then · can be sent until/,
		);
		expect(asB.detailParts.some((part) => part.when === until)).toBe(true);
		// a co-signer reads who will submit, and from when
		const asA = await stage(ready, { wallet: A, heldUntil: until });
		expect(asA.opensAt).toBeNull();
		expect(asA.detail).toContain(
			`The finaliser ${shortAddress(B)} sends it. It can be sent from`,
		);
	});

	it("the finaliser whose signature completes it can sign now and submit later", async () => {
		const p = await signAs(makeProposal(), 1); // A signed, B leads and has not
		const asB = await stage(p, { wallet: B, heldUntil: until });
		expect(asB.canSign).toBe(true);
		expect(asB.canExecute).toBe(false);
		expect(asB.executeAddsSignature).toBe(false);
		expect(asB.opensAt).toBe(until);
	});

	it("once the moment has passed nothing is held", async () => {
		const ready = await signAs(await signAs(makeProposal(), 1), 3);
		for (const heldUntil of [NOW, NOW - HOUR, null]) {
			const asB = await stage(ready, { wallet: B, heldUntil });
			expect(asB.canExecute).toBe(true);
			expect(asB.opensAt).toBeNull();
			expect(asB.detail).toMatch(/^You are the finaliser: send it when/);
		}
	});

	it("says the vault deposit, not the stake, when that is what is locked", async () => {
		const deposit = makeProposal({
			action: {
				type: "vaultTransfer",
				vaultAddress: `0x${"9".repeat(40)}`,
				isDeposit: false,
				usd: 4_000_000,
			},
		});
		const ready = await signAs(await signAs(deposit, 1), 3);
		const asB = await stage(ready, {
			wallet: B,
			heldUntil: until,
			codeSigning: true,
		});
		expect(asB.executeReason).toContain("The deposit this takes from");
		expect(asB.detail).toContain("the deposit it takes from is locked");
		expect(asB.closesFirst).toBeNull();
	});

	it("a lockup that ends after the proposal closes can never be submitted, and every reader is told", async () => {
		// HLP locks four days; a proposal is open for two or three
		const p = await signAs(makeProposal(), 1);
		const closes = (await stage(p, { wallet: A })).window.validUntil;
		const late = closes + HOUR;
		const sentence =
			/^The stake this takes from is locked until \d{4}-\d\d-\d\d \d\d:\d\d UTC, and this proposal closes before that, on \d{4}-\d\d-\d\d \d\d:\d\d UTC\. It cannot be sent in time: its proposer can cancel it and make it again later\.$/;
		for (const wallet of [A, B, C]) {
			const collecting = await stage(p, { wallet, heldUntil: late });
			expect(collecting.phase).toBe("collecting");
			expect(partsText(collecting.closesFirst ?? [])).toMatch(sentence);
			// both moments are parts, so a screen shows them in the reader's time
			expect(
				collecting.closesFirst?.filter((part) => part.when).map((x) => x.when),
			).toEqual([late, closes]);
		}
		const ready = await signAs(p, 3);
		const asB = await stage(ready, { wallet: B, heldUntil: late });
		expect(asB.phase).toBe("ready");
		expect(asB.canExecute).toBe(false);
		// nothing promises an opening that comes too late
		expect(asB.detail).toMatch(sentence);
		expect(asB.detail).not.toContain("can be submitted from");
		// exactly at the close is too late too; a moment before is not
		expect(
			(await stage(p, { wallet: A, heldUntil: closes })).closesFirst,
		).not.toBeNull();
		expect(
			(await stage(p, { wallet: A, heldUntil: closes - 1 })).closesFirst,
		).toBeNull();
	});

	it("is not what a page says while something else stops the proposal", async () => {
		// on the other network the reader is told to switch first
		const ready = await signAs(await signAs(makeProposal(), 1), 3);
		const wrong = await stage(ready, {
			wallet: B,
			heldUntil: until,
			headerNetwork: "mainnet",
		});
		expect(wrong.opensAt).toBeNull();
		expect(wrong.executeReason).toContain("Switch the header");
	});
});

describe("a switch to an account mode nobody measured", () => {
	const switchTo = (abstraction: unknown) =>
		makeProposal({
			action: {
				type: "userSetAbstraction",
				signatureChainId: "0x3e6",
				hyperliquidChain: "Testnet",
				user: TREASURY,
				abstraction,
				nonce: NONCE,
			} as never,
		});
	it("is said on its page before anyone signs, not at the moment of sending", async () => {
		const s = await stage(switchTo("portfolioMargin"), { wallet: A });
		expect(s.phase).toBe("unsupported");
		expect(s.headline).toBe(
			"A switch to an account mode this page was not tested with",
		);
		expect(s.detail).toContain("“portfolioMargin”");
		expect([s.canSign, s.canExecute]).toEqual([false, false]);
	});
	it("the two measured modes are signed as before", async () => {
		for (const mode of ["unifiedAccount", "disabled"]) {
			const s = await stage(switchTo(mode), { wallet: A });
			expect(s.phase, mode).not.toBe("unsupported");
		}
	});
});

describe("what a receipt reports, against Hyperliquid's own record", () => {
	// A receipt's signature covers the submission, not the answer written
	// beside it: whoever holds a true receipt can write "refused" into a copy
	// of a payment that went through (found in review). The record decides.
	it("a row of the ledger tied to the proposal counts over a reported refusal", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 2);
		const flipped = { ...p, receipt: ERR };
		expect((await stage(flipped, { wallet: B })).phase).toBe("refused");
		const s = await stage(flipped, {
			wallet: B,
			carriedOut: { txHash: `0x${"cd".repeat(32)}`, seenBy: "ledger" },
		});
		expect(s.phase).toBe("carried-out");
		expect(s.headline).toBe(
			"Carried out · the refusal reported here is not Hyperliquid's record",
		);
		expect(s.detail).toContain("nothing to propose again");
		expect([s.canSign, s.canExecute]).toEqual([false, false]);
	});
	it("with no receipt at all it is a proposal carried out some other way", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 2);
		const s = await stage(p, {
			wallet: B,
			carriedOut: { txHash: `0x${"cd".repeat(32)}`, seenBy: "ledger" },
		});
		expect(s.phase).toBe("carried-out");
		expect(s.headline).toBe("Carried out, not reported here");
		expect(s.detail).toBe(
			"Hyperliquid's own record of this account holds this action, under this proposal's number: it was carried out, but its result was never reported here. Nothing more to sign.",
		);
	});
	it("a row like it that could not be compared: never 'propose it again'", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 2);
		const s = await stage(
			{ ...p, receipt: ERR },
			{
				wallet: B,
				likeOnRecord: true,
			},
		);
		expect(s.phase).toBe("refused");
		expect(s.detail).toContain(
			"if this one went through, a new proposal would do it a second time",
		);
		expect(s.detail).toContain("before proposing it again");
		expect(s.detail).not.toContain("Propose it again:");
	});
	it("a refusal is said as what the finaliser's page recorded", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 2);
		const s = await stage({ ...p, receipt: ERR }, { wallet: B });
		expect(s.detail).toContain(
			"The refusal is what the finaliser's page recorded",
		);
	});
});

describe("a staking step found in Hyperliquid's staking history", () => {
	it("is carried out, and the page says where it saw that", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 3);
		const s = await stage(p, {
			wallet: B,
			carriedOut: { txHash: `0x${"ab".repeat(32)}`, seenBy: "page" },
		});
		expect(s.phase).toBe("carried-out");
		expect([s.canSign, s.canExecute]).toEqual([false, false]);
		expect(s.detail).toBe(
			"Hyperliquid's own list of this account's staking steps holds this action, under this proposal's number: it was carried out, but its result was never reported here. Nothing more to sign.",
		);
		// the relay's own check reads as before
		expect((await stage(p, { carriedOut: { txHash: null } })).detail).toContain(
			"Its transaction was found on Hyperliquid.",
		);
	});
});

describe("a submission answered “duplicate nonce”", () => {
	it("says it most likely went through, and never offers to propose it again", async () => {
		const p = {
			...(await signAs(await signAs(makeProposal(), 1), 3)),
			receipt: receipt({
				status: "err",
				response: `Invalid nonce: duplicate nonce ${NONCE}`,
			}),
		};
		const s = await stage(p, { wallet: B });
		expect(s.phase).toBe("used");
		expect([s.canSign, s.canExecute]).toEqual([false, false]);
		expect(s.headline).toBe("Already used · it most likely went through");
		expect(s.detail).toBe(
			"Hyperliquid says this proposal was already used, so it most likely went through. Check Hyperliquid's record.",
		);
		expect(s.detail).not.toMatch(/propose/i);
		expect(CANNOT_BE_SENT.has(s.phase)).toBe(true);
		expect(numberUsed(p)).toBe(true);
		// it can never be sent again either: no waiting list counts it
		expect(refusedForGood(p)).toBe(true);
	});
});

describe("a proposal somebody said no to", () => {
	const HOUR = 3_600_000;
	const no = (signer: string, hoursAgo = 2) => ({
		signer: signer as never,
		at: NOW - hoursAgo * HOUR,
	});

	it("stays what it was while it can still pass, and carries who said no", async () => {
		// POLICY is 2 of 3 (A, B, C); B is the finaliser
		const p = await signAs(makeProposal(), 1);
		const s = await stage(p, { wallet: B, objections: [no(C)] });
		expect(s.phase).toBe("collecting");
		expect(s.standing?.objected.map((o) => o.signer)).toEqual([C]);
		expect(s.standing?.blocked).toBeNull();
		// the one who said no is not listed among those who "can still sign"
		expect(s.detail).toContain("can still sign");
		expect(s.detail).not.toContain(shortAddress(C));
		const without = await stage(p, { wallet: B });
		expect(without.detail).toContain(shortAddress(C));
		expect(s.saidNo).toBe(false);
		// a no is not a veto: the finaliser can still sign and submit
		expect(s.canExecute).toBe(true);
		const ready = await stage(await signAs(p, 2), {
			wallet: B,
			objections: [no(C)],
		});
		expect(ready.phase).toBe("ready");
		expect(ready.canExecute).toBe(true);
	});

	it("cannot pass as things stand once too many said no, and stays open to a change of mind", async () => {
		const p = await signAs(makeProposal(), 1);
		const s = await stage(p, { wallet: A, objections: [no(B), no(C, 1)] });
		expect(s.phase).toBe("cannot-pass");
		expect(s.headline).toBe("Cannot pass as things stand");
		expect(s.detail).toContain("so only 1 signer is left and 2 must sign");
		expect(s.detail).toContain("Otherwise it lapses on");
		expect(s.canExecute).toBe(false);
		expect(s.executeReason).toBe("Cannot pass as things stand");
		// the moment it lapses is the end of its signing window, marked for the reader's zone
		expect(s.detailParts.find((x) => x.when !== undefined)?.when).toBe(
			s.window.validUntil,
		);
		// one who said no can sign instead: it replaces the no
		const c = await stage(p, { wallet: C, objections: [no(B), no(C, 1)] });
		expect(c.saidNo).toBe(true);
		expect(c.canSign).toBe(true);
		// taken back: live again
		const back = await stage(p, { wallet: A, objections: [no(C, 1)] });
		expect(back.phase).toBe("collecting");
	});

	it("cannot be submitted as things stand once its finaliser said no", async () => {
		const p = await signAs(await signAs(makeProposal(), 1), 3); // A and C signed: enough
		const others = await stage(p, { wallet: A, objections: [no(B)] });
		expect(others.phase).toBe("finaliser-no");
		expect(others.headline).toBe("Cannot be sent as things stand");
		expect(others.detail).toContain("is the one who sends this proposal");
		expect(others.detail).toContain(
			"propose it again with a different finaliser",
		);
		expect(others.canExecute).toBe(false);
		// the finaliser takes the no back first; submitting is its own step
		const b = await stage(p, { wallet: B, objections: [no(B)] });
		expect(b.saidNo).toBe(true);
		expect(b.canExecute).toBe(false);
		expect(b.canSign).toBe(false);
		expect(b.signReason).toBe("You said no to this.");
		expect(b.detail).toMatch(
			/^You said no, and you are the one who sends this proposal\./,
		);
		// taken back: ready again, and theirs to submit
		const again = await stage(p, { wallet: B, objections: [] });
		expect(again.phase).toBe("ready");
		expect(again.canExecute).toBe(true);
	});

	it("counts a no against the live signers only, and not at all before they are known", async () => {
		const p = await signAs(makeProposal(), 1);
		const gone = await stage(p, { objections: [no(OUTSIDER), no(C)] });
		expect(gone.standing?.objected.map((o) => o.signer)).toEqual([C]);
		expect(gone.phase).toBe("collecting");
		const unread = await stage(p, {
			policy: null,
			objections: [no(B), no(C)],
		});
		expect(unread.standing).toBeNull();
		expect(unread.phase).not.toBe("cannot-pass");
	});

	it("yields to what ended the proposal: a no says nothing over accepted, withdrawn, expired or refused", async () => {
		const p = await signAs(makeProposal(), 1);
		const all = [no(B), no(C)];
		expect(
			(await stage({ ...p, receipt: OK }, { objections: all })).phase,
		).toBe("submitted");
		expect(
			(
				await stage(p, {
					objections: all,
					ended: { kind: "withdrawn", by: A },
				})
			).phase,
		).toBe("withdrawn");
		expect(
			(await stage(p, { objections: all, now: NONCE + 3 * DAY })).phase,
		).toBe("expired");
		expect(
			(await stage({ ...p, receipt: ERR }, { objections: all })).phase,
		).toBe("refused");
	});
});

describe("a finished proposal: its copy is a record", () => {
	it("is one that was sent, ended, or can no longer be sent", () => {
		for (const phase of [
			"submitted",
			"carried-out",
			"in-effect",
			"closed",
			"withdrawn",
			"declined",
			...CANNOT_BE_SENT,
		] as const)
			expect(FINISHED.has(phase), phase).toBe(true);
	});

	it("is never one that can still be signed, sent or let go of a no", () => {
		for (const phase of [
			"judging",
			"unknown",
			"unsupported",
			"collecting",
			"ready",
			"not-yet-valid",
			"cannot-pass",
			"finaliser-no",
		] as const)
			expect(FINISHED.has(phase), phase).toBe(false);
	});
});

describe("which proposals a new send is numbered after (audit F-103)", () => {
	const p = makeProposal();
	const known = (over: {
		status?: string | null;
		accepted?: boolean;
		proposal?: Proposal;
	}) => ({ proposal: p, status: "open", accepted: false, ...over });

	it("leaves out one cancelled before anyone signed, one past its window, one refused", async () => {
		expect(stillCounts(known({ status: "withdrawn" }), NOW)).toBe(false);
		expect(stillCounts(known({}), NONCE + 3 * 86_400_000)).toBe(false);
		const refused = {
			...p,
			receipt: {
				submittedAt: NOW,
				signatureChainId: "0x3e6",
				outerSignature: { r: "0x1", s: "0x1", v: 27 },
				httpStatus: 200,
				response: { status: "err", response: "Insufficient balance" },
			},
		} as unknown as Proposal;
		expect(stillCounts(known({ proposal: refused }), NOW)).toBe(false);
	});

	it("keeps one that may still go through, and every one Hyperliquid took", async () => {
		expect(stillCounts(known({}), NOW)).toBe(true);
		// cancelled after a signature: whoever holds the signatures could still send it
		const signed = await signAs(p, 1);
		expect(
			stillCounts(known({ status: "withdrawn", proposal: signed }), NOW),
		).toBe(true);
		expect(stillCounts(known({ accepted: true }), NONCE + 3 * 86_400_000)).toBe(
			true,
		);
	});
});

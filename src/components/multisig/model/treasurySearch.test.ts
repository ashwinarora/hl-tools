import { describe, expect, it } from "vitest";
import { FORBIDDEN_CLAIMS } from "./relay/copy";
import { matchesTreasury, SEARCH_COPY } from "./treasurySearch";

const T = {
	address: "0x146432842836ef7381187dfc5a279edaa668233e",
	name: "Ops treasury",
};

describe("searching my treasuries", () => {
	it("everything matches an empty search", () => {
		expect(matchesTreasury(T, "")).toBe(true);
		expect(matchesTreasury(T, "   ")).toBe(true);
	});
	it("by name, in any case", () => {
		expect(matchesTreasury(T, "ops")).toBe(true);
		expect(matchesTreasury(T, "TREASURY")).toBe(true);
		expect(matchesTreasury(T, "payroll")).toBe(false);
	});
	it("by the start of the address with 0x, or any part of it without", () => {
		expect(matchesTreasury(T, "0x1464")).toBe(true);
		expect(matchesTreasury(T, "233e")).toBe(true);
		expect(matchesTreasury(T, "0X146432")).toBe(true);
		expect(matchesTreasury(T, "0x233e")).toBe(false);
		// "0x" alone says nothing
		expect(matchesTreasury({ ...T, name: "x" }, "0x")).toBe(false);
	});
	it("its sentences make none of the forbidden claims", () => {
		for (const v of Object.values(SEARCH_COPY)) {
			const text = typeof v === "function" ? v("ops") : v;
			for (const claim of FORBIDDEN_CLAIMS) expect(text).not.toMatch(claim);
		}
	});
});

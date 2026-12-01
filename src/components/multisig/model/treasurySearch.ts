/**
 * The search over "My treasuries": by name (a nickname, or the name the
 * section gives it) or by its address: "0x…" from its start, anything else
 * anywhere in it.
 */

/** Shown in the rail when a wallet has more treasuries than this. */
export const SEARCH_FROM = 5;

export function matchesTreasury(
	t: { readonly address: string; readonly name: string },
	query: string,
): boolean {
	const q = query.trim().toLowerCase();
	if (!q) return true;
	const address = t.address.toLowerCase();
	// "0x…" is the start of an address; anything else may be any part of it
	const inAddress = q.startsWith("0x")
		? q.length > 2 && address.startsWith(q)
		: address.slice(2).includes(q);
	return t.name.toLowerCase().includes(q) || inAddress;
}

/** Every sentence of the search. */
export const SEARCH_COPY = {
	open: "Search my treasuries",
	label: "Search by name or address",
	none: (q: string) => `None match "${q}".`,
	clear: "Clear the search",
} as const;

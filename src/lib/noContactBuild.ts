/**
 * No-contact mode at build time: what `vite.config.ts` (and `vitest.config.ts`)
 * work out from the build's environment before anything is compiled. The app
 * itself reads the result through `src/lib/noContact.ts` and
 * `src/lib/site.ts`, never the environment. See README "No-contact mode".
 *
 * `NO_CONTACT=true` builds the showcase deployment: nothing it serves leads to
 * the owner (no GitHub, Discord or X, no link to the normal domains of his
 * sites, no way to write to him), and every page says noindex. Unset, or any
 * other value, is the normal site, which must not change.
 *
 * Node only (no `import.meta.env`, no defines): this module runs before Vite
 * has read the environment.
 */

/** The normal site's own address. */
export const NORMAL_SITE_ORIGIN = "https://hltools.tech";

/** The no-contact deployment's address, unless `NO_CONTACT_SITE_ORIGIN` names another (a local check). */
export const NO_CONTACT_SITE_ORIGIN = "https://showcase.hltools.tech";

/** Ashdex's no-contact site: the only Ashdex a no-contact build links to. */
export const NO_CONTACT_ASHDEX_URL = "https://showcase.ashdex.app";

/** Ashdex's normal site, as the docs link to it when a normal build names no other. */
export const NORMAL_ASHDEX_URL = "https://ashdex.app";

export interface BuildMode {
	readonly noContact: boolean;
	/** The site's own origin, no trailing slash. */
	readonly siteOrigin: string;
	/** Ashdex's mainnet origin, as the docs link to it. */
	readonly ashdexOrigin: string;
	/**
	 * Variables the build must see whatever the environment holds: a
	 * no-contact service often starts as a copy of the normal one, and its
	 * Ashdex, relay and signing-network settings would lead back to the
	 * normal site. Empty for a normal build.
	 */
	readonly forcedEnv: Readonly<Record<string, string>>;
}

type Env = Readonly<Record<string, string | undefined>>;

function originOf(raw: string | undefined): string | null {
	const text = raw?.trim();
	if (!text) return null;
	try {
		const url = new URL(text);
		return url.protocol === "https:" || url.protocol === "http:"
			? url.origin
			: null;
	} catch {
		return null;
	}
}

export function buildMode(env: Env): BuildMode {
	const noContact = env.NO_CONTACT === "true";
	if (!noContact) {
		return {
			noContact,
			siteOrigin: NORMAL_SITE_ORIGIN,
			ashdexOrigin: originOf(env.VITE_ASHDEX_URL) ?? NORMAL_ASHDEX_URL,
			forcedEnv: {},
		};
	}
	const siteOrigin =
		originOf(env.NO_CONTACT_SITE_ORIGIN) ?? NO_CONTACT_SITE_ORIGIN;
	return {
		noContact,
		siteOrigin,
		ashdexOrigin: NO_CONTACT_ASHDEX_URL,
		forcedEnv: {
			VITE_ASHDEX_URL: NO_CONTACT_ASHDEX_URL,
			// Ashdex has no no-contact site for testnet: no link, no Enable trading there
			VITE_ASHDEX_TESTNET_URL: "",
			// the no-contact deployment runs without the relay
			VITE_SUPABASE_URL: "",
			VITE_SUPABASE_PUBLISHABLE_KEY: "",
			// the site serves the signing network itself, at its own address
			VITE_CHAIN_1337_RPC_URL: `${siteOrigin}/rpc/1337`,
		},
	};
}

/** The constants `src/lib/noContact.ts` and `src/lib/site.ts` read, as Vite's `define`. */
export function buildDefines(mode: BuildMode): Record<string, string> {
	return {
		__NO_CONTACT__: JSON.stringify(mode.noContact),
		__SITE_ORIGIN__: JSON.stringify(mode.siteOrigin),
	};
}

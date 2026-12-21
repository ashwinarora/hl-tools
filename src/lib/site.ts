import { NO_CONTACT } from "./noContact";
import { SOCIAL } from "./social";

declare const __SITE_ORIGIN__: string;

/**
 * The site's own address and what a link to it shows when it is shared (an
 * Open Graph and a Twitter card). A link preview needs absolute URLs, so the
 * one host named here is the site's own: crawlers read these tags, and a
 * visitor's browser never fetches anything because of them
 * (`thirdParty.test.ts` allows this origin and no other). It is set at build
 * time (`src/lib/noContactBuild.ts`): the normal site's, or the no-contact
 * deployment's.
 */
export const SITE_ORIGIN: string = __SITE_ORIGIN__;

/** The site's host, as an address bar shows it ("hltools.tech"). */
export const SITE_HOST: string = new URL(SITE_ORIGIN).host;

/** Keeps every page of a no-contact build out of search (the root route, and `INDEX` in `pages.ts`). */
export const NO_CONTACT_ROBOTS = {
	name: "robots",
	content: "noindex, nofollow",
} as const;

export const SHARE = {
	siteName: "hl-tools",
	title: "hl-tools — Manage, test and build on Hyperliquid",
	description: `The most seamless way to run a multisig on Hyperliquid, a faucet for testnet USDC with no daily cap, and read-only developer tools.${NO_CONTACT ? "" : " Open source."}`,
	image: `${SITE_ORIGIN}/og-image.png`,
	imageAlt:
		"hl-tools: manage money together on Hyperliquid, $1 of mainnet USDC for ~$1,000 of testnet USDC, and developer tools.",
	imageWidth: "1200",
	imageHeight: "630",
} as const;

/**
 * The tags of a shareable page; a route passes its own title, description and
 * path. A no-contact build shows no picture (the share image names the normal
 * site) and names no X account.
 */
export function shareMeta(
	page: { title?: string; description?: string; path?: string } = {},
) {
	const title = page.title ?? SHARE.title;
	const description = page.description ?? SHARE.description;
	return [
		{ property: "og:type", content: "website" },
		{ property: "og:site_name", content: SHARE.siteName },
		{ property: "og:title", content: title },
		{ property: "og:description", content: description },
		...(page.path
			? [{ property: "og:url", content: `${SITE_ORIGIN}${page.path}` }]
			: []),
		...(NO_CONTACT
			? []
			: [
					{ property: "og:image", content: SHARE.image },
					{ property: "og:image:width", content: SHARE.imageWidth },
					{ property: "og:image:height", content: SHARE.imageHeight },
					{ property: "og:image:alt", content: SHARE.imageAlt },
				]),
		{
			name: "twitter:card",
			content: NO_CONTACT ? "summary" : "summary_large_image",
		},
		...(SOCIAL ? [{ name: "twitter:site", content: SOCIAL.xHandle }] : []),
		{ name: "twitter:title", content: title },
		{ name: "twitter:description", content: description },
		...(NO_CONTACT
			? []
			: [
					{ name: "twitter:image", content: SHARE.image },
					{ name: "twitter:image:alt", content: SHARE.imageAlt },
				]),
	];
}

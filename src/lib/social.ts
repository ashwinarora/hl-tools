import { NO_CONTACT } from "./noContact";

/** The project's links elsewhere: its code, Discord and X. None in a no-contact build. */
export const SOCIAL: {
	readonly github: string;
	readonly discord: string;
	readonly x: string;
	/** the X account, as a share card names it (`twitter:site`) */
	readonly xHandle: string;
} | null = NO_CONTACT
	? null
	: {
			github: "https://github.com/ashwinarora/hl-tools",
			discord: "https://discord.gg/gSTGu4bkR",
			x: "https://x.com/hltools",
			xHandle: "@hltools",
		};

// Builds the app with NO_CONTACT=true and fails if anything that leads to the owner is in
// what the deployment serves or carries. Run it with `bun run check:no-contact`. See README
// "No-contact mode".
//
// The build is given what a no-contact service copied from the normal one would bring
// along (Ashdex's normal sites, a relay, the normal site's signing network), so the check
// also proves the build ignores them. Then it checks three things:
//   1. every file in .output/public (what the browser can download),
//   2. every file in .output/server (the server bundle: what the server can say), and
//   3. the bodies and headers of the built server's responses, which it starts on a free
//      port in 4811-4819, requests each route from, and stops again. Every response must
//      say noindex in its X-Robots-Tag, and every page in its robots meta as well.
// To check an existing build without rebuilding: `--no-build`.
import { execSync, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(fileURLToPath(import.meta.url), "../..");
const output = join(repo, ".output");
const publicDir = join(output, "public");
const serverDir = join(output, "server");
const serverEntry = join(serverDir, "index.mjs");

/** The server is started on the first free port in this range. */
const PORTS = [4811, 4812, 4813, 4814, 4815, 4816, 4817, 4818, 4819];

/** Requests made to the built server. Add every new route here. */
const REQUESTS = [
	{ path: "/", html: true },
	{ path: "/how-to-use", html: true },
	{ path: "/docs", html: true },
	{ path: "/docs/safety", html: true },
	{ path: "/docs/multisig/actions/api-wallets", html: true },
	{ path: "/docs/index.md" },
	{ path: "/docs/safety.md" },
	{ path: "/docs/multisig/actions/api-wallets.md" },
	{ path: "/llms.txt" },
	{ path: "/llms-full.txt" },
	{ path: "/sitemap.xml" },
	{ path: "/docs/sitemap.xml" },
	{ path: "/privacy", html: true },
	{ path: "/multisig", html: true },
	{ path: "/multisig/glossary", html: true },
	{ path: "/faucet-miner", html: true },
	{ path: "/faucet-miner/how-to-use", html: true },
	{ path: "/tools/assets", html: true },
	{ path: "/tools/multisig", html: true },
	// the docs' search: a word from the page about who runs the site, and the source
	{ path: "/api/search?query=open%20source" },
	{ path: "/api/search?query=safety" },
	{ path: "/robots.txt" },
	{ path: "/manifest.json" },
	// the share picture names the normal site: not served
	{ path: "/og-image.png", status: 404 },
	// the signing network's link: what a wallet asks it
	{
		path: "/rpc/1337",
		method: "POST",
		body: { jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] },
	},
	// an unknown path: the "Not Found" page, inside the same header and footer
	{ path: "/check-no-contact-unknown-path", html: true, status: 404 },
];

/**
 * What a no-contact service copied from the normal one would bring along. The build must
 * leave every one of them out: `src/lib/noContactBuild.ts` forces its own values.
 */
const DECOY = "check-no-contact-decoy";
const COPIED_ENV = {
	VITE_ASHDEX_URL: "https://ashdex.app",
	VITE_ASHDEX_TESTNET_URL: "https://testnet.ashdex.app",
	VITE_SUPABASE_URL: `https://${DECOY}.supabase.co`,
	VITE_SUPABASE_PUBLISHABLE_KEY: `sb_publishable_${DECOY}`,
	VITE_CHAIN_1337_RPC_URL: "https://hltools.tech/rpc/1337",
};

if (!process.argv.includes("--no-build")) {
	// The WalletConnect id is only needed for the build and the server to run. A real
	// one is used if it is set; the placeholder never leaves this machine.
	const env = {
		...process.env,
		...COPIED_ENV,
		NO_CONTACT: "true",
		VITE_WALLETCONNECT_PROJECT_ID:
			process.env.VITE_WALLETCONNECT_PROJECT_ID || "check-no-contact",
	};
	execSync("bun --bun run build", { cwd: repo, stdio: "inherit", env });
}

// The normal (not no-contact) domains of the owner's sites. Each one's no-contact site
// is "showcase." in front of it, so each pattern excludes that prefix.
const NORMAL_DOMAINS = [
	"ashwinarora.com",
	"ashdex.app",
	"lizardpoisonspock.com",
	"hltools.tech",
	"ethtactoe.com",
	"socialnetwrk.in",
	"ethhousie.com",
];

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// `owner: true` marks what can only lead to the owner. The server bundle (never sent as
// it is) is held to those alone: its libraries are full of other people's addresses and
// of the words "telegram" and "discord", none of which a visitor ever sees.
const FORBIDDEN = [
	{
		name: "email address",
		pattern: /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi,
	},
	{ name: "mailto:", pattern: /mailto:/gi },
	{ name: "tel:", pattern: /\btel:/gi },
	{ name: "calendly", pattern: /calendly/gi },
	{ name: "t.me link", pattern: /(?<![a-z0-9-])t\.me\//gi },
	{ name: "wa.me link", pattern: /(?<![a-z0-9-])wa\.me\//gi },
	{ name: "telegram", pattern: /telegram/gi },
	{ name: "whatsapp", pattern: /whatsapp/gi },
	{ name: "linkedin", pattern: /linkedin/gi },
	{ name: "x.com", pattern: /(?<![a-z0-9-])x\.com(?![a-z0-9-])/gi },
	{ name: "twitter.com", pattern: /twitter\.com/gi },
	{
		name: "twitter:creator / twitter:site",
		pattern: /twitter:(?:creator|site)/gi,
	},
	{ name: "discord", pattern: /discord/gi },
	{
		name: "the X account",
		pattern: /@hltools\b|x\.com\/hltools/gi,
		owner: true,
	},
	{
		name: "the Discord invite",
		pattern: /discord\.gg\/gSTGu4bkR/gi,
		owner: true,
	},
	{
		name: "the owner's GitHub",
		pattern: /github\.com\/ashwin\w*/gi,
		owner: true,
	},
	{
		name: "the owner's name or handle",
		pattern: /(?<!github\.com\/)ashwin/gi,
		owner: true,
	},
	{
		name: "a pointer to the source",
		pattern:
			/Star on GitHub|View source|View the source|Open[- ]source|See it on GitHub|Report a problem|\bAGPL\b/gi,
		owner: true,
	},
	{
		name: "a copied setting",
		pattern: new RegExp(escapeRegExp(DECOY), "gi"),
		owner: true,
	},
	{ name: "the share picture", pattern: /og-image\.png/gi, owner: true },
	...NORMAL_DOMAINS.map((domain) => ({
		name: `normal domain ${domain}`,
		pattern: new RegExp(
			`(?<!showcase\\.)(?<![a-z0-9-])${escapeRegExp(domain)}(?![a-z0-9-])`,
			"gi",
		),
		owner: true,
	})),
];

// Matches that are known not to lead to the owner: strings inside third-party libraries
// that ship in the bundle. Every entry is a hole in the check, so each one is limited to
// the files it was found in (`file`), the patterns it answers (`what`) and the exact text
// the match must be part of (`text`), and says why it is safe. Never allow a whole
// directory, and never allow anything in our own code: remove it instead.
const ALLOWED = [
	{
		why: "Reown AppKit and WalletConnect (the WalletConnect option of the faucet miner's wallet picker) test whether they run inside Telegram's in-app browser, and remember it under this key. Detection code, no link.",
		file: /^public\/assets\/(?:core|basic|index\.es)-[\w-]{8}\.js$/,
		what: ["telegram"],
		text: /\bisTelegram\(\)|window\.Telegram(?:WebviewProxy(?:Proto)?)?\b|\b(?:get|set|remove)TelegramSocialProvider\b|\bformatTelegramSocialLoginUrl\b|\bTELEGRAM_SOCIAL_PROVIDER\b|"Unable to (?:get|set|remove) telegram social provider"/g,
	},
	{
		why: "Reown AppKit's default list of social sign-in providers, a feature this app does not turn on. Names only, no link.",
		file: /^public\/assets\/core-[\w-]{8}\.js$/,
		what: ["discord"],
		text: /socials:\["google","x","discord","farcaster","github","apple","facebook"\]/g,
	},
	{
		why: "Reown AppKit's icon set: the table that loads each icon on demand. Drawings, no link.",
		file: /^public\/assets\/index-[\w-]{8}\.js$/,
		what: ["telegram", "discord"],
		text: /\b(?:telegram|discord):async\(\)=>|\{(?:telegram|discord)Svg:\w+\}|\)\.(?:telegram|discord)Svg\b|"(?:\.\/|assets\/)(?:telegram|discord)-[\w-]{8}\.js"/g,
	},
	{
		why: "Reown AppKit's icon set: the two icon files that table points at, by name and by export.",
		file: /^public\/assets\/(?:telegram|discord)-[\w-]{8}\.js$/,
		what: ["telegram", "discord"],
		text: /^public\/assets\/(?:telegram|discord)-[\w-]{8}\.js$|\bexport\{\w+ as (?:telegram|discord)Svg\}/g,
	},
	{
		why: "Safe Apps SDK (wagmi's Safe connector): its list of social platform names. Names only, no link.",
		file: /^public\/assets\/index-[\w-]{8}\.js$/,
		what: ["telegram", "discord"],
		text: /\b\w+\.(DISCORD|TELEGRAM)="\1"/g,
	},
	{
		why: "MetaMask SDK: an error message of the Stencil runtime it is built with, naming Stencil's own community server.",
		file: /^public\/assets\/metamask-sdk-[\w-]{8}\.js$/,
		what: ["discord"],
		text: /report this on the Stencil Discord server \(https:\/\/chat\.stenciljs\.com\)/g,
	},
	{
		why: "ua-parser-js (in RainbowKit and in the Base Account SDK): the rule that recognises LinkedIn's in-app browser from a user-agent string.",
		file: /^public\/assets\/(?:index|en_US-\w+)-[\w-]{8}\.js$/,
		what: ["linkedin"],
		text: /\/\\{1,2}\[\(linkedin\)app\\{1,2}\]\/i/g,
	},
	{
		why: "TanStack Router: the URL schemes it accepts in a link, its guard against javascript: URLs. A list, not a link.",
		file: /^public\/assets\/main-[\w-]{8}\.js$/,
		what: ["mailto:", "tel:"],
		text: /\["http:","https:","mailto:","tel:"\]/g,
	},
	{
		why: "React DOM: its table of <input> types that take text, of which `tel` is one.",
		file: /^public\/assets\/main-[\w-]{8}\.js$/,
		what: ["tel:"],
		text: /\bsearch:!0,tel:!0,text:!0\b/g,
	},
	{
		why: "micromark (Markdown to HTML, in the docs' client): how it writes an e-mail autolink, should a text contain one. Code, no address.",
		file: /^public\/assets\/parse-\w+-[\w-]{8}\.js$/,
		what: ["mailto:"],
		text: /'<a href="'\+\w+\("mailto:"\+\w+\)/g,
	},
];

/** Characters of context around a match: shown in a finding, and searched by ALLOWED. */
const CONTEXT = 80;

const findings = [];
const used = new Set();

// The local checkout's path, which the server bundle names (route files): not the
// deployment's, and not something a visitor receives.
const LOCAL_PATH = new RegExp(escapeRegExp(repo), "g");

function scan(source, text, ownerOnly = false) {
	text = text.replace(LOCAL_PATH, "<repo>");
	for (const { name, pattern, owner } of FORBIDDEN) {
		if (ownerOnly && !owner) continue;
		for (const hit of text.matchAll(pattern)) {
			const from = Math.max(0, hit.index - CONTEXT);
			const context = text.slice(from, hit.index + hit[0].length + CONTEXT);
			const start = hit.index - from;
			const end = start + hit[0].length;
			// An entry applies only if its text contains the match itself, not just sits near it.
			const allowed = ALLOWED.find(
				(entry) =>
					entry.what.includes(name) &&
					entry.file.test(source) &&
					[...context.matchAll(entry.text)].some(
						(found) =>
							found.index <= start && found.index + found[0].length >= end,
					),
			);
			if (allowed) used.add(allowed);
			else
				findings.push({
					source,
					what: name,
					match: hit[0],
					context: context.replace(/\s+/g, " "),
				});
		}
	}
}

async function walk(dir) {
	const entries = await readdir(dir, { withFileTypes: true });
	const files = await Promise.all(
		entries.map((entry) =>
			entry.isDirectory()
				? walk(join(dir, entry.name))
				: [join(dir, entry.name)],
		),
	);
	return files.flat();
}

// 1 and 2. Every file the browser can download and every file of the server. Images are
// read as text too, which covers their metadata; what an image shows is not something
// this script can see.
const files = [];
for (const [dir, label] of [
	[publicDir, "public"],
	[serverDir, "server"],
]) {
	for (const file of await walk(dir)) {
		const name = `${label}/${relative(dir, file)}`;
		files.push(name);
		const ownerOnly = label === "server";
		scan(name, name, ownerOnly);
		scan(name, await readFile(file, "utf8"), ownerOnly);
	}
}

// 3. What the built server returns.
function portIsFree(port) {
	return new Promise((done) => {
		const probe = createServer();
		probe.once("error", () => done(false));
		probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
	});
}

async function freePort() {
	for (const port of PORTS) {
		if (await portIsFree(port)) return port;
	}
	throw new Error(`No free port in ${PORTS[0]}-${PORTS.at(-1)}`);
}

if (!existsSync(serverEntry)) {
	throw new Error(`${serverEntry} does not exist. Run without --no-build.`);
}

// A build made under Bun (`bun --bun run build`) runs on Bun; any other on Node.
const preset = JSON.parse(
	readFileSync(join(output, "nitro.json"), "utf8"),
).preset;
const runtime = preset === "bun" ? "bun" : process.execPath;

const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const server = spawn(runtime, [serverEntry], {
	cwd: repo,
	env: {
		...process.env,
		PORT: String(port),
		HOST: "127.0.0.1",
		NODE_NO_WARNINGS: "1",
	},
	stdio: ["ignore", "ignore", "inherit"],
});
const exited = new Promise((done) => server.once("exit", done));
// The wallet libraries can keep the process alive after SIGTERM, so it is killed
// outright. Nothing it holds needs a clean shutdown.
const stop = () => server.kill("SIGKILL");
process.once("exit", stop);

async function waitForServer() {
	for (let attempt = 0; attempt < 100; attempt++) {
		if (server.exitCode !== null)
			throw new Error("The built server exited before it could be checked");
		try {
			await fetch(origin, { signal: AbortSignal.timeout(2000) });
			return;
		} catch {
			await new Promise((done) => setTimeout(done, 200));
		}
	}
	throw new Error(`The built server did not answer on ${origin}`);
}

let responses = 0;
try {
	await waitForServer();
	for (const { path, method = "GET", body, html, status = 200 } of REQUESTS) {
		const source = `${method} ${path}`;
		const response = await fetch(origin + path, {
			method,
			headers: body ? { "content-type": "application/json" } : undefined,
			body: body ? JSON.stringify(body) : undefined,
			signal: AbortSignal.timeout(15000),
		});
		const text = await response.text();
		const headers = [...response.headers]
			.map(([key, value]) => `${key}: ${value}`)
			.join("\n");
		// a "Not Found" page repeats the path it was asked for: that text is the check's own
		scan(source, `${headers}\n\n${text}`.replaceAll(path, "<requested path>"));
		responses += 1;
		if (response.status !== status) {
			findings.push({
				source,
				what: "unexpected status",
				match: `${response.status} (expected ${status})`,
			});
		}
		if (!/\bnoindex\b/i.test(response.headers.get("x-robots-tag") ?? "")) {
			findings.push({
				source,
				what: "missing X-Robots-Tag noindex",
				match: `x-robots-tag: ${response.headers.get("x-robots-tag")}`,
			});
		}
		const robots = [
			...text.matchAll(/<meta\s+name="robots"\s+content="([^"]*)"/gi),
		].map((m) => m[1]);
		if (
			html &&
			(robots.length === 0 || robots.some((r) => !/noindex/i.test(r)))
		) {
			findings.push({
				source,
				what: "a page that does not say noindex",
				match: robots.length ? robots.join(" | ") : "(no robots meta)",
			});
		}
		if (path === "/robots.txt" && /^\s*sitemap:/im.test(text)) {
			findings.push({ source, what: "a sitemap in robots.txt", match: text });
		}
	}
} finally {
	stop();
	await exited;
}

for (const entry of ALLOWED) {
	if (!used.has(entry)) {
		console.warn(
			`check:no-contact: allowlist entry matched nothing and can be removed: ${entry.what.join(", ")} in ${entry.file}`,
		);
	}
}

if (findings.length > 0) {
	console.error(
		`\ncheck:no-contact FAILED: ${findings.length} finding(s) in .output\n`,
	);
	for (const finding of findings) {
		console.error(
			`  ${finding.source}: ${finding.what}: ${JSON.stringify(finding.match)}`,
		);
		if (finding.context) console.error(`      …${finding.context}…`);
	}
	console.error(
		'\nGate it on NO_CONTACT (src/lib/noContact.ts). See README "No-contact mode".',
	);
	process.exit(1);
}

console.log(
	`check:no-contact passed: ${files.length} files in .output/public and .output/server, and ${responses} server responses (${REQUESTS.map((request) => `${request.method ?? "GET"} ${request.path}`).join(", ")}) checked`,
);

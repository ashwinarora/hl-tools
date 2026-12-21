import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { nitro } from "nitro/vite";
import { defineConfig, type Plugin } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { docsFrontmatter, remarkDocs } from "./src/lib/docs/remark.ts";
import { buildDefines, buildMode } from "./src/lib/noContactBuild.ts";

/**
 * No-contact mode (`NO_CONTACT=true`; README "No-contact mode"). Worked out
 * once, before Vite reads the environment: the forced variables are written
 * into `process.env`, which wins over any `.env` file and over whatever a
 * copied service brought along, so `import.meta.env` holds them everywhere.
 * A normal build forces nothing and defines the normal site's origin.
 */
const MODE = buildMode(process.env);
Object.assign(process.env, MODE.forcedEnv);

/**
 * What a no-contact build serves from `public/` differently: a robots.txt
 * that lets crawlers in (every page says noindex, which a blocked page could
 * not) and names no sitemap, and no share picture (it names the normal site;
 * no page points at it). Applied after Vite copied `public/`.
 */
const SHARE_PICTURE = "og-image.png";

function noContactPublic(): Plugin {
	return {
		name: "hl-tools:no-contact-public",
		apply: () => MODE.noContact,
		applyToEnvironment: (environment) => environment.name === "client",
		writeBundle(options) {
			const dir = options.dir;
			if (!dir) return;
			rmSync(join(dir, SHARE_PICTURE), { force: true });
		},
		generateBundle() {
			this.emitFile({
				type: "asset",
				fileName: "robots.txt",
				source: [
					"# https://www.robotstxt.org/robotstxt.html",
					'# Every page says "noindex" itself, which a crawler reads only on a page it may fetch.',
					"User-agent: *",
					"Disallow: /rpc/",
					"",
				].join("\n"),
			});
		},
	};
}

/**
 * The faucet miner's mock (`?mock=1`, development only) runs in a service
 * worker that must be served from the site's root. It lives in `dev/`, not
 * `public/`, so a production build never carries it: the dev server alone
 * serves it.
 */
function devMockWorker(): Plugin {
	return {
		name: "hl-tools:dev-mock-worker",
		apply: "serve",
		configureServer(server) {
			server.middlewares.use("/mockServiceWorker.js", (_req, res) => {
				res.setHeader("content-type", "text/javascript; charset=utf-8");
				res.end(readFileSync("dev/mockServiceWorker.js"));
			});
		},
	};
}

const config = defineConfig({
	// src/lib/noContact.ts and src/lib/site.ts
	define: buildDefines(MODE),
	resolve: {
		// Fumadocs brings its own lucide-react; one copy for the server and the
		// browser, or the docs' icons render with other class names on each
		// side and React reports a mismatch
		dedupe: ["lucide-react"],
	},
	plugins: [
		// the browser console stays in the browser: the pipe sent every log through the dev server
		devtools({ consolePiping: { enabled: false } }),
		devMockWorker(),
		noContactPublic(),
		// the docs (content/docs/*.mdx), compiled before TanStack Start sees them
		fumadocsMdx({
			globalOptions: {
				plugins: [
					{
						doc: {
							frontmatter: (data) =>
								docsFrontmatter(data, { noContact: MODE.noContact }),
						},
					},
				],
				mdxOptions: {
					remarkPlugins: [
						[
							remarkDocs,
							{
								origin: MODE.siteOrigin,
								ashdexOrigin: MODE.ashdexOrigin,
								noContact: MODE.noContact,
							},
						],
					],
					// pictures are served from public/ as they are; nothing to import
					remarkImageOptions: false,
					// search indexes a component's text, never the component itself
					remarkStructureOptions: { filterElement: () => false },
				},
			},
		}),
		// a no-contact build: every response, files from public/ included, says noindex
		nitro(
			MODE.noContact
				? {
						routeRules: {
							"/**": { headers: { "x-robots-tag": "noindex, nofollow" } },
						},
						// Nitro copies public/ again after Vite: the share picture stays out
						ignore: [`public/${SHARE_PICTURE}`],
					}
				: undefined,
		),
		tsconfigPaths({ projects: ["./tsconfig.json"] }),
		tailwindcss(),
		tanstackStart(),
		viteReact(),
	],
});

export default config;

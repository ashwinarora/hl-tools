/**
 * The docs' own remark step, run while each page is compiled.
 *
 * - `<Fact id="…" />` becomes the number's text (from `facts.ts`), in the page
 *   and in its Markdown copy, so neither can drift from the rule files.
 * - `<RuleTable id="…" />` becomes a table (from `tables.ts`), the same way,
 *   with the rule sets it comes from under it.
 * - `<RuleSources />` becomes every rule set's section (from `ruleSources.ts`).
 * - The docs' components get a readable Markdown form for "Copy page", the
 *   `.md` pages and `llms.txt` (otherwise their JSX would be copied as is).
 *
 * - `<ContactOnly />` marks the list item or paragraph it opens as the normal
 *   site's only (it leads to the owner: the code's repository, say). A
 *   no-contact build leaves that block out of the page and its Markdown copy;
 *   a normal build drops the mark alone, so its page is as if it were never
 *   written.
 * - A link to Ashdex's normal site goes to the Ashdex this build names
 *   (`src/lib/noContactBuild.ts`).
 *
 * Fumadocs builds the Markdown copy from the page's source text, so changing
 * the tree alone does not reach it: each component's Markdown is set with
 * `replaceSource`.
 */
import {
	markdownTable,
	replaceSource,
} from "fumadocs-core/mdx-plugins/stringifier";
import type { VFile } from "vfile";
import { marksOf } from "../../components/docs/marks.ts";
import { FACTS, isFactId } from "./facts.ts";
import { isPromptKind, onTestnet, PROMPTS, promptMarkdown } from "./prompts.ts";
import {
	RULE_SOURCES_PATH,
	ruleSourceNodes,
	ruleSourcesMarkdown,
} from "./ruleSources.ts";
import { isTableId, provenance, type RuleTableData, TABLES } from "./tables.ts";

/** What the step needs to know about the build (`vite.config.ts` passes it). */
export interface DocsOptions {
	/** The site's address, for links in the Markdown copy (read outside the site). */
	readonly origin: string;
	/** Ashdex's origin in this build, for the docs' links to Ashdex. */
	readonly ashdexOrigin: string;
	/** A no-contact build: `<ContactOnly />` blocks are left out. */
	readonly noContact: boolean;
}

/** Ashdex's normal site as a page writes it; rewritten to `ashdexOrigin`. */
const ASHDEX_AS_WRITTEN = "https://ashdex.app";

interface Point {
	offset?: number;
}
interface Node {
	type: string;
	name?: string | null;
	value?: string;
	url?: string;
	attributes?: { type: string; name?: string; value?: unknown }[];
	children?: Node[];
	position?: { start: Point; end: Point };
}
// replaceSource takes mdast's own node type; this file reads only a few fields
type Replaceable = Parameters<typeof replaceSource>[1];

function attr(node: Node, name: string): string | undefined {
	for (const a of node.attributes ?? []) {
		if (
			a.type === "mdxJsxAttribute" &&
			a.name === name &&
			typeof a.value === "string"
		)
			return a.value;
	}
	return undefined;
}

function isJsx(node: Node): boolean {
	return node.type === "mdxJsxFlowElement" || node.type === "mdxJsxTextElement";
}

function quoted(text: string): string {
	return text
		.trim()
		.split("\n")
		.map((line) => (line ? `> ${line}` : ">"))
		.join("\n");
}

function absolute(href: string, o: DocsOptions): string {
	return href.startsWith("/") ? `${o.origin}${href}` : href;
}

function markdownFor(node: Node, file: VFile, o: DocsOptions): void {
	const at = node as unknown as Replaceable;
	switch (node.name) {
		case "Callout": {
			const title = attr(node, "title");
			replaceSource(file, at, (s) =>
				quoted(`${title ? `**${title}.** ` : ""}${s.inner(at).trim()}`),
			);
			return;
		}
		case "Accordion":
		case "Tab": {
			const title = attr(node, "title") ?? attr(node, "value") ?? "";
			// the blank line keeps the next fold's title from joining this text
			replaceSource(file, at, (s) => `**${title}**\n\n${s.inner(at).trim()}\n`);
			return;
		}
		case "Step":
			replaceSource(file, at, (s) => `${s.inner(at).trim()}\n`);
			return;
		case "Accordions":
		case "Tabs":
		case "Steps":
		case "Cards":
			replaceSource(file, at, (s) => s.inner(at).trim());
			return;
		case "Card": {
			const title = attr(node, "title") ?? "";
			const href = attr(node, "href");
			replaceSource(file, at, (s) => {
				const body = s.inner(at).trim();
				const head = href ? `[${title}](${absolute(href, o)})` : title;
				return `- ${head}${body ? `: ${body}` : ""}`;
			});
			return;
		}
		case "TryIt": {
			const to = attr(node, "to") ?? "/";
			replaceSource(
				file,
				at,
				(s) => `[${s.inner(at).trim() || "Try it"}](${absolute(to, o)})`,
			);
			return;
		}
		case "Video":
			replaceSource(
				file,
				at,
				`*(Video: ${attr(node, "caption") ?? attr(node, "alt") ?? ""})*`,
			);
			return;
		case "Shot": {
			const src = attr(node, "src") ?? "";
			const marks = marksOf(src).map((m, i) => `${i + 1}. ${m.label}`);
			const picture = `![${attr(node, "alt") ?? ""}](${absolute(src, o)})`;
			replaceSource(
				file,
				at,
				marks.length ? `${picture}\n\n${marks.join("\n")}` : picture,
			);
			return;
		}
		case "Diagram":
			replaceSource(file, at, `*(Diagram: ${attr(node, "alt") ?? ""})*`);
			return;
		case "WalletPrompt": {
			const kind = attr(node, "kind") ?? "";
			if (!isPromptKind(kind)) {
				file.fail(
					`Unknown <WalletPrompt kind="${kind}" />: add it to src/lib/docs/prompts.ts`,
					node as never,
				);
			}
			const testnet = (node.attributes ?? []).some(
				(a) => a.name === "testnet" && a.value !== "false",
			);
			const prompt = PROMPTS[kind];
			replaceSource(
				file,
				at,
				promptMarkdown(testnet ? onTestnet(prompt) : prompt),
			);
			return;
		}
	}
}

/** A cell's inline Markdown as text and code, the only two a table uses. */
function inline(cell: string): Node[] {
	return cell
		.split("`")
		.map(
			(part, i): Node =>
				i % 2
					? { type: "inlineCode", value: part }
					: { type: "text", value: part },
		)
		.filter((n) => n.value);
}

/** The table and the line naming where its figures come from. */
function tableNodes(table: RuleTableData): Node[] {
	const row = (cells: readonly string[]): Node => ({
		type: "tableRow",
		children: cells.map((c) => ({ type: "tableCell", children: inline(c) })),
	});
	return [
		{
			type: "table",
			align: table.head.map(() => null),
			children: [row(table.head), ...table.rows.map(row)],
		} as Node,
		{
			// a small line, set apart from the page's own text
			type: "mdxJsxFlowElement",
			name: "p",
			attributes: [
				{
					type: "mdxJsxAttribute",
					name: "className",
					value: "-mt-2 text-fd-muted-foreground text-sm",
				},
			],
			children: [
				{ type: "text", value: `From ${provenance(table)}. ` },
				{
					type: "link",
					url: RULE_SOURCES_PATH,
					children: [{ type: "text", value: "Where the rules come from" }],
				},
			],
		},
	];
}

function tableMarkdown(table: RuleTableData, o: DocsOptions): string {
	return `${markdownTable([table.head, ...table.rows].map((r) => [...r]))}\n\n*From ${provenance(table)}. [Where the rules come from](${o.origin}${RULE_SOURCES_PATH})*`;
}

/** Replaces each `<Fact>` in `parent` with its text; the rest get their Markdown. */
function walk(parent: Node, file: VFile, o: DocsOptions): void {
	const children = parent.children;
	if (!children) return;
	for (let i = 0; i < children.length; i++) {
		const node: Node = children[i];
		if (isJsx(node) && node.name === "Fact") {
			const id: string = attr(node, "id") ?? "";
			if (!isFactId(id)) {
				file.fail(
					`Unknown <Fact id="${id}" />: add it to src/lib/docs/facts.ts`,
					node as never,
				);
			}
			const text: Node = {
				type: "text",
				value: FACTS[id],
				position: node.position,
			};
			children[i] = text;
			replaceSource(file, text as unknown as Replaceable, FACTS[id]);
			continue;
		}
		if (isJsx(node) && node.name === "RuleTable") {
			const id: string = attr(node, "id") ?? "";
			if (!isTableId(id)) {
				file.fail(
					`Unknown <RuleTable id="${id}" />: add it to src/lib/docs/tables.ts`,
					node as never,
				);
			}
			// the copy is cut from the source by position: the tag's own range
			// gets the Markdown, the page gets a table in its place
			replaceSource(
				file,
				node as unknown as Replaceable,
				tableMarkdown(TABLES[id], o),
			);
			const nodes = tableNodes(TABLES[id]);
			children.splice(i, 1, ...nodes);
			i += nodes.length - 1;
			continue;
		}
		if (isJsx(node) && node.name === "RuleSources") {
			replaceSource(
				file,
				node as unknown as Replaceable,
				ruleSourcesMarkdown(`${o.origin}${RULE_SOURCES_PATH}`),
			);
			const nodes = ruleSourceNodes() as Node[];
			children.splice(i, 1, ...nodes);
			i += nodes.length - 1;
			continue;
		}
		// an MDX comment ({/* … */}) is for whoever edits the page, not its readers
		if (
			(node.type === "mdxFlowExpression" ||
				node.type === "mdxTextExpression") &&
			/^\s*\/\*[\s\S]*\*\/\s*$/.test(node.value ?? "")
		) {
			replaceSource(file, node as unknown as Replaceable, "");
			continue;
		}
		if (isJsx(node)) markdownFor(node, file, o);
		// a link to Ashdex goes to the Ashdex of this build
		if (node.type === "link" && node.url && isAshdexAsWritten(node.url)) {
			const url = o.ashdexOrigin + node.url.slice(ASHDEX_AS_WRITTEN.length);
			if (url !== node.url) {
				node.url = url;
				const at = node as unknown as Replaceable;
				replaceSource(file, at, (s) => `[${s.inner(at)}](${url})`);
			}
		}
		// a link inside the site reads as a full address once copied elsewhere
		if (node.type === "link" && node.url?.startsWith("/")) {
			const url = node.url;
			const at = node as unknown as Replaceable;
			replaceSource(file, at, (s) => `[${s.inner(at)}](${absolute(url, o)})`);
		}
		walk(node, file, o);
	}
}

function isAshdexAsWritten(url: string): boolean {
	return url === ASHDEX_AS_WRITTEN || url.startsWith(`${ASHDEX_AS_WRITTEN}/`);
}

function isContactMark(node: Node): boolean {
	return isJsx(node) && node.name === "ContactOnly";
}

/** Every `<ContactOnly />` mark, with the nodes it sits in (the root first). */
function contactMarks(
	parent: Node,
	ancestors: readonly Node[] = [],
): { mark: Node; chain: Node[] }[] {
	const chain = [...ancestors, parent];
	return (parent.children ?? []).flatMap((node) =>
		isContactMark(node) ? [{ mark: node, chain }] : contactMarks(node, chain),
	);
}

/**
 * Takes out every `<ContactOnly />`: the mark alone in a normal build, the
 * block it opens in a no-contact one (its list item, or else its paragraph),
 * with its line in the Markdown copy.
 */
function contactOnly(tree: Node, file: VFile, noContact: boolean): void {
	const source = String(file);
	for (const { mark, chain } of contactMarks(tree)) {
		if (!noContact) {
			replaceSource(file, mark as unknown as Replaceable, "");
			const siblings = chain[chain.length - 1].children ?? [];
			siblings.splice(siblings.indexOf(mark), 1);
			continue;
		}
		let at = chain.length - 1;
		while (at >= 0 && chain[at].type !== "paragraph") at--;
		const item = at > 0 && chain[at - 1].type === "listItem" ? at - 1 : at;
		if (item < 1) {
			file.fail(
				"<ContactOnly /> must sit in a paragraph or a list item",
				mark as never,
			);
		}
		const block = chain[item];
		const siblings = chain[item - 1].children ?? [];
		const index = siblings.indexOf(block);
		if (index < 0) continue; // taken out already, by another mark in it
		siblings.splice(index, 1);
		// the block's line goes with it, so the copy has no empty line in its place
		const start = block.position?.start.offset;
		let end = block.position?.end.offset;
		if (start === undefined || end === undefined) continue;
		if (source[end] === "\n") end += 1;
		replaceSource(
			file,
			{
				type: block.type,
				position: { start: { offset: start }, end: { offset: end } },
			} as unknown as Replaceable,
			"",
		);
	}
}

/** Keywords that point at the code; a no-contact build's pages do not carry them. */
const CONTACT_KEYWORDS = /^(open source|agpl)$/i;

/**
 * A page's frontmatter as this build serves it: in a no-contact build, without
 * the search keywords that point at the code. For fumadocs-mdx's `doc.frontmatter` hook.
 */
export function docsFrontmatter(
	data: Record<string, unknown>,
	options: Pick<DocsOptions, "noContact">,
): Record<string, unknown> {
	if (!options.noContact || !Array.isArray(data.keywords)) return data;
	return {
		...data,
		keywords: data.keywords.filter(
			(k) => !(typeof k === "string" && CONTACT_KEYWORDS.test(k.trim())),
		),
	};
}

export function remarkDocs(options: DocsOptions) {
	return (tree: unknown, file: VFile) => {
		contactOnly(tree as Node, file, options.noContact);
		walk(tree as Node, file, options);
	};
}

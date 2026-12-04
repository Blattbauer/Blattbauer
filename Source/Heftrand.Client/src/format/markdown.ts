import type { JSONContent } from "@tiptap/core";
import remarkDirective from "remark-directive";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import YAML from "yaml";

export interface Worksheet {
	meta: Record<string, unknown>;
	content: JSONContent;
}

interface MdNode {
	type: string;
	value?: string;
	name?: string;
	depth?: number;
	checked?: boolean | null;
	attributes?: Record<string, string | null | undefined> | null;
	children?: MdNode[];
	position?: { start: { offset?: number }; end: { offset?: number } };
}

type Mark = "bold" | "italic";

const processor = unified().use(remarkParse).use(remarkFrontmatter, ["yaml"]).use(remarkGfm).use(remarkMath).use(remarkDirective);

const markOrder: Mark[] = ["bold", "italic"];
const markSyntax: Record<Mark, string> = { bold: "**", italic: "*" };

export function parseWorksheet(source: string): Worksheet {
	const tree = processor.parse(source) as unknown as MdNode;
	let meta: Record<string, unknown> = {};
	const blocks: JSONContent[] = [];
	for (const node of tree.children ?? []) {
		if (node.type === "yaml") {
			meta = (YAML.parse(node.value ?? "") as Record<string, unknown> | null) ?? {};
		} else {
			blocks.push(parseBlock(node, source, false));
		}
	}
	if (blocks.length === 0) {
		blocks.push({ type: "paragraph" });
	}
	return { meta, content: { type: "doc", content: blocks } };
}

/** Reads only the front matter, which is much faster than parsing the whole worksheet when listing many of them. */
export function readMeta(source: string): Record<string, unknown> {
	const frontMatter = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(source);
	try {
		const meta: unknown = YAML.parse(frontMatter?.[1] ?? "");
		return meta && typeof meta === "object" && !Array.isArray(meta) ? meta as Record<string, unknown> : {};
	} catch {
		return {};
	}
}

export function serializeWorksheet(worksheet: Worksheet): string {
	const frontMatter = Object.keys(worksheet.meta).length > 0 ? `---\n${YAML.stringify(worksheet.meta)}---\n\n` : "";
	return frontMatter + serializeBlocks(worksheet.content.content ?? []) + "\n";
}

function parseBlock(node: MdNode, source: string, inTask: boolean): JSONContent {
	switch (node.type) {
		case "heading":
			if (!inTask) {
				return { type: "heading", attrs: { level: 2 }, content: parseInline(node.children ?? [], source, []) };
			}
			break;
		case "paragraph":
			return withContent({ type: "paragraph" }, parseInline(node.children ?? [], source, []));
		case "containerDirective":
			if (node.name === "task" && !inTask) {
				const content = (node.children ?? []).map(child => parseBlock(child, source, true));
				return {
					type: "task",
					attrs: { points: Number(node.attributes?.points ?? 0) || 0 },
					content: content.length > 0 ? content : [{ type: "paragraph" }],
				};
			}
			break;
		case "list":
			if (inTask && isChoiceList(node)) {
				return {
					type: "choice",
					content: (node.children ?? []).map(item => withContent(
						{ type: "choiceItem", attrs: { correct: item.checked === true } },
						parseInline(item.children?.[0]?.children ?? [], source, []))),
				};
			}
			break;
	}
	return { type: "raw", attrs: { source: sourceOf(node, source) } };
}

function isChoiceList(list: MdNode): boolean {
	return (list.children ?? []).every(item =>
		typeof item.checked === "boolean" &&
		(item.children ?? []).length <= 1 &&
		(item.children ?? []).every(child => child.type === "paragraph"));
}

function parseInline(nodes: MdNode[], source: string, marks: Mark[]): JSONContent[] {
	const result: JSONContent[] = [];
	for (const node of nodes) {
		switch (node.type) {
			case "text":
				result.push(...parseText(node.value ?? "", marks));
				break;
			case "strong":
				result.push(...parseInline(node.children ?? [], source, [...marks, "bold"]));
				break;
			case "emphasis":
				result.push(...parseInline(node.children ?? [], source, [...marks, "italic"]));
				break;
			case "inlineMath":
				result.push({ type: "math", attrs: { latex: node.value ?? "" } });
				break;
			case "textDirective":
				result.push(...parseText(sourceOf(node, source), marks));
				break;
			default:
				result.push({ type: "rawInline", attrs: { source: sourceOf(node, source) } });
		}
	}
	return mergeText(result);
}

/** Text directives such as the `:30` in `12:30` are no Heftrand syntax, so they are read back as text and must merge with their neighbours. */
function mergeText(nodes: JSONContent[]): JSONContent[] {
	const result: JSONContent[] = [];
	for (const node of nodes) {
		const previous = result.at(-1);
		if (previous?.type === "text" && node.type === "text" && JSON.stringify(previous.marks) === JSON.stringify(node.marks)) {
			result[result.length - 1] = { ...previous, text: previous.text! + node.text! };
		} else {
			result.push(node);
		}
	}
	return result;
}

function parseText(value: string, marks: Mark[]): JSONContent[] {
	const result: JSONContent[] = [];
	let last = 0;
	for (const match of value.matchAll(/\[\[(.+?)\]\]/g)) {
		if (match.index > last) {
			result.push(text(value.slice(last, match.index), marks));
		}
		result.push({ type: "gap", attrs: { answer: match[1] } });
		last = match.index + match[0].length;
	}
	if (last < value.length) {
		result.push(text(value.slice(last), marks));
	}
	return result;
}

function text(value: string, marks: Mark[]): JSONContent {
	const node: JSONContent = { type: "text", text: value };
	if (marks.length > 0) {
		node.marks = markOrder.filter(mark => marks.includes(mark)).map(type => ({ type }));
	}
	return node;
}

function withContent(node: JSONContent, content: JSONContent[]): JSONContent {
	return content.length > 0 ? { ...node, content } : node;
}

function sourceOf(node: MdNode, source: string): string {
	return source.slice(node.position?.start.offset ?? 0, node.position?.end.offset ?? 0);
}

function serializeBlocks(blocks: JSONContent[]): string {
	return blocks.map(serializeBlock).filter(block => block !== "").join("\n\n");
}

function serializeBlock(node: JSONContent): string {
	switch (node.type) {
		case "heading":
			return "## " + serializeInline(node.content ?? []);
		case "paragraph":
			return escapeLineStart(serializeInline(node.content ?? []));
		case "task": {
			const points = Number(node.attrs?.points ?? 0);
			return `:::task${points > 0 ? `{points=${points}}` : ""}\n${serializeBlocks(node.content ?? [])}\n:::`;
		}
		case "choice":
			return (node.content ?? [])
				.map(item => `- [${item.attrs?.correct ? "x" : " "}] ${serializeInline(item.content ?? [])}`)
				.join("\n");
		case "raw":
			return String(node.attrs?.source ?? "");
		default:
			return "";
	}
}

function serializeInline(nodes: JSONContent[]): string {
	const open: Mark[] = [];
	let result = "";
	const closeTo = (marks: Mark[]) => {
		const keep = open.findIndex(mark => !marks.includes(mark));
		if (keep < 0) {
			return;
		}
		while (open.length > keep) {
			result += markSyntax[open.pop()!];
		}
	};
	for (const run of splitWhitespace(nodes)) {
		const marks = markOrder.filter(mark => run.marks?.some(m => m.type === mark));
		closeTo(marks);
		for (const mark of marks.filter(mark => !open.includes(mark))) {
			result += markSyntax[mark];
			open.push(mark);
		}
		result += serializeInlineNode(run);
	}
	closeTo([]);
	return result;
}

/** Markdown does not allow emphasis to start or end with whitespace, so whitespace at the edges of marked text is written unmarked. */
function splitWhitespace(nodes: JSONContent[]): JSONContent[] {
	return nodes.flatMap(node => {
		if (node.type !== "text" || !node.marks?.length) {
			return [node];
		}
		const [, leading, inner, trailing] = /^(\s*)(.*?)(\s*)$/s.exec(node.text ?? "")!;
		return [
			...(leading ? [{ type: "text", text: leading }] : []),
			...(inner ? [{ ...node, text: inner }] : []),
			...(trailing ? [{ type: "text", text: trailing }] : []),
		];
	});
}

function serializeInlineNode(node: JSONContent): string {
	switch (node.type) {
		case "text":
			return escapeText(node.text ?? "");
		case "math":
			return `$${node.attrs?.latex ?? ""}$`;
		case "gap":
			return `[[${escapeText(String(node.attrs?.answer ?? ""))}]]`;
		case "rawInline":
			return String(node.attrs?.source ?? "");
		default:
			return "";
	}
}

function escapeText(value: string): string {
	return value.replace(/[\\*_$[\]`<~&]/g, "\\$&");
}

function escapeLineStart(value: string): string {
	return value.replace(/^([#>+-]|\d+(?=[.)]))/, match => /^\d/.test(match) ? match + "\\" : "\\" + match);
}

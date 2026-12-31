import type { JSONContent } from "@tiptap/core";
import remarkDirective from "remark-directive";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import YAML from "yaml";
import { exerciseKindOf, exerciseOptions, isOptionValue, isShown, maxExerciseColumns, maxExercises, optionValue, type OptionValue } from "./exercise-kinds";
import { isMathsData, isMathsKind, serializeMaths } from "./maths";

export interface Worksheet {
	meta: Record<string, unknown>;
	content: JSONContent;
}

interface MdNode {
	type: string;
	value?: string;
	name?: string;
	checked?: boolean | null;
	ordered?: boolean | null;
	start?: number | null;
	align?: (string | null)[] | null;
	url?: string;
	alt?: string | null;
	title?: string | null;
	attributes?: Record<string, string | null | undefined> | null;
	children?: MdNode[];
	position?: { start: { offset?: number; column?: number }; end: { offset?: number } };
}

interface Mark {
	type: string;
	attrs?: Record<string, unknown>;
}

/** Where a block stands, because tasks and columns allow fewer blocks than the top level, columns in a task only what the task allows, and subtasks no subtasks or columns. */
type Context = "top" | "task" | "column" | "taskColumn" | "subtask";

const processor = unified().use(remarkParse).use(remarkFrontmatter, ["yaml"]).use(remarkGfm).use(remarkMath).use(remarkDirective);

/** More rows than fit on a page are no writing space a worksheet needs, so such a block is kept as it is. */
export const maxRows = 40;

/** Writing space as ruled lines, squares, millimetre paper or empty space, each written as a directive of its name. */
export const lineKinds = ["lines", "grid", "mm", "space"] as const;

/** Fixed widths of gaps in cm, up to the width of the printed sheet. */
export const minGapWidth = 1;
export const maxGapWidth = 18;

/** Narrower images are too small to see on paper. */
const minImageWidth = 10;

/** Image heights in cm, up to what fits on a printed page. */
export const minImageHeight = 1;
export const maxImageHeight = 25;

const markOrder = ["link", "bold", "italic", "underline", "highlight", "textColor", "textSize"];
const emphasisOrder = ["bold", "italic"];
const emphasisSyntax: Record<string, string> = { bold: "**", italic: "*" };

/** Inline styles that Markdown lacks, written as text directives from the outermost to the innermost. */
const directives: { type: string; open: (mark: Mark) => string; close: (mark: Mark) => string }[] = [
	{ type: "link", open: () => "[", close: mark => `](${linkDestination(String(mark.attrs?.href))})` },
	{ type: "textColor", open: () => ":color[", close: mark => `]{c=${mark.attrs?.color}}` },
	{ type: "textSize", open: mark => `:${mark.attrs?.size}[`, close: () => "]" },
	{ type: "highlight", open: () => ":mark[", close: () => "]" },
	{ type: "underline", open: () => ":u[", close: () => "]" },
];

export function parseWorksheet(source: string): Worksheet {
	const tree = processor.parse(source) as unknown as MdNode;
	let meta: Record<string, unknown> = {};
	const blocks: JSONContent[] = [];
	for (const node of tree.children ?? []) {
		if (node.type === "yaml") {
			meta = (YAML.parse(node.value ?? "") as Record<string, unknown> | null) ?? {};
		} else {
			blocks.push(parseBlock(node, source, "top"));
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

function parseBlock(node: MdNode, source: string, context: Context): JSONContent {
	const inTask = context === "task" || context === "taskColumn" || context === "subtask";
	const takesSubtasks = inTask && context !== "subtask";
	switch (node.type) {
		case "heading":
			if (!inTask) {
				return { type: "heading", attrs: { level: 2 }, content: parseInline(node.children ?? [], source, []) };
			}
			break;
		case "paragraph":
			return imageOf(node) ?? withContent({ type: "paragraph" }, parseInline(node.children ?? [], source, []));
		case "containerDirective":
			if (node.name === "task" && !inTask) {
				const content = (node.children ?? []).map(child => parseBlock(child, source, "task"));
				const title = node.attributes?.title?.trim() ? [{ type: "taskTitle", content: [{ type: "text", text: node.attributes.title }] }] : [];
				return {
					type: "task",
					attrs: { points: Number(node.attributes?.points ?? 0) || 0, label: node.attributes?.label ?? "", difficulty: ["1", "2", "3"].includes(node.attributes?.difficulty ?? "") ? Number(node.attributes!.difficulty) : 0, restart: node.attributes?.restart === "", ...styleOf(node) },
					content: [...title, ...content.length > 0 ? content : [{ type: "paragraph" }]],
				};
			}
			if (node.name === "block" && (!inTask || Object.keys(node.attributes ?? {}).join() === "align")) {
				const content = (node.children ?? []).map(child => parseBlock(child, source, context));
				if (content.every(child => boxBlocks.includes(child.type!) || (context === "top" && isBoxColumns(child)))) {
					return { type: "box", attrs: styleOf(node), content: content.length > 0 ? content : [{ type: "paragraph" }] };
				}
			}
			if (node.name === "solution" && Object.keys(node.attributes ?? {}).length === 0) {
				const content = (node.children ?? []).map(child => {
					const block = parseBlock(child, source, "top");
					return solutionBlocks.includes(block.type!) ? block : { type: "raw", attrs: { source: sourceOf(child, source) } };
				});
				return { type: "solution", content: content.length > 0 ? content : [{ type: "paragraph" }] };
			}
			if (node.name === "note" && isNote(node)) {
				return {
					type: "note",
					attrs: { color: node.attributes?.color ?? "yellow", align: node.attributes?.align ?? null },
					content: node.children?.length
						? node.children.map(child => withContent({ type: "paragraph" }, parseInline(child.children ?? [], source, [])))
						: [{ type: "paragraph" }],
				};
			}
			if (node.name === "hint" && isHint(node)) {
				return {
					type: "hint",
					attrs: { mode: node.attributes?.mode ?? "upside" },
					content: node.children?.length
						? node.children.map(child => withContent({ type: "paragraph" }, parseInline(child.children ?? [], source, [])))
						: [{ type: "paragraph" }],
				};
			}
			if (node.name === "score" && !inTask && isScore(node)) {
				return {
					type: "score",
					attrs: {
						pass: node.attributes?.pass ?? defaultPassMark,
						background: node.attributes?.background ?? null,
						align: node.attributes?.align ?? null,
						size: node.attributes?.size ?? null,
					},
					content: node.children?.length
						? node.children.map(child => withContent({ type: "scoreLine" }, parseInline(child.children ?? [], source, [], true)))
						: [{ type: "scoreLine" }],
				};
			}
			if (node.name === "selfcheck" && !inTask) {
				const check = selfCheckOf(node, source);
				if (check) {
					return check;
				}
			}
			if (node.name === "figure" && Object.keys(node.attributes ?? {}).length === 0) {
				return { type: "figure", attrs: { source: figureSourceOf(sourceOf(node, source)) } };
			}
			if (node.name === "arithmetic" && Object.keys(node.attributes ?? {}).length === 0) {
				return { type: "arithmetic", attrs: { source: figureSourceOf(sourceOf(node, source)).split("\n").map(line => line.trim()).filter(Boolean).join("\n") } };
			}
			if (node.name === "timeline") {
				const timeline = timelineOf(node, source);
				if (timeline) {
					return timeline;
				}
			}
			if (node.name === "match") {
				const match = matchOf(node, source);
				if (match) {
					return match;
				}
			}
			const [table, ...rest] = node.children ?? [];
			const tableOptions = Object.entries(node.attributes ?? {});
			const tableWidths = widthsOf(node.attributes?.widths, table?.children?.[0]?.children?.length ?? 0);
			const answers = answersOf(node.attributes?.answers, table?.children?.length ?? 0, table?.children?.[0]?.children?.length ?? 0);
			const spans = table?.type === "table" ? spansOf(node.attributes?.spans, table) : undefined;
			const figures = table?.type === "table" ? cellFiguresOf(table, rest, source) : undefined;
			const knownOptions = (tableOptions.length > 0 || rest.length > 0) && tableOptions.every(([key, value]) =>
				(key === "header" && value === "none") || ((key === "striped" || key === "borderless") && value === "") ||
				(key === "valign" && value === "middle") || (key === "widths" && tableWidths) || (key === "answers" && answers) || (key === "spans" && spans))
				&& ![...answers ?? []].some(answer => spans?.covered.has(answer));
			if (node.name === "table" && knownOptions && table?.type === "table" && figures) {
				return {
					...tableOf(table, source, node.attributes?.header !== "none", tableWidths, answers, spans, figures),
					attrs: { striped: "striped" in node.attributes!, borderless: "borderless" in node.attributes!, valign: node.attributes?.valign ?? null },
				};
			}
			if (node.name === "subtasks" && takesSubtasks && Object.keys(node.attributes ?? {}).join() === "columns" && isWhole(node.attributes!.columns, 2, maxSubtaskColumns)
				&& node.children?.length === 1 && node.children[0].type === "list" && isSubtaskList(node.children[0])) {
				return { ...subtasksOf(node.children[0], source), attrs: { columns: Number(node.attributes!.columns) } };
			}
			if (node.name === "columns" && (context === "top" || context === "task") && (node.children ?? []).length > 0) {
				const widths = widthsOf(node.attributes?.widths, node.children!.length);
				const inner: Context = inTask ? "taskColumn" : "column";
				const columns = node.children!.map(child => {
					const blocks = isColumn(child) ? (child.children ?? []).map(block => parseBlock(block, source, inner)) : [parseBlock(child, source, inner)];
					return { type: "column", content: blocks.length > 0 ? blocks : [{ type: "paragraph" }] };
				});
				return { type: "columns", ...widths ? { attrs: { widths } } : {}, content: columns };
			}
			break;
		case "leafDirective": {
			const rows = Number(node.attributes?.rows ?? 3);
			const onlyRows = Object.keys(node.attributes ?? {}).every(key => key === "rows") && !node.children?.length;
			if ((lineKinds as readonly (string | undefined)[]).includes(node.name) && onlyRows && Number.isInteger(rows) && rows >= 1 && rows <= maxRows) {
				return { type: "lines", attrs: { kind: node.name, rows } };
			}
			const { url, size = "medium", caption = "", link, placement = "below", ...otherQr } = node.attributes ?? {};
			if (node.name === "qr" && url && Object.keys(otherQr).length === 0 && (qrSizes as readonly (string | null)[]).includes(size)
				&& (qrPlacements as readonly (string | null)[]).includes(placement) && (link == null || link === "") && !node.children?.length) {
				return { type: "qr", attrs: { url, size, caption: caption ?? "", link: link === "", placement } };
			}
			if (node.name === "pagebreak" && context === "top" && !Object.keys(node.attributes ?? {}).length && !node.children?.length) {
				return { type: "pageBreak" };
			}
			const { scale, thresholds, ...otherGrades } = node.attributes ?? {};
			const steps = thresholds?.split(",").map(Number);
			if (node.name === "grades" && !inTask && isGradingScale(scale) && Object.keys(otherGrades).length === 0 && !node.children?.length
				&& (thresholds == null || (/^\d+(,\d+)*$/.test(thresholds) && isGradeThresholds(steps!, scale)))) {
				return { type: "gradingScale", attrs: { scale, thresholds: steps ?? null } };
			}
			const data = Object.fromEntries(Object.entries(node.attributes ?? {}).map(([key, value]) => [key, value ?? ""]));
			if (isMathsKind(node.name) && !node.children?.length && isMathsData(node.name, data)) {
				return { type: "maths", attrs: { kind: node.name, data } };
			}
			const exercises = node.name === "exercises" && !node.children?.length ? exercisesOf(node.attributes ?? {}) : undefined;
			if (exercises) {
				return exercises;
			}
			const { per = "sheet", columns: stampColumns = "3", ...otherStamps } = node.attributes ?? {};
			if (node.name === "stampcard" && !inTask && Object.keys(otherStamps).length === 0 && !node.children?.length
				&& (stampCardModes as readonly (string | null)[]).includes(per) && isWhole(stampColumns, minStampColumns, maxStampColumns)) {
				return { type: "stampCard", attrs: { per, columns: Number(stampColumns) } };
			}
			break;
		}
		case "table":
			return tableOf(node, source, true);
		case "list":
			if (isChoiceList(node)) {
				return choiceOf(node, source);
			}
			if (takesSubtasks && isSubtaskList(node)) {
				return subtasksOf(node, source);
			}
			if (isBulletList(node)) {
				return {
					type: "bulletList",
					content: (node.children ?? []).map(item => withContent({ type: "bulletItem" }, parseInline(item.children?.[0]?.children ?? [], source, []))),
				};
			}
			break;
	}
	return { type: "raw", attrs: { source: sourceOf(node, source) } };
}

/** Columns written before a column could hold several blocks have one block for each column instead of this wrapper. */
const isColumn = (node: MdNode) => node.type === "containerDirective" && node.name === "column" && Object.keys(node.attributes ?? {}).length === 0;

/**
 * An image of the repository alone in its paragraph is an image block, with an optional width in percent of the line
 * or height in cm, and an alignment. Anything else after it keeps the paragraph as it is, so nothing is lost.
 * Paths start at the repository root, so they stay right when the worksheet moves to another folder.
 */
function imageOf(paragraph: MdNode): JSONContent | undefined {
	const [image, options, ...rest] = paragraph.children ?? [];
	const text = options?.type === "text" ? /^\{(.*)\}$/.exec(options.value ?? "")?.[1] : options ? undefined : "";
	if (image?.type !== "image" || image.title || !/^(\/[^\s()<>]+)?$/.test(image.url ?? "") || rest.length > 0 || text === undefined) {
		return undefined;
	}
	const attrs: Record<string, unknown> = { src: image.url, alt: image.alt ?? "", width: 100, height: null, align: null };
	for (const option of text.split(" ").filter(Boolean)) {
		const [, key, value] = /^(\w+)=(.+)$/.exec(option) ?? [];
		if (key === "width" && /^\d+$/.test(value) && Number(value) >= minImageWidth && Number(value) <= 100) {
			attrs.width = Number(value);
		} else if (key === "height" && /^\d+(\.5)?$/.test(value) && Number(value) >= minImageHeight && Number(value) <= maxImageHeight) {
			attrs.height = Number(value);
		} else if (key === "align" && (value === "center" || value === "right")) {
			attrs.align = value;
		} else {
			return undefined;
		}
	}
	return { type: "image", attrs };
}

export const noteColors = ["yellow", "pink", "green", "blue"] as const;

/** Only text paragraphs and the known colors and alignments are written back the same, so other notes are kept as they are. */
function isNote(node: MdNode): boolean {
	const { color = "yellow", align, ...other } = node.attributes ?? {};
	return Object.keys(other).length === 0
		&& (noteColors as readonly (string | null)[]).includes(color)
		&& (align === undefined || align === "center" || align === "right")
		&& (node.children ?? []).every(child => child.type === "paragraph" && !imageOf(child));
}

/** How a hint is printed: upside down below its task, on a strip to fold over, or on a card to cut out at the end; upside down is the default. */
export const hintModes = ["upside", "fold", "card"] as const;

function isHint(node: MdNode): boolean {
	const { mode = "upside", ...other } = node.attributes ?? {};
	return Object.keys(other).length === 0
		&& (hintModes as readonly (string | null)[]).includes(mode)
		&& (node.children ?? []).every(child => child.type === "paragraph" && !imageOf(child));
}

export const defaultPassMark = "50%";

/** Without a background the summary takes the color of the page header. */
export const scoreBackgrounds = ["none", "gray", "yellow", "blue", "green", "pink"] as const;

/** A share of the total points, such as `50%`, or a number of points. */
export function isPassMark(value: string): boolean {
	return /^\d+$/.test(value) || (/^\d+%$/.test(value) && parseInt(value) <= 100);
}

/** The places of a summary that Blattbauer fills in or draws, written as text directives such as `:total`, or `:total{}` right before a letter. */
const scoreElements: Record<string, string> = { ":total": "total", ":pass": "pass", ":field": "field", ":field{fill}": "fill" };

function isScore(node: MdNode): boolean {
	const { pass, background, align, size, ...other } = node.attributes ?? {};
	return Object.keys(other).length === 0
		&& (pass == null || isPassMark(pass))
		&& (background == null || (scoreBackgrounds as readonly string[]).includes(background))
		&& (align == null || align === "center" || align === "right")
		&& (size == null || size === "small")
		&& (node.children ?? []).every(child => child.type === "paragraph" && !imageOf(child));
}

/**
 * A self-check lists its answer = letter pairs, or the extra wrong answers of its answer pool, as one bullet per item.
 * The seed keeps the printed order the same across saves. Items with more than text and formulas are kept as they are.
 */
function selfCheckOf(node: MdNode, source: string): JSONContent | undefined {
	const { mode, seed = "1", tasks, ...other } = node.attributes ?? {};
	const [list, ...rest] = node.children ?? [];
	if (Object.keys(other).length > 0 || (mode != null && mode !== "word") || !/^\d+$/.test(seed ?? "") || (tasks != null && !taskRangesPattern.test(tasks))
		|| rest.length > 0 || (list && (list.type !== "list" || !isBulletList(list)))) {
		return undefined;
	}
	const items = (list?.children ?? []).map(item => {
		const nodes = parseInline(item.children?.[0]?.children ?? [], source, []);
		return nodes.every(part => (part.type === "text" && !part.marks) || part.type === "math")
			? nodes.map(part => part.type === "math" ? `$${part.attrs?.latex}$` : part.text).join("").trim()
			: "";
	});
	const pairs = mode === "word" ? items.map(splitPair) : [];
	if (items.some(item => !item) || pairs.some(pair => !pair)) {
		return undefined;
	}
	return { type: "selfCheck", attrs: { mode: mode ?? "pool", seed: Number(seed), pairs, extras: mode === "word" ? [] : items, tasks: tasks ?? "" } };
}

/** The tasks an answer pool collects its gaps from, such as `1-3,5`. */
export const taskRangesPattern = /^\d+(-\d+)?(,\d+(-\d+)?)*$/;

/** The letter follows the last `=`, as an answer may hold one itself, such as `x = 3 = L`. */
export function splitPair(line: string): { answer: string; letter: string } | undefined {
	const at = line.lastIndexOf("=");
	const answer = line.slice(0, at).trim();
	const letter = line.slice(at + 1).trim();
	return at > 0 && answer && letter ? { answer, letter } : undefined;
}

/** Codes 2, 3 and 4.5 cm wide; medium is the default. */
export const qrSizes = ["small", "medium", "large"] as const;

/** Where the caption goes; below is the default. */
export const qrPlacements = ["below", "right"] as const;

/** The usual shares of the total points in percent that each grade but the last needs, from the best grade down. */
export const gradeThresholds = { austria: [88, 75, 63, 50], germany: [92, 81, 67, 50, 30] } as const;

export type GradingScale = keyof typeof gradeThresholds;

const isGradingScale = (value: unknown): value is GradingScale => Object.keys(gradeThresholds).includes(String(value));

/** Whole percents that fall from grade to grade, so the grades stay in order. */
export function isGradeThresholds(thresholds: number[], scale: GradingScale): boolean {
	return thresholds.length === gradeThresholds[scale].length
		&& thresholds.every((value, index) => Number.isInteger(value) && value > 0 && value <= 100 && (index === 0 || value < thresholds[index - 1]));
}

/** Line breaks become `&#10;`, because a directive and its attributes stay on one line. */
const qrAttribute = (value: unknown) => String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/\r?\n/g, "&#10;");

const isWhole = (value: string | null | undefined, min: number, max: number) => /^\d+$/.test(value ?? "") && Number(value) >= min && Number(value) <= max;

/**
 * Only the settings of the kind are taken, and only where they apply, so a set with other settings is kept as it is. A setting with its default
 * is left out when writing, so it is not taken when reading either, and each set has one way of being written.
 */
function exercisesOf(attributes: Record<string, string | null | undefined>): JSONContent | undefined {
	const { kind = "", count = "12", columns = "3", seed, ...given } = attributes;
	const entry = exerciseKindOf(kind ?? "");
	if (!entry || !isWhole(count, 1, maxExercises) || !isWhole(columns, 1, maxExerciseColumns) || !isWhole(seed, 0, 2 ** 32 - 1)) {
		return undefined;
	}
	const attrs: Record<string, OptionValue> = {};
	for (const [name, value] of Object.entries(given)) {
		const option = entry.options.find(candidate => candidate.name === name);
		if (!option || value === null || value === undefined || !isOptionValue(option, value) || !option.always && value === String(option.default)) {
			return undefined;
		}
		attrs[name] = optionValue(option, value);
	}
	const options = exerciseOptions({ kind, ...attrs });
	if (entry.options.some(option => option.name in attrs && !isShown(option, options))) {
		return undefined;
	}
	for (const option of entry.options.filter(option => option.always && isShown(option, options))) {
		attrs[option.name] = options[option.name];
	}
	return { type: "exercises", attrs: { kind, count: Number(count), columns: Number(columns), seed: Number(seed), ...attrs } };
}

/** A stamp card has a field per worksheet of its folder, the default, or per task of these worksheets. */
export const stampCardModes = ["sheet", "task"] as const;
export const minStampColumns = 2;
export const maxStampColumns = 4;

/** Subtasks side by side, more of them would leave no room for their answers. */
const maxSubtaskColumns = 4;

export const timelineColors =["blue", "green", "red", "orange", "purple", "gray"] as const;

/**
 * A list whose items start with the date or time in bold, so a timeline reads as a list without Blattbauer.
 * Other content is kept as it is, because it would not be written back the same.
 */
function timelineOf(node: MdNode, source: string): JSONContent | undefined {
	const [list, ...rest] = node.children ?? [];
	const color = node.attributes?.color ?? "blue";
	const valid = rest.length === 0 && list?.type === "list" && !list.ordered
		&& Object.keys(node.attributes ?? {}).every(key => key === "color") && (timelineColors as readonly string[]).includes(color)
		&& (list.children ?? []).every(item => item.checked == null && (item.children ?? []).length <= 1 && (item.children ?? []).every(child => child.type === "paragraph"));
	if (!valid) {
		return undefined;
	}
	return {
		type: "timeline",
		attrs: { color },
		content: list.children!.map(item => {
			const [first, ...others] = item.children?.[0]?.children ?? [];
			const timed = first?.type === "strong";
			const time = timed ? parseInline(first.children ?? [], source, []) : [];
			const text = parseInline(timed ? others : item.children?.[0]?.children ?? [], source, []);
			if (text[0]?.type === "text") {
				text[0] = { ...text[0], text: text[0].text!.trimStart() };
				if (!text[0].text) {
					text.shift();
				}
			}
			const blank = time.every(part => part.type === "text" && !part.text?.trim());
			return {
				type: "timelineEntry",
				content: [withContent({ type: "timelineTime" }, blank ? [] : time), withContent({ type: "timelineText" }, text)],
			};
		}),
	};
}

/** An entry without a time whose text starts in bold gets a blank time, so the bold text is not read back as the time. */
function serializeTimelineEntry(entry: JSONContent): string {
	const [time, text] = entry.content ?? [];
	const when = serializeInline(time?.content ?? []).trim();
	const what = serializeInline(text?.content ?? []);
	const head = when ? `**${when}**` : text?.content?.[0]?.marks?.some(mark => mark.type === "bold") ? "**&nbsp;**" : "";
	return ["-", head, head ? what : escapeLineStart(what)].filter(Boolean).join(" ");
}

/**
 * Pairs written matched as `left → right`, so the solution reads as a list without Blattbauer. The right boxes print in the order of `order`,
 * the numbers of the right boxes from the top, so a box without a partner on the left can join them later. Boxes hold text, formulas, gaps and images.
 */
function matchOf(node: MdNode, source: string): JSONContent | undefined {
	const [list, ...rest] = node.children ?? [];
	const { order, ...other } = node.attributes ?? {};
	if (rest.length > 0 || Object.keys(other).length > 0 || list?.type !== "list" || !isBulletList(list)) {
		return undefined;
	}
	const pairs = list.children!.map(item => matchPartsOf(parseInline(item.children?.[0]?.children ?? [], source, [], false, true)));
	const numbers = order == null ? pairs.map((_, index) => index + 1) : /^\d+(,\d+)*$/.test(order) ? order.split(",").map(Number) : [];
	if (pairs.some(pair => !pair) || !isMatchOrder(numbers, pairs.length)) {
		return undefined;
	}
	return {
		type: "match",
		attrs: { order: numbers },
		content: pairs.map(pair => ({ type: "matchPair", content: [withContent({ type: "matchLeft" }, pair![0]), withContent({ type: "matchRight" }, pair![1])] })),
	};
}

/** Each number from 1 to the count once. */
export const isMatchOrder = (order: number[], count: number) => order.length === count && order.every(number => Number.isInteger(number) && number >= 1 && number <= count) && new Set(order).size === count;

/** The first arrow outside formulas parts the boxes, so only the right box can hold one itself. */
function matchPartsOf(nodes: JSONContent[]): [JSONContent[], JSONContent[]] | undefined {
	const at = nodes.findIndex(node => node.type === "text" && node.text!.includes("→"));
	if (at < 0) {
		return undefined;
	}
	const value = nodes[at].text!;
	const arrow = value.indexOf("→");
	const part = (text: string) => text ? [{ ...nodes[at], text }] : [];
	return [[...nodes.slice(0, at), ...part(value.slice(0, arrow).trimEnd())], [...part(value.slice(arrow + 1).trimStart()), ...nodes.slice(at + 1)]];
}

function serializeMatchPair(pair: JSONContent): string {
	const [left, right] = pair.content ?? [];
	return ["-", escapeLineStart(serializeInline(left?.content ?? [])), "→", serializeInline(right?.content ?? [])].filter(Boolean).join(" ");
}

/** The attributes that style tasks and boxes. */
export const styleKeys = ["border", "background", "pattern", "icon", "align"] as const;

export type BlockStyle = Record<typeof styleKeys[number], string | null>;

/** The blocks a styled box can hold, also side by side in columns. */
export const boxBlocks = ["paragraph", "heading", "table", "image", "lines", "choice"];

const isBoxColumns = (node: JSONContent) => node.type === "columns" && node.content!.every(column => column.content!.every(block => boxBlocks.includes(block.type!)));

/** The blocks of a worked solution. Other blocks are kept as source inside it, so they still show only in the solution. */
export const solutionBlocks = ["paragraph", "bulletList", "table", "image", "figure", "raw"];

function styleOf(node: MdNode): BlockStyle {
	return Object.fromEntries(styleKeys.map(key => [key, node.attributes?.[key] || null])) as BlockStyle;
}

function isChoiceList(list: MdNode): boolean {
	return (list.children ?? []).every(item =>
		typeof item.checked === "boolean" &&
		(item.children ?? []).length <= 1 &&
		(item.children ?? []).every(child => child.type === "paragraph"));
}

function choiceOf(list: MdNode, source: string): JSONContent {
	return {
		type: "choice",
		content: (list.children ?? []).map(item => withContent(
			{ type: "choiceItem", attrs: { correct: item.checked === true } },
			parseInline(item.children?.[0]?.children ?? [], source, []))),
	};
}

/** A list numbered from 1, each item with a line of text and the blocks of the task below it, as blocks it cannot hold are kept as they are. */
function isSubtaskList(list: MdNode): boolean {
	return list.ordered === true && list.start === 1 && (list.children ?? []).every(item => item.checked == null);
}

function subtasksOf(list: MdNode, source: string): JSONContent {
	return {
		type: "subtasks",
		content: (list.children ?? []).map(item => {
			const [first, ...rest] = item.children ?? [];
			const text = first?.type === "paragraph" ? first : undefined;
			return {
				type: "subtask",
				content: [withContent({ type: "paragraph" }, parseInline(text?.children ?? [], source, [])), ...subtaskBlocksOf(text ? rest : item.children ?? [], source)],
			};
		}),
	};
}

/** Read again without the indent of their list item, so that figures and blocks kept as they are do not take it on. */
function subtaskBlocksOf(blocks: MdNode[], source: string): JSONContent[] {
	if (blocks.length === 0) {
		return [];
	}
	const indent = (blocks[0].position?.start.column ?? 1) - 1;
	const inner = source.slice(blocks[0].position?.start.offset ?? 0, blocks.at(-1)!.position?.end.offset ?? 0).replace(new RegExp(`\\n {0,${indent}}`, "g"), "\n");
	return ((processor.parse(inner) as unknown as MdNode).children ?? []).map(child => parseBlock(child, inner, "subtask"));
}

/** Only bullets with one line of text per item are written back the same, so task lists and nested lists are kept as they are. */
function isBulletList(list: MdNode): boolean {
	return !list.ordered && (list.children ?? []).every(item =>
		item.checked == null &&
		(item.children ?? []).length <= 1 &&
		(item.children ?? []).every(child => child.type === "paragraph"));
}

function parseInline(nodes: MdNode[], source: string, marks: Mark[], score = false, cell = false): JSONContent[] {
	const result: JSONContent[] = [];
	/** The `{height=2}` after an image in a cell is its size, not text. */
	let imageOptions = "";
	for (const [index, node] of nodes.entries()) {
		switch (node.type) {
			case "text": {
				const written = (node.value ?? "").slice(imageOptions.length);
				imageOptions = "";
				/** The editor keeps spaces, so a space written after `<br>` would indent the next line. */
				const value = result[result.length - 1]?.type === "hardBreak" ? written.replace(/^[ \t]+/, "") : written;
				if (value) {
					result.push(text(value, marks));
				}
				break;
			}
			case "strong":
				result.push(...parseInline(node.children ?? [], source, [...marks, { type: "bold" }], score, cell));
				break;
			case "emphasis":
				result.push(...parseInline(node.children ?? [], source, [...marks, { type: "italic" }], score, cell));
				break;
			case "link":
				if (node.url && !node.title && node.children?.length) {
					result.push(...parseInline(node.children, source, [...marks, { type: "link", attrs: { href: node.url } }], score, cell));
				} else {
					result.push({ type: "rawInline", attrs: { source: sourceOf(node, source) } });
				}
				break;
			case "image": {
				const next = nodes[index + 1];
				const options = /^\{([^}]*)\}/.exec(next?.type === "text" ? next.value ?? "" : "");
				const height = /^height=(\d+(?:\.5)?)$/.exec(options?.[1] ?? "")?.[1];
				const valid = !options || (height && Number(height) >= minImageHeight && Number(height) <= maxImageHeight);
				if (cell && !node.title && /^(\/[^\s()<>]+)?$/.test(node.url ?? "") && valid) {
					imageOptions = options?.[0] ?? "";
					result.push(withMarks({ type: "cellImage", attrs: { src: node.url ?? "", alt: node.alt ?? "", height: height ? Number(height) : null } }, marks));
				} else {
					result.push({ type: "rawInline", attrs: { source: sourceOf(node, source) } });
				}
				break;
			}
			case "inlineMath":
				result.push(withMarks({ type: "math", attrs: { latex: node.value ?? "" } }, marks));
				break;
			case "html":
				result.push(/^<br\s*\/?>$/i.test(node.value ?? "") ? withMarks({ type: "hardBreak" }, marks) : { type: "rawInline", attrs: { source: sourceOf(node, source) } });
				break;
			case "textDirective": {
				const circle = node.name === "circle" ? /^:circle\[\](\{correct\})?$/.exec(sourceOf(node, source)) : null;
				if (circle) {
					result.push(withMarks({ type: "circle", ...circle[1] ? { attrs: { correct: true } } : {} }, marks));
					break;
				}
				const line = node.name === "line" ? /^:line\[\](?:\{([^}]*)\})?$/.exec(sourceOf(node, source)) : null;
				const lineAttributes = line && (line[1] === undefined ? {} : gapAttributes(line[1]));
				if (lineAttributes) {
					result.push(withMarks({ type: "gap", attrs: { answer: "", ...lineAttributes } }, marks));
					break;
				}
				if (node.name === "line" && sourceOf(node, source).startsWith(":line[]{")) {
					result.push({ type: "rawInline", attrs: { source: sourceOf(node, source) } });
					break;
				}
				const kind = score ? scoreElements[sourceOf(node, source).replace(/\{\}$/, "")] : undefined;
				if (kind) {
					result.push(withMarks({ type: "scoreElement", attrs: { kind } }, marks));
					break;
				}
				const mark = directiveMark(node, source);
				result.push(...(mark ? parseInline(node.children ?? [], source, [...marks, mark], score, cell) : [text(sourceOf(node, source), marks)]));
				break;
			}
			default:
				result.push({ type: "rawInline", attrs: { source: sourceOf(node, source) } });
		}
	}
	const formulas: string[] = [];
	return mergeText(result.map(node => node.type === "math" ? text(`\0${formulas.push(String(node.attrs?.latex)) - 1}\0`, (node.marks ?? []) as Mark[]) : node))
		.flatMap(node => node.type === "text" ? parseText(node.text!, (node.marks ?? []) as Mark[], formulas) : [node]);
}

/** Only directives with a label are styles, so a `:large` in plain text such as `size:large` stays text. */
function directiveMark(node: MdNode, source: string): Mark | undefined {
	if (!sourceOf(node, source).startsWith(`:${node.name}[`)) {
		return undefined;
	}
	switch (node.name) {
		case "u":
			return { type: "underline" };
		case "mark":
			return { type: "highlight" };
		case "color":
			return node.attributes?.c ? { type: "textColor", attrs: { color: node.attributes.c } } : undefined;
		case "small":
		case "large":
			return { type: "textSize", attrs: { size: node.name } };
	}
	return undefined;
}

/** Text directives such as the `:30` in `12:30` are no Blattbauer syntax, so they are read back as text and must merge with their neighbours before gaps like `[[12:30]]` are found. */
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

/**
 * Formulas stand in the text as numbered placeholders while gaps are found, so a gap such as `[[$\frac{5}{6}$]]` holds its formula
 * as `$...$` in the answer and brackets inside a formula start no gap.
 */
function parseText(value: string, marks: Mark[], formulas: string[]): JSONContent[] {
	const result: JSONContent[] = [];
	const plain = (part: string) => part.split(/\0(\d+)\0/).forEach((piece, index) => {
		if (index % 2) {
			result.push(withMarks({ type: "math", attrs: { latex: formulas[Number(piece)] } }, marks));
		} else if (piece) {
			result.push(text(piece, marks));
		}
	});
	let last = 0;
	for (const match of value.matchAll(/\[\[(.+?)\]\](?:\{([^}]*)\})?/g)) {
		const attributes = match[2] === undefined ? null : gapAttributes(match[2]);
		plain(value.slice(last, match.index));
		const answer = match[1].replace(/\0(\d+)\0/g, (_, index: string) => `$${formulas[Number(index)]}$`);
		result.push(withMarks({ type: "gap", attrs: { answer, ...attributes } }, marks));
		last = match.index + (attributes ? match[0].length : match[1].length + 4);
	}
	plain(value.slice(last));
	return result;
}

/** The attributes of a gap, `width=4` and `noline` in this order, or null for others, which stay text. */
function gapAttributes(value: string): { width?: number; line?: false } | null {
	const match = /^(?:width=([\d.]+)(?: (noline))?|(noline))$/.exec(value);
	const width = gapWidth(match?.[1]);
	if (!match || (match[1] && !width)) {
		return null;
	}
	return { ...width ? { width } : {}, ...match[2] || match[3] ? { line: false as const } : {} };
}

/** A width in cm in steps of half a cm, or null for a width that is not valid and stays text. */
function gapWidth(value: string | undefined): number | null {
	const width = Number(value);
	return value && /^\d+(\.5)?$/.test(value) && width >= minGapWidth && width <= maxGapWidth ? width : null;
}

function text(value: string, marks: Mark[]): JSONContent {
	return withMarks({ type: "text", text: value }, marks);
}

function withMarks(node: JSONContent, marks: Mark[]): JSONContent {
	return marks.length > 0 ? { ...node, marks: [...marks].sort((a, b) => markOrder.indexOf(a.type) - markOrder.indexOf(b.type)) } : node;
}

function withContent(node: JSONContent, content: JSONContent[]): JSONContent {
	return content.length > 0 ? { ...node, content } : node;
}

/** A figure is its own small language, so its lines are kept as written instead of being read as Markdown. */
function figureSourceOf(directive: string): string {
	const lines = directive.split(/\r?\n/).slice(1);
	if (/^\s*:{3,}\s*$/.test(lines.at(-1) ?? "")) {
		lines.pop();
	}
	return lines.join("\n");
}

function sourceOf(node: MdNode, source: string): string {
	return source.slice(node.position?.start.offset ?? 0, node.position?.end.offset ?? 0);
}

/** A list right after another one with the same marker would join it, so every other list of dashes is written with `*`. */
function serializeBlocks(blocks: JSONContent[]): string {
	let marker = "";
	return blocks.map(block => {
		marker = block.type === "choice" || block.type === "bulletList" ? marker === "-" ? "*" : "-" : "";
		return serializeBlock(block, marker);
	}).filter(block => block !== "").join("\n\n");
}

function serializeBlock(node: JSONContent, marker: string): string {
	switch (node.type) {
		case "heading":
			return "## " + serializeInline(node.content ?? []);
		case "paragraph":
		case "scoreLine":
			return escapeLineStart(serializeInline(node.content ?? []));
		case "score":
			return container("score", [
				node.attrs?.pass && node.attrs.pass !== defaultPassMark ? `pass=${node.attrs.pass}` : "",
				node.attrs?.background ? `background=${node.attrs.background}` : "",
				node.attrs?.align ? `align=${node.attrs.align}` : "",
				node.attrs?.size ? `size=${node.attrs.size}` : "",
			], serializeBlocks(node.content ?? []));
		case "task": {
			const points = Number(node.attrs?.points ?? 0);
			const label = node.attrs?.label ? `label=${attributeValue(String(node.attrs.label))}` : "";
			const difficulty = node.attrs?.difficulty ? `difficulty=${node.attrs.difficulty}` : "";
			const [first, ...rest] = node.content ?? [];
			const titleText = first?.type === "taskTitle" ? (first.content ?? []).map(child => child.text ?? "").join("") : "";
			const title = titleText.trim() ? `title=${attributeValue(titleText)}` : "";
			const blocks = first?.type === "taskTitle" ? rest : node.content ?? [];
			return container("task", [node.attrs?.restart ? "restart" : "", points > 0 ? `points=${points}` : "", label, difficulty, title, ...styleAttributes(node)], serializeBlocks(blocks));
		}
		case "box":
			return container("block", styleAttributes(node), serializeBlocks(node.content ?? []));
		case "solution":
			return container("solution", [], serializeBlocks(node.content ?? []));
		case "columns": {
			const bodies = (node.content ?? []).map(column => serializeBlocks(column.content ?? []));
			const inner = Math.max(...bodies.map(longestFence));
			return container("columns", [validWidths(node.attrs?.widths, bodies.length) ? `widths=${node.attrs!.widths.join(",")}` : ""],
				bodies.map(body => container("column", [], body, inner)).join("\n\n"));
		}
		case "choice":
			return (node.content ?? [])
				.map(item => `${marker} [${item.attrs?.correct ? "x" : " "}] ${serializeInline(item.content ?? [])}`)
				.join("\n");
		case "bulletList":
			return (node.content ?? [])
				.map(item => `${marker}${item.content?.length ? " " + escapeLineStart(serializeInline(item.content)) : ""}`)
				.join("\n");
		case "subtasks": {
			const list = (node.content ?? []).map((item, index) => {
				const [text, ...blocks] = item.content ?? [];
				const number = `${index + 1}.`;
				const line = `${number}${text?.content?.length ? " " + escapeLineStart(serializeInline(text.content)) : ""}`;
				const indent = " ".repeat(number.length + 1);
				const body = serializeBlocks(blocks);
				if (!body) {
					return line;
				}
				/** Lists follow their text right away; other blocks need a blank line so as not to continue the text, which an item without text may not start with. */
				const separator = text?.content?.length && !["choice", "bulletList"].includes(blocks[0].type!) ? "\n\n" : "\n";
				return line + separator + body.split("\n").map(row => row && indent + row).join("\n");
			}).join("\n");
			return node.attrs?.columns ? container("subtasks", [`columns=${node.attrs.columns}`], list) : list;
		}
		case "note":
			return container("note", [node.attrs?.color && node.attrs.color !== "yellow" ? `color=${node.attrs.color}` : "", node.attrs?.align ? `align=${node.attrs.align}` : ""], serializeBlocks(node.content ?? []));
		case "hint":
			return container("hint", [node.attrs?.mode && node.attrs.mode !== "upside" ? `mode=${node.attrs.mode}` : ""], serializeBlocks(node.content ?? []));
		case "timeline":
			return container("timeline", [node.attrs?.color && node.attrs.color !== "blue" ? `color=${node.attrs.color}` : ""], (node.content ?? []).map(serializeTimelineEntry).join("\n"));
		case "match": {
			const order: number[] = node.attrs?.order ?? [];
			return container("match", [order.some((number, index) => number !== index + 1) ? `order=${order.join(",")}` : ""], (node.content ?? []).map(serializeMatchPair).join("\n"));
		}
		case "lines":
			return `::${node.attrs?.kind}{rows=${node.attrs?.rows}}`;
		case "pageBreak":
			return "::pagebreak";
		case "maths":
			return serializeMaths(node.attrs?.kind, node.attrs?.data ?? {});
		case "exercises": {
			const { kind, count, columns, seed } = node.attrs ?? {};
			const options = exerciseOptions(node.attrs ?? {});
			const written = (exerciseKindOf(kind)?.options ?? [])
				.filter(option => isShown(option, options) && (option.always || String(options[option.name]) !== String(option.default)))
				.map(option => ` ${option.name}=${options[option.name]}`);
			return `::exercises{kind=${kind}${written.join("")} count=${count} columns=${columns} seed=${seed}}`;
		}
		case "stampCard": {
			const options = [node.attrs?.per === "task" ? "per=task" : "", node.attrs?.columns && node.attrs.columns !== 3 ? `columns=${node.attrs.columns}` : ""].filter(Boolean);
			return `::stampcard${options.length > 0 ? `{${options.join(" ")}}` : ""}`;
		}
		case "image": {
			const { width = 100, height, align } = node.attrs ?? {};
			const options = [height ? `height=${height}` : width < 100 ? `width=${width}` : "", align ? `align=${align}` : ""].filter(Boolean).join(" ");
			return `![${escapeText(String(node.attrs?.alt ?? ""))}](${node.attrs?.src})${options ? `{${options}}` : ""}`;
		}
		case "figure":
			return container("figure", [], String(node.attrs?.source ?? "").trimEnd());
		case "arithmetic":
			return node.attrs?.source ? container("arithmetic", [], String(node.attrs.source)) : "";
		case "qr": {
			if (!node.attrs?.url) {
				return "";
			}
			const { url, caption, link, placement, size } = node.attrs;
			const options = [
				`url="${qrAttribute(url)}"`,
				caption ? `caption="${qrAttribute(caption)}"` : "",
				link ? "link" : "",
				placement && placement !== "below" ? `placement=${placement}` : "",
				size && size !== "medium" ? `size=${size}` : "",
			];
			return `::qr{${options.filter(Boolean).join(" ")}}`;
		}
		case "selfCheck": {
			const word = node.attrs?.mode === "word";
			const items: string[] = word
				? (node.attrs?.pairs ?? []).map((pair: { answer: string; letter: string }) => `${escapeAnswer(pair.answer)} = ${escapeText(pair.letter)}`)
				: (node.attrs?.extras ?? []).map(escapeAnswer);
			return container("selfcheck", [word ? "mode=word" : "", `seed=${node.attrs?.seed ?? 1}`, node.attrs?.tasks ? `tasks=${node.attrs.tasks}` : ""], items.map(item => `- ${escapeLineStart(item)}`).join("\n"));
		}
		case "gradingScale":
			return `::grades{scale=${node.attrs?.scale}${node.attrs?.thresholds ? ` thresholds=${node.attrs.thresholds.join(",")}` : ""}}`;
		case "table": {
			const grid = cellGrid(node);
			const starts = grid.flatMap((row, top) => row.flatMap((entry, left) => entry?.top === top && entry.left === left ? [{ ...entry, position: `${top + 1}:${left + 1}` }] : []));
			const figures: string[] = [];
			const [header = [], ...body] = grid.map((row, top) => row.map((entry, left) => entry?.top === top && entry.left === left ? serializeCell(entry.cell, figures) : ""));
			const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
			const delimiters = (grid[0] ?? []).map(entry => alignDelimiters[entry?.cell.attrs?.align] ?? "---");
			const table = [line(header), line(delimiters), ...body.map(line), ...figures.map((figure, index) => `\n${container("figure", [`id=${index + 1}`], figure.trimEnd())}`)].join("\n");
			const highlighted = (grid[0] ?? []).every(entry => entry?.cell.type === "tableHeader");
			const widths = columnWidths(node);
			const answers = starts.flatMap(({ cell, position }) => cell.attrs?.answer ? [position] : []);
			const spans = starts.flatMap(({ cell, position }) => {
				const { colspan = 1, rowspan = 1 } = cell.attrs ?? {};
				return colspan > 1 || rowspan > 1 ? [`${position}:${colspan}x${rowspan}`] : [];
			});
			const options = [
				highlighted ? "" : "header=none",
				node.attrs?.striped ? "striped" : "",
				node.attrs?.borderless ? "borderless" : "",
				node.attrs?.valign === "middle" ? "valign=middle" : "",
				widths ? `widths=${widths.join(",")}` : "",
				answers.length > 0 ? `answers=${answers.join(",")}` : "",
				spans.length > 0 ? `spans=${spans.join(",")}` : "",
			].filter(Boolean);
			return options.length > 0 || figures.length > 0 ? container("table", options, table) : table;
		}
		case "raw":
			return String(node.attrs?.source ?? "");
		default:
			return "";
	}
}

/**
 * GFM splits a row at every `|` before it reads the cells, even inside formulas, so each one in a cell is escaped.
 * A pipe after an odd number of backslashes is escaped already, as in kept source.
 * A figure in the cell is added to the figures written below the table, and the cell points to it by its number.
 */
function serializeCell(cell: JSONContent, figures: string[]): string {
	const parts = (cell.content ?? []).map(child => child.type === "figure"
		? `:figure[${figures.push(String(child.attrs?.source ?? ""))}]`
		: serializeInline(child.content ?? []).replace(/(?<!\\)((?:\\\\)*)\|/g, "$1\\|"));
	return parts.filter(Boolean).join(" ");
}

const alignDelimiters: Record<string, string> = { left: ":---", center: ":---:", right: "---:" };

/**
 * GFM always has a header row, so a table whose first row is not highlighted, or with other options such as striped rows,
 * no borders, vertically centered cells, answer cells or merged cells, comes in a `:::table{header=none striped borderless valign=middle answers=2:1 spans=1:1:2x1}` container.
 * Columns are aligned in the GFM delimiter row, which every cell of the column keeps.
 */
function tableOf(node: MdNode, source: string, header: boolean, widths?: number[], answers?: Set<string>, spans?: Spans, figures?: Map<string, string>): JSONContent {
	const width = node.children?.[0]?.children?.length ?? 0;
	const cellContent = (children: MdNode[]): JSONContent[] => {
		const figure = figures?.get(figureReferenceOf(children.at(-1), source) ?? "");
		const text = figure === undefined ? children : children.slice(0, -1).map((child, index, rest) =>
			index === rest.length - 1 && child.type === "text" ? { ...child, value: child.value?.trimEnd() } : child);
		return [
			withContent({ type: "paragraph" }, unescapeCellMath(parseInline(text, source, [], false, true))),
			...figure === undefined ? [] : [{ type: "figure", attrs: { source: figure } }],
		];
	};
	return {
		type: "table",
		content: (node.children ?? []).map((row, index) => ({
			type: "tableRow",
			content: Array.from({ length: width }, (_, column) => column).filter(column => !spans?.covered.has(`${index + 1}:${column + 1}`)).map(column => {
				const [colspan, rowspan] = spans?.starts.get(`${index + 1}:${column + 1}`) ?? [1, 1];
				const attrs = {
					...colspan > 1 ? { colspan } : {},
					...rowspan > 1 ? { rowspan } : {},
					...widths ? { colwidth: widths.slice(column, column + colspan).map(share => Math.round(share / 100 * sheetWidth)) } : {},
					...node.align?.[column] ? { align: node.align[column] } : {},
					...answers?.has(`${index + 1}:${column + 1}`) ? { answer: true } : {},
				};
				return {
					type: index === 0 && header ? "tableHeader" : "tableCell",
					...Object.keys(attrs).length > 0 ? { attrs } : {},
					content: cellContent(row.children?.[column]?.children ?? []),
				};
			}),
		})),
	};
}

/** The number in a `:figure[1]` at the end of a cell, which points to the figure written below the table. */
function figureReferenceOf(node: MdNode | undefined, source: string): string | undefined {
	return node?.type === "textDirective" && node.name === "figure" ? /^:figure\[(\d+)\]$/.exec(sourceOf(node, source))?.[1] : undefined;
}

/**
 * A figure has lines of its own, which a row of a table cannot hold, so `:::figure{id=1}` containers below the table hold them
 * and the cells point to them. Each one must be pointed to exactly once, so none is lost or shown twice.
 */
function cellFiguresOf(table: MdNode, containers: MdNode[], source: string): Map<string, string> | undefined {
	const figures = new Map<string, string>();
	for (const container of containers) {
		const id = container.attributes?.id;
		if (container.type !== "containerDirective" || container.name !== "figure" || Object.keys(container.attributes ?? {}).join() !== "id" || !/^\d+$/.test(id ?? "") || figures.has(id!)) {
			return undefined;
		}
		figures.set(id!, figureSourceOf(sourceOf(container, source)));
	}
	const references = (table.children ?? []).flatMap(row => (row.children ?? []).flatMap(cell => figureReferenceOf(cell.children?.at(-1), source) ?? []));
	return references.length === figures.size && references.every(id => figures.has(id)) && new Set(references).size === figures.size ? figures : undefined;
}

/** The width of the printed sheet between its margins in CSS pixels, 180 mm, which column widths in pixels are relative to. */
export const sheetWidth = 680;

/** Columns narrower than this share of the width cannot hold a word. */
export const minColumnWidth = 5;

/** Widths in percent, one per column, such as `20,60,20`. */
function widthsOf(value: string | null | undefined, columns: number): number[] | undefined {
	const widths = (value ?? "").split(",").map(Number);
	return validWidths(widths, columns) ? widths : undefined;
}

/** Answer cells as `row:column` from 1, counting the first row of the Markdown table, such as `2:2,3:1`. */
function answersOf(value: string | null | undefined, rows: number, columns: number): Set<string> | undefined {
	const cells = (value ?? "").split(",");
	return cells.every(cell => {
		const [, row, column] = /^(\d+):(\d+)$/.exec(cell) ?? [];
		return isWhole(row, 1, rows) && isWhole(column, 1, columns);
	}) ? new Set(cells) : undefined;
}

/** Merged cells by the `row:column` they start at, with the columns and rows they span, and the positions they cover besides. */
interface Spans {
	starts: Map<string, [number, number]>;
	covered: Set<string>;
}

/**
 * Merged cells as `row:column:columnsxrows`, such as `1:1:2x1`. They must not overlap, and the cells they cover must be empty,
 * because that text would not be on the sheet.
 */
function spansOf(value: string | null | undefined, table: MdNode): Spans | undefined {
	const rows = table.children ?? [];
	const columns = rows[0]?.children?.length ?? 0;
	const spans: Spans = { starts: new Map(), covered: new Set() };
	const taken = new Set<string>();
	for (const span of (value ?? "").split(",")) {
		const [, top, left, width, height] = /^(\d+):(\d+):(\d+)x(\d+)$/.exec(span)?.map(Number) ?? [];
		if (!(top >= 1 && left >= 1 && width >= 1 && height >= 1 && width * height > 1 && top + height - 1 <= rows.length && left + width - 1 <= columns)) {
			return undefined;
		}
		spans.starts.set(`${top}:${left}`, [width, height]);
		for (let row = top; row < top + height; row++) {
			for (let column = left; column < left + width; column++) {
				const position = `${row}:${column}`;
				if (taken.has(position) || (position !== `${top}:${left}` && rows[row - 1].children?.[column - 1]?.children?.length)) {
					return undefined;
				}
				taken.add(position);
				if (position !== `${top}:${left}`) {
					spans.covered.add(position);
				}
			}
		}
	}
	return spans;
}

/** The cells of a table by row and column, a merged cell at every position it covers, with the row and column it starts at. */
function cellGrid(table: JSONContent): ({ cell: JSONContent; top: number; left: number } | undefined)[][] {
	const rows = table.content ?? [];
	const grid = rows.map(() => [] as ({ cell: JSONContent; top: number; left: number } | undefined)[]);
	rows.forEach((row, top) => {
		let left = 0;
		for (const cell of row.content ?? []) {
			while (grid[top][left]) {
				left++;
			}
			const { colspan = 1, rowspan = 1 } = cell.attrs ?? {};
			for (let index = top; index < Math.min(top + rowspan, rows.length); index++) {
				for (let column = left; column < left + colspan; column++) {
					grid[index][column] = { cell, top, left };
				}
			}
			left += colspan;
		}
	});
	return grid;
}

function validWidths(widths: unknown, columns: number): widths is number[] {
	return Array.isArray(widths) && widths.length === columns && columns > 1 &&
		widths.every(width => Number.isInteger(width) && width >= minColumnWidth && width <= 100);
}

/**
 * The column widths of a table in percent, from the widths in pixels that dragging a column border gives its cells.
 * Columns without a width share what is left of the sheet, so the result does not depend on how wide the screen is.
 */
export function columnWidths(table: JSONContent): number[] | undefined {
	const pixels = (cellGrid(table)[0] ?? []).map((entry, column) => Number((entry?.cell.attrs?.colwidth as number[] | null)?.[column - entry!.left]) || 0);
	const unset = pixels.filter(width => !width).length;
	if (pixels.length < 2 || unset === pixels.length) {
		return undefined;
	}
	const rest = Math.max(sheetWidth * minColumnWidth / 100, (sheetWidth - pixels.reduce((sum, width) => sum + width, 0)) / (unset || 1));
	const widths = pixels.map(width => width || rest);
	const total = widths.reduce((sum, width) => sum + width, 0);
	return widths.map(width => Math.max(minColumnWidth, Math.round(width / total * 100)));
}

/** The math parser keeps the escaped pipes of a cell, also in the formulas of a gap, which text loses by itself. */
function unescapeCellMath(nodes: JSONContent[]): JSONContent[] {
	const unescape = (latex: string) => latex.replace(/\\\|/g, "|");
	return nodes.map(node => node.type === "math"
		? { ...node, attrs: { latex: unescape(String(node.attrs?.latex)) } }
		: node.type === "gap" ? { ...node, attrs: { ...node.attrs, answer: String(node.attrs?.answer).replace(/\$[^$]+\$/g, unescape) } } : node);
}

function styleAttributes(node: JSONContent): string[] {
	return styleKeys.map(key => node.attrs?.[key] ? `${key}=${node.attrs[key]}` : "");
}

/** A directive attribute value, quoted only when it has characters that would end it. */
function attributeValue(value: string): string {
	return /^[^\s"'=<>`{}&]+$/.test(value) ? value : `"${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`;
}

const longestFence = (body: string) => Math.max(2, ...[...body.matchAll(/^ *(:{3,})/gm)].map(match => match[1].length));

/** Uses one colon more than the longest fence inside, so that nested containers close where they should. */
function container(name: string, attributes: string[], body: string, inner = longestFence(body)): string {
	const fence = ":".repeat(inner + 1);
	const list = attributes.filter(Boolean).join(" ");
	return `${fence}${name}${list ? `{${list}}` : ""}\n${body}\n${fence}`;
}

function serializeInline(nodes: JSONContent[], level = 0): string {
	if (level === directives.length) {
		return serializeEmphasis(nodes);
	}
	const directive = directives[level];
	const markOf = (node: JSONContent) => node.marks?.find(mark => mark.type === directive.type) as Mark | undefined;
	let result = "";
	for (let start = 0; start < nodes.length;) {
		const mark = markOf(nodes[start]);
		let end = start + 1;
		while (end < nodes.length && JSON.stringify(markOf(nodes[end])) === JSON.stringify(mark)) {
			end++;
		}
		const inner = serializeInline(nodes.slice(start, end), level + 1);
		result += mark && directive.type === "link" && isAutolink(nodes.slice(start, end), String(mark.attrs?.href))
			? `<${mark.attrs?.href}>`
			: mark ? directive.open(mark) + inner + directive.close(mark) : inner;
		start = end;
	}
	return result;
}

/** A link that shows its own address is written as `<address>`, as it is typed in Markdown, if the address can stand there. */
function isAutolink(nodes: JSONContent[], href: string): boolean {
	return /^[a-z][a-z\d+.-]{1,31}:[^\s<>]*$/i.test(href) &&
		nodes.every(node => node.type === "text" && node.marks?.length === 1) &&
		nodes.map(node => node.text).join("") === href;
}

/** Addresses with spaces, brackets or backslashes go in angle brackets, which they cannot end early. */
function linkDestination(href: string): string {
	return /[\s()<>\\]/.test(href) ? `<${href.replace(/[\s<>\\]/g, encodeURIComponent)}>` : href;
}

function serializeEmphasis(nodes: JSONContent[]): string {
	const open: string[] = [];
	let result = "";
	const closeTo = (marks: string[]) => {
		const keep = open.findIndex(mark => !marks.includes(mark));
		if (keep < 0) {
			return;
		}
		while (open.length > keep) {
			result += emphasisSyntax[open.pop()!];
		}
	};
	const runs = splitWhitespace(nodes);
	for (const [index, run] of runs.entries()) {
		const marks = emphasisOrder.filter(mark => run.marks?.some(m => m.type === mark));
		closeTo(marks);
		for (const mark of marks.filter(mark => !open.includes(mark))) {
			result += emphasisSyntax[mark];
			open.push(mark);
		}
		result += serializeInlineNode(run);
		const next = runs[index + 1];
		if (run.type === "scoreElement" && run.attrs?.kind !== "fill" && /^[\w-]/.test(next?.type === "text" ? next.text ?? "" : "") && JSON.stringify(next.marks) === JSON.stringify(run.marks)) {
			result += "{}";
		}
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
			return mathSpan(String(node.attrs?.latex ?? ""));
		case "gap": {
			const attributes = [node.attrs?.width ? `width=${node.attrs.width}` : "", node.attrs?.line === false ? "noline" : ""].filter(Boolean).join(" ");
			return `${node.attrs?.answer ? `[[${escapeAnswer(String(node.attrs.answer))}]]` : ":line[]"}${attributes ? `{${attributes}}` : ""}`;
		}
		case "hardBreak":
			return "<br>";
		case "circle":
			return node.attrs?.correct ? ":circle[]{correct}" : ":circle[]";
		case "cellImage":
			return `![${escapeText(String(node.attrs?.alt ?? ""))}](${node.attrs?.src ?? ""})${node.attrs?.height ? `{height=${node.attrs.height}}` : ""}`;
		case "rawInline":
			return String(node.attrs?.source ?? "");
		case "scoreElement":
			return Object.keys(scoreElements).find(syntax => scoreElements[syntax] === node.attrs?.kind) ?? "";
		default:
			return "";
	}
}

/**
 * A formula ends at the first run of as many dollar signs as it starts with, so one holding dollar signs, such as `\colorbox{yellow}{$x$}`,
 * gets a longer run, and spaces, which Markdown drops again, keep a dollar sign at its edge from joining that run.
 */
function mathSpan(latex: string): string {
	const fence = "$".repeat(Math.max(0, ...(latex.match(/\$+/g) ?? []).map(run => run.length)) + 1);
	const padding = /^\$|\$$/.test(latex) ? " " : "";
	return fence + padding + latex + padding + fence;
}

/**
 * Escapes `{` as well, because it would otherwise be read as the attributes of a style directive right before it,
 * and the colon of a text such as `:total`, which a summary would read as the total.
 */
function escapeText(value: string): string {
	return value.replace(/[\\*_$[\]`<~&{]/g, "\\$&").replace(/:(?=(?:total|pass|field)(?![\w-]))/g, "\\:");
}

/** An answer is text with formulas between `$` signs, which stay unescaped. */
function escapeAnswer(answer: string): string {
	return answer.split(/(\$[^$]+\$)/).map((part, index) => index % 2 ? part : escapeText(part)).join("");
}

/** Leading spaces would be dropped or, from four on, read as code, so the first one is written as a character reference. */
function escapeLineStart(value: string): string {
	return value.replace(/^([#>+-]|:(?=:)|\d+(?=[.)]))/, match => /^\d/.test(match) ? match + "\\" : "\\" + match).replace(/^[ \t]/, space => `&#${space.charCodeAt(0)};`);
}

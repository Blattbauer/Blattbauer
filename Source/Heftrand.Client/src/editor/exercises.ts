import { Node, type Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import katex from "katex";
import { decimalKinds, defaultTables, exerciseKinds, exerciseRanges, gapKinds, gapPositions, isTables, maxDecimals, maxExerciseColumns, maxExercises, tableKinds } from "../format/markdown";
import { t } from "../i18n";

export interface ExerciseSettings {
	kind: string;
	count: number;
	columns: number;
	seed: number;
	max: number;
	tables: string;
	decimals?: number;
	gap?: string;
}

export interface Exercise {
	question: string;
	answer: string;
}

/** Mulberry32: small, and the same seed always gives the same numbers, so a saved set does not change. */
export function seededRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let value = Math.imul(state ^ (state >>> 15), state | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
	};
}

export const newSeed = () => Math.floor(Math.random() * 2 ** 32);

/** Group B is derived from the stored seed, so it needs no seed of its own and stays the same as well. */
export const groupSeed = (seed: number, group: string) => group === "B" ? (seed ^ 0x9e3779b9) >>> 0 : seed;

/** Marks where the line to write on goes in a question; without it the line follows the question. */
export const gapMark = "__";

const gapPlaces = ["result", "first", "second"];

const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

function fraction(numerator: number, denominator: number): string {
	const divisor = gcd(numerator, denominator);
	return denominator === divisor ? String(numerator / divisor) : `${numerator / divisor}/${denominator / divisor}`;
}

export function generateExercises({ kind, count, seed, max, tables, decimals = 0, gap = "result" }: ExerciseSettings): Exercise[] {
	const next = seededRandom(seed);
	const int = (min: number, top: number) => min + Math.floor(next() * (top - min + 1));
	const factors = tables.split(",").map(Number);
	/** Numbers are drawn whole in tenths or hundredths, so sums and differences have no rounding errors. */
	const scale = 10 ** decimals;
	const decimal = (value: number) => String(value / scale);
	/** The place of the gap is drawn only for a mixed set, so a set without gaps keeps the numbers it was saved with. */
	const task = (a: number, sign: string, b: number, result: number, show = decimal): Exercise => {
		switch (gap === "mixed" ? gapPlaces[int(0, 2)] : gap) {
			case "first":
				return { question: `${gapMark} ${sign} ${show(b)} = ${show(result)}`, answer: show(a) };
			case "second":
				return { question: `${show(a)} ${sign} ${gapMark} = ${show(result)}`, answer: show(b) };
			default:
				return { question: `${show(a)} ${sign} ${show(b)} =`, answer: show(result) };
		}
	};
	const one = (): Exercise => {
		switch (kind) {
			case "add": {
				const a = int(1, max * scale - 1);
				const b = int(1, max * scale - a);
				return task(a, "+", b, a + b);
			}
			case "subtract": {
				const a = int(2, max * scale);
				const b = int(1, a - 1);
				return task(a, "−", b, a - b);
			}
			case "multiply": {
				const table = factors[int(0, factors.length - 1)];
				const factor = int(1, 10);
				return task(factor, "×", table, factor * table, String);
			}
			case "divide": {
				const divisor = factors[int(0, factors.length - 1)];
				const quotient = int(1, 10);
				return task(divisor * quotient, "÷", divisor, quotient, String);
			}
			case "fractions": {
				const b = int(2, max);
				const d = int(2, max);
				const a = int(1, b - 1);
				const c = int(1, d - 1);
				return { question: `${a}/${b} + ${c}/${d} =`, answer: fraction(a * d + c * b, b * d) };
			}
			default: {
				const a = int(2, 9);
				const x = int(1, max);
				const b = int(1, max);
				const minus = next() < 0.5 && a * x > b;
				return { question: `${a}x ${minus ? "−" : "+"} ${b} = ${minus ? a * x - b : a * x + b}`, answer: `x = ${x}` };
			}
		}
	};
	const exercises: Exercise[] = [];
	const seen = new Set<string>();
	while (exercises.length < count) {
		let exercise = one();
		/** Few tables allow only a few different exercises, so repeats are avoided only as far as they can be. */
		for (let tries = 0; seen.has(exercise.question) && tries < 20; tries++) {
			exercise = one();
		}
		seen.add(exercise.question);
		exercises.push(exercise);
	}
	return exercises;
}

/** Fractions are set as formulas; the signs for times, divided by and the decimal point are drawn by the style sheet in the language of the sheet. */
function renderMath(element: HTMLElement, text: string) {
	const signs: Record<string, string> = { "×": "times", "÷": "divide", ".": "decimal" };
	element.replaceChildren(...text.split(/(\d+\/\d+|[×÷.])/).map((part, index) => {
		if (index % 2 === 0) {
			return document.createTextNode(part);
		}
		const span = document.createElement("span");
		if (signs[part]) {
			span.className = "exercise-sign";
			span.dataset.sign = signs[part];
		} else {
			const [numerator, denominator] = part.split("/");
			katex.render(`\\dfrac{${numerator}}{${denominator}}`, span, { throwOnError: false });
		}
		return span;
	}));
}

/** The settings stay on the grid, so a printed copy of the sheet can show group B with other numbers. */
export function renderExercises(grid: HTMLElement, settings: ExerciseSettings, group = "A") {
	grid.dataset.settings = JSON.stringify(settings);
	grid.style.setProperty("--columns", String(settings.columns));
	grid.replaceChildren(...generateExercises({ ...settings, seed: groupSeed(settings.seed, group) }).map(({ question, answer }) => {
		const item = document.createElement("div");
		item.className = "exercise";
		const [before, after] = question.split(gapMark);
		const text = (content: string) => {
			const span = document.createElement("span");
			renderMath(span, content.trim());
			return span;
		};
		item.append(text(before));
		const answerText = item.appendChild(document.createElement("span"));
		answerText.className = "exercise-answer";
		renderMath(answerText, answer);
		if (after !== undefined) {
			item.append(text(after));
		}
		return item;
	}));
}

export function showGroup(root: HTMLElement, group: string) {
	for (const grid of root.querySelectorAll<HTMLElement>(".exercises-grid")) {
		renderExercises(grid, JSON.parse(grid.dataset.settings!) as ExerciseSettings, group);
	}
}

const kindLabels: Record<string, string> = {
	add: "Addition",
	subtract: "Subtraction",
	multiply: "Multiplication table",
	divide: "Division",
	fractions: "Adding fractions",
	equations: "Equations",
};

const kindSymbols: Record<string, string> = { add: "+", subtract: "−", multiply: "×", divide: "÷", fractions: "½", equations: "x" };

/** What `max` limits differs by kind. */
const maxLabels: Record<string, string> = { fractions: "Largest denominator", equations: "Largest solution" };

/** An example of each kind shows on the buttons where the gap goes. */
const gapExamples: Record<string, [string, string, string, string]> = {
	add: ["3", "+", "4", "7"],
	subtract: ["7", "−", "4", "3"],
	multiply: ["3", "×", "4", "12"],
	divide: ["12", "÷", "4", "3"],
};

const gapLabels: Record<string, string> = {
	result: "Result missing",
	first: "First number missing",
	second: "Second number missing",
	mixed: "Mixed",
};

function icon(name: string) {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("class", "icon");
	svg.setAttribute("aria-hidden", "true");
	svg.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "use")).setAttribute("href", `#i-${name}`);
	return svg;
}

const clamp = (value: string, min: number, max: number, fallback: number) => Number.isInteger(Number(value)) && value !== "" ? Math.max(min, Math.min(max, Number(value))) : fallback;

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => String(from + index));

export const Exercises = Node.create({
	name: "exercises",
	group: "block",
	atom: true,
	addAttributes() {
		return { kind: { default: "add" }, count: { default: 12 }, columns: { default: 3 }, seed: { default: 0 }, max: { default: 100 }, tables: { default: defaultTables }, decimals: { default: 0 }, gap: { default: "result" } };
	},
	parseHTML() {
		return [{ tag: "div.exercises", getAttrs: element => JSON.parse(element.dataset.settings ?? "{}") as Record<string, unknown> }];
	},
	renderHTML({ node }) {
		return ["div", { class: "exercises", "data-settings": JSON.stringify(node.attrs) }];
	},
	addNodeView() {
		return ({ node, getPos, editor }) => exercisesView(node, getPos, editor);
	},
});

function exercisesView(initial: PmNode, getPos: () => number | undefined, editor: Editor) {
	let node = initial;
	const setAttrs = (attrs: Record<string, unknown>) => {
		const pos = getPos();
		if (pos !== undefined) {
			editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }));
		}
	};
	const dom = document.createElement("div");
	dom.className = "exercises";
	const tools = dom.appendChild(document.createElement("div"));
	tools.className = "exercises-tools";
	tools.contentEditable = "false";
	tools.hidden = !editor.isEditable;
	const row = () => {
		const created = tools.appendChild(document.createElement("div"));
		created.className = "exercises-row";
		return created;
	};
	const [kindRow, numbersRow, layoutRow] = [row(), row(), row()];
	/** Buttons sit in a group rather than a label, as a click on a label would press its first button. */
	const field = (parent: HTMLElement, label: string, control: HTMLElement) => {
		const wrapper = parent.appendChild(document.createElement(control instanceof HTMLDivElement ? "div" : "label"));
		wrapper.className = "exercises-field";
		const caption = wrapper.appendChild(document.createElement("span"));
		caption.className = "exercises-label";
		caption.textContent = t(label);
		wrapper.append(control);
		return { wrapper, caption };
	};
	const number = (min: number, max: number) => Object.assign(document.createElement("input"), { type: "number", min: String(min), max: String(max) });
	const segments = (values: readonly string[], choose: (value: string) => void) => {
		const group = document.createElement("div");
		group.className = "exercises-segments";
		group.setAttribute("role", "group");
		group.append(...values.map(value => {
			const button = document.createElement("button");
			button.type = "button";
			button.dataset.value = value;
			button.textContent = value;
			button.addEventListener("mousedown", event => event.preventDefault());
			button.addEventListener("click", () => choose(value));
			return button;
		}));
		const buttons = [...group.children] as HTMLButtonElement[];
		return { group, buttons, select: (value: string) => buttons.forEach(button => button.setAttribute("aria-pressed", String(button.dataset.value === value))) };
	};
	const kind = segments(exerciseKinds, value => setAttrs({
		kind: value,
		max: exerciseRanges[value] ?? node.attrs.max,
		decimals: decimalKinds.includes(value) ? node.attrs.decimals : 0,
		gap: gapKinds.includes(value) ? node.attrs.gap : "result",
	}));
	kind.group.classList.add("exercises-kinds");
	kind.group.setAttribute("aria-label", t("Kind"));
	for (const button of kind.buttons) {
		renderMath(button, kindSymbols[button.dataset.value!]);
		button.title = t(kindLabels[button.dataset.value!]);
		button.setAttribute("aria-label", button.title);
	}
	kindRow.append(kind.group);
	const reroll = kindRow.appendChild(document.createElement("button"));
	reroll.type = "button";
	reroll.className = "exercises-reroll";
	reroll.title = t("New numbers");
	reroll.setAttribute("aria-label", reroll.title);
	const dice = reroll.appendChild(icon("dice"));
	reroll.addEventListener("mousedown", event => event.preventDefault());
	reroll.addEventListener("click", () => {
		setAttrs({ seed: newSeed() });
		if (!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
			dice.animate?.([{ transform: "rotate(0)" }, { transform: "rotate(360deg)" }], { duration: 400, easing: "ease-out" });
		}
	});
	const max = number(2, 1000000);
	max.addEventListener("change", () => setAttrs({ max: clamp(max.value, 2, 1000000, node.attrs.max) }));
	const maxField = field(numbersRow, "Number range up to", max);
	const tables = document.createElement("input");
	tables.className = "exercises-tables";
	tables.placeholder = "2,5,10";
	tables.addEventListener("change", () => {
		const value = tables.value.replace(/\s/g, "");
		setAttrs({ tables: isTables(value) ? value : node.attrs.tables });
	});
	const tablesField = field(numbersRow, "Tables", tables).wrapper;
	const decimals = segments(range(0, maxDecimals), value => setAttrs({ decimals: Number(value) }));
	const decimalsField = field(numbersRow, "Decimal places", decimals.group).wrapper;
	const gap = segments(gapPositions, value => setAttrs({ gap: value }));
	gap.group.classList.add("exercises-gaps");
	for (const button of gap.buttons) {
		button.title = t(gapLabels[button.dataset.value!]);
		button.setAttribute("aria-label", button.title);
	}
	const gapField = field(numbersRow, "Missing", gap.group).wrapper;
	const count = number(1, maxExercises);
	count.addEventListener("change", () => setAttrs({ count: clamp(count.value, 1, maxExercises, node.attrs.count) }));
	field(layoutRow, "Count", count);
	const columns = segments(range(1, maxExerciseColumns), value => setAttrs({ columns: Number(value) }));
	field(layoutRow, "Columns", columns.group);
	const grid = dom.appendChild(document.createElement("div"));
	grid.className = "exercises-grid";
	const showGapExamples = (current: string) => {
		const [a, sign, b, result] = gapExamples[current] ?? gapExamples.add;
		const box = () => Object.assign(document.createElement("span"), { className: "exercises-gap-box" });
		const example = (...parts: (string | HTMLElement)[]) => parts.map(part => {
			if (typeof part !== "string") {
				return part;
			}
			const text = document.createElement("span");
			renderMath(text, part);
			return text;
		});
		const [resultButton, firstButton, secondButton, mixedButton] = gap.buttons;
		resultButton.replaceChildren(...example(`${a} ${sign} ${b} = `, box()));
		firstButton.replaceChildren(...example(box(), ` ${sign} ${b} = ${result}`));
		secondButton.replaceChildren(...example(`${a} ${sign} `, box(), ` = ${result}`));
		mixedButton.replaceChildren(icon("shuffle"));
	};
	const show = (current: PmNode) => {
		const settings = current.attrs as ExerciseSettings;
		kind.select(settings.kind);
		maxField.caption.textContent = t(maxLabels[settings.kind] ?? "Number range up to");
		max.value = String(settings.max);
		tables.value = settings.tables;
		decimals.select(String(settings.decimals ?? 0));
		gap.select(settings.gap ?? "result");
		count.value = String(settings.count);
		columns.select(String(settings.columns));
		maxField.wrapper.hidden = tableKinds.includes(settings.kind);
		tablesField.hidden = !maxField.wrapper.hidden;
		decimalsField.hidden = !decimalKinds.includes(settings.kind);
		gapField.hidden = !gapKinds.includes(settings.kind);
		showGapExamples(settings.kind);
		renderExercises(grid, settings);
	};
	show(node);
	return {
		dom,
		update: (updated: PmNode) => {
			if (updated.type !== node.type) {
				return false;
			}
			node = updated;
			show(updated);
			return true;
		},
		stopEvent: (event: Event) => tools.contains(event.target as globalThis.Node),
		ignoreMutation: (mutation: MutationRecord | { type: "selection"; target: globalThis.Node }) => tools.contains(mutation.target),
	};
}

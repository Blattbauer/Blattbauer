import { Node, type Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import katex from "katex";
import { defaultTables, exerciseKinds, exerciseRanges, isTables, maxExerciseColumns, maxExercises, tableKinds } from "../format/markdown";
import { t } from "../i18n";

export interface ExerciseSettings {
	kind: string;
	count: number;
	columns: number;
	seed: number;
	max: number;
	tables: string;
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

const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

function fraction(numerator: number, denominator: number): string {
	const divisor = gcd(numerator, denominator);
	return denominator === divisor ? String(numerator / divisor) : `${numerator / divisor}/${denominator / divisor}`;
}

export function generateExercises({ kind, count, seed, max, tables }: ExerciseSettings): Exercise[] {
	const next = seededRandom(seed);
	const int = (min: number, top: number) => min + Math.floor(next() * (top - min + 1));
	const factors = tables.split(",").map(Number);
	const one = (): Exercise => {
		switch (kind) {
			case "add": {
				const a = int(1, max - 1);
				const b = int(1, max - a);
				return { question: `${a} + ${b} =`, answer: String(a + b) };
			}
			case "subtract": {
				const a = int(2, max);
				const b = int(1, a - 1);
				return { question: `${a} − ${b} =`, answer: String(a - b) };
			}
			case "multiply": {
				const table = factors[int(0, factors.length - 1)];
				const factor = int(1, 10);
				return { question: `${factor} × ${table} =`, answer: String(factor * table) };
			}
			case "divide": {
				const divisor = factors[int(0, factors.length - 1)];
				const quotient = int(1, 10);
				return { question: `${divisor * quotient} ÷ ${divisor} =`, answer: String(quotient) };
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

/** Fractions are set as formulas; the signs for times and divided by are drawn by the style sheet in the language of the sheet. */
function renderMath(element: HTMLElement, text: string) {
	element.replaceChildren(...text.split(/(\d+\/\d+|[×÷])/).map((part, index) => {
		if (index % 2 === 0) {
			return document.createTextNode(part);
		}
		const span = document.createElement("span");
		if (part === "×" || part === "÷") {
			span.className = "exercise-sign";
			span.dataset.sign = part === "×" ? "times" : "divide";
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
		const questionText = item.appendChild(document.createElement("span"));
		renderMath(questionText, question);
		const answerText = item.appendChild(document.createElement("span"));
		answerText.className = "exercise-answer";
		renderMath(answerText, answer);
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

const clamp = (value: string, min: number, max: number, fallback: number) => Number.isInteger(Number(value)) && value !== "" ? Math.max(min, Math.min(max, Number(value))) : fallback;

export const Exercises = Node.create({
	name: "exercises",
	group: "block",
	atom: true,
	addAttributes() {
		return { kind: { default: "add" }, count: { default: 12 }, columns: { default: 3 }, seed: { default: 0 }, max: { default: 100 }, tables: { default: defaultTables } };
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
	const field = (label: string, input: HTMLInputElement | HTMLSelectElement) => {
		const wrapper = tools.appendChild(document.createElement("label"));
		wrapper.append(t(label), " ", input);
		return wrapper;
	};
	const number = (min: number, max: number) => Object.assign(document.createElement("input"), { type: "number", min: String(min), max: String(max) });
	const kind = document.createElement("select");
	kind.append(...exerciseKinds.map(value => new Option(t(kindLabels[value]), value)));
	kind.addEventListener("change", () => setAttrs({ kind: kind.value, max: exerciseRanges[kind.value] ?? node.attrs.max }));
	field("Kind", kind);
	const max = number(2, 1000000);
	max.addEventListener("change", () => setAttrs({ max: clamp(max.value, 2, 1000000, node.attrs.max) }));
	const maxField = field("Up to", max);
	const tables = document.createElement("input");
	tables.className = "exercises-tables";
	tables.placeholder = "2,5,10";
	tables.addEventListener("change", () => {
		const value = tables.value.replace(/\s/g, "");
		setAttrs({ tables: isTables(value) ? value : node.attrs.tables });
	});
	const tablesField = field("Tables", tables);
	const count = number(1, maxExercises);
	count.addEventListener("change", () => setAttrs({ count: clamp(count.value, 1, maxExercises, node.attrs.count) }));
	field("Exercises", count);
	const columns = number(1, maxExerciseColumns);
	columns.addEventListener("change", () => setAttrs({ columns: clamp(columns.value, 1, maxExerciseColumns, node.attrs.columns) }));
	field("Columns", columns);
	const reroll = tools.appendChild(document.createElement("button"));
	reroll.type = "button";
	reroll.textContent = t("New numbers");
	reroll.addEventListener("mousedown", event => event.preventDefault());
	reroll.addEventListener("click", () => setAttrs({ seed: newSeed() }));
	const grid = dom.appendChild(document.createElement("div"));
	grid.className = "exercises-grid";
	const show = (current: PmNode) => {
		const settings = current.attrs as ExerciseSettings;
		kind.value = settings.kind;
		max.value = String(settings.max);
		tables.value = settings.tables;
		count.value = String(settings.count);
		columns.value = String(settings.columns);
		maxField.hidden = tableKinds.includes(settings.kind);
		tablesField.hidden = !maxField.hidden;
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

import { Node, type Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import katex from "katex";
import {
	basicKind, basicOperations, basicSigns, exerciseKindList, exerciseKindOf, exerciseOptions, isShown, isTables, maxExerciseColumns, maxExercises,
	operationLabels, type ExerciseKind, type ExerciseOption, type OptionValue,
} from "../format/exercise-kinds";
import { t } from "../i18n";
import { type ExerciseSettings, gapMark, generateExercises, groupSeed, isPattern, newSeed } from "./exercise-generator";

/** Fractions are set as formulas; signs and words such as times, the decimal point or "of" are drawn by the style sheet in the language of the sheet. */
function renderMath(element: HTMLElement, text: string) {
	const signs: Record<string, string> = { "×": "times", "÷": "divide", ".": "decimal" };
	element.replaceChildren(...text.split(/(\d+\/\d+|[×÷.]|\[\w+\])/).map((part, index) => {
		if (index % 2 === 0) {
			return document.createTextNode(part);
		}
		const span = document.createElement("span");
		if (signs[part] || part.startsWith("[")) {
			span.className = "exercise-sign";
			span.dataset.sign = signs[part] ?? part.slice(1, -1);
		} else {
			const [numerator, denominator] = part.split("/");
			katex.render(`\\dfrac{${numerator}}{${denominator}}`, span, { throwOnError: false });
		}
		return span;
	}));
}

const mathSpan = (text: string, className = "") => {
	const span = document.createElement("span");
	span.className = className;
	renderMath(span, text);
	return span;
};

/** The settings stay on the grid, so a printed copy of the sheet can show group B with other numbers. */
export function renderExercises(grid: HTMLElement, settings: ExerciseSettings, group = "A") {
	grid.dataset.settings = JSON.stringify(settings);
	grid.style.setProperty("--columns", String(settings.columns));
	grid.style.setProperty("--rows", String(Math.ceil(settings.count / settings.columns)));
	grid.dataset.flow = isPattern(exerciseOptions(settings)) && exerciseKindOf(settings.kind)?.name === "basic" ? "column" : "row";
	grid.replaceChildren(...generateExercises({ ...settings, seed: groupSeed(settings.seed, group) }).map(({ question, answer, circle }) => {
		const item = document.createElement("div");
		item.className = "exercise";
		const [before, after] = question.split(gapMark);
		item.append(mathSpan(before.trim()));
		const answerText = mathSpan(answer, circle ? "exercise-answer exercise-circle" : "exercise-answer");
		/** A gap in the numerator stands above its denominator, its line being the fraction bar. */
		const inFraction = after === undefined ? null : /^\/(\d+)(.*)$/.exec(after);
		if (inFraction) {
			const stacked = item.appendChild(document.createElement("span"));
			stacked.className = "exercise-fraction";
			stacked.append(answerText, mathSpan(inFraction[1]));
		} else {
			item.append(answerText);
		}
		const rest = inFraction ? inFraction[2] : after;
		if (rest?.trim()) {
			item.append(mathSpan(rest.trim()));
		}
		return item;
	}));
}

export function showGroup(root: HTMLElement, group: string) {
	for (const grid of root.querySelectorAll<HTMLElement>(".exercises-grid")) {
		renderExercises(grid, JSON.parse(grid.dataset.settings!) as ExerciseSettings, group);
	}
}

/** An example of each operation shows on the buttons where the gap goes. */
const gapExamples: Record<string, [string, string, string, string]> = {
	add: ["3", "+", "4", "7"],
	subtract: ["7", "−", "4", "3"],
	multiply: ["3", "×", "4", "12"],
	divide: ["12", "÷", "4", "3"],
};

const optionNames = [...new Set(exerciseKindList.flatMap(kind => kind.options.map(option => option.name)))];

/** Settings of another kind start again from the defaults of the chosen one. */
const cleared = Object.fromEntries(optionNames.map(name => [name, null]));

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
		return { kind: { default: "add" }, count: { default: 12 }, columns: { default: 3 }, seed: { default: 0 }, ...Object.fromEntries(optionNames.map(name => [name, { default: null }])) };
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

interface Control {
	element: HTMLElement;
	show: (options: Record<string, OptionValue>) => void;
}

function segments(values: readonly string[], choose: (value: string) => void) {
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
	return { group, buttons, select: (chosen: string[]) => buttons.forEach(button => button.setAttribute("aria-pressed", String(chosen.includes(button.dataset.value!)))) };
}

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
	const kindRow = row();
	const picker = tools.appendChild(document.createElement("div"));
	picker.className = "exercises-picker";
	picker.hidden = true;
	const [numbersRow, buildRow, layoutRow] = [row(), row(), row()];

	/** Buttons sit in a group rather than a label, as a click on a label would press its first button. */
	const field = (label: string, control: HTMLElement) => {
		const wrapper = document.createElement(control instanceof HTMLDivElement ? "div" : "label");
		wrapper.className = "exercises-field";
		const caption = wrapper.appendChild(document.createElement("span"));
		caption.className = "exercises-label";
		caption.textContent = t(label);
		wrapper.append(control);
		return wrapper;
	};

	const kindButton = kindRow.appendChild(document.createElement("button"));
	kindButton.type = "button";
	kindButton.className = "exercises-kind";
	kindButton.title = t("Choose the kind");
	kindButton.setAttribute("aria-expanded", "false");
	const kindSymbol = kindButton.appendChild(document.createElement("span"));
	kindSymbol.className = "exercises-symbol";
	const kindName = kindButton.appendChild(document.createElement("span"));
	kindButton.append(icon("chevron"));
	kindButton.addEventListener("mousedown", event => event.preventDefault());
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

	const search = picker.appendChild(document.createElement("input"));
	search.type = "search";
	search.autocomplete = "off";
	search.className = "exercises-search";
	search.placeholder = t("Search kinds, for example percent");
	search.setAttribute("aria-label", search.placeholder);
	const groups = picker.appendChild(document.createElement("div"));
	groups.className = "exercises-groups";
	const choose = (entry: ExerciseKind) => {
		openPicker(false);
		if (entry !== exerciseKindOf(String(node.attrs.kind))) {
			setAttrs({ ...cleared, kind: entry.name === "basic" ? "add" : entry.name });
		}
	};
	const found = () => {
		const query = search.value.trim().toLowerCase();
		return exerciseKindList.filter(entry => [entry.label, t(entry.label), t(entry.group), entry.keywords].join(" ").toLowerCase().includes(query));
	};
	const showKinds = () => {
		const current = exerciseKindOf(String(node.attrs.kind));
		const kinds = found();
		groups.replaceChildren(...[...new Set(kinds.map(entry => entry.group))].map(group => {
			const section = document.createElement("div");
			section.className = "exercises-group";
			section.appendChild(document.createElement("h3")).textContent = t(group);
			section.append(...kinds.filter(entry => entry.group === group).map(entry => {
				const button = document.createElement("button");
				button.type = "button";
				button.className = "exercises-choice";
				button.dataset.kind = entry.name;
				button.setAttribute("aria-pressed", String(entry === current));
				button.append(mathSpan(entry.symbol, "exercises-symbol"), t(entry.label));
				button.addEventListener("mousedown", event => event.preventDefault());
				button.addEventListener("click", () => choose(entry));
				return button;
			}));
			return section;
		}));
		if (!kinds.length) {
			const none = groups.appendChild(document.createElement("p"));
			none.className = "exercises-none";
			none.textContent = t("No kind found");
		}
	};
	const openPicker = (open: boolean) => {
		picker.hidden = !open;
		kindButton.setAttribute("aria-expanded", String(open));
		if (open) {
			search.value = "";
			showKinds();
			search.focus();
		}
	};
	kindButton.addEventListener("click", () => openPicker(picker.hidden === true));
	search.addEventListener("input", showKinds);
	search.addEventListener("keydown", event => {
		if (event.key === "Enter" && found().length) {
			event.preventDefault();
			choose(found()[0]);
		} else if (event.key === "Escape") {
			openPicker(false);
		}
	});

	const optionControl = (option: ExerciseOption): Control => {
		const set = (value: OptionValue) => setAttrs({ [option.name]: value });
		if (option.choices) {
			const control = segments(option.choices.map(choice => choice.value), value => {
				if (!option.multiple) {
					set(option.numeric ? Number(value) : value);
					return;
				}
				const chosen = new Set(String(exerciseOptions(node.attrs)[option.name]).split(","));
				if (chosen.has(value) && chosen.size > 1) {
					chosen.delete(value);
				} else {
					chosen.add(value);
				}
				set(option.choices!.map(choice => choice.value).filter(candidate => chosen.has(candidate)).join(","));
			});
			for (const [index, choice] of option.choices.entries()) {
				const button = control.buttons[index];
				renderMath(button, t(choice.label));
				if (choice.title) {
					button.title = t(choice.title);
					button.setAttribute("aria-label", button.title);
				}
			}
			if (option.name === "gap") {
				control.group.classList.add("exercises-gaps");
			}
			return {
				element: field(option.label, control.group),
				show: options => {
					control.select(String(options[option.name]).split(","));
					if (option.name === "gap") {
						showGapExamples(control.buttons, String(options.kind).split(",")[0]);
					}
				},
			};
		}
		const input = document.createElement("input");
		if (option.number) {
			Object.assign(input, { type: "number", min: String(option.number.min), max: String(option.number.max) });
			input.addEventListener("change", () => set(clamp(input.value, option.number!.min, option.number!.max, Number(exerciseOptions(node.attrs)[option.name]))));
		} else {
			input.className = "exercises-tables";
			input.placeholder = "2,5,10";
			input.addEventListener("change", () => {
				const value = input.value.replace(/\s/g, "");
				if (isTables(value)) {
					set(value);
				} else {
					input.value = String(exerciseOptions(node.attrs)[option.name]);
				}
			});
		}
		return { element: field(option.label, input), show: options => input.value = String(options[option.name]) };
	};

	const showGapExamples = (buttons: HTMLButtonElement[], operation: string) => {
		const [a, sign, b, result] = gapExamples[operation] ?? gapExamples.add;
		const line = () => Object.assign(document.createElement("span"), { className: "exercises-gap-box" });
		const example = (...parts: (string | HTMLElement)[]) => parts.map(part => typeof part === "string" ? mathSpan(part) : part);
		const [resultButton, firstButton, secondButton, mixedButton] = buttons;
		resultButton.replaceChildren(...example(`${a} ${sign} ${b} = `, line()));
		firstButton.replaceChildren(...example(line(), ` ${sign} ${b} = ${result}`));
		secondButton.replaceChildren(...example(`${a} ${sign} `, line(), ` = ${result}`));
		mixedButton.replaceChildren(icon("shuffle"));
	};

	/** Plus, minus, times and divided by may be chosen together, which gives a mixed set. */
	const operationsControl = (): Control => {
		const control = segments(basicOperations, value => {
			const chosen = new Set(String(node.attrs.kind).split(","));
			if (chosen.has(value) && chosen.size > 1) {
				chosen.delete(value);
			} else {
				chosen.add(value);
			}
			setAttrs({ kind: basicKind(chosen) });
		});
		for (const button of control.buttons) {
			renderMath(button, basicSigns[button.dataset.value!]);
			button.title = t(operationLabels[button.dataset.value!]);
			button.setAttribute("aria-label", button.title);
		}
		return { element: field("Operations", control.group), show: options => control.select(String(options.kind).split(",")) };
	};

	const count = Object.assign(document.createElement("input"), { type: "number", min: "1", max: String(maxExercises) });
	count.addEventListener("change", () => setAttrs({ count: clamp(count.value, 1, maxExercises, node.attrs.count) }));
	const columns = segments(range(1, maxExerciseColumns), value => setAttrs({ columns: Number(value) }));
	layoutRow.append(field("Count", count), field("Columns", columns.group));

	const grid = dom.appendChild(document.createElement("div"));
	grid.className = "exercises-grid";
	let controls: Control[] = [];
	let shape = "";
	const show = (current: PmNode) => {
		const settings = current.attrs as ExerciseSettings;
		const entry = exerciseKindOf(settings.kind);
		const options = exerciseOptions(settings);
		kindSymbol.replaceChildren(mathSpan(entry?.symbol ?? "?"));
		kindName.textContent = t(entry?.label ?? settings.kind);
		const shown = (entry?.options ?? []).filter(option => isShown(option, options));
		/** The rows are built again only when other settings apply, so a field keeps its focus while its value changes. */
		const nextShape = [entry?.name, ...shown.map(option => option.name)].join();
		if (nextShape !== shape) {
			shape = nextShape;
			const numbers = [...entry?.name === "basic" ? [operationsControl()] : [], ...shown.filter(option => !option.build).map(optionControl)];
			const build = shown.filter(option => option.build).map(optionControl);
			numbersRow.replaceChildren(...numbers.map(control => control.element));
			buildRow.replaceChildren(...build.map(control => control.element));
			numbersRow.hidden = numbers.length === 0;
			buildRow.hidden = build.length === 0;
			controls = [...numbers, ...build];
		}
		for (const control of controls) {
			control.show(options);
		}
		count.value = String(settings.count);
		columns.select([String(settings.columns)]);
		if (!picker.hidden) {
			showKinds();
		}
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

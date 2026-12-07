export type OptionValue = string | number;

export interface Choice {
	value: string;
	/** Translated, unless it is a symbol or a number. */
	label: string;
	title?: string;
}

export interface ExerciseOption {
	name: string;
	label: string;
	default: OptionValue;
	choices?: readonly Choice[];
	/** Several choices at once, written as a list such as `add,subtract`. */
	multiple?: boolean;
	number?: { min: number; max: number };
	tables?: boolean;
	/** Kept as a number in the document, like the counts. */
	numeric?: boolean;
	/** Written even when it has its default, as sets have always carried it. */
	always?: boolean;
	/** The steps of a pattern sit in their own row of the menu. */
	build?: boolean;
	shown?: (options: Record<string, OptionValue>) => boolean;
}

export interface ExerciseKind {
	name: string;
	group: string;
	symbol: string;
	label: string;
	/** Words that find the kind by its topic; they are only searched, never shown. */
	keywords: string;
	options: readonly ExerciseOption[];
}

export const basicOperations = ["add", "subtract", "multiply", "divide"] as const;
export const basicSigns: Record<string, string> = { add: "+", subtract: "−", multiply: "×", divide: "÷" };
export const operationLabels: Record<string, string> = { add: "Addition", subtract: "Subtraction", multiply: "Multiplication", divide: "Division" };
export const defaultTables = "1,2,3,4,5,6,7,8,9,10";
export const maxExercises = 60;
export const maxExerciseColumns = 6;
export const maxTable = 20;
const maxRange = 1000000;

const isWhole = (value: string, min: number, max: number) => /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

export const isTables = (value: string) => /^\d+(,\d+)*$/.test(value) && value.split(",").every(table => isWhole(table, 1, maxTable));

const choices = (...values: [string, string, string?][]): Choice[] => values.map(([value, label, title]) => ({ value, label, title }));
const range = (label: string, value: number, more: Partial<ExerciseOption> = {}): ExerciseOption => ({ name: "max", label, default: value, number: { min: 2, max: maxRange }, numeric: true, always: true, ...more });
const operationsOf = (options: Record<string, OptionValue>) => String(options.kind).split(",");
const has = (options: Record<string, OptionValue>, ...operations: string[]) => operationsOf(options).some(operation => operations.includes(operation));
const operations = (value: string): ExerciseOption => ({
	name: "ops", label: "Operations", default: value, multiple: true,
	choices: basicOperations.map(operation => ({ value: operation, label: basicSigns[operation], title: operationLabels[operation] })),
});

/** Plus, minus, times and divided by are one kind whose name lists the operations, so `kind=add` of older sheets stays as it is. */
const basic: ExerciseKind = {
	name: "basic", group: "Basic arithmetic", symbol: "+", label: "Basic operations", keywords: "plus minus times divided addition subtraction multiplication division table einmaleins reihen addieren subtrahieren multiplizieren dividieren",
	options: [
		range("Number range up to", 100, { shown: options => has(options, "add", "subtract") }),
		{ name: "tables", label: "Tables", default: defaultTables, tables: true, always: true, shown: options => has(options, "multiply", "divide") },
		{ name: "carry", label: "Carrying", default: "any", choices: choices(["any", "Any"], ["without", "Without"], ["with", "With"]), shown: options => has(options, "add", "subtract") && options.order === "random" },
		{ name: "decimals", label: "Decimal places", default: 0, numeric: true, choices: choices(["0", "0"], ["1", "1"], ["2", "2"]), shown: options => !has(options, "multiply", "divide") },
		{ name: "remainder", label: "Remainder", default: "no", choices: choices(["no", "Without"], ["yes", "With"]), shown: options => has(options, "divide") },
		{ name: "gap", label: "Missing", default: "result", choices: choices(["result", "", "Result missing"], ["first", "", "First number missing"], ["second", "", "Second number missing"], ["mixed", "", "Mixed"]) },
		{ name: "order", label: "Order", default: "random", build: true, choices: choices(["random", "Random"], ["pattern", "Patterned"]), shown: options => operationsOf(options).length === 1 && !has(options, "divide") },
		{ name: "change", label: "Changes", default: "first", build: true, choices: choices(["first", "First number"], ["second", "Second number"], ["both", "Both"]), shown: options => options.order === "pattern" },
		{ name: "step", label: "Step", default: 1, build: true, numeric: true, number: { min: 1, max: 100 }, shown: options => options.order === "pattern" },
	],
};

export const exerciseKindList: readonly ExerciseKind[] = [
	basic,
	{
		name: "double", group: "Basic arithmetic", symbol: "2×", label: "Doubling and halving", keywords: "double half verdoppeln halbieren doppelt hälfte",
		options: [range("Number range up to", 100), { name: "mode", label: "Kind", default: "double", choices: choices(["double", "Double"], ["halve", "Halve"], ["both", "Both"]) }],
	},
	{
		name: "complete", group: "Basic arithmetic", symbol: "→", label: "Making up to", keywords: "complement ergänzen auffüllen zehner hunderter",
		options: [range("Number range up to", 100), { name: "to", label: "Up to the next", default: "100", choices: choices(["10", "10"], ["100", "100"], ["1000", "1000"]) }],
	},
	{
		name: "compare", group: "Numbers", symbol: "<", label: "Comparing", keywords: "compare greater less vergleichen größer kleiner relationszeichen",
		options: [range("Number range up to", 100), { name: "sides", label: "Sides", default: "calculation", choices: choices(["numbers", "Number ◯ number"], ["calculation", "Sum ◯ number"], ["both", "Sum ◯ sum"]) }],
	},
	{
		name: "round", group: "Numbers", symbol: "≈", label: "Rounding", keywords: "round runden",
		options: [range("Number range up to", 10000), { name: "to", label: "Round to", default: "10", choices: choices(["10", "10"], ["100", "100"], ["1000", "1000"]) }],
	},
	{
		name: "units", group: "Numbers", symbol: "cm", label: "Converting units", keywords: "units measures length weight mass time money größen einheiten umrechnen länge gewicht zeit geld meter gramm",
		options: [
			{ name: "quantity", label: "Quantity", default: "length", choices: choices(["length", "Length"], ["mass", "Weight"], ["time", "Duration"], ["money", "Money"]) },
			{ name: "direction", label: "Into", default: "down", choices: choices(["down", "Smaller unit"], ["up", "Larger unit"], ["mixed", "Mixed"]) },
			{ name: "decimals", label: "Decimal numbers", default: "no", choices: choices(["no", "No"], ["yes", "Yes"]), shown: options => options.quantity !== "time" },
		],
	},
	{
		name: "fractions", group: "Fractions", symbol: "½", label: "Fraction arithmetic", keywords: "fractions brüche bruchrechnen nenner zähler",
		options: [operations("add"), range("Largest denominator", 10), { name: "result", label: "Result", default: "fraction", choices: choices(["fraction", "Fraction"], ["mixed", "Mixed number"]) }],
	},
	{
		name: "reduce", group: "Fractions", symbol: "⅔", label: "Reducing and expanding", keywords: "reduce expand simplify kürzen erweitern brüche",
		options: [range("Largest denominator", 12), { name: "mode", label: "Kind", default: "reduce", choices: choices(["reduce", "Reduce"], ["expand", "Expand"], ["both", "Both"]) }],
	},
	{
		name: "shift", group: "Decimals and percent", symbol: "×10", label: "Moving the decimal point", keywords: "decimal point ten hundred thousand kommaverschiebung dezimalzahlen zehn hundert tausend",
		options: [
			{ name: "factors", label: "Factor", default: "10,100,1000", multiple: true, choices: choices(["10", "10"], ["100", "100"], ["1000", "1000"]) },
			{ name: "direction", label: "Calculation", default: "both", choices: choices(["times", "×"], ["divide", "÷"], ["both", "Both"]) },
		],
	},
	{
		name: "percent", group: "Decimals and percent", symbol: "%", label: "Percent", keywords: "percent prozent prozentrechnung grundwert prozentsatz",
		options: [
			range("Largest base value", 200),
			{ name: "find", label: "Find", default: "value", choices: choices(["value", "Percentage"], ["rate", "Rate"], ["base", "Base value"]) },
			{ name: "rates", label: "Rates", default: "round", choices: choices(["round", "Round"], ["any", "Any"]) },
		],
	},
	{
		name: "integers", group: "Integers and terms", symbol: "±", label: "Integers", keywords: "negative integers ganze zahlen negativ minus",
		options: [operations("add,subtract"), range("Numbers from − to +", 20)],
	},
	{
		name: "order", group: "Integers and terms", symbol: "( )", label: "Order of operations", keywords: "order of operations brackets punkt vor strich klammern",
		options: [
			range("Number range up to", 20),
			{ name: "terms", label: "Numbers per calculation", default: 3, numeric: true, choices: choices(["3", "3"], ["4", "4"], ["5", "5"]) },
			{ name: "brackets", label: "Brackets", default: "no", choices: choices(["no", "No"], ["yes", "Yes"]) },
		],
	},
	{
		name: "powers", group: "Integers and terms", symbol: "x²", label: "Powers and roots", keywords: "square powers roots potenzen wurzeln quadratzahlen",
		options: [range("Largest base", 12), { name: "mode", label: "Kind", default: "square", choices: choices(["square", "Square numbers"], ["root", "Roots"], ["power", "Powers"]) }],
	},
	{
		name: "equations", group: "Algebra", symbol: "x", label: "Equations", keywords: "equations linear gleichungen lösen",
		options: [range("Largest solution", 10), { name: "form", label: "Form", default: "steps", choices: choices(["simple", "ax = b"], ["steps", "ax + b = c"], ["both", "x on both sides"]) }],
	},
	{
		name: "divisibility", group: "Algebra", symbol: "÷?", label: "Divisibility", keywords: "gcd lcm prime factors teilbarkeit ggt kgv primfaktoren teiler vielfache",
		options: [range("Number range up to", 100), { name: "find", label: "Find", default: "gcd", choices: choices(["gcd", "Greatest common divisor"], ["lcm", "Least common multiple"], ["primes", "Prime factors"]) }],
	},
];

const isBasic = (kind: string) => {
	const parts = kind.split(",");
	return parts.every(part => (basicOperations as readonly string[]).includes(part)) && new Set(parts).size === parts.length;
};

/** The entry of a kind, or undefined for a kind Blattbauer does not know. */
export const exerciseKindOf = (kind: string): ExerciseKind | undefined => isBasic(kind) ? basic : exerciseKindList.find(entry => entry.name === kind && entry !== basic);

/** The kind a set has when the basic operations are chosen; their order follows the buttons, so the same choice always reads the same. */
export const basicKind = (chosen: Iterable<string>) => basicOperations.filter(operation => [...chosen].includes(operation)).join(",");

export const isShown = (option: ExerciseOption, options: Record<string, OptionValue>) => option.shown?.(options) ?? true;

/**
 * All settings of a set, with the defaults of its kind for the ones it does not set. A setting that does not apply, such as decimal
 * places once times is chosen as well, falls back to its default, so the numbers follow only what is written into the sheet.
 */
export function exerciseOptions(attrs: Record<string, unknown>): Record<string, OptionValue> {
	const kind = String(attrs.kind);
	const entry = exerciseKindOf(kind);
	const options: Record<string, OptionValue> = { kind };
	for (const option of entry?.options ?? []) {
		const value = attrs[option.name];
		options[option.name] = value === null || value === undefined ? option.default : value as OptionValue;
	}
	/** Twice, as whether a setting applies can hang on another one that itself does not apply. */
	for (let pass = 0; pass < 2; pass++) {
		for (const option of entry?.options ?? []) {
			if (!isShown(option, options)) {
				options[option.name] = option.default;
			}
		}
	}
	return options;
}

export function isOptionValue(option: ExerciseOption, value: string): boolean {
	if (option.tables) {
		return isTables(value);
	}
	if (option.number) {
		return isWhole(value, option.number.min, option.number.max);
	}
	const values = option.choices!.map(choice => choice.value);
	const parts = option.multiple ? value.split(",") : [value];
	return parts.every(part => values.includes(part)) && new Set(parts).size === parts.length;
}

export const optionValue = (option: ExerciseOption, value: string): OptionValue => option.numeric ? Number(value) : value;

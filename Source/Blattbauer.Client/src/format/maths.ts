/**
 * Formats of primary school maths, each written as a leaf directive of its name, such as `::numberwall{base="4 7 2" hide="3 4 5"}`.
 * `hide` lists the cells that students fill in, which only the solution shows; a fraction or a clock takes it as a flag for its shading or hands.
 * A fraction shades groups of parts from the start, like `shaded="15 5"`, each in a colour of `colors="blue green"`, grey when it has none.
 */
const mathsKeys = {
	hundred: ["hide"],
	placevalue: ["places", "decimals", "rows", "numbers", "hide"],
	numberwall: ["base", "hide"],
	chain: ["start", "ops", "hide"],
	triangle: ["inner", "hide"],
	magic: ["numbers", "hide"],
	fraction: ["shape", "parts", "shaded", "colors", "hide"],
	clock: ["time", "hide"],
} as const;

export type MathsKind = keyof typeof mathsKeys;

export type MathsData = Record<string, string>;

export const isMathsKind = (name: unknown): name is MathsKind => typeof name === "string" && Object.hasOwn(mathsKeys, name);

/** Kinds whose `hide` is a flag rather than a list of cells. */
export const flagKinds: MathsKind[] = ["fraction", "clock"];

const listOf = (value: string | undefined, pattern: RegExp) => {
	const items = (value ?? "").split(" ");
	return items.every(item => pattern.test(item)) ? items : undefined;
};

const integer = (value: string | undefined, min: number, max: number) => {
	const number = Number(value);
	return value !== undefined && /^\d+$/.test(value) && number >= min && number <= max ? number : undefined;
};

/** Rounds away the binary noise of decimal arithmetic, such as 0.1 + 0.2. */
const decimal = (value: number) => String(Math.round(value * 1000) / 1000);

/** Number walls of more than six bricks at the bottom do not fit the width of a sheet. */
const maxWallBase = 6;

const maxChainSteps = 8;

const maxPlaces = 7;

const maxDecimals = 3;

const maxPlaceValueRows = 10;

const maxFractionParts = 24;

/** The colours of the shaded groups of a fraction, of the text colours; gray is the shading of a fraction without colours. */
export const fractionColors = ["gray", "blue", "green", "red", "orange", "purple"] as const;

/** The values of the cells in reading order of the format, as numbers with a decimal point, or undefined if the data does not describe a valid one. */
export function mathsCells(kind: MathsKind, data: MathsData): string[] | undefined {
	switch (kind) {
		case "hundred":
			return Array.from({ length: 100 }, (_, index) => String(index + 1));
		case "placevalue": {
			const places = integer(data.places, 1, maxPlaces);
			const decimals = integer(data.decimals, 0, maxDecimals);
			const rows = integer(data.rows, 1, maxPlaceValueRows);
			const numbers = data.numbers === undefined ? [] : listOf(data.numbers, /^\d+(\.\d+)?$/);
			if (places === undefined || decimals === undefined || rows === undefined || !numbers || numbers.length > rows) {
				return undefined;
			}
			const digits = numbers.map(number => number.split("."));
			if (digits.some(([whole, fraction = ""]) => whole.replace(/^0+(?=\d)/, "").length > places || fraction.length > decimals)) {
				return undefined;
			}
			return Array.from({ length: rows }, (_, row) => {
				const [whole = "", fraction = ""] = digits[row] ?? [];
				const trimmed = whole.replace(/^0+(?=\d)/, "");
				return [...trimmed.padStart(places, " "), ...fraction.padEnd(decimals, " ")].map(digit => digit.trim());
			}).flat();
		}
		case "numberwall": {
			const base = listOf(data.base, /^\d+$/);
			if (!base || base.length < 2 || base.length > maxWallBase) {
				return undefined;
			}
			const cells: number[] = base.map(Number);
			for (let row = base.length - 1, start = 0; row > 0; start += row + 1, row--) {
				for (let index = 0; index < row; index++) {
					cells.push(cells[start + index] + cells[start + index + 1]);
				}
			}
			return cells.map(String);
		}
		case "chain": {
			const ops = listOf(data.ops, /^[-+*:]\d+(\.\d+)?$/);
			if (!data.start || !/^\d+(\.\d+)?$/.test(data.start) || !ops || ops.length > maxChainSteps || ops.some(op => op[0] === ":" && Number(op.slice(1)) === 0)) {
				return undefined;
			}
			const cells = [Number(data.start)];
			for (const op of ops) {
				const [last, operand] = [cells.at(-1)!, Number(op.slice(1))];
				cells.push({ "+": last + operand, "-": last - operand, "*": last * operand, ":": last / operand }[op[0]]!);
			}
			return cells.map(decimal);
		}
		case "triangle": {
			const inner = listOf(data.inner, /^\d+$/);
			if (inner?.length !== 3) {
				return undefined;
			}
			const [top, left, right] = inner.map(Number);
			return [top, left, right, top + left, left + right, top + right].map(String);
		}
		case "magic": {
			const numbers = listOf(data.numbers, /^\d+$/);
			return numbers?.length === 9 ? numbers : undefined;
		}
		case "fraction": {
			const parts = integer(data.parts, 1, maxFractionParts);
			const groups = listOf(data.shaded, /^\d+$/)?.map(Number);
			const colors = data.colors === undefined ? [] : listOf(data.colors, new RegExp(`^(${fractionColors.join("|")})$`));
			const valid = parts !== undefined && !!groups && groups.reduce((sum, count) => sum + count, 0) <= parts
				&& (groups.length === 1 || groups.every(count => count > 0)) && !!colors && colors.length <= groups.length;
			return (data.shape === "bar" || data.shape === "circle") && valid ? [] : undefined;
		}
		case "clock":
			return data.time === undefined || /^([01]?\d|2[0-3]):[0-5]\d$/.test(data.time) ? [] : undefined;
	}
}

/** Valid data of a known kind has only its own keys, and a `hide` that names existing cells or is a flag. */
export function isMathsData(kind: MathsKind, data: MathsData): boolean {
	const cells = mathsCells(kind, data);
	const known = Object.keys(data).every(key => (mathsKeys[kind] as readonly string[]).includes(key));
	const hide = data.hide === undefined
		|| (flagKinds.includes(kind) ? data.hide === "" : !!listOf(data.hide, /^\d+$/)?.every(index => Number(index) < cells!.length));
	return !!cells && known && hide;
}

export const hiddenCells = (data: MathsData) => new Set(data.hide ? data.hide.split(" ").map(Number) : []);

/** Hides a shown cell or shows a hidden one, keeping the list in order so the same cells are always written the same. */
export function toggleCell(data: MathsData, cell: number): MathsData {
	const hidden = hiddenCells(data);
	if (!hidden.delete(cell)) {
		hidden.add(cell);
	}
	const { hide: _, ...rest } = data;
	return hidden.size ? { ...rest, hide: [...hidden].sort((a, b) => a - b).join(" ") } : rest;
}

export function serializeMaths(kind: MathsKind, data: MathsData): string {
	const attributes = mathsKeys[kind].filter(key => data[key] !== undefined)
		.map(key => data[key] === "" ? key : data[key].includes(" ") ? `${key}="${data[key]}"` : `${key}=${data[key]}`);
	return `::${kind}${attributes.length ? `{${attributes.join(" ")}}` : ""}`;
}

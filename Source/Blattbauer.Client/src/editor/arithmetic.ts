import { t } from "../i18n";

/** A digit or sign in its square, counted from the top left; carries are written small. */
interface Cell {
	row: number;
	col: number;
	text: string;
	solution?: boolean;
	small?: boolean;
}

/** A line along the top of a row, over the squares from one column to another. */
interface Rule {
	row: number;
	from: number;
	to: number;
	solution?: boolean;
}

export interface Layout {
	rows: number;
	cols: number;
	cells: Cell[];
	rules: Rule[];
}

/** Larger numbers lose digits in floating point once multiplied. */
const maxDigits = 7;

const operators: Record<string, string> = { "+": "+", "-": "-", "−": "-", "–": "-", "·": "·", "*": "·", "×": "·", ":": ":", "÷": ":" };

/**
 * Lays out an exercise as it is written in squares in Austrian and German exercise books: sums and differences one below the other
 * with a carry row, products with their partial products below, and long division with the quotient after `=` and the remainders below,
 * in the short form that leaves out the partial products. Results and steps show only in the solution.
 */
export function layoutExercise(exercise: string): Layout {
	const fail = (): never => {
		throw new Error(t("Write an exercise like 347 + 285, 802 - 469, 56 · 34 or 936 : 4"));
	};
	const parts = exercise.trim().split(/\s*([+\-−–·*×:÷])\s*/);
	const numbers = parts.filter((_, index) => index % 2 === 0);
	const signs = new Set(parts.filter((_, index) => index % 2 === 1).map(sign => operators[sign]));
	const [sign] = signs;
	if (numbers.length < 2 || signs.size !== 1 || numbers.some(number => !/^\d+$/.test(number) || number.length > maxDigits) || (sign !== "+" && numbers.length > 2)) {
		fail();
	}
	const values = numbers.map(number => number.replace(/^0+(?=\d)/, ""));
	const cells: Cell[] = [];
	const rules: Rule[] = [];
	/** Writes a number so that its last digit stands in the given column. */
	const write = (row: number, end: number, text: string, solution = false, small = false) =>
		[...text].forEach((digit, index) => cells.push({ row, col: end - text.length + 1 + index, text: digit, solution, small }));
	const carries = (row: number, end: number, digits: number[][]) => {
		let carry = 0;
		for (let place = 0; place < Math.max(...digits.map(number => number.length)); place++) {
			carry = Math.floor((digits.reduce((sum, number) => sum + (number[place] ?? 0), 0) + carry) / 10);
			if (carry > 0) {
				write(row, end - place - 1, String(carry), true, true);
			}
		}
	};
	const placeDigits = (text: string, shift = 0) => [...Array<number>(shift).fill(0), ...[...text].reverse().map(Number)];

	if (sign === "+" || sign === "-") {
		const [first, second] = values.map(Number);
		if (sign === "-" && first < second) {
			throw new Error(t("The result of a subtraction must not be negative"));
		}
		const result = String(sign === "+" ? values.reduce((sum, value) => sum + Number(value), 0) : first - second);
		const width = Math.max(result.length, ...values.map(value => value.length));
		values.forEach((value, row) => {
			write(row, width, value);
			if (row > 0) {
				cells.push({ row, col: 0, text: sign });
			}
		});
		const carryRow = values.length;
		if (sign === "+") {
			carries(carryRow, width, values.map(value => placeDigits(value)));
		} else {
			let borrow = 0;
			const [top, bottom] = values.map(value => placeDigits(value));
			for (let place = 0; place < top.length - 1; place++) {
				borrow = top[place] < (bottom[place] ?? 0) + borrow ? 1 : 0;
				if (borrow) {
					write(carryRow, width - place - 1, "1", true, true);
				}
			}
		}
		rules.push({ row: carryRow + 1, from: 0, to: width });
		write(carryRow + 1, width, result, true);
		return { rows: carryRow + 2, cols: width + 1, cells, rules };
	}

	const [dividend, divisor] = values;
	const end = dividend.length + divisor.length;
	write(0, dividend.length - 1, dividend);
	cells.push({ row: 0, col: dividend.length, text: sign });
	write(0, end, divisor);

	if (sign === "·") {
		const partials = [...divisor].map(digit => String(Number(dividend) * Number(digit)));
		partials.forEach((partial, index) => write(1 + index, dividend.length + 1 + index, partial, true));
		rules.push({ row: 1, from: 0, to: end });
		if (partials.length === 1) {
			return { rows: 2, cols: end + 1, cells, rules };
		}
		const product = String(Number(dividend) * Number(divisor));
		const sumRow = partials.length + 2;
		carries(sumRow - 1, end, partials.map((partial, index) => placeDigits(partial, partials.length - 1 - index)));
		rules.push({ row: sumRow, from: end - product.length + 1, to: end, solution: true });
		write(sumRow, end, product, true);
		return { rows: sumRow + 1, cols: end + 1, cells, rules };
	}

	const by = Number(divisor);
	if (by === 0) {
		throw new Error(t("Nothing can be divided by 0"));
	}
	cells.push({ row: 0, col: end + 1, text: "=" });
	let index = 0;
	let current = 0;
	while (index < dividend.length && (index === 0 || current < by)) {
		current = current * 10 + Number(dividend[index++]);
	}
	let quotient = String(Math.floor(current / by));
	let rest = current % by;
	let row = 1;
	for (; index < dividend.length; index++) {
		current = rest * 10 + Number(dividend[index]);
		write(row++, index, `${rest}${dividend[index]}`, true);
		quotient += String(Math.floor(current / by));
		rest = current % by;
	}
	write(row, dividend.length - 1, String(rest), true);
	const answer = rest > 0 ? `${quotient} R ${rest}` : quotient;
	[...answer].forEach((text, offset) => text !== " " && cells.push({ row: 0, col: end + 2 + offset, text, solution: true }));
	return { rows: row + 1, cols: end + 2 + answer.length, cells, rules };
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Draws each exercise in squares of 5 mm with a free square around it, so exercises side by side share one grid as on a page of an exercise book. */
export function renderArithmetic(source: string): string {
	return source.split("\n").filter(line => line.trim()).map(exercise => {
		let layout: Layout;
		try {
			layout = layoutExercise(exercise);
		} catch (error) {
			return `<span class="arithmetic-error">${escape(exercise)}: ${escape((error as Error).message)}</span>`;
		}
		const cols = layout.cols + 2;
		const rows = layout.rows + 2;
		const grid = [
			...Array.from({ length: cols + 1 }, (_, x) => `M${x} 0V${rows}`),
			...Array.from({ length: rows + 1 }, (_, y) => `M0 ${y}H${cols}`),
		].join("");
		const rules = layout.rules.map(rule =>
			`<line class="arithmetic-rule${rule.solution ? " arithmetic-solution" : ""}" x1="${rule.from + 1}" y1="${rule.row + 1}" x2="${rule.to + 2}" y2="${rule.row + 1}"/>`);
		const cells = layout.cells.map(cell => {
			const classes = [cell.solution && "arithmetic-solution", cell.small && "arithmetic-carry"].filter(Boolean).join(" ");
			return `<text${classes ? ` class="${classes}"` : ""} x="${cell.col + 1.5}" y="${cell.row + (cell.small ? 1.85 : 1.75)}">${escape(cell.text)}</text>`;
		});
		return `<svg class="arithmetic-exercise" viewBox="0 0 ${cols} ${rows}" width="${cols * 5}mm" height="${rows * 5}mm" role="img" aria-label="${escape(exercise).replace(/"/g, "&quot;")}">`
			+ `<path class="arithmetic-grid" d="${grid}"/>${rules.join("")}${cells.join("")}</svg>`;
	}).join("");
}

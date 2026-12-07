import { basicSigns, exerciseKindOf, exerciseOptions, type OptionValue } from "../format/exercise-kinds";

export type ExerciseSettings = { kind: string; count: number; columns: number; seed: number } & Record<string, OptionValue | null | undefined>;

export interface Exercise {
	question: string;
	answer: string;
	/** The answer is a sign to write into a circle, as when comparing. */
	circle?: boolean;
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

/** A pattern runs down each column, as a set of related exercises is written in an exercise book. */
export const isPattern = (options: Record<string, OptionValue>) => options.order === "pattern";

const gapPlaces = ["result", "first", "second"];
const roundRates = [1, 5, 10, 20, 25, 50, 75];
const superscripts: Record<number, string> = { 2: "²", 3: "³", 4: "⁴", 5: "⁵" };
const units: Record<string, [string, string, number][]> = {
	length: [["km", "m", 1000], ["m", "cm", 100], ["m", "dm", 10], ["dm", "cm", 10], ["cm", "mm", 10], ["m", "mm", 1000]],
	mass: [["t", "kg", 1000], ["kg", "g", 1000], ["g", "mg", 1000]],
	time: [["h", "min", 60], ["min", "s", 60], ["d", "h", 24]],
	money: [["€", "ct", 100]],
};

const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

function fraction(numerator: number, denominator: number): string {
	const divisor = gcd(numerator, denominator);
	return denominator === divisor ? String(numerator / divisor) : `${numerator / divisor}/${denominator / divisor}`;
}

function mixedNumber(numerator: number, denominator: number): string {
	const whole = Math.floor(numerator / denominator);
	const rest = numerator % denominator;
	return whole && rest ? `${whole} ${fraction(rest, denominator)}` : fraction(numerator, denominator);
}

const signed = (value: number) => value < 0 ? `−${-value}` : String(value);
const bracketed = (value: number) => value < 0 ? `(${signed(value)})` : String(value);

/** Whether adding or subtracting carries over in any place, counted in the smallest unit, so decimals carry like whole numbers. */
function carries(a: number, b: number, subtract: boolean): boolean {
	for (let carry = 0; a > 0 || b > 0; a = Math.floor(a / 10), b = Math.floor(b / 10)) {
		const digit = subtract ? a % 10 - b % 10 - carry : a % 10 + b % 10 + carry;
		carry = subtract ? Number(digit < 0) : Number(digit >= 10);
		if (carry) {
			return true;
		}
	}
	return false;
}

type Token = number | string;

/** Point before line and brackets first; undefined when a step leaves the whole numbers from 0 up. */
function evaluate(tokens: Token[]): number | undefined {
	let at = 0;
	const factor = (): number | undefined => {
		const token = tokens[at++];
		if (token !== "(") {
			return token as number;
		}
		const value = sum();
		at++;
		return value;
	};
	const product = (): number | undefined => {
		let value = factor();
		while (tokens[at] === "×" || tokens[at] === "÷") {
			const sign = tokens[at++];
			const right = factor();
			if (value === undefined || right === undefined || sign === "÷" && (right === 0 || value % right !== 0)) {
				return undefined;
			}
			value = sign === "×" ? value * right : value / right;
		}
		return value;
	};
	const sum = (): number | undefined => {
		let value = product();
		while (tokens[at] === "+" || tokens[at] === "−") {
			const sign = tokens[at++];
			const right = product();
			if (value === undefined || right === undefined) {
				return undefined;
			}
			value = sign === "+" ? value + right : value - right;
			if (value < 0) {
				return undefined;
			}
		}
		return value;
	};
	return sum();
}

function primeFactors(value: number): number[] {
	const factors: number[] = [];
	for (let factor = 2; value > 1; factor++) {
		while (value % factor === 0) {
			factors.push(factor);
			value /= factor;
		}
	}
	return factors;
}

export function generateExercises(settings: ExerciseSettings): Exercise[] {
	const options = exerciseOptions(settings);
	const entry = exerciseKindOf(settings.kind);
	const next = seededRandom(settings.seed);
	const int = (min: number, top: number) => min + Math.floor(next() * (top - min + 1));
	const pick = <T>(list: readonly T[]) => list[int(0, list.length - 1)];
	const coin = () => int(0, 1) === 0;
	const max = Number(options.max);
	const listOf = (name: string) => String(options[name]).split(",");

	/** Numbers are drawn whole in tenths or hundredths, so sums and differences have no rounding errors. */
	const scale = entry?.name === "basic" ? 10 ** Number(options.decimals) : 1;
	const decimal = (value: number) => String(value / scale);
	const gap = String(options.gap ?? "result");
	/** The place of the gap is drawn only for a mixed set, so a set without gaps keeps the numbers it was saved with. */
	const task = (a: string, sign: string, b: string, result: string): Exercise => {
		switch (gap === "mixed" ? gapPlaces[int(0, 2)] : gap) {
			case "first":
				return { question: `${gapMark} ${sign} ${b} = ${result}`, answer: a };
			case "second":
				return { question: `${a} ${sign} ${gapMark} = ${result}`, answer: b };
			default:
				return { question: `${a} ${sign} ${b} =`, answer: result };
		}
	};
	const factors = String(options.tables).split(",").map(Number);
	const operations = settings.kind.split(",");
	/** The two numbers of a basic exercise, before anything is shown. */
	const operands = (operation: string): [number, number] => {
		switch (operation) {
			case "add": {
				const a = int(1, max * scale - 1);
				return [a, int(1, max * scale - a)];
			}
			case "subtract": {
				const a = int(2, max * scale);
				return [a, int(1, a - 1)];
			}
			case "multiply": {
				const table = pick(factors);
				return [int(1, 10), table];
			}
			default: {
				const divisor = pick(factors);
				return [divisor * int(1, 10), divisor];
			}
		}
	};
	const basicTask = (operation: string, a: number, b: number): Exercise => {
		switch (operation) {
			case "add":
				return task(decimal(a), "+", decimal(b), decimal(a + b));
			case "subtract":
				return task(decimal(a), "−", decimal(b), decimal(a - b));
			case "multiply":
				return task(String(a), "×", String(b), String(a * b));
			default: {
				const remainder = options.remainder === "yes" ? int(0, b - 1) : 0;
				return task(String(a + remainder), "÷", String(b), remainder ? `${a / b} R ${remainder}` : String(a / b));
			}
		}
	};
	const basic = (): Exercise => {
		const operation = operations.length > 1 ? pick(operations) : operations[0];
		let [a, b] = operands(operation);
		const subtract = operation === "subtract";
		for (let tries = 0; options.carry !== "any" && (operation === "add" || subtract) && carries(a, b, subtract) !== (options.carry === "with") && tries < 100; tries++) {
			[a, b] = operands(operation);
		}
		return basicTask(operation, a, b);
	};

	const one = (): Exercise => {
		switch (entry?.name) {
			case "basic":
				return basic();
			case "double": {
				const halve = options.mode === "halve" || options.mode === "both" && coin();
				const value = int(1, Math.max(1, Math.floor(max / 2)));
				return halve ? { question: `${2 * value} ÷ 2 =`, answer: String(value) } : { question: `2 × ${value} =`, answer: String(2 * value) };
			}
			case "complete": {
				const to = Number(options.to);
				const value = int(1, Math.max(1, max - 1));
				const target = (Math.floor(value / to) + 1) * to;
				return { question: `${value} + ${gapMark} = ${target}`, answer: String(target - value) };
			}
			case "compare": {
				const relation = int(0, 2);
				const left = int(1, max);
				const distance = int(1, Math.max(1, Math.floor(max / 10)));
				const right = Math.max(0, relation === 1 ? left : relation === 0 ? left + distance : left - distance);
				/** Neither part is 0, as adding or taking away nothing is no calculation. */
				const sum = (value: number) => {
					if (value >= 2 && coin()) {
						const part = int(1, value - 1);
						return `${part} + ${value - part}`;
					}
					const taken = int(1, Math.max(1, max - value));
					return `${value + taken} − ${taken}`;
				};
				const leftText = options.sides === "numbers" ? String(left) : sum(left);
				const rightText = options.sides === "both" ? sum(right) : String(right);
				return { question: `${leftText} ${gapMark} ${rightText}`, answer: left < right ? "<" : left > right ? ">" : "=", circle: true };
			}
			case "round": {
				const to = Number(options.to);
				let value = int(1, max);
				/** A number that is already round would need no rounding. */
				for (let tries = 0; value % to === 0 && tries < 20; tries++) {
					value = int(1, max);
				}
				return { question: `${value} ≈`, answer: String(Math.round(value / to) * to) };
			}
			case "units": {
				const [large, small, factor] = pick(units[String(options.quantity)]);
				const down = options.direction === "down" || options.direction === "mixed" && coin();
				const decimals = options.decimals === "yes" && options.quantity !== "time";
				if (down) {
					const tenths = decimals ? int(1, 200) : 10 * int(1, 20);
					return { question: `${tenths / 10} ${large} = ${gapMark} ${small}`, answer: String(tenths * factor / 10) };
				}
				const value = decimals ? int(1, 20 * factor) : factor * int(1, 20);
				return { question: `${value} ${small} = ${gapMark} ${large}`, answer: String(value / factor) };
			}
			case "fractions": {
				const chosen = listOf("ops");
				const operation = chosen.length > 1 ? pick(chosen) : chosen[0];
				let b = int(2, max);
				let d = int(2, max);
				let a = int(1, b - 1);
				let c = int(1, d - 1);
				if (operation === "subtract" && a * d < c * b) {
					[a, b, c, d] = [c, d, a, b];
				}
				const [numerator, denominator] = {
					add: [a * d + c * b, b * d],
					subtract: [a * d - c * b, b * d],
					multiply: [a * c, b * d],
					divide: [a * d, b * c],
				}[operation]!;
				return { question: `${a}/${b} ${basicSigns[operation]} ${c}/${d} =`, answer: options.result === "mixed" ? mixedNumber(numerator, denominator) : fraction(numerator, denominator) };
			}
			case "reduce": {
				const expand = options.mode === "expand" || options.mode === "both" && coin();
				const denominator = int(2, max);
				const top = int(1, denominator - 1);
				const common = gcd(top, denominator);
				const [p, q] = [top / common, denominator / common];
				const factor = int(2, 5);
				return expand
					? { question: `${p}/${q} = ${gapMark}/${q * factor}`, answer: String(p * factor) }
					: { question: `${p * factor}/${q * factor} =`, answer: `${p}/${q}` };
			}
			case "shift": {
				const factor = Number(pick(listOf("factors")));
				const divide = options.direction === "divide" || options.direction === "both" && coin();
				const hundredths = int(1, 9999);
				return divide
					? { question: `${hundredths / 100} ÷ ${factor} =`, answer: String(hundredths / (100 * factor)) }
					: { question: `${hundredths / 100} × ${factor} =`, answer: String(hundredths * factor / 100) };
			}
			case "percent": {
				const rate = options.rates === "round" ? pick(roundRates) : int(1, 99);
				const unit = 100 / gcd(rate, 100);
				const base = unit * int(1, Math.max(1, Math.floor(max / unit)));
				const value = rate * base / 100;
				switch (options.find) {
					case "rate":
						return { question: `${value} [of] ${base} = ${gapMark} %`, answer: String(rate) };
					case "base":
						return { question: `${rate} % [of] ${gapMark} = ${value}`, answer: String(base) };
					default:
						return { question: `${rate} % [of] ${base} =`, answer: String(value) };
				}
			}
			case "integers": {
				const chosen = listOf("ops");
				const operation = chosen.length > 1 ? pick(chosen) : chosen[0];
				const small = Math.min(max, 12);
				if (operation === "divide") {
					const divisor = int(1, small) * (coin() ? 1 : -1);
					const quotient = int(-small, small);
					return { question: `${signed(divisor * quotient)} ÷ ${bracketed(divisor)} =`, answer: signed(quotient) };
				}
				const limit = operation === "multiply" ? small : max;
				const a = int(-limit, limit);
				const b = int(-limit, limit);
				const result = operation === "add" ? a + b : operation === "subtract" ? a - b : a * b;
				return { question: `${signed(a)} ${basicSigns[operation]} ${bracketed(b)} =`, answer: signed(result) };
			}
			case "order": {
				const count = Number(options.terms);
				for (let tries = 0; ; tries++) {
					const signs = tries < 200 ? ["+", "−", "×", "÷"] : ["+", "×"];
					const numbers = Array.from({ length: count }, () => int(1, max));
					const between = Array.from({ length: count - 1 }, () => pick(signs));
					const open = options.brackets === "yes" ? int(0, count - 2) : -1;
					const tokens: Token[] = numbers.flatMap((value, index) => [
						...index ? [between[index - 1]] : [],
						...index === open ? ["("] : [],
						value,
						...index === open + 1 && open >= 0 ? [")"] : [],
					]);
					const result = evaluate(tokens);
					if (result !== undefined && result <= 1000) {
						return { question: `${tokens.join(" ").replace(/\( /g, "(").replace(/ \)/g, ")")} =`, answer: String(result) };
					}
				}
			}
			case "powers": {
				if (options.mode === "power") {
					let [base, exponent] = [int(2, Math.max(2, max)), int(2, 5)];
					for (let tries = 0; base ** exponent > 100000 && tries < 20; tries++) {
						[base, exponent] = [int(2, Math.max(2, max)), int(2, 5)];
					}
					exponent = base ** exponent > 100000 ? 2 : exponent;
					return { question: `${base}${superscripts[exponent]} =`, answer: String(base ** exponent) };
				}
				const value = int(1, max);
				return options.mode === "root" ? { question: `√${value * value} =`, answer: String(value) } : { question: `${value}² =`, answer: String(value * value) };
			}
			case "equations": {
				if (options.form === "simple") {
					const a = int(2, 9);
					const x = int(1, max);
					return { question: `${a}x = ${a * x}`, answer: `x = ${x}` };
				}
				if (options.form === "both") {
					const a = int(3, 9);
					const c = int(1, a - 1);
					const x = int(1, max);
					const b = int(1, max);
					return { question: `${a}x + ${b} = ${c}x + ${(a - c) * x + b}`, answer: `x = ${x}` };
				}
				const a = int(2, 9);
				const x = int(1, max);
				const b = int(1, max);
				const minus = next() < 0.5 && a * x > b;
				return { question: `${a}x ${minus ? "−" : "+"} ${b} = ${minus ? a * x - b : a * x + b}`, answer: `x = ${x}` };
			}
			default: {
				if (options.find === "primes") {
					let value = int(4, Math.max(4, max));
					for (let tries = 0; primeFactors(value).length < 2 && tries < 20; tries++) {
						value = int(4, Math.max(4, max));
					}
					return { question: `${value} =`, answer: primeFactors(value).join(" × ") };
				}
				if (options.find === "lcm") {
					const limit = Math.max(3, Math.min(max, 30));
					const a = int(2, limit);
					let b = int(2, limit);
					for (let tries = 0; a === b && tries < 10; tries++) {
						b = int(2, limit);
					}
					return { question: `[lcm](${a}, ${b}) =`, answer: String(a * b / gcd(a, b)) };
				}
				const divisor = int(2, Math.max(2, Math.floor(max / 3)));
				const multiples = Math.max(1, Math.floor(max / divisor));
				const a = divisor * int(1, multiples);
				let b = divisor * int(1, multiples);
				for (let tries = 0; a === b && tries < 10; tries++) {
					b = divisor * int(1, multiples);
				}
				return { question: `[gcd](${a}, ${b}) =`, answer: String(gcd(a, b)) };
			}
		}
	};

	if (entry?.name === "basic" && isPattern(options)) {
		return patternExercises(settings, options, operations[0], operands, basicTask);
	}
	const exercises: Exercise[] = [];
	const seen = new Set<string>();
	while (exercises.length < settings.count) {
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

/** Each column starts with drawn numbers and changes one or both of them by the step, as long as the whole column stays in the number range. */
function patternExercises(
	settings: ExerciseSettings,
	options: Record<string, OptionValue>,
	operation: string,
	operands: (operation: string) => [number, number],
	basicTask: (operation: string, a: number, b: number) => Exercise,
): Exercise[] {
	const rows = Math.ceil(settings.count / settings.columns);
	const scaled = operation === "multiply" ? 1 : 10 ** Number(options.decimals);
	const step = Number(options.step) * scaled;
	const [stepA, stepB] = [options.change === "second" ? 0 : step, options.change === "first" ? 0 : step];
	const top = Number(options.max) * scaled;
	const fits = (a: number, b: number) => operation === "add" ? a + b <= top : operation === "subtract" ? a <= top && a - b >= 1 : true;
	const exercises: Exercise[] = [];
	while (exercises.length < settings.count) {
		const length = Math.min(rows, settings.count - exercises.length);
		let [a, b] = operands(operation);
		for (let tries = 0; !fits(a + (length - 1) * stepA, b + (length - 1) * stepB) && tries < 50; tries++) {
			[a, b] = operands(operation);
		}
		for (let index = 0; index < length; index++) {
			exercises.push(basicTask(operation, a + index * stepA, b + index * stepB));
		}
	}
	return exercises;
}

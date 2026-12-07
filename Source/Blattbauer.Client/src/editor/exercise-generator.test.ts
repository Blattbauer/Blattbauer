// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { type Exercise, type ExerciseSettings, gapMark, generateExercises, groupSeed, seededRandom } from "./exercise-generator";

const settings = (kind: string, more: Partial<ExerciseSettings> = {}): ExerciseSettings => ({ kind, count: 40, columns: 3, seed: 1234, max: 20, tables: "3,7", ...more });
const numbers = (text: string) => text.replace(/−/g, "-").match(/\d+/g)!.map(Number);
const signedNumbers = (text: string) => text.replace(/−/g, "-").match(/-?\d+(\.\d+)?/g)!.map(Number);
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;

describe("exercise generator", () => {
	it("gives the same numbers for the same seed and other numbers for another one", () => {
		const [first, second] = [seededRandom(5), seededRandom(5)];
		expect([first(), first()]).toEqual([second(), second()]);
		expect(generateExercises(settings("add"))).toEqual(generateExercises(settings("add")));
		expect(generateExercises(settings("add"))).not.toEqual(generateExercises(settings("add", { seed: 1235 })));
		expect(generateExercises(settings("add", { count: 7 }))).toHaveLength(7);
	});

	it("keeps sums and differences in the number range with whole positive results", () => {
		for (const { question, answer } of generateExercises(settings("add"))) {
			const [a, b] = numbers(question);
			expect(a + b).toBe(Number(answer));
			expect(Number(answer)).toBeLessThanOrEqual(20);
		}
		for (const { question, answer } of generateExercises(settings("subtract"))) {
			const [a, b] = numbers(question);
			expect(a - b).toBe(Number(answer));
			expect([a <= 20, Number(answer) > 0]).toEqual([true, true]);
		}
	});

	it("takes products and divisions without remainder from the chosen tables", () => {
		for (const { question, answer } of generateExercises(settings("multiply"))) {
			const [factor, table] = numbers(question);
			expect([3, 7]).toContain(table);
			expect(factor * table).toBe(Number(answer));
		}
		for (const { question, answer } of generateExercises(settings("divide"))) {
			const [dividend, divisor] = numbers(question);
			expect([3, 7]).toContain(divisor);
			expect(dividend / divisor).toBe(Number(answer));
		}
	});

	it("mixes the chosen basic operations in one set", () => {
		const signs = new Set(generateExercises(settings("add,subtract,divide")).map(({ question }) => question.split(" ")[1]));

		expect([...signs].sort()).toEqual(["+", "÷", "−"].sort());
	});

	it("leaves out or demands carrying as chosen", () => {
		const carries = (a: number, b: number) => String(a).padStart(3, "0").split("").some((digit, index) => Number(digit) + Number(String(b).padStart(3, "0")[index]) >= 10);
		const sums = (carry: string) => generateExercises(settings("add", { max: 100, carry })).map(({ question }) => numbers(question));

		expect(sums("without").every(([a, b]) => !carries(a, b))).toBe(true);
		expect(sums("with").every(([a, b]) => carries(a, b))).toBe(true);
	});

	it("divides with a remainder smaller than the divisor", () => {
		const exercises = generateExercises(settings("divide", { remainder: "yes" }));
		for (const { question, answer } of exercises) {
			const [dividend, divisor] = numbers(question);
			const [quotient, remainder = 0] = numbers(answer);
			expect(quotient * divisor + remainder).toBe(dividend);
			expect(remainder).toBeLessThan(divisor);
		}
		expect(exercises.some(({ answer }) => answer.includes(" R "))).toBe(true);
	});

	it("runs a pattern down each column by the step and keeps it in the number range", () => {
		const exercises = generateExercises(settings("add", { order: "pattern", change: "first", step: 2, count: 12, columns: 3, max: 100 }));
		const columns = [0, 1, 2].map(column => exercises.slice(column * 4, column * 4 + 4).map(({ question }) => numbers(question)));

		for (const column of columns) {
			expect(column.map(([a]) => a - column[0][0])).toEqual([0, 2, 4, 6]);
			expect(new Set(column.map(([, b]) => b)).size).toBe(1);
			expect(column.every(([a, b]) => a + b <= 100)).toBe(true);
		}
	});

	it("adds proper fractions with denominators up to the limit and gives the sum in lowest terms", () => {
		for (const { question, answer } of generateExercises(settings("fractions", { max: 6 }))) {
			const [a, b, c, d] = numbers(question);
			const [numerator, denominator = 1] = numbers(answer);
			expect([b <= 6, d <= 6, a < b, c < d]).toEqual([true, true, true, true]);
			expect(numerator * b * d).toBe((a * d + c * b) * denominator);
		}
		expect(generateExercises(settings("fractions", { max: 2, count: 1 }))).toEqual([{ question: "1/2 + 1/2 =", answer: "1" }]);
	});

	it("subtracts, multiplies and divides fractions and can give mixed numbers", () => {
		const value = (text: string) => {
			const [whole, fraction] = text.includes(" ") ? text.split(" ") : text.includes("/") ? ["0", text] : [text, "0/1"];
			const [numerator, denominator] = fraction.split("/").map(Number);
			return Number(whole) + numerator / denominator;
		};
		for (const { question, answer } of generateExercises(settings("fractions", { ops: "subtract,multiply,divide", max: 9, result: "mixed" }))) {
			const [a, b, c, d] = numbers(question);
			const sign = question.split(" ")[1];
			const expected = { "−": a / b - c / d, "×": a / b * (c / d), "÷": a / b / (c / d) }[sign]!;
			expect(close(value(answer), expected)).toBe(true);
			expect(expected).toBeGreaterThanOrEqual(0);
		}
	});

	it("reduces fractions fully and expands them to the given denominator", () => {
		for (const { question, answer } of generateExercises(settings("reduce", { mode: "reduce" }))) {
			const [a, b] = numbers(question);
			const [p, q] = numbers(answer);
			expect([a * q === b * p, gcd(p, q)]).toEqual([true, 1]);
		}
		for (const { question, answer } of generateExercises(settings("reduce", { mode: "expand" }))) {
			const [p, q, denominator] = numbers(question);
			expect(question).toContain(`= ${gapMark}/`);
			expect(Number(answer) * q).toBe(p * denominator);
		}
	});

	it("doubles, halves, makes up to the next ten or hundred and rounds", () => {
		for (const { question, answer } of generateExercises(settings("double", { mode: "both", max: 100 }))) {
			const [a, b] = numbers(question);
			expect(question.includes("×") ? a * b : a / b).toBe(Number(answer));
		}
		for (const { question, answer } of generateExercises(settings("complete", { to: "10", max: 100 }))) {
			const [a, target] = numbers(question);
			expect([a + Number(answer) === target, target % 10, Number(answer) > 0 && Number(answer) <= 10]).toEqual([true, 0, true]);
		}
		for (const { question, answer } of generateExercises(settings("round", { to: "100", max: 10000 }))) {
			expect(Number(answer)).toBe(Math.round(numbers(question)[0] / 100) * 100);
		}
	});

	it("compares numbers and sums with the sign that holds, written into a circle", () => {
		const value = (side: string) => side.replace(/−/g, "-").split(" ").reduce((sum, token, index, tokens) => index === 0 ? Number(token) : tokens[index - 1] === "+" ? sum + Number(token) : tokens[index - 1] === "-" ? sum - Number(token) : sum, 0);
		const exercises = generateExercises(settings("compare", { sides: "both", max: 100 }));
		for (const { question, answer, circle } of exercises) {
			const [left, right] = question.split(` ${gapMark} `).map(value);
			expect(answer).toBe(left < right ? "<" : left > right ? ">" : "=");
			expect(circle).toBe(true);
		}
		expect(new Set(exercises.map(({ answer }) => answer)).size).toBe(3);
	});

	it("converts units into the smaller or the larger one", () => {
		const factors: Record<string, number> = { "km m": 1000, "m cm": 100, "m dm": 10, "dm cm": 10, "cm mm": 10, "m mm": 1000, "t kg": 1000, "kg g": 1000, "g mg": 1000, "h min": 60, "min s": 60, "d h": 24, "€ ct": 100 };
		for (const quantity of ["length", "mass", "time", "money"]) {
			for (const { question, answer } of generateExercises(settings("units", { quantity, direction: "mixed", decimals: "yes" }))) {
				const [, value, from, to] = new RegExp(`^([\\d.]+) (\\S+) = ${gapMark} (\\S+)$`).exec(question)!;
				const factor = factors[`${from} ${to}`] ?? 1 / factors[`${to} ${from}`];
				expect(close(Number(value) * factor, Number(answer))).toBe(true);
			}
		}
	});

	it("moves the decimal point and works out percentages, rates and base values", () => {
		for (const { question, answer } of generateExercises(settings("shift"))) {
			const [value, factor] = signedNumbers(question);
			expect(close(question.includes("×") ? value * factor : value / factor, Number(answer))).toBe(true);
		}
		const percent = (find: string) => generateExercises(settings("percent", { find, rates: "any" }));
		for (const { question, answer } of percent("value")) {
			const [rate, base] = numbers(question);
			expect(rate * base / 100).toBe(Number(answer));
		}
		for (const { question, answer } of percent("rate")) {
			const [value, base] = numbers(question);
			expect(question).toContain("[of]");
			expect(Number(answer) * base / 100).toBe(value);
		}
		for (const { question, answer } of percent("base")) {
			const [rate, value] = numbers(question);
			expect(rate * Number(answer) / 100).toBe(value);
		}
	});

	it("calculates with negative numbers, putting a negative second number in brackets", () => {
		for (const { question, answer } of generateExercises(settings("integers", { ops: "add,subtract,multiply,divide" }))) {
			const [a, b] = signedNumbers(question);
			const sign = question.split(" ")[1];
			expect({ "+": a + b, "−": a - b, "×": a * b, "÷": a / b }[sign]! + 0).toBe(Number(answer.replace("−", "-")) + 0);
			expect(b < 0).toBe(question.includes("(−"));
		}
	});

	it("keeps point before line and brackets with whole results from 0 up", () => {
		const exercises = generateExercises(settings("order", { terms: 4, brackets: "yes" }));
		for (const { question, answer } of exercises) {
			const expression = question.replace(" =", "").replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-");
			const result = Function(`return ${expression}`)() as number;
			expect(result).toBe(Number(answer));
			expect(question).toMatch(/\(\d+ . \d+\)/);
		}
	});

	it("makes squares, roots and powers", () => {
		for (const { question, answer } of generateExercises(settings("powers", { mode: "root" }))) {
			expect(Number(answer) ** 2).toBe(numbers(question)[0]);
		}
		const exponents: Record<string, number> = { "²": 2, "³": 3, "⁴": 4, "⁵": 5 };
		for (const { question, answer } of generateExercises(settings("powers", { mode: "power" }))) {
			const [, base, exponent] = /^(\d+)([²³⁴⁵]) =$/.exec(question)!;
			expect(Number(base) ** exponents[exponent]).toBe(Number(answer));
		}
	});

	it("makes linear equations with whole solutions up to the limit in each form", () => {
		for (const { question, answer } of generateExercises(settings("equations"))) {
			const [, a, sign, b, c] = /^(\d+)x ([+−]) (\d+) = (\d+)$/.exec(question)!;
			const x = Number(answer.replace("x = ", ""));
			expect(Number(a) * x + (sign === "+" ? 1 : -1) * Number(b)).toBe(Number(c));
			expect(x).toBeLessThanOrEqual(20);
		}
		for (const { question, answer } of generateExercises(settings("equations", { form: "both" }))) {
			const [a, b, c, d] = numbers(question);
			const x = Number(answer.replace("x = ", ""));
			expect(a * x + b).toBe(c * x + d);
		}
	});

	it("finds the greatest common divisor, the least common multiple and prime factors", () => {
		for (const { question, answer } of generateExercises(settings("divisibility", { max: 100 }))) {
			const [a, b] = numbers(question);
			expect([question.startsWith("[gcd]"), gcd(a, b)]).toEqual([true, Number(answer)]);
		}
		for (const { question, answer } of generateExercises(settings("divisibility", { find: "lcm" }))) {
			const [a, b] = numbers(question);
			expect(a * b / gcd(a, b)).toBe(Number(answer));
		}
		for (const { question, answer } of generateExercises(settings("divisibility", { find: "primes", max: 100 }))) {
			expect(numbers(answer).reduce((product, factor) => product * factor, 1)).toBe(numbers(question)[0]);
		}
	});

	it("gives sums and differences with up to the chosen decimal places without rounding errors", () => {
		const decimalsOf = (value: string) => value.split(".")[1]?.length ?? 0;
		const exercises = generateExercises(settings("add", { decimals: 2 }));
		for (const { question, answer } of exercises) {
			const [a, b] = question.match(/[\d.]+/g)!;
			expect(Math.round((Number(a) + Number(b)) * 100)).toBe(Math.round(Number(answer) * 100));
			expect(Math.max(decimalsOf(a), decimalsOf(b), decimalsOf(answer))).toBeLessThanOrEqual(2);
			expect(Number(answer)).toBeLessThanOrEqual(20);
		}
		expect(exercises.some(({ answer }) => decimalsOf(answer) === 2)).toBe(true);
		for (const { question, answer } of generateExercises(settings("subtract", { decimals: 1 }))) {
			const [a, b] = question.match(/[\d.]+/g)!.map(Number);
			expect(Math.round((a - b) * 10)).toBe(Math.round(Number(answer) * 10));
			expect(Number(answer)).toBeGreaterThan(0);
		}
	});

	it("leaves the chosen number blank and keeps the numbers of a set without gaps", () => {
		const holds = ({ question, answer }: Exercise) => {
			const [a, sign, b, , result] = question.replace(gapMark, answer).split(" ");
			const [x, y, z] = [a, b, result].map(Number);
			return { "+": x + y, "−": x - y, "×": x * y, "÷": x / y }[sign] === z;
		};

		expect(generateExercises(settings("add", { gap: "result", decimals: 0 }))).toEqual(generateExercises(settings("add")));
		for (const [kind, gap, place] of [["add", "first", 0], ["subtract", "second", 2], ["multiply", "first", 0], ["divide", "second", 2]] as const) {
			for (const exercise of generateExercises(settings(kind, { gap }))) {
				expect(exercise.question.split(" ").indexOf(gapMark)).toBe(place);
				expect(holds(exercise)).toBe(true);
			}
		}
		const places = new Set(generateExercises(settings("subtract", { gap: "mixed" })).map(({ question }) => question.split(" ").indexOf(gapMark)));
		expect([...places].sort()).toEqual([-1, 0, 2]);
	});

	it("follows only the settings that apply to the chosen operations", () => {
		expect(generateExercises(settings("add,multiply", { decimals: 2 }))).toEqual(generateExercises(settings("add,multiply")));
	});

	it("avoids repeating an exercise while there are enough different ones", () => {
		const questions = generateExercises(settings("multiply", { count: 20 })).map(exercise => exercise.question);

		expect(new Set(questions).size).toBe(20);
		expect(generateExercises(settings("multiply", { tables: "2", count: 12 }))).toHaveLength(12);
	});

	it("derives group B from the seed of group A", () => {
		expect(groupSeed(1234, "A")).toBe(1234);
		expect(groupSeed(1234, "B")).not.toBe(1234);
		expect(groupSeed(1234, "B")).toBe(groupSeed(1234, "B"));
	});
});

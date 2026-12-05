import { t } from "../i18n";

type Term = (x: number) => number;

const functions: Record<string, Term> = { sqrt: Math.sqrt, "√": Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs };
const tokenPattern = /\s*(\d+(?:[.,]\d+)?|[.,]\d+|sqrt|sin|cos|tan|abs|pi|[xπ√²³^*·/:+\-−()])/y;

/**
 * Reads a term in x as teachers write it, like `0.5x² - 1`, `2(x + 1)`, `0,5x` or `sin(x)`, with a factor
 * written next to another meaning times. Angles of sin, cos and tan are in radians, as on a graph in cm.
 */
export function parseFormula(text: string): Term {
	const fail = (): never => {
		throw new Error(t("Write the function like y = 0.5x^2 - 1"));
	};
	const tokens: string[] = [];
	tokenPattern.lastIndex = 0;
	while (tokenPattern.lastIndex < text.trimEnd().length) {
		const match = tokenPattern.exec(text) ?? fail();
		tokens.push(match[1] === "−" ? "-" : match[1]);
	}
	let index = 0;
	const peek = () => tokens[index];
	const startsFactor = (token: string | undefined) => token !== undefined && (/^[\d.,(xπ√]/.test(token) || token === "pi" || token in functions);

	const sum = (): Term => {
		let left = product();
		while (peek() === "+" || peek() === "-") {
			const [a, minus, b] = [left, tokens[index++] === "-", product()];
			left = minus ? x => a(x) - b(x) : x => a(x) + b(x);
		}
		return left;
	};
	const product = (): Term => {
		let left = signed();
		for (;;) {
			const token = peek();
			const a = left;
			if (token === "*" || token === "·" || token === "/" || token === ":") {
				index++;
				const b = signed();
				left = token === "/" || token === ":" ? x => a(x) / b(x) : x => a(x) * b(x);
			} else if (startsFactor(token)) {
				const b = power();
				left = x => a(x) * b(x);
			} else {
				return left;
			}
		}
	};
	const signed = (): Term => {
		if (peek() === "-") {
			index++;
			const a = signed();
			return x => -a(x);
		}
		if (peek() === "+") {
			index++;
		}
		return power();
	};
	const power = (): Term => {
		let base = atom();
		for (;;) {
			const a = base;
			if (peek() === "^") {
				index++;
				const b = signed();
				base = x => a(x) ** b(x);
			} else if (peek() === "²" || peek() === "³") {
				const exponent = tokens[index++] === "²" ? 2 : 3;
				base = x => a(x) ** exponent;
			} else {
				return base;
			}
		}
	};
	const atom = (): Term => {
		const token = tokens[index++] ?? fail();
		if (token === "(") {
			const inner = sum();
			if (tokens[index++] !== ")") {
				fail();
			}
			return inner;
		}
		if (token === "x") {
			return x => x;
		}
		if (token === "pi" || token === "π") {
			return () => Math.PI;
		}
		if (token in functions) {
			const [apply, argument] = [functions[token], atom()];
			return x => apply(argument(x));
		}
		const value = Number(token.replace(",", "."));
		return Number.isFinite(value) ? () => value : fail();
	};

	const term = sum();
	return index === tokens.length ? term : fail();
}

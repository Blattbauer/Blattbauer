import type { VirtualKeyboardLayout } from "mathlive";

/**
 * MathLive's numbers keyboard with a sum and a product key where it has the integral and a "for all" key, as school
 * maths needs them; the integral takes the place of the imaginary unit, which moves among the variants of e.
 */
export const numbersLayout: VirtualKeyboardLayout = {
	label: "123",
	labelClass: "MLK__tex-math",
	tooltip: "keyboard.tooltip.numeric",
	rows: [
		[
			{ latex: "x", shift: "y", variants: ["y", "z", "t", "r", "x^2", "x^n", "x^{#?}", "x_n", "x_i", "x_{#?}", { latex: "f(#?)", class: "small" }, { latex: "g(#?)", class: "small" }] },
			{ latex: "n", shift: "a", variants: ["i", "j", "p", "k", "a", "u"] },
			"[separator-5]",
			"[7]",
			"[8]",
			"[9]",
			"[/]",
			"[separator-5]",
			{ latex: "\\exponentialE", shift: "\\ln", variants: ["\\exp", "\\times 10^{#?}", "\\ln", "\\log_{10}", "\\log", "\\lg", "\\operatorname{lb}", "\\imaginaryI", "\\Re", "\\Im", "\\imaginaryJ", "\\Vert #0 \\Vert"] },
			{
				latex: "\\int_{#?}^{#?}",
				class: "small hide-shift",
				shift: "\\int",
				variants: [
					{ latex: "\\int^{\\infty}_{0}\\!#?\\,\\mathrm{d}x", class: "small" },
					{ latex: "\\int", class: "small" },
					{ latex: "\\iint", class: "small" },
					{ latex: "\\iiint", class: "small" },
					{ latex: "\\oint", class: "small" },
					"\\mathrm{d}x",
					{ latex: "\\dfrac{\\mathrm{d}}{\\mathrm{d} x}", class: "small" },
					{ latex: "\\frac{\\partial}{\\partial x}", class: "small" },
					"\\partial",
				],
			},
			{
				latex: "\\pi",
				shift: "\\sin",
				variants: ["\\prod", { latex: "\\theta", aside: "theta" }, { latex: "\\rho", aside: "rho" }, { latex: "\\tau", aside: "tau" }, "\\sin", "\\cos", "\\tan"],
			},
		],
		[
			{ label: "<", latex: "<", class: "hide-shift", shift: { latex: "\\le", label: "≤" } },
			{ label: ">", latex: ">", class: "hide-shift", shift: { latex: "\\ge", label: "≥" } },
			"[separator-5]",
			"[4]",
			"[5]",
			"[6]",
			"[*]",
			"[separator-5]",
			{ class: "hide-shift", latex: "#@^2}", shift: "#@^{\\prime}}" },
			{ class: "hide-shift", latex: "#@^{#0}}", shift: "#@_{#?}" },
			{ class: "hide-shift", latex: "\\sqrt{#0}", shift: { latex: "\\sqrt[#0]{#?}}" } },
		],
		[
			"[(]",
			"[)]",
			"[separator-5]",
			"[1]",
			"[2]",
			"[3]",
			"[-]",
			"[separator-5]",
			{
				latex: "\\sum_{#?}^{#?}",
				class: "small hide-shift",
				shift: "\\sum",
				variants: [
					{ latex: "\\sum_{i=1}^{n}", class: "small" },
					"\\sum",
				],
			},
			{
				latex: "\\prod_{#?}^{#?}",
				class: "small hide-shift",
				shift: "\\prod",
				variants: [
					{ latex: "\\prod_{i=1}^{n}", class: "small" },
					"\\prod",
					"\\forall",
					"\\exists",
				],
			},
			{ label: "[backspace]", width: 1 },
		],
		[
			{ label: "[shift]", width: 2 },
			"[separator-5]",
			"[0]",
			"[.]",
			"[=]",
			"[+]",
			"[separator-5]",
			"[left]",
			"[right]",
			{ label: "[action]", width: 1 },
		],
	],
};

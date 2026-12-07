export type Part = { text: string; change?: "added" | "removed" };

/** A changed paragraph as words, or a changed figure, whose own language would not mean anything to the teacher. */
export type Change = { parts: Part[] } | { figure: true };

export type Comparison = { added: number; removed: number; changes: Change[] };

type Line = { text: string; figure: boolean };

/** Compares two versions of a worksheet line by line and then word by word, as the teacher reads them instead of as Markdown. */
export function compareVersions(before: string, after: string): Comparison {
	const comparison: Comparison = { added: 0, removed: 0, changes: [] };
	let removed: Line[] = [];
	let added: Line[] = [];
	const flush = () => {
		if (removed.some(line => line.figure) || added.some(line => line.figure)) {
			comparison.changes.push({ figure: true });
			comparison.added += added.some(line => line.figure) ? 1 : 0;
			comparison.removed += removed.some(line => line.figure) ? 1 : 0;
		}
		const old = removed.filter(line => !line.figure);
		const changed = added.filter(line => !line.figure);
		for (let index = 0; index < Math.max(old.length, changed.length); index++) {
			comparison.changes.push({ parts: compareWords(old[index]?.text ?? "", changed[index]?.text ?? "") });
		}
		comparison.added += changed.length;
		comparison.removed += old.length;
		removed = [];
		added = [];
	};
	for (const [kind, line] of diff(linesOf(before), linesOf(after), (a, b) => a.text === b.text && a.figure === b.figure)) {
		if (kind === "same") {
			flush();
		} else {
			(kind === "removed" ? removed : added).push(line);
		}
	}
	flush();
	return comparison;
}

/** Leaves out fences, blank lines and Markdown marks, so only what shows on the worksheet is compared. */
function linesOf(markdown: string): Line[] {
	const lines: Line[] = [];
	let figure = "";
	for (const raw of markdown.split("\n")) {
		const fence = /^(:{3,})(\w*)/.exec(raw);
		if (figure) {
			if (raw.trim() === figure) {
				figure = "";
			} else if (raw.trim()) {
				lines.push({ text: raw.trim(), figure: true });
			}
			continue;
		}
		if (fence?.[2] === "figure") {
			figure = fence[1];
			continue;
		}
		const text = readable(raw);
		if (!fence && text) {
			lines.push({ text, figure: false });
		}
	}
	return lines;
}

function readable(line: string): string {
	if (/^\s*\|?\s*:?-{3,}/.test(line)) {
		return "";
	}
	return line
		.replace(/^\s*#{1,6}\s+/, "")
		.replace(/^\s*>\s?/, "")
		.replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, "")
		.replace(/:\w+\[([^\]]*)\](\{[^}]*\})?/g, "$1")
		.replace(/\*\*|__|(?<!\w)[*_]|[*_](?!\w)/g, "")
		.replace(/^\s*\||\|\s*$/g, "")
		.replace(/\s*\|\s*/g, " · ")
		.trim();
}

function compareWords(before: string, after: string): Part[] {
	const parts: Part[] = [];
	let space = "";
	for (const [kind, token] of diff(before.match(/\S+\s*/g) ?? [], after.match(/\S+\s*/g) ?? [], (a, b) => a.trimEnd() === b.trimEnd())) {
		const change = kind === "same" ? undefined : kind;
		const word = change ? token.trimEnd() : token;
		const last = parts.at(-1);
		if (last && last.change === change) {
			last.text += (change ? space : "") + word;
		} else {
			parts.push(change ? { text: word, change } : { text: (last ? space : "") + word });
		}
		space = change ? token.slice(word.length) : "";
	}
	return parts;
}

/** The longest common subsequence, which is fast enough for the few hundred lines or words of a worksheet. */
function diff<T>(before: T[], after: T[], equal: (a: T, b: T) => boolean): ["same" | "removed" | "added", T][] {
	const lengths = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
	for (let i = before.length - 1; i >= 0; i--) {
		for (let j = after.length - 1; j >= 0; j--) {
			lengths[i][j] = equal(before[i], after[j]) ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
		}
	}
	const result: ["same" | "removed" | "added", T][] = [];
	let i = 0;
	let j = 0;
	while (i < before.length || j < after.length) {
		if (i < before.length && j < after.length && equal(before[i], after[j])) {
			result.push(["same", after[j]]);
			i++;
			j++;
		} else if (i < before.length && (j === after.length || lengths[i + 1][j] >= lengths[i][j + 1])) {
			result.push(["removed", before[i++]]);
		} else {
			result.push(["added", after[j++]]);
		}
	}
	return result;
}

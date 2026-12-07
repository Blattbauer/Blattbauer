import YAML from "yaml";
import { readMeta } from "./format/markdown";

/** The file in a folder that makes its worksheets a package, so it is not listed as a worksheet. */
export const packageFile = "_package.md";

export interface Package {
	title: string;
	description: string;
	/** The language of the cover page, or empty for the language of the worksheets. */
	language: string;
	/** The header color of the cover page, or empty for none. */
	color: string;
	/** The footer of every worksheet in the printed package. */
	footer: string;
	/** The file names of the worksheets in the folder, in the order of the package. */
	order: string[];
}

export function parsePackage(source: string): Package {
	const meta = readMeta(source);
	const body = source.replace(/^---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/, "");
	return {
		title: typeof meta.title === "string" ? meta.title : "",
		description: body.trim(),
		language: typeof meta.language === "string" ? meta.language : "",
		color: typeof meta.color === "string" ? meta.color : "",
		footer: typeof meta.footer === "string" ? meta.footer : "",
		order: Array.isArray(meta.order) ? meta.order.map(String) : [],
	};
}

/** The footer of one worksheet in the printed package, with its number and the number of worksheets. */
export function sheetFooter(text: string, number: number, count: number): string {
	return text.replace(/\{worksheet\}/g, String(number)).replace(/\{worksheets\}/g, String(count));
}

export function serializePackage(pack: Package): string {
	const meta = { ...pack.title ? { title: pack.title } : {}, ...pack.language ? { language: pack.language } : {}, ...pack.color ? { color: pack.color } : {}, ...pack.footer ? { footer: pack.footer } : {}, ...pack.order.length > 0 ? { order: pack.order } : {} };
	const frontMatter = Object.keys(meta).length > 0 ? `---\n${YAML.stringify(meta)}---\n` : "";
	return pack.description.trim() ? `${frontMatter}${frontMatter ? "\n" : ""}${pack.description.trim()}\n` : frontMatter;
}

/** Worksheets missing from the order, such as new ones, follow the ordered ones by title, and names that are gone are skipped. */
export function inPackageOrder<T extends { file: string; title: string }>(worksheets: T[], order: string[]): T[] {
	const position = (worksheet: T) => {
		const index = order.indexOf(worksheet.file.slice(worksheet.file.lastIndexOf("/") + 1));
		return index < 0 ? Infinity : index;
	};
	return [...worksheets].sort((a, b) => position(a) - position(b) || a.title.localeCompare(b.title));
}

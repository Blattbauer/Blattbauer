import atkinsonLatin from "@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?url";
import atkinsonLatinExt from "@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-ext-wght-normal.woff2?url";
import andikaLatin from "@fontsource/andika/files/andika-latin-400-normal.woff2?url";
import andikaLatinBold from "@fontsource/andika/files/andika-latin-700-normal.woff2?url";
import andikaLatinExt from "@fontsource/andika/files/andika-latin-ext-400-normal.woff2?url";
import andikaLatinExtBold from "@fontsource/andika/files/andika-latin-ext-700-normal.woff2?url";
import playpenLatin from "@fontsource-variable/playpen-sans/files/playpen-sans-latin-wght-normal.woff2?url";
import playpenLatinExt from "@fontsource-variable/playpen-sans/files/playpen-sans-latin-ext-wght-normal.woff2?url";

/** The ranges of Fontsource's files, so a page loads the larger Latin Extended file only for names such as Łukasz or Şule. */
const latin = "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD";
const latinExt = "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF";

const defaultFont = "Atkinson Hyperlegible Next";

interface Face {
	family: string;
	weight: string;
	url: string;
	range: string;
}

const faces: Face[] = [
	{ family: defaultFont, weight: "200 800", url: atkinsonLatin, range: latin },
	{ family: defaultFont, weight: "200 800", url: atkinsonLatinExt, range: latinExt },
	{ family: "Andika", weight: "400", url: andikaLatin, range: latin },
	{ family: "Andika", weight: "700", url: andikaLatinBold, range: latin },
	{ family: "Andika", weight: "400", url: andikaLatinExt, range: latinExt },
	{ family: "Andika", weight: "700", url: andikaLatinExtBold, range: latinExt },
	{ family: "Playpen Sans", weight: "100 800", url: playpenLatin, range: latin },
	{ family: "Playpen Sans", weight: "100 800", url: playpenLatinExt, range: latinExt },
];

/** The fonts a worksheet can be set in besides the default, by the `font` of its front matter. */
export const sheetFonts: Record<string, string> = { andika: "Andika", playpen: "Playpen Sans" };

/** The family a worksheet is set in; a font typed by hand that Blattbauer does not have falls back to the default. */
export function sheetFont(font: unknown): string {
	return typeof font === "string" && Object.hasOwn(sheetFonts, font) ? sheetFonts[font] : defaultFont;
}

const fontFace = ({ family, weight, range }: Face, src: string) =>
	`@font-face { font-family: "${family}"; font-weight: ${weight}; font-display: swap; src: url("${src}") format("woff2"); unicode-range: ${range}; }`;

document.head.appendChild(document.createElement("style")).textContent = faces.map(face => fontFace(face, face.url)).join("\n");

const loading = new Map<string, Promise<void>>();
const embedded = new Map<string, string>();

function dataUrl(blob: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

/** Loads the Latin faces of a family as data ahead of printing, since the printed header is an image, which cannot load the fonts of the page, and printing cannot wait. */
export function embedFont(family: string): Promise<void> {
	let loaded = loading.get(family);
	if (!loaded) {
		loaded = Promise.all(faces.filter(face => face.family === family && face.range === latin).map(async face => fontFace(face, await dataUrl(await (await fetch(face.url)).blob()))))
			.then(rules => void embedded.set(family, rules.join(" ")))
			.catch(() => {});
		loading.set(family, loaded);
	}
	return loaded;
}

/** The faces {@link embedFont} loaded for a family, empty until then. */
export function embeddedFont(family: string): string {
	return embedded.get(family) ?? "";
}

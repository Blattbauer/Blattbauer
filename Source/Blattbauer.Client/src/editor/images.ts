import type { Node as PmNode } from "@tiptap/pm/model";

type ImageSource =(path: string) => Promise<Uint8Array | undefined>;

let source: ImageSource = async () => undefined;
const urls = new Map<string, Promise<string | undefined>>();

/** Images live in the repository, which the editor does not know, so the page tells it where to read them. */
export function setImageSource(read: ImageSource) {
	source = read;
	urls.clear();
}

type ImagePicker = (image: PmNode, anchor: DOMRect) => void;

let picker: ImagePicker = () => {};

/** A placeholder offers to choose its image, which the page stores in the repository. */
export function setImagePicker(pick: ImagePicker) {
	picker = pick;
}

export const pickImageFor: ImagePicker = (image, anchor) => picker(image, anchor);

/** The name the teacher gave the file, without the content hash that {@link imagePath} adds. */
export const imageName = (path: string) => path.split("/").pop()!.replace(/(-[0-9a-f]{8})?(\.[a-z0-9]+)?$/, "");

/** The images that a worksheet's Markdown shows, with their alternative texts. */
export const imagesIn = (markdown: string) => [...markdown.matchAll(/!\[((?:\\.|[^\\\]])*)\]\((\/images\/[^\s()<>]+)\)/g)]
	.map(([, alt, src]) => ({ src, alt: alt.replace(/\\(.)/g, "$1") }));

/** Browsers detect raster formats from their bytes but render an SVG only when told its type. */
export function imageUrl(path: string): Promise<string | undefined> {
	if (!urls.has(path)) {
		urls.set(path, source(path).then(bytes => bytes && URL.createObjectURL(new Blob([bytes as BlobPart], { type: /\.svg$/i.test(path) ? "image/svg+xml" : "" }))).catch(() => undefined).then(url => {
			if (!url) {
				urls.delete(path);
			}
			return url;
		}));
	}
	return urls.get(path)!;
}

/** SVG code pasted as text, given the namespace that an image file needs but SVG copied out of HTML often leaves out. */
export function svgFile(text: string): File | undefined {
	const code = text.trim();
	if (!/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>][\s\S]*<\/svg>$/i.test(code)) {
		return undefined;
	}
	const svg = /\sxmlns\s*=/.test(code.match(/<svg[^>]*>/i)![0]) ? code : code.replace(/<svg/i, `<svg xmlns="http://www.w3.org/2000/svg"`);
	return new File([svg], "image.svg", { type: "image/svg+xml" });
}

/** Names an image after its file and content, so the same picture added twice is stored once and different ones never collide. */
export async function imagePath(file: File): Promise<{ path: string; bytes: Uint8Array }> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].slice(0, 4).map(byte => byte.toString(16).padStart(2, "0")).join("");
	const dot = file.name.lastIndexOf(".");
	const name = (dot > 0 ? file.name.slice(0, dot) : file.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "image";
	const extension = dot > 0 ? file.name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
	return { path: `/images/${name}-${hash}${extension ? `.${extension}` : ""}`, bytes };
}

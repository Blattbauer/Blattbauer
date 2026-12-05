import type { Node as PmNode } from "@tiptap/pm/model";

type ImageSource =(path: string) => Promise<Uint8Array | undefined>;

let source: ImageSource = async () => undefined;
const urls = new Map<string, Promise<string | undefined>>();

/** Images live in the repository, which the editor does not know, so the page tells it where to read them. */
export function setImageSource(read: ImageSource) {
	source = read;
	urls.clear();
}

let picker: (image: PmNode) => void = () => {};

/** A placeholder offers to choose its image, which the page stores in the repository. */
export function setImagePicker(pick: (image: PmNode) => void) {
	picker = pick;
}

export const pickImageFor = (image: PmNode) => picker(image);

export function imageUrl(path: string): Promise<string | undefined> {
	if (!urls.has(path)) {
		urls.set(path, source(path).then(bytes => bytes && URL.createObjectURL(new Blob([bytes as BlobPart]))).catch(() => undefined).then(url => {
			if (!url) {
				urls.delete(path);
			}
			return url;
		}));
	}
	return urls.get(path)!;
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

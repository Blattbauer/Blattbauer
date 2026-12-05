const prefix = "/library/";

/** Leaves out the ".md" every worksheet has, so the address reads like a page of the library; each part is encoded on its own, so the slashes of the folders stay. */
export function addressOf(file: string | undefined): string {
	return file ? prefix + file.replace(/\.md$/, "").split("/").map(encodeURIComponent).join("/") : "/";
}

export function fileInAddress(pathname: string): string | undefined {
	if (!pathname.startsWith(prefix) || pathname.length === prefix.length) {
		return undefined;
	}
	try {
		return `${pathname.slice(prefix.length).split("/").map(decodeURIComponent).join("/")}.md`;
	} catch {
		return undefined;
	}
}

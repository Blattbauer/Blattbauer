// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { addMissingBrowserApis } from "../test/page";
import { imageName, imagePath, imagesIn, imageUrl, setImageSource, svgFile } from "./images";

addMissingBrowserApis();

const file = (name: string, content: string) => new File([content], name);

describe("images", () => {
	it("names an image after its file and content", async () => {
		const { path, bytes } = await imagePath(file("My Photo (1).PNG", "picture"));

		expect(path).toMatch(/^\/images\/my-photo-1-[0-9a-f]{8}\.png$/);
		expect(new TextDecoder().decode(bytes)).toBe("picture");
		expect((await imagePath(file("my photo 1.png", "picture"))).path).toBe(path);
		expect((await imagePath(file("My Photo (1).PNG", "other picture"))).path).not.toBe(path);
		expect((await imagePath(file("scan", "x"))).path).toMatch(/^\/images\/scan-[0-9a-f]{8}$/);
		expect((await imagePath(file("Ä!.jpg", "x"))).path).toMatch(/^\/images\/image-[0-9a-f]{8}\.jpg$/);
	});

	it("shows an image by the name of its file, without the content hash", async () => {
		expect(imageName((await imagePath(file("My Photo (1).PNG", "picture"))).path)).toBe("my-photo-1");
		expect(imageName((await imagePath(file("scan", "x"))).path)).toBe("scan");
		expect(imageName("/images/cell.jpg")).toBe("cell");
	});

	it("finds the images of a worksheet with their alternative texts", () => {
		expect(imagesIn("![Lever](/images/lever-1a2b3c4d.png){width=50}\n\nText ![](/images/a.png) and [a link](/b.md).\n\n![A \\[bracket\\] \\*star\\*](/images/b.png)\n")).toEqual([
			{ src: "/images/lever-1a2b3c4d.png", alt: "Lever" },
			{ src: "/images/a.png", alt: "" },
			{ src: "/images/b.png", alt: "A [bracket] *star*" },
		]);
	});

	it("reads each image once and tries again after it was missing", async () => {
		const reads: string[] = [];
		let stored = false;
		setImageSource(async path => {
			reads.push(path);
			return stored ? new Uint8Array([1]) : undefined;
		});

		expect(await imageUrl("/images/a.png")).toBeUndefined();
		stored = true;
		const url = await imageUrl("/images/a.png");

		expect(url).toMatch(/^blob:/);
		expect(await imageUrl("/images/a.png")).toBe(url);
		expect(reads).toEqual(["/images/a.png", "/images/a.png"]);
	});

	it("takes pasted SVG code as an SVG file with its namespace", async () => {
		const pasted = svgFile(`  <?xml version="1.0"?>\n<!-- drawn -->\n<svg viewBox="0 0 10 10"><circle r="5"/></svg>\n`)!;
		const declared = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#a"/></svg>`;

		expect(pasted.type).toBe("image/svg+xml");
		expect(pasted.name).toBe("image.svg");
		expect(await pasted.text()).toBe(`<?xml version="1.0"?>\n<!-- drawn -->\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="5"/></svg>`);
		expect(await svgFile(declared)!.text()).toBe(declared);
		expect(svgFile("Draw <svg> elements like </svg>")).toBeUndefined();
		expect(svgFile("<svgfoo></svg>")).toBeUndefined();
		expect(svgFile("<p>Text</p>")).toBeUndefined();
	});

	it("shows an SVG image as one", async () => {
		const blobs: Blob[] = [];
		const create = vi.spyOn(URL, "createObjectURL").mockImplementation(blob => (blobs.push(blob as Blob), "blob:test"));
		setImageSource(async () => new Uint8Array([1]));

		await imageUrl("/images/diagram-1a2b3c4d.SVG");
		await imageUrl("/images/a.png");
		create.mockRestore();

		expect(blobs.map(blob => blob.type)).toEqual(["image/svg+xml", ""]);
	});
});

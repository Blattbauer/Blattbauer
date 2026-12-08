// @vitest-environment jsdom
import "fake-indexeddb/auto";
import LightningFS from "@isomorphic-git/lightning-fs";
import { expect, it, vi } from "vitest";
import { addMissingBrowserApis, loadPage } from "./test/page";

// Signing out marked the copy, which still holds the worksheets of the teacher who left, and started the page again.
const before = new LightningFS("blattbauer", { wipe: true }).promises;
await before.mkdir("/repo");
await before.writeFile("/repo/private.md", "# Private\n", "utf8");
localStorage.setItem("blattbauer.forget", "1");
loadPage();
addMissingBrowserApis();
vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
await import("./main");

it("deletes the copy of the teacher who signed out before anything opens it", async () => {
	for (let waited = 0; localStorage.getItem("blattbauer.forget") !== null; waited += 50) {
		expect(waited, "the deletion").toBeLessThan(20000);
		await new Promise(resolve => setTimeout(resolve, 50));
	}

	expect(await new LightningFS("blattbauer").promises.readdir("/repo")).toEqual([]);
	expect(document.getElementById("first-start")!.hidden).toBe(false);
});

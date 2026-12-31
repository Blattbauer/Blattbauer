// @vitest-environment jsdom
import "fake-indexeddb/auto";
import LightningFS from "@isomorphic-git/lightning-fs";
import git from "isomorphic-git";
import { afterAll, describe, expect, it, vi } from "vitest";
import { GitServer, token } from "../test/git-server";

declare const jsdom: { reconfigure(options: { url: string }): void };

const server = new GitServer();
await server.start();
jsdom.reconfigure({ url: `${server.origin}/` });
const { Repository } = await import("./repository");
afterAll(() => server.stop());

let repositories = 0;
function newRepository() {
	const name = `worksheets-${++repositories}`;
	return { name, settings: { url: server.createRepository(name), token, name: "Teacher", email: "teacher@example.com" } };
}

describe("connecting", () => {
	it("accepts a token that may push to the repository", async () => {
		await expect(Repository.check(newRepository().settings)).resolves.toBeUndefined();
	});

	it("refuses a wrong token before anything is stored", async () => {
		await expect(Repository.check({ ...newRepository().settings, token: "wrong" })).rejects.toThrow("403");
	});

	it("refuses an address without a repository", async () => {
		await expect(Repository.check({ ...newRepository().settings, url: "https://github.com/test/missing" })).rejects.toThrow("404");
	});

	it("keeps work of the same repository across a reload, so offline work survives", async () => {
		const { settings } = newRepository();
		const first = await Repository.open(settings);
		await first.write("offline.md", "# Offline\n");
		await first.commit("Update offline.md");

		const reopened = await Repository.open(settings);

		expect(await reopened.listWorksheets()).toEqual(["offline.md"]);
	});

	it("starts over when another repository is connected", async () => {
		const first = await Repository.open(newRepository().settings);
		await first.write("old.md", "# Old\n");
		await first.commit("Update old.md");

		const other = await Repository.open(newRepository().settings);

		expect(await other.listWorksheets()).toEqual([]);
	});

	it("keeps worksheets only in this browser without an address and moves them with their history into an empty repository later", async () => {
		const local = await Repository.open({ url: "", token: "", name: "Blattbauer", email: "" });
		await local.write("tried.md", "# Tried\n");
		await local.commit("Update tried.md");
		expect(await (await Repository.open({ url: "", token: "", name: "Blattbauer", email: "" })).listWorksheets()).toEqual(["tried.md"]);
		const { name, settings } = newRepository();

		const connected = await Repository.open(settings);
		await connected.sync();

		expect(server.show(name, "tried.md")).toBe("# Tried\n");
		expect((await connected.history("tried.md")).map(version => version.message)).toEqual(["Update tried.md"]);
	});

	it("adds the worksheets tried in this browser to a repository with worksheets of its own, leaving the unchanged getting started worksheet behind", async () => {
		const browser = { url: "", token: "", name: "Blattbauer", email: "" };
		const local = await Repository.open(browser);
		await local.write("first-steps.md", "# First steps\n");
		await local.write("tried.md", "# Tried\n![](/images/drawing.png)\n");
		await local.write("images/drawing.png", new Uint8Array([1, 2, 3]));
		await local.write("Physics/levers.md", "# My levers\n");
		await local.write("same.md", "# Same\n");
		await local.commit("Update worksheets");
		const { name, settings } = newRepository();
		server.commit(name, "Physics/levers.md", "# Their levers\n");
		server.commit(name, "same.md", "# Same\n");

		const connected = await Repository.open(settings, [{ file: "first-steps.md", markdown: "# First steps\n" }]);
		await connected.sync();

		expect(server.show(name, "tried.md")).toBe("# Tried\n![](/images/drawing.png)\n");
		expect(server.show(name, "images/drawing.png")).toBeDefined();
		expect(server.show(name, "Physics/levers.md"), "a worksheet of the repository is never replaced").toBe("# Their levers\n");
		expect(server.show(name, "Physics/levers-2.md")).toBe("# My levers\n");
		expect(server.show(name, "same-2.md"), "the same worksheet is not added twice").toBeUndefined();
		expect(server.show(name, "first-steps.md")).toBeUndefined();
		expect((await connected.history("tried.md")).map(version => version.message)).toEqual(["Add the worksheets from this browser"]);
	});

	it("keeps the worksheets tried in this browser when the repository cannot be cloned, so connecting again adds them", async () => {
		const browser = { url: "", token: "", name: "Blattbauer", email: "" };
		const local = await Repository.open(browser);
		await local.write("tried.md", "# Tried\n");
		await local.commit("Update tried.md");
		const { name, settings } = newRepository();
		server.commit(name, "other.md", "# Other\n");
		const clone = vi.spyOn(git, "clone").mockRejectedValueOnce(new Error("Offline"));

		await expect(Repository.open(settings)).rejects.toThrow("Offline");
		expect(await (await Repository.open(browser)).listWorksheets()).toEqual(["tried.md"]);
		clone.mockRestore();
		const connected = await Repository.open(settings);
		await connected.sync();

		expect(server.show(name, "tried.md")).toBe("# Tried\n");
		expect(server.show(name, "other.md")).toBe("# Other\n");
	});

	it("tells whether GitHub has every change, so the copy in this browser may be deleted or replaced", async () => {
		const { settings } = newRepository();
		const repository = await Repository.open(settings);
		expect(await repository.isUploaded(), "nothing written yet").toBe(true);

		await repository.write("draft.md", "# Draft\n");
		expect(await repository.isUploaded(), "a change not committed").toBe(false);
		await repository.commit("Update draft.md");
		expect(await repository.isUploaded(), "a commit not pushed").toBe(false);
		await repository.sync();

		expect(await repository.isUploaded()).toBe(true);
	});

	it("deletes the copy in this browser on signing out", async () => {
		const { settings } = newRepository();
		const repository = await Repository.open(settings);
		await repository.write("draft.md", "# Draft\n");
		await repository.commit("Update draft.md");

		await Repository.forget(repository);

		const left = new LightningFS("blattbauer").promises;
		expect(await left.readdir("/repo"), "neither worksheets nor the Git data are left").toEqual([]);
	});

	it("tells whether a closed copy has changes GitHub lacks, without opening it", async () => {
		const { settings } = newRepository();
		const repository = await Repository.open(settings);
		expect(await Repository.isCopyUploaded()).toBe(true);

		await repository.write("draft.md", "# Draft\n");
		await repository.commit("Update draft.md");

		expect(await Repository.isCopyUploaded()).toBe(false);
	});

	it("brings worksheets along that a switch closed while cloning kept apart, at the next opening", async () => {
		const carried = new LightningFS("blattbauer-carry", { wipe: true }).promises;
		await carried.mkdir("/repo");
		await carried.writeFile("/repo/unsaved.md", "# Unsaved\n", "utf8");
		const { name, settings } = newRepository();
		server.commit(name, "other.md", "# Other\n");

		const connected = await Repository.open(settings);
		await connected.sync();

		expect(server.show(name, "unsaved.md")).toBe("# Unsaved\n");
		expect(await new LightningFS("blattbauer-carry").promises.readdir("/repo"), "kept apart only until the storage location has them").toEqual([]);
	});

	it("never takes a copy only in this browser for uploaded, as after a clone that failed and put the worksheets back", async () => {
		const browser = { url: "", token: "", name: "Blattbauer", email: "" };
		await Repository.forget();
		expect(await Repository.isCopyUploaded(), "nothing in this browser").toBe(true);
		const local = await Repository.open(browser);
		await local.write("tried.md", "# Tried\n");
		await local.commit("Update tried.md");
		const { name, settings } = newRepository();
		server.commit(name, "other.md", "# Other\n");
		const clone = vi.spyOn(git, "clone").mockRejectedValueOnce(new Error("Offline"));

		await expect(Repository.open(settings)).rejects.toThrow("Offline");
		clone.mockRestore();

		expect(await Repository.isCopyUploaded()).toBe(false);
	});

	it("brings the worksheets of a storage location it lost access to into another one", async () => {
		const lost = newRepository();
		const before = await Repository.open(lost.settings);
		await before.write("stuck.md", "# Stuck\n");
		await before.commit("Update stuck.md");
		const { name, settings } = newRepository();
		server.commit(name, "other.md", "# Other\n");

		const connected = await Repository.open(settings, [], true);
		await connected.sync();

		expect(server.show(name, "stuck.md")).toBe("# Stuck\n");
		expect(server.show(name, "other.md")).toBe("# Other\n");
	});

	it("does not bring the worksheets of the storage location before when switching normally, as they are on GitHub there", async () => {
		const first = newRepository();
		const before = await Repository.open(first.settings);
		await before.write("first.md", "# First\n");
		await before.commit("Update first.md");
		await before.sync();
		const { name, settings } = newRepository();
		server.commit(name, "other.md", "# Other\n");

		const connected = await Repository.open(settings);

		expect(await connected.listWorksheets()).toEqual(["other.md"]);
		expect(server.show(name, "first.md")).toBeUndefined();
	});

	it("tells whether a repository has no commits yet", async () => {
		const { name, settings } = newRepository();
		expect(await Repository.isEmpty(settings)).toBe(true);

		server.commit(name, "other.md", "# Other\n");

		expect(await Repository.isEmpty(settings)).toBe(false);
	});

	it("never reuses a clone that failed, so work is not committed to a wrong branch", async () => {
		const { name, settings } = newRepository();
		const missing = { ...settings, url: "https://github.com/test/created-later" };
		await expect(Repository.open(missing)).rejects.toThrow("404");
		await expect(Repository.open(missing)).rejects.toThrow("404");
		server.createRepository("created-later");

		const repository = await Repository.open(missing);
		await repository.write("first.md", "# First\n");
		await repository.commit("Update first.md");
		await repository.sync();

		expect(server.branches("created-later")).toEqual(["main"]);
		expect(server.branches(name)).toEqual([]);
	});
});

describe("syncing", () => {
	it("pushes the first worksheet into an empty repository on main", async () => {
		const { name, settings } = newRepository();
		const repository = await Repository.open(settings);
		await repository.write("fractions.md", "# Fractions\n");
		await repository.commit("Update fractions.md");

		await repository.sync();

		expect(server.branches(name)).toEqual(["main"]);
		expect(server.show(name, "fractions.md")).toBe("# Fractions\n");
	});

	it("does nothing with an empty repository and nothing to push", async () => {
		const { name, settings } = newRepository();
		const repository = await Repository.open(settings);

		await repository.sync();

		expect(server.branches(name)).toEqual([]);
	});

	it("merges worksheets from another device with local changes", async () => {
		const { name, settings } = newRepository();
		server.commit(name, "from-school.md", "# School\n");
		const repository = await Repository.open(settings);
		server.commit(name, "from-home.md", "# Home\n");
		await repository.write("here.md", "# Here\n");
		await repository.commit("Update here.md");

		await repository.sync();

		expect(await repository.listWorksheets()).toEqual(["from-home.md", "from-school.md", "here.md"]);
		expect(server.show(name, "from-home.md")).toBe("# Home\n");
		expect(server.show(name, "here.md")).toBe("# Here\n");
	});

	it("does not list the merge with the changes of another device as another version", async () => {
		const { name, settings } = newRepository();
		server.commit(name, "from-school.md", "# School\n");
		const repository = await Repository.open(settings);
		server.commit(name, "from-school.md", "# School, changed at home\n");
		await repository.write("here.md", "# Here\n");
		await repository.commit("Update here.md");

		await repository.sync();

		expect((await repository.history("here.md")).map(version => version.message)).toEqual(["Update here.md"]);
		expect(await repository.history("from-school.md")).toHaveLength(2);
	});

	it("does not download the history again with every change, which would slow down and fill the browser with each one", async () => {
		const { name, settings } = newRepository();
		server.commit(name, "fractions.md", "# Fractions\n");
		const repository = await Repository.open(settings);
		const packs = async () => (await new LightningFS("blattbauer").promises.readdir("/repo/.git/objects/pack")).filter(file => file.endsWith(".pack"));
		const cloned = await packs();

		for (const change of ["First", "Second", "Third"]) {
			await repository.write("fractions.md", `# ${change}\n`);
			await repository.commit("Update fractions.md");
			await repository.sync();
		}

		expect(server.show(name, "fractions.md")).toBe("# Third\n");
		expect(await packs()).toEqual(cloned);
	});

	it("removes the copies of the history that earlier versions kept with every change, without losing anything", async () => {
		const { name, settings } = newRepository();
		server.commit(name, "fractions.md", "# Fractions\n");
		const repository = await Repository.open(settings);
		const packs = async () => (await new LightningFS("blattbauer").promises.readdir("/repo/.git/objects/pack")).filter(file => file.endsWith(".pack"));
		const { fetch } = git;
		const earlier = vi.spyOn(git, "fetch").mockImplementation(options => fetch({ ...options, ref: "main" }));
		for (const change of ["First", "Second", "Third"]) {
			await repository.write("fractions.md", `# ${change}\n`);
			await repository.commit(change);
			await repository.sync();
		}
		earlier.mockRestore();
		expect((await packs()).length).toBeGreaterThan(1);

		const reopened = await Repository.open(settings);

		expect(await packs()).toHaveLength(1);
		const versions = await reopened.history("fractions.md");
		expect(await Promise.all(versions.map(version => reopened.readVersion(version.oid, "fractions.md")))).toEqual(["# Third\n", "# Second\n", "# First\n", "# Fractions\n"]);
	});

	it("reports nothing to commit when nothing changed", async () => {
		const repository = await Repository.open(newRepository().settings);

		expect(await repository.commit("Update worksheets")).toBe(false);
	});
});

describe("folders", () => {
	it("lists the worksheets of all folders, without READMEs, packages and hidden folders", async () => {
		const { name, settings } = newRepository();
		server.commit(name, "README.md", "# Worksheets\n");
		server.commit(name, ".github/notes.md", "Not a worksheet\n");
		server.commit(name, "Physics/README.md", "# Physics\n");
		server.commit(name, "Physics/_package.md", "---\ntitle: Mechanics\n---\n");
		const repository = await Repository.open(settings);
		await repository.write("Mathematics/Grade 6/fractions.md", "# Fractions\n");
		await repository.write("Physics/forces.md", "# Forces\n");
		await repository.write("loose.md", "# Loose\n");

		expect(await repository.listWorksheets()).toEqual(["loose.md", "Mathematics/Grade 6/fractions.md", "Physics/forces.md"]);
		expect(await repository.read("Mathematics/Grade 6/fractions.md")).toBe("# Fractions\n");
	});

	it("moves a worksheet into another folder and syncs the move", async () => {
		const { name, settings } = newRepository();
		const repository = await Repository.open(settings);
		await repository.write("fractions.md", "# Fractions\n");
		await repository.commit("Update fractions.md");
		await repository.sync();

		await repository.move("fractions.md", "Mathematics/Grade 6/fractions.md");
		await repository.commit("Update Mathematics/Grade 6/fractions.md");
		await repository.sync();

		expect(await repository.listWorksheets()).toEqual(["Mathematics/Grade 6/fractions.md"]);
		expect(server.show(name, "Mathematics/Grade 6/fractions.md")).toBe("# Fractions\n");
		expect(server.show(name, "fractions.md")).toBeUndefined();
	});
});

describe("trash", () => {
	it("lists the deleted worksheets with the version before the deletion, latest first, without renamed, moved or restored ones", async () => {
		const { settings } = newRepository();
		const repository = await Repository.open(settings);
		for (const file of ["old.md", "Physics/forces.md", "renamed.md", "moved.md", "restored.md", ".github/notes.md"]) {
			await repository.write(file, `# ${file}\n`);
		}
		await repository.commit("Add worksheets");
		await repository.remove("old.md");
		await repository.commit("Delete old.md");
		await repository.write("Physics/forces.md", "# Changed forces\n");
		await repository.commit("Update Physics/forces.md");
		await repository.remove("Physics/forces.md");
		await repository.commit("Delete Physics/forces.md");
		await repository.move("renamed.md", "new-name.md");
		await repository.move("moved.md", "Physics/moved.md");
		await repository.commit("Update worksheets");
		await repository.remove("restored.md");
		await repository.commit("Delete restored.md");
		await repository.write("restored.md", "# restored.md\n");
		await repository.commit("Restore restored.md");
		await repository.remove(".github/notes.md");
		await repository.commit("Delete .github/notes.md");

		const deleted = await repository.deletedWorksheets();

		expect(deleted.map(({ file }) => file)).toEqual(["Physics/forces.md", "old.md"]);
		expect(await repository.readVersion(deleted[0].version, "Physics/forces.md")).toBe("# Changed forces\n");
		expect(deleted[0].date).toBeInstanceOf(Date);
	});

	it("lists nothing in a repository without commits", async () => {
		const { settings } = newRepository();

		expect(await (await Repository.open(settings)).deletedWorksheets()).toEqual([]);
	});
});

describe("images", () => {
	const bytes = (text: string) => new TextEncoder().encode(text);

	it("removes committed images once no worksheet uses them, and keeps images in use or not committed yet", async () => {
		const { name, settings } = newRepository();
		const repository = await Repository.open(settings);
		await repository.write("images/shared.png", bytes("shared"));
		await repository.write("images/lever.png", bytes("lever"));
		await repository.write("fractions.md", "![](/images/shared.png)\n\n![](/images/lever.png){width=50}\n");
		await repository.write("copy.md", "![](/images/shared.png)\n");
		await repository.commit("Update fractions.md");

		await repository.write("fractions.md", "No images.\n");
		await repository.write("images/uploading.png", bytes("uploading"));
		await repository.commit("Update fractions.md");
		await repository.sync();

		expect(server.show(name, "images/shared.png")).toBe("shared");
		expect(server.show(name, "images/lever.png")).toBeUndefined();
		expect(server.show(name, "images/uploading.png")).toBe("uploading");

		await repository.remove("copy.md");
		await repository.commit("Delete copy.md");
		await repository.sync();

		expect(server.show(name, "images/shared.png")).toBeUndefined();
	});

	it("lists the images for the gallery, those not committed yet first, without those that no worksheet uses any more", async () => {
		const { settings } = newRepository();
		const repository = await Repository.open(settings);
		expect(await repository.listImages()).toEqual([]);
		await repository.write("images/z.png", bytes("z"));
		await repository.write("images/a.png", bytes("a"));
		await repository.write("fractions.md", "![](/images/z.png)\n\n![](/images/a.png)\n");
		await repository.commit("Update fractions.md");
		await repository.write("images/new.png", bytes("new"));

		expect(await repository.listImages()).toEqual(["images/new.png", "images/a.png", "images/z.png"]);

		await repository.write("fractions.md", "![](/images/z.png)\n\n![](/images/new.png)\n");
		await repository.commit("Update fractions.md");

		expect(await repository.listImages()).toEqual(["images/new.png", "images/z.png"]);
	});

	it("brings a removed image back from the history once a worksheet uses it again", async () => {
		const { name, settings } = newRepository();
		const repository = await Repository.open(settings);
		await repository.write("images/lever.png", bytes("lever"));
		await repository.write("fractions.md", "![](/images/lever.png)\n");
		await repository.commit("Update fractions.md");
		await repository.write("fractions.md", "No images.\n");
		await repository.commit("Update fractions.md");

		await repository.write("fractions.md", "![](/images/lever.png)\n");
		expect(new TextDecoder().decode(await repository.readBinary("images/lever.png"))).toBe("lever");
		await repository.commit("Update fractions.md");
		await repository.sync();

		expect(server.show(name, "images/lever.png")).toBe("lever");
		await expect(repository.readBinary("images/never.png")).rejects.toThrow();
	});

	it("puts a removed image back with the commit of a worksheet that uses it again, also after a reload without showing it", async () => {
		const { name, settings } = newRepository();
		const repository = await Repository.open(settings);
		await repository.write("images/lever.png", bytes("lever"));
		await repository.write("fractions.md", "![](/images/lever.png)\n");
		await repository.commit("Update fractions.md");
		await repository.write("fractions.md", "No images.\n");
		await repository.commit("Update fractions.md");
		await repository.sync();
		expect(server.show(name, "images/lever.png")).toBeUndefined();

		await repository.write("fractions.md", "![](/images/lever.png)\n");
		const reloaded = await Repository.open(settings);
		await reloaded.commit("Update fractions.md");
		await reloaded.sync();

		expect(server.show(name, "images/lever.png")).toBe("lever");
	});
});

it("keeps every saved version of a worksheet", async () => {
	const repository = await Repository.open(newRepository().settings);
	for (const text of ["First", "Second"]) {
		await repository.write("fractions.md", `# ${text}\n`);
		await repository.commit(`${text} version`);
	}

	const versions = await repository.history("fractions.md");

	expect(versions.map(version => version.message)).toEqual(["Second version", "First version"]);
	expect(await repository.readVersion(versions[1].oid, "fractions.md")).toBe("# First\n");
	expect(await repository.readVersion(versions[1].oid, "forces.md")).toBe("");
});

it("names a version of a worksheet, also when autosave already committed all of it", async () => {
	const repository = await Repository.open(newRepository().settings);
	await repository.write("fractions.md", "# First\n");
	await repository.commit("Update fractions.md");
	await repository.write("forces.md", "# Forces\n");
	await repository.commit("Update forces.md");

	expect(await repository.commit("Ready for class 6b", "fractions.md")).toBe(true);

	const versions = await repository.history("fractions.md");
	expect(versions.map(({ message, named }) => ({ message, named }))).toEqual([
		{ message: "Ready for class 6b", named: true },
		{ message: "Update fractions.md", named: false },
	]);
	expect(await repository.readVersion(versions[0].oid, "fractions.md")).toBe("# First\n");
	expect((await repository.history("forces.md")).map(version => version.message)).toEqual(["Update forces.md"]);
});

it("knows versions named while the app was called Heftrand", async () => {
	const repository = await Repository.open(newRepository().settings);
	await repository.write("fractions.md", "# First\n");
	await repository.commit("Update fractions.md");
	await repository.write("forces.md", "# Forces\n");

	await repository.commit("Ready for class 6b\n\nHeftrand-Version: fractions.md\n");

	expect((await repository.history("fractions.md")).map(({ message, named }) => ({ message, named }))).toEqual([
		{ message: "Ready for class 6b", named: true },
		{ message: "Update fractions.md", named: false },
	]);
});

it("knows when each worksheet was last committed, also after later commits", async () => {
	const repository = await Repository.open(newRepository().settings);
	let version = 0;
	const commit = async (file: string) => {
		await repository.write(file, `# Version ${++version}\n`);
		await repository.commit(`Update ${file}`);
	};
	const lastCommit = async (file: string) => (await repository.history(file))[0].date;
	expect(await repository.lastChanges()).toEqual(new Map());
	await commit("Mathematics/fractions.md");
	await commit("Physics/forces.md");
	await repository.lastChanges();
	await commit("Physics/forces.md");

	const changes = await repository.lastChanges();

	expect(changes).toEqual(new Map([
		["Mathematics/fractions.md", await lastCommit("Mathematics/fractions.md")],
		["Physics/forces.md", await lastCommit("Physics/forces.md")],
	]));
});

it("keeps when each worksheet was last committed across a reload, so a long history is not compared again", async () => {
	const { settings } = newRepository();
	const first = await Repository.open(settings);
	for (const [version, file] of ["fractions.md", "forces.md", "fractions.md"].entries()) {
		await first.write(file, `# Version ${version}\n`);
		await first.commit(`Update ${file}`);
	}
	const before = await first.lastChanges();
	const reloaded = await Repository.open(settings);
	await reloaded.write("levers.md", "# Levers\n");
	await reloaded.commit("Update levers.md");
	const readTree = vi.spyOn(git, "readTree");

	const changes = await reloaded.lastChanges();

	const compared = readTree.mock.calls.length;
	readTree.mockRestore();
	expect(changes).toEqual(new Map([...before, ["levers.md", (await reloaded.history("levers.md"))[0].date]]));
	expect(compared, "only the new commit and its parent are compared").toBe(2);
});

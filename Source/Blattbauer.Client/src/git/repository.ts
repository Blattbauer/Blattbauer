import LightningFS from "@isomorphic-git/lightning-fs";
import { Buffer } from "buffer";
import git, { Errors } from "isomorphic-git";
import http from "isomorphic-git/http/web";
import { packageFile } from "../package";

(globalThis as { Buffer?: unknown }).Buffer ??= Buffer;

export interface Settings {
	url: string;
	token: string;
	name: string;
	email: string;
	/** Renews the token of a GitHub sign-in before it ends; access tokens have none. */
	refreshToken?: string;
	expiresAt?: number;
	/** False keeps the tokens only until the browser is closed, for shared computers. */
	stay?: boolean;
	/** The GitHub account of a sign-in, so signing in again as someone else does not take over this browser's copy. */
	login?: string;
	/** Marks a GitHub sign-in also once its tokens are forgotten, so signing in again goes through GitHub rather than an access token. */
	via?: "app";
	/** Marks the sign-in whose tokens this tab's session may hold, without "stay signed in"; a new sign-in or a sign-out changes it. */
	session?: string;
}

export interface Version {
	oid: string;
	message: string;
	date: Date;
	/** Whether the teacher saved this version with a name, which is then its message. */
	named: boolean;
}

/** Marks a named version of a worksheet, so it is known as one even when autosave had already committed all of its changes. */
const namedTrailer = "Blattbauer-Version";

/** Also reads the trailer of versions named while the app was called Heftrand, which live on in the teachers' repositories. */
const namedFile = (message: string) => new RegExp(`^(?:${namedTrailer}|Heftrand-Version): (.+)$`, "m").exec(message)?.[1];

const dir = "/repo";
/** The files that come along to a new storage location, until it has them. */
const carriedName = "blattbauer-carry";
const isWorksheet = (file: string) => {
	const name = file.split("/").at(-1)!;
	return name.endsWith(".md") && name.toLowerCase() !== "readme.md" && name !== packageFile;
};
/** Stands for the repository address while the worksheets are kept only in this browser, which settings without an address ask for. */
const browserOnly = "browser-only";
/** When each file was last committed, as of a commit, kept apart from the worksheets in the Git folder. */
const knownChanges = `${dir}/.git/blattbauer-changes.json`;
const corsProxy = `${location.origin}/git-proxy`;

const authorization = (token: string): Record<string, string> =>
	token ? { "X-Git-Authorization": `Basic ${btoa(`${token}:x-oauth-basic`)}` } : {};

export class Repository {
	private constructor(private readonly fs: LightningFS, private readonly settings: Settings) {}

	private get pfs() {
		return this.fs.promises;
	}

	/**
	 * Sends the token with every request in its own header, which the Git proxy passes on as `Authorization`.
	 * IIS on the hosting checks every `Authorization` header against its own accounts and answers with a 401 and a browser login prompt.
	 */
	private get remote() {
		return {
			fs: this.fs,
			http,
			dir,
			corsProxy,
			headers: authorization(this.settings.token),
		};
	}

	/** Asks GitHub whether the token may push to the repository, so wrong settings fail before anything is stored. */
	static async check(settings: Settings): Promise<void> {
		await git.getRemoteInfo2({ http, corsProxy, url: settings.url, headers: authorization(settings.token), forPush: true });
	}

	/** Tells whether the repository has no commits yet, the only kind the worksheets kept in this browser can move into, as their history is unrelated to any other. */
	static async isEmpty(settings: Settings): Promise<boolean> {
		const refs = await git.listServerRefs({ http, corsProxy, url: settings.url, headers: authorization(settings.token), forPush: true });
		return refs.length === 0;
	}

	private get author() {
		return { name: this.settings.name, email: this.settings.email };
	}

	/**
	 * Reuses the local clone when it belongs to the same repository, so offline work survives a reload.
	 * A clone counts only once it is complete: a failed clone leaves a repository on `master` behind,
	 * because the browser file system cannot remove it, and work committed there would go to the wrong branch.
	 * Settings without an address keep the worksheets only in this browser; connecting an empty repository later keeps them and their history.
	 * A repository with commits of its own cannot take that history, so the files from this browser are added to it as a new version instead,
	 * all but the worksheets in `leftBehind` while they are unchanged.
	 * `carry` adds the files of another repository the same way, when its worksheets could not be uploaded there, as after the app lost access to it.
	 */
	static async open(settings: Settings, leftBehind: { file: string; markdown: string }[] = [], carry = false): Promise<Repository> {
		const fs = new LightningFS("blattbauer");
		const repository = new Repository(fs, settings);
		const url = await repository.config("blattbauer.url");
		if (url === (settings.url || browserOnly)) {
			return repository;
		}
		if (url === browserOnly && await Repository.isEmpty(settings)) {
			await git.addRemote({ fs, dir, remote: "origin", url: settings.url, force: true });
			await git.setConfig({ fs, dir, path: "blattbauer.url", value: settings.url });
			return repository;
		}
		let tried = url === browserOnly || (carry && url) ? await repository.readFiles(leftBehind) : new Map<string, Uint8Array>();
		// Kept apart until the new storage location has them, so a page closed while the clone runs loses nothing: the next opening brings them along.
		const carried = new Repository(new LightningFS(carriedName), settings);
		if (tried.size > 0) {
			await Repository.wipe(carried.fs, carriedName);
			for (const [file, content] of tried) {
				await carried.write(file, content);
			}
		} else {
			tried = await carried.readFiles([]).catch(() => new Map<string, Uint8Array>());
		}
		const wipe = () => Repository.wipe(fs, "blattbauer");
		await wipe();
		if (!settings.url) {
			await git.init({ fs, dir, defaultBranch: "main" });
			await git.setConfig({ fs, dir, path: "blattbauer.url", value: browserOnly });
			return repository;
		}
		try {
			await git.clone({ ...repository.remote, url: settings.url, singleBranch: true });
		} catch (error) {
			await wipe();
			if (!(error instanceof Errors.NotFoundError) && !(error instanceof Errors.EmptyServerResponseError)) {
				if (tried.size > 0) {
					// Back into this browser, so a clone that failed, for example offline, loses nothing; connecting again adds them.
					await git.init({ fs, dir, defaultBranch: "main" });
					await git.setConfig({ fs, dir, path: "blattbauer.url", value: browserOnly });
					await repository.addFiles(tried);
					await repository.commit("Keep the worksheets from this browser");
					await Repository.wipe(carried.fs, carriedName);
				}
				throw error;
			}
			await git.init({ fs, dir, defaultBranch: "main" });
			await git.addRemote({ fs, dir, remote: "origin", url: settings.url });
		}
		if (!await repository.resolve("HEAD")) {
			await git.writeRef({ fs, dir, ref: "HEAD", value: "refs/heads/main", symbolic: true, force: true });
		}
		if (tried.size > 0) {
			await repository.addFiles(tried);
			await repository.commit("Add the worksheets from this browser");
		}
		// Only now the clone counts as complete, so an opening interrupted before brings the carried worksheets along again.
		await git.setConfig({ fs, dir, path: "blattbauer.url", value: settings.url });
		await Repository.wipe(carried.fs, carriedName);
		return repository;
	}

	/** Empties a file system and waits until it is done, which the file system finishes before its next operation. */
	private static async wipe(fs: LightningFS, name: string) {
		fs.init(name, { wipe: true });
		await fs.promises.mkdir(dir).catch(() => undefined);
	}

	/** Reads all files but the hidden ones and the worksheets in `leftBehind` while they are unchanged. */
	private async readFiles(leftBehind: { file: string; markdown: string }[]): Promise<Map<string, Uint8Array>> {
		const files = new Map<string, Uint8Array>();
		for await (const file of this.walk()) {
			const content = await this.pfs.readFile(`${dir}/${file}`) as Uint8Array;
			if (!leftBehind.some(worksheet => worksheet.file === file && worksheet.markdown === new TextDecoder().decode(content))) {
				files.set(file, content);
			}
		}
		return files;
	}

	/**
	 * Adds files without replacing any: a worksheet whose name a different one has already gets a number.
	 * Other files that exist already stay, as an image's name stands for its content, and a folder's package keeps its own order.
	 */
	private async addFiles(files: Map<string, Uint8Array>) {
		for (const [file, content] of files) {
			const existing = await this.pfs.readFile(`${dir}/${file}`).catch(() => undefined) as Uint8Array | undefined;
			if (!existing) {
				await this.write(file, content);
			} else if (isWorksheet(file) && new TextDecoder().decode(existing) !== new TextDecoder().decode(content)) {
				await this.write(await this.unusedName(file), content);
			}
		}
	}

	private async unusedName(file: string): Promise<string> {
		const base = file.slice(0, -".md".length);
		for (let number = 2; ; number++) {
			const candidate = `${base}-${number}.md`;
			if (!await this.pfs.stat(`${dir}/${candidate}`).then(() => true, () => false)) {
				return candidate;
			}
		}
	}

	private async config(path: string): Promise<string | undefined> {
		try {
			return await git.getConfig({ fs: this.fs, dir, path });
		} catch {
			return undefined;
		}
	}

	/** Lists the worksheets in all folders as paths like `Mathematics/fractions.md`, skipping hidden folders such as `.git`. */
	async listWorksheets(): Promise<string[]> {
		const files: string[] = [];
		for await (const file of this.walk()) {
			if (isWorksheet(file)) {
				files.push(file);
			}
		}
		return files.sort((a, b) => a.localeCompare(b));
	}

	/** Lists the folders with a package file, which keeps a folder without worksheets in the repository. */
	async listPackageFolders(): Promise<string[]> {
		const folders: string[] = [];
		for await (const file of this.walk()) {
			if (file.endsWith(`/${packageFile}`)) {
				folders.push(file.slice(0, -packageFile.length - 1));
			}
		}
		return folders.sort((a, b) => a.localeCompare(b));
	}

	/** Yields the paths of all files but the hidden ones and those in hidden folders such as `.git`. */
	private async *walk(folder = ""): AsyncGenerator<string> {
		for (const name of await this.pfs.readdir(folder ? `${dir}/${folder}` : dir)) {
			const file = folder ? `${folder}/${name}` : name;
			if (name.startsWith(".")) {
				continue;
			}
			if ((await this.pfs.stat(`${dir}/${file}`)).isDirectory()) {
				yield* this.walk(file);
			} else {
				yield file;
			}
		}
	}

	async read(file: string): Promise<string> {
		return await this.pfs.readFile(`${dir}/${file}`, { encoding: "utf8" }) as string;
	}

	/** Reads an image removed as unused from the history without writing it back, so only showing a worksheet or a version never changes the repository; the commit of a worksheet that uses it again brings it back. */
	async readBinary(file: string): Promise<Uint8Array> {
		try {
			return await this.pfs.readFile(`${dir}/${file}`) as Uint8Array;
		} catch (error) {
			const removed = await this.removedImage(file);
			if (!removed) {
				throw error;
			}
			return removed;
		}
	}

	/** The image from the latest commit that has it; its name stands for its content. */
	private async removedImage(file: string): Promise<Uint8Array | undefined> {
		for (const { oid } of await git.log({ fs: this.fs, dir, filepath: file, force: true }).catch(() => [])) {
			const blob = await git.readBlob({ fs: this.fs, dir, oid, filepath: file }).then(({ blob }) => blob, () => undefined);
			if (blob) {
				return blob;
			}
		}
		return undefined;
	}

	/** Writes back an image removed as unused. */
	private async restoreImage(file: string) {
		const blob = await this.removedImage(file);
		if (blob) {
			await this.write(file, blob);
		}
	}

	/**
	 * Removes the committed images that no worksheet uses any more, so they leave the repository with the change that stopped using them,
	 * and brings back those that a worksheet uses again, as after restoring a version, whose view may still show them from memory.
	 * Images not committed yet stay, as an upload writes the file before the worksheet uses it.
	 */
	private async tidyImages() {
		const used = new Set<string>();
		for (const worksheet of await this.listWorksheets()) {
			for (const [, image] of (await this.read(worksheet)).matchAll(/\(\/(images\/[^\s()<>]+)\)/g)) {
				used.add(image);
			}
		}
		const present = new Set(await this.pfs.readdir(`${dir}/images`).then(names => names.map(name => `images/${name}`), () => []));
		for (const image of [...used].filter(image => !present.has(image))) {
			await this.restoreImage(image);
		}
		const committed = (await git.listFiles({ fs: this.fs, dir, ref: "HEAD" }).catch(() => [])).filter(file => file.startsWith("images/"));
		for (const image of committed.filter(image => !used.has(image))) {
			await this.pfs.unlink(`${dir}/${image}`).catch(() => undefined);
		}
	}

	/** Lists the images newest first, those not committed yet before all others. */
	async listImages(): Promise<string[]> {
		const dates = await this.lastChanges();
		const time = (image: string) => dates.get(image)?.getTime() ?? Infinity;
		const images = await this.pfs.readdir(`${dir}/images`).then(names => names.map(name => `images/${name}`), () => []);
		return images.sort((a, b) => time(b) - time(a) || a.localeCompare(b));
	}

	async write(file: string, content: string | Uint8Array): Promise<void> {
		let folder = dir;
		for (const name of file.split("/").slice(0, -1)) {
			folder = `${folder}/${name}`;
			await this.pfs.mkdir(folder).catch(() => undefined);
		}
		await this.pfs.writeFile(`${dir}/${file}`, content, typeof content === "string" ? { encoding: "utf8", mode: 0o666 } : { mode: 0o666 });
	}

	async move(from: string, to: string): Promise<void> {
		await this.write(to, await this.read(from));
		await this.pfs.unlink(`${dir}/${from}`);
	}

	async remove(file: string): Promise<void> {
		await this.pfs.unlink(`${dir}/${file}`);
	}

	/** Returns whether there was anything to commit. A version named for a worksheet is committed even without changes. */
	async commit(message: string, namedFor?: string): Promise<boolean> {
		await this.tidyImages();
		const changed = (await git.statusMatrix({ fs: this.fs, dir }))
			.filter(([, head, workdir, stage]) => head !== workdir || workdir !== stage);
		if (changed.length === 0 && !namedFor) {
			return false;
		}
		for (const [file, , workdir] of changed) {
			if (workdir === 0) {
				await git.remove({ fs: this.fs, dir, filepath: file });
			} else {
				await git.add({ fs: this.fs, dir, filepath: file });
			}
		}
		await git.commit({ fs: this.fs, dir, message: namedFor ? `${message}\n\n${namedTrailer}: ${namedFor}\n` : message, author: this.author });
		return true;
	}

	async history(file: string): Promise<Version[]> {
		try {
			const changes = new Set((await git.log({ fs: this.fs, dir, filepath: file, force: true })).map(({ oid }) => oid));
			return (await git.log({ fs: this.fs, dir }))
				.filter(({ oid, commit }) => changes.has(oid) || namedFile(commit.message) === file)
				.map(({ oid, commit }) => ({
					oid,
					message: commit.message.trim().split("\n")[0],
					date: new Date(commit.author.timestamp * 1000),
					named: namedFile(commit.message) === file,
				}));
		} catch (error) {
			if (error instanceof Errors.NotFoundError) {
				return [];
			}
			throw error;
		}
	}

	/**
	 * Finds when each file was last committed by comparing every commit's tree with its parent's, in one pass over the history.
	 * Keeps the result with the copy in this browser, so later calls, also after a reload, only look at the commits since.
	 */
	async lastChanges(): Promise<Map<string, Date>> {
		const known = this.known ??= await this.pfs.readFile(knownChanges, { encoding: "utf8" }).then(text => {
			const { head, dates } = JSON.parse(text as string) as { head: string; dates: Record<string, number> };
			return { head, dates: new Map(Object.entries(dates).map(([file, time]) => [file, new Date(time)])) };
		}, () => ({ head: "", dates: new Map<string, Date>() }));
		const commits = await this.commits();
		const trees = new Map(commits.map(({ oid, commit }) => [oid, commit.tree]));
		const dates = new Map<string, Date>();
		for (const { oid, commit } of commits) {
			if (oid === known.head) {
				for (const [file, date] of known.dates) {
					if (!dates.has(file)) {
						dates.set(file, date);
					}
				}
				break;
			}
			await this.compareTrees(commit.tree, trees.get(commit.parent[0]), "", new Date(commit.author.timestamp * 1000), dates);
		}
		const head = commits[0]?.oid ?? "";
		this.known = { head, dates };
		if (head !== known.head) {
			await this.pfs.writeFile(knownChanges, JSON.stringify({ head, dates: Object.fromEntries([...dates].map(([file, date]) => [file, date.getTime()])) }), { encoding: "utf8", mode: 0o666 });
		}
		return dates;
	}

	private known?: { head: string; dates: Map<string, Date> };

	/** The commits newest first, none before the first commit. */
	private async commits() {
		return await git.log({ fs: this.fs, dir }).catch(error => {
			if (error instanceof Errors.NotFoundError) {
				return [];
			}
			throw error;
		});
	}

	private async compareTrees(tree: string, parent: string | undefined, prefix: string, date: Date, dates: Map<string, Date>) {
		const before = new Map(parent ? (await git.readTree({ fs: this.fs, dir, oid: parent })).tree.map(entry => [entry.path, entry]) : []);
		for (const entry of (await git.readTree({ fs: this.fs, dir, oid: tree })).tree) {
			const old = before.get(entry.path);
			const path = prefix + entry.path;
			if (old?.oid === entry.oid) {
				continue;
			}
			if (entry.type === "tree") {
				await this.compareTrees(entry.oid, old?.type === "tree" ? old.oid : undefined, `${path}/`, date, dates);
			} else if (!dates.has(path)) {
				dates.set(path, date);
			}
		}
	}

	/**
	 * Lists the worksheets deleted and not brought back, the latest deletion first, each with the commit that still has it.
	 * Renaming or moving a worksheet also removes it, but adds another in the same commit, so such commits do not count.
	 * Merges only repeat the changes of the commits they merge, so they are left out.
	 */
	async deletedWorksheets(): Promise<{ file: string; version: string; date: Date }[]> {
		const commits = await this.commits();
		const trees = new Map(commits.map(({ oid, commit }) => [oid, commit.tree]));
		const existing = new Set(await this.listWorksheets());
		const deleted = new Map<string, { file: string; version: string; date: Date }>();
		const counts = (file: string) => isWorksheet(file) && !file.split("/").some(name => name.startsWith("."));
		for (const { commit } of commits) {
			const [parent] = commit.parent;
			if (commit.parent.length !== 1 || !trees.has(parent)) {
				continue;
			}
			const removed: string[] = [];
			const added: string[] = [];
			await this.compareFiles(commit.tree, trees.get(parent), "", removed, added);
			if (added.some(counts)) {
				continue;
			}
			for (const file of removed.filter(counts)) {
				if (!existing.has(file) && !deleted.has(file)) {
					deleted.set(file, { file, version: parent, date: new Date(commit.author.timestamp * 1000) });
				}
			}
		}
		return [...deleted.values()];
	}

	private async compareFiles(tree: string | undefined, parent: string | undefined, prefix: string, removed: string[], added: string[]) {
		const entries = async (oid: string | undefined) => new Map(oid ? (await git.readTree({ fs: this.fs, dir, oid })).tree.map(entry => [entry.path, entry]) : []);
		const after = await entries(tree);
		const before = await entries(parent);
		for (const path of new Set([...after.keys(), ...before.keys()])) {
			const now = after.get(path);
			const old = before.get(path);
			if (now?.oid === old?.oid) {
				continue;
			}
			if (now?.type === "tree" || old?.type === "tree") {
				await this.compareFiles(now?.type === "tree" ? now.oid : undefined, old?.type === "tree" ? old.oid : undefined, `${prefix}${path}/`, removed, added);
			}
			if (now?.type === "blob" && old?.type !== "blob") {
				added.push(prefix + path);
			} else if (old?.type === "blob" && now?.type !== "blob") {
				removed.push(prefix + path);
			}
		}
	}

	/** A version without the file, such as one read while the worksheet is deleted and brought back, reads as empty, so showing the history never fails the sync. */
	async readVersion(oid: string, file: string): Promise<string> {
		try {
			const { blob } = await git.readBlob({ fs: this.fs, dir, oid, filepath: file });
			return new TextDecoder().decode(blob);
		} catch (error) {
			if (error instanceof Errors.NotFoundError) {
				return "";
			}
			throw error;
		}
	}

	/**
	 * Merges the remote changes into the local branch and pushes the result.
	 * Fetches and merges separately, because `pull` fails on a repository without any commits.
	 */
	async sync(): Promise<void> {
		const ref = await git.currentBranch({ fs: this.fs, dir }) ?? "main";
		let fetched: { fetchHead: string | null; fetchHeadDescription: string | null } = { fetchHead: null, fetchHeadDescription: null };
		try {
			fetched = await git.fetch({ ...this.remote, ref, singleBranch: true });
		} catch (error) {
			const remoteIsEmpty = error instanceof Errors.NotFoundError || error instanceof Errors.EmptyServerResponseError;
			if (!remoteIsEmpty) {
				throw error;
			}
		}
		if (fetched.fetchHead) {
			await git.merge({ fs: this.fs, dir, ours: ref, theirs: fetched.fetchHead, message: `Merge ${fetched.fetchHeadDescription}`, author: this.author });
			await git.checkout({ fs: this.fs, dir, ref });
		}
		const local = await this.resolve(ref);
		if (local && local !== await this.resolve(`refs/remotes/origin/${ref}`)) {
			await git.push({ ...this.remote, ref });
		}
	}

	async hasCommits(): Promise<boolean> {
		return await this.resolve("HEAD") !== undefined;
	}

	/** Whether GitHub has every change made in this browser, so the copy here can be deleted or replaced without losing anything. */
	async isUploaded(): Promise<boolean> {
		const changed = (await git.statusMatrix({ fs: this.fs, dir })).some(([, head, workdir, stage]) => head !== workdir || workdir !== stage);
		const ref = await git.currentBranch({ fs: this.fs, dir }) ?? "main";
		const local = await this.resolve(ref);
		return !changed && (!local || local === await this.resolve(`refs/remotes/origin/${ref}`));
	}

	/**
	 * Deletes the copy of the worksheets in this browser, as when the teacher signs out on a shared computer.
	 * Wipes through the open file system, if any, which would otherwise save its cached files back after the wipe.
	 */
	static async forget(open?: Repository): Promise<void> {
		await Repository.wipe(open?.fs ?? new LightningFS("blattbauer"), "blattbauer");
		await Repository.wipe(new LightningFS(carriedName), carriedName);
	}

	/**
	 * Whether the copy in this browser has nothing GitHub lacks; reads it without opening or changing it.
	 * A copy only in this browser, as of the trial or as put back after a failed clone, is on GitHub only while it has nothing.
	 */
	static async isCopyUploaded(): Promise<boolean> {
		const repository = new Repository(new LightningFS("blattbauer"), { url: "", token: "", name: "", email: "" });
		const copied = await repository.config("blattbauer.url");
		const carried = await new LightningFS(carriedName).promises.readdir(dir).catch(() => []);
		if (carried.length > 0) {
			return false;
		}
		if (!copied) {
			return true;
		}
		return copied === browserOnly ? !await repository.hasCommits() && (await repository.listWorksheets()).length === 0 : await repository.isUploaded();
	}

	private resolve(ref: string): Promise<string | undefined> {
		return git.resolveRef({ fs: this.fs, dir, ref }).catch(() => undefined);
	}
}

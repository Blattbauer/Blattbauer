/// <reference types="node" />
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

export const token = "test-token";

/**
 * Serves bare repositories with `git http-backend` the way the Blattbauer server relays GitHub under `/git-proxy/github.com/`.
 * Like GitHub, it refuses unknown tokens and answers 404 for repositories that do not exist.
 */
export class GitServer {
	readonly root = mkdtempSync(path.join(tmpdir(), "blattbauer-"));
	private readonly backend = path.join(execFileSync("git", ["--exec-path"]).toString().trim(), "git-http-backend");
	private server?: Server;

	get origin(): string {
		return `http://localhost:${(this.server!.address() as AddressInfo).port}`;
	}

	/** Holds back the answers to every request while set, as a slow connection to GitHub would. */
	held?: Promise<void>;

	async start(): Promise<void> {
		this.server = createServer(async (request, response) => {
			await this.held;
			const url = new URL(request.url!, "http://localhost");
			const prefix = "/git-proxy/github.com";
			const authorization = request.headers["x-git-authorization"];
			if (!url.pathname.startsWith(prefix)) {
				response.writeHead(404).end();
				return;
			}
			const pushes = url.pathname.endsWith("/git-receive-pack") || url.searchParams.get("service") === "git-receive-pack";
			if (authorization !== undefined ? authorization !== `Basic ${btoa(`${token}:x-oauth-basic`)}` : pushes) {
				response.writeHead(403).end();
				return;
			}
			const child = spawn(this.backend, [], {
				env: {
					...process.env,
					GIT_PROJECT_ROOT: this.root,
					GIT_HTTP_EXPORT_ALL: "1",
					PATH_INFO: url.pathname.slice(prefix.length).replace(/^(\/[^/]+\/[^/]+?)(?:\.git)?(\/|$)/, "$1.git$2"),
					QUERY_STRING: url.search.slice(1),
					REQUEST_METHOD: request.method,
					CONTENT_TYPE: request.headers["content-type"] ?? "",
				},
			});
			request.pipe(child.stdin);
			const chunks: Buffer[] = [];
			child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
			child.on("close", () => {
				const output = Buffer.concat(chunks);
				const end = output.indexOf("\r\n\r\n");
				let status = 200;
				for (const header of output.subarray(0, end).toString().split("\r\n")) {
					const [name, ...value] = header.split(": ");
					if (name.toLowerCase() === "status") {
						status = Number.parseInt(value.join(": "), 10);
					} else if (name) {
						response.setHeader(name, value.join(": "));
					}
				}
				response.writeHead(status).end(output.subarray(end + 4));
			});
		});
		await new Promise<void>(resolve => this.server!.listen(0, "localhost", resolve));
	}

	/** Creates an empty repository like a new one on GitHub, reachable as `https://github.com/test/<name>`. */
	createRepository(name: string): string {
		const bare = path.join(this.root, "test", `${name}.git`);
		execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", bare]);
		execFileSync("git", ["-C", bare, "config", "http.receivepack", "true"]);
		return `https://github.com/test/${name}`;
	}

	/** Reads a file from a branch of a repository on the server, or `undefined` when it is not there. */
	show(name: string, file: string, branch = "main"): string | undefined {
		try {
			return execFileSync("git", ["-C", path.join(this.root, "test", `${name}.git`), "show", `${branch}:${file}`], { stdio: "pipe" }).toString();
		} catch {
			return undefined;
		}
	}

	branches(name: string): string[] {
		return execFileSync("git", ["-C", path.join(this.root, "test", `${name}.git`), "branch", "--format=%(refname:short)"])
			.toString().split("\n").filter(Boolean);
	}

	/**
	 * Commits a file directly into a repository on the server, as if another device had pushed it.
	 * A single `git fast-import` instead of a clone, commit and push, as every Git process takes seconds on a busy Windows machine and tests commit several files in a row.
	 */
	commit(name: string, file: string, content: string) {
		const message = Buffer.from(`Update ${file}`);
		const data = Buffer.from(content);
		const parent = this.branches(name).includes("main") ? "from refs/heads/main^0\n" : "";
		execFileSync("git", ["-C", path.join(this.root, "test", `${name}.git`), "fast-import", "--quiet", "--date-format=now"], {
			stdio: "pipe",
			input: Buffer.concat([
				Buffer.from(`commit refs/heads/main\ncommitter Other <other@example.com> now\ndata ${message.length}\n`), message,
				Buffer.from(`\n${parent}M 100644 inline ${file}\ndata ${data.length}\n`), data, Buffer.from("\n"),
			]),
		});
	}

	async stop(): Promise<void> {
		await new Promise(resolve => this.server?.close(resolve));
		rmSync(this.root, { recursive: true, force: true });
	}
}

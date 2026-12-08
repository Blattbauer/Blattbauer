import { t } from "./i18n";

/** The Blattbauer GitHub App as the server knows it, which signs teachers in without copying an access token. */
export interface GitHubApp {
	clientId: string;
	slug: string;
}

export interface Tokens {
	token: string;
	refreshToken?: string;
	/** When the token ends, in milliseconds since 1970; tokens of apps that turned expiry off have none. */
	expiresAt?: number;
}

export interface Account {
	id: number;
	name: string;
	email: string;
}

const requestKey = "blattbauer.signInRequest";
const signedInKey = "blattbauer.signedIn";
const returnKey = "blattbauer.signInReturn";
const redirectUri = () => `${location.origin}/`;

/** Returns undefined where the server has no app registered, or cannot be reached, so only an access token is offered. */
export async function loadApp(): Promise<GitHubApp | undefined> {
	try {
		const response = await fetch("/github-app");
		return response.ok ? await response.json() as GitHubApp : undefined;
	} catch {
		return undefined;
	}
}

const base64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

/**
 * Prepares GitHub's page to authorize Blattbauer.
 * The state and the PKCE verifier stay in this tab, so a code that comes back without being asked for here, or is caught on the way, is no use.
 */
export async function signInUrl(app: GitHubApp): Promise<string> {
	const state = random();
	const verifier = random();
	sessionStorage.setItem(requestKey, JSON.stringify({ state, verifier }));
	const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
	return `https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: app.clientId, redirect_uri: redirectUri(), state, code_challenge: challenge, code_challenge_method: "S256" })}`;
}

/**
 * Pre-selects the teacher's own account on the page that installs the app. GitHub does not document `suggested_target_id`, so it may ignore it.
 * The repository cannot be pre-selected: its id is unknown until the app is installed on it.
 */
export const installUrl = (app: GitHubApp, account: Account) =>
	`https://github.com/apps/${app.slug}/installations/new?suggested_target_id=${account.id}`;

/** GitHub sends the teacher back to the start page, so the address is remembered to open the same worksheet afterwards. */
export function rememberReturn() {
	sessionStorage.setItem(returnKey, location.pathname);
}

/** Takes GitHub's answer after signing in or installing out of the address and puts back the address the teacher left from. */
export function comeBack(): URLSearchParams | undefined {
	const answer = new URLSearchParams(location.search);
	if (!answer.has("state") && !answer.has("installation_id")) {
		return undefined;
	}
	history.replaceState(null, "", sessionStorage.getItem(returnKey) ?? "/");
	sessionStorage.removeItem(returnKey);
	return answer;
}

/** Swaps the code GitHub sent back for a token, which stays in this tab until the teacher has chosen the storage location. */
export async function finishSignIn(answer: URLSearchParams): Promise<void> {
	const request = JSON.parse(sessionStorage.getItem(requestKey) ?? "null") as { state: string; verifier: string } | null;
	sessionStorage.removeItem(requestKey);
	const code = answer.get("code");
	if (!code || answer.get("state") !== request?.state) {
		throw new Error(t("Signing in with GitHub was cancelled."));
	}
	sessionStorage.setItem(signedInKey, JSON.stringify(await requestToken({ code, code_verifier: request.verifier, redirect_uri: redirectUri() })));
}

export const signedIn = () => JSON.parse(sessionStorage.getItem(signedInKey) ?? "null") as Tokens | null;
export const forgetSignIn = () => sessionStorage.removeItem(signedInKey);

/** Renews a token, which GitHub lets last eight hours; the refresh token lasts six months and is replaced too. */
export const refresh = (refreshToken: string) => requestToken({ refresh_token: refreshToken });

async function requestToken(fields: Record<string, string>): Promise<Tokens> {
	const response = await fetch("/github-app/token", { method: "POST", body: new URLSearchParams(fields) });
	const answer = await response.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; error_description?: string; error?: string };
	if (!response.ok || !answer.access_token) {
		throw new Error(t("GitHub did not sign you in ({error}). Sign in with GitHub again.", { error: answer.error_description ?? answer.error ?? response.status }));
	}
	return { token: answer.access_token, refreshToken: answer.refresh_token, expiresAt: answer.expires_in ? Date.now() + answer.expires_in * 1000 : undefined };
}

async function get<T>(token: string, path: string): Promise<T> {
	const response = await fetch(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
	if (!response.ok) {
		throw new Error(`GitHub: ${response.status}`);
	}
	return await response.json() as T;
}

/** The app may not read the email addresses, so a private one falls back to the address GitHub keeps for this, which still links each version to the account. */
export async function account(token: string): Promise<Account> {
	const user = await get<{ id: number; login: string; name: string | null; email: string | null }>(token, "/user");
	return { id: user.id, name: user.name || user.login, email: user.email || `${user.id}+${user.login}@users.noreply.github.com` };
}

/**
 * The addresses of the repositories with the app that the teacher may write to, which are the only ones Blattbauer can save into.
 * GitHub also lists those with the app installed by someone else where the teacher may only read.
 */
export async function repositories(token: string): Promise<string[]> {
	const { installations } = await get<{ installations: { id: number }[] }>(token, "/user/installations?per_page=100");
	const lists = await Promise.all(installations.map(installation =>
		get<{ repositories: { html_url: string; permissions?: { push?: boolean } }[] }>(token, `/user/installations/${installation.id}/repositories?per_page=100`)));
	return lists.flatMap(list => list.repositories.filter(repository => repository.permissions?.push).map(repository => repository.html_url)).sort();
}

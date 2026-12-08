# Blattbauer

A WYSIWYG editor for worksheets. Teachers build worksheets from blocks (tasks with points, gap texts, multiple choice, tables, formulas, images and more), keep them as human-readable Markdown in their own Git repository and print them as PDF, with or without solutions.

- **Web app, offline first:** the editor works in the browser and keeps a local Git clone, so it works without a connection and syncs when it is back.
- **Your repository:** worksheets live in a repository of the teacher's choice, for example on GitHub. Blattbauer stores no worksheets itself.
- **Server:** an ASP.NET Core app (.NET 10) that serves the editor, relays Git traffic to GitHub, which does not accept Git requests from browsers directly, and signs teachers in with the Blattbauer GitHub App, whose client secret must stay on the server. It keeps no data.

The worksheet format is described in [Docs/format.md](Docs/format.md).

## Projects

- **`Source/Blattbauer.Client`:** the editor, a Vite app in TypeScript with TipTap (editor), KaTeX (formulas), remark (Markdown) and isomorphic-git (Git in the browser). Its build goes to `Source/Blattbauer.Web/wwwroot`.
- **`Source/Blattbauer.Web`:** the server, which serves the built editor, the Git proxy under `/git-proxy/` and the GitHub sign-in under `/github-app/`, which exchanges and revokes the app's tokens and reads the account and its storage locations.

## Run locally

Build the editor once, then start the server:

```
cd Source/Blattbauer.Client
npm install
npm run build
cd ../..
dotnet run --project Source/Blattbauer.Web
```

While working on the editor, run `npm run dev` in `Source/Blattbauer.Client` next to the server: Vite reloads the editor on every change and forwards `/git-proxy` and `/github-app` to the server.

To connect a repository, sign in with GitHub, which needs the app's client secret in `GitHubApp:ClientSecret`. Without it, or with *Connect with an access token*, create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new) with access to that repository only and the permission *Contents: Read and write*. Blattbauer keeps the tokens only in the browser.

## Tests

```
cd Source/Blattbauer.Client
npm test
cd ../..
dotnet test
```

The editor tests use Vitest. They cover the worksheet format, the details panel and the library in jsdom, and the Git sync and the editor flows against real repositories, which a local server provides through `git http-backend`, so they need Git installed. The tests in `Tests/Blattbauer.Web.Tests` use TUnit and aweXpect and host the server with `WebApplicationFactory`; `dotnet test` needs the built editor.

## Deployment

Every push to `main` builds, tests and uploads the app by FTPS to the IONOS Windows hosting package, which it shares with the CadiJazzChor site and Testably.Site.

- **Out-of-process hosting:** an IONOS package has only one IIS application pool, so every ASP.NET Core app on it must run out-of-process (`AspNetCoreHostingModel` in the project file).
- **FTP access:** the repository secrets `FTP_USERNAME` and `FTP_PASSWORD` belong to an FTP user whose root is the app's own folder on the webspace.
- **Only changed files:** the deploy keeps a list of all published files with their SHA-256 hash in `files.sha256` on the server and uploads only the files whose hash differs from the last deploy. Builds are deterministic and the editor's files carry their content hash in their names, so an unchanged file is never uploaded again. Without the list on the server, everything is uploaded.
- **Zero-touch update:** when server files change, the deploy uploads `app_offline.htm` first, so IIS stops the app and releases its files, and removes it after the upload. If the upload fails, the file stays and visitors see a short maintenance notice instead of a half-updated app. Changes to the editor alone are uploaded while the app keeps running.
- **GitHub App:** teachers sign in with the Blattbauer GitHub App. Its client id and slug are in `appsettings.json`; the deploy writes the client secret from the repository secret `APP_CLIENT_SECRET` into `appsettings.Production.json`, which only the server reads. Without the secret, Blattbauer offers only access tokens.
- **Outbound proxy:** IONOS lets apps reach the internet only through `winproxy.server.lan:3128`, so the Git proxy and the GitHub sign-in send their requests to GitHub through it (`GitProxy:OutboundProxy` in `appsettings.json`). `appsettings.Development.json` turns it off for local runs.
- **HTTPS:** the app cannot tell HTTPS from HTTP behind IONOS, so it does not redirect itself. The `.htaccess` in the project, published with the app, makes IONOS redirect `http://` to `https://blattbauer.grox.at`. Adjust the domain there if it changes.

## License

[MIT](LICENSE)

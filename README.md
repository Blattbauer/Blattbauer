# Heftrand

A WYSIWYG editor for worksheets. Teachers build worksheets from blocks (tasks with points, gap texts, multiple choice, tables, formulas, images and more), keep them as human-readable Markdown in their own Git repository and print them as PDF, with or without solutions.

- **Web app, offline first:** the editor works in the browser and keeps a local Git clone, so it works without a connection and syncs when it is back.
- **Your repository:** worksheets live in a repository of the teacher's choice, for example on GitHub. Heftrand stores no worksheets itself.
- **Server:** an ASP.NET Core app (.NET 10) that serves the editor and, later, relays Git traffic and the GitHub sign-in, without keeping any data.

## Run locally

```
dotnet run --project Source/Heftrand.Web
```

## Tests

```
dotnet test
```

The tests in `Tests/Heftrand.Web.Tests` use TUnit and aweXpect and host the app with `WebApplicationFactory`.

## Deployment

Every push to `main` builds, tests and uploads the app by FTPS to the IONOS Windows hosting package, which it shares with the CadiJazzChor site and Testably.Site.

- **Out-of-process hosting:** an IONOS package has only one IIS application pool, so every ASP.NET Core app on it must run out-of-process (`AspNetCoreHostingModel` in the project file).
- **FTP access:** the repository secrets `FTP_USERNAME` and `FTP_PASSWORD` belong to an FTP user whose root is the app's own folder on the webspace.
- **Zero-touch update:** the deploy uploads `app_offline.htm` first, so IIS stops the app and releases its files, and removes it after the upload. If the upload fails, the file stays and visitors see a short maintenance notice instead of a half-updated app.
- **HTTPS:** the app cannot tell HTTPS from HTTP behind IONOS, so it does not redirect itself. The `.htaccess` in the project, published with the app, makes IONOS redirect `http://` to `https://heftrand.grox.at`. Adjust the domain there if it changes.

## License

[MIT](LICENSE)

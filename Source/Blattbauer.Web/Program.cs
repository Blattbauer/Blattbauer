using System.Net;
using Blattbauer.Web;

var builder = WebApplication.CreateBuilder(args);
foreach (var client in new[] { GitProxy.ClientName, GitHubSignIn.ClientName, })
{
	builder.Services.AddHttpClient(client)
		.ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
		{
			AllowAutoRedirect = false,
			Proxy = builder.Configuration["GitProxy:OutboundProxy"] is { Length: > 0, } proxy ? new WebProxy(proxy) : null,
		});
}

var app = builder.Build();

// The GitHub tokens live in the teacher's browser, so a script smuggled into a worksheet must neither run nor send anything elsewhere.
// Styles may be inline, as the editor and the formulas set them on elements; images may come from anywhere, as a worksheet may link one.
app.Use(async (context, next) =>
{
	context.Response.Headers.ContentSecurityPolicy = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
	await next();
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGitProxy();
app.MapGitHubSignIn();
app.MapFallbackToFile("library/{**path}", "index.html");

app.Run();

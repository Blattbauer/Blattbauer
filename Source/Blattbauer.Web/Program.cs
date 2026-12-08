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

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGitProxy();
app.MapGitHubSignIn();
app.MapFallbackToFile("library/{**path}", "index.html");

app.Run();

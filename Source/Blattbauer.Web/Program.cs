using System.Net;
using Blattbauer.Web;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHttpClient(GitProxy.ClientName)
	.ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler
	{
		AllowAutoRedirect = false,
		Proxy = builder.Configuration["GitProxy:OutboundProxy"] is { Length: > 0, } proxy ? new WebProxy(proxy) : null,
	});

var app = builder.Build();

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGitProxy();
app.MapFallbackToFile("library/{**path}", "index.html");

app.Run();

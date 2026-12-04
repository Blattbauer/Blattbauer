using Heftrand.Web;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHttpClient(GitProxy.ClientName)
	.ConfigurePrimaryHttpMessageHandler(() => new SocketsHttpHandler { AllowAutoRedirect = false, });

var app = builder.Build();

app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGitProxy();

app.Run();

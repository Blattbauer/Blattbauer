using System.Net;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace Blattbauer.Web.Tests;

public class GitHubSignInTests
{
	private const string Tokens = """{"access_token":"ghu_new","expires_in":28800,"refresh_token":"ghr_new"}""";

	[Test]
	public async Task App_ShouldTellTheClientIdAndSlugButNotTheSecret()
	{
		await using var factory = CreateFactory(new FakeGitHub(Tokens));

		var app = await factory.CreateClient().GetStringAsync("/github-app");

		await That(app).IsEqualTo("""{"clientId":"Iv23client","slug":"blattbauer"}""");
	}

	[Test]
	public async Task App_ShouldBeMissing_WhenNoAppIsConfigured()
	{
		var github = new FakeGitHub(Tokens);
		await using var factory = CreateFactory(github, configured: false);
		var client = factory.CreateClient();

		var app = await client.GetAsync("/github-app");
		var token = await client.PostAsync("/github-app/token", Form(("code", "abc")));

		await That(app.StatusCode).IsEqualTo(HttpStatusCode.NotFound).Because("the editor then offers only access tokens");
		await That(token.StatusCode).IsEqualTo(HttpStatusCode.NotFound);
		await That(github.Body).IsNull();
	}

	[Test]
	public async Task Code_ShouldBeExchangedWithTheClientSecret()
	{
		var github = new FakeGitHub(Tokens);
		await using var factory = CreateFactory(github);

		var response = await factory.CreateClient().PostAsync("/github-app/token",
			Form(("code", "abc"), ("code_verifier", "verifier"), ("redirect_uri", "https://blattbauer.example/")));

		await That(await response.Content.ReadAsStringAsync()).IsEqualTo(Tokens);
		await That(response.Headers.CacheControl!.NoStore).IsTrue();
		await That(github.Request!.RequestUri!.ToString()).IsEqualTo("https://github.com/login/oauth/access_token");
		await That(github.Request.Headers.Accept.ToString()).IsEqualTo("application/json");
		await That(github.Body).IsEqualTo("code=abc&code_verifier=verifier&redirect_uri=https%3A%2F%2Fblattbauer.example%2F&client_id=Iv23client&client_secret=secret");
	}

	[Test]
	public async Task RefreshToken_ShouldBeRenewedWithTheClientSecret()
	{
		var github = new FakeGitHub(Tokens);
		await using var factory = CreateFactory(github);

		var response = await factory.CreateClient().PostAsync("/github-app/token", Form(("refresh_token", "ghr_old")));

		await That(await response.Content.ReadAsStringAsync()).IsEqualTo(Tokens);
		await That(github.Body).IsEqualTo("grant_type=refresh_token&refresh_token=ghr_old&client_id=Iv23client&client_secret=secret");
	}

	[Test]
	public async Task RequestWithoutCodeOrRefreshToken_ShouldBeRefused()
	{
		var github = new FakeGitHub(Tokens);
		await using var factory = CreateFactory(github);

		var response = await factory.CreateClient().PostAsync("/github-app/token", Form(("client_id", "other")));

		await That(response.StatusCode).IsEqualTo(HttpStatusCode.BadRequest);
		await That(github.Body).IsNull().Because("only a code or refresh token is passed on, never fields that would replace the app's own");
	}

	private static FormUrlEncodedContent Form(params (string Key, string Value)[] fields) =>
		new(fields.Select(field => KeyValuePair.Create(field.Key, field.Value)));

	private static WebApplicationFactory<Program> CreateFactory(FakeGitHub github, bool configured = true) =>
		new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
		{
			if (configured)
			{
				builder.UseSetting("GitHubApp:ClientId", "Iv23client");
				builder.UseSetting("GitHubApp:ClientSecret", "secret");
				builder.UseSetting("GitHubApp:Slug", "blattbauer");
			}

			builder.ConfigureTestServices(services =>
				services.AddHttpClient(GitHubSignIn.ClientName).ConfigurePrimaryHttpMessageHandler(() => github));
		});

	private sealed class FakeGitHub(string answer) : HttpMessageHandler
	{
		public HttpRequestMessage? Request { get; private set; }

		public string? Body { get; private set; }

		protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
		{
			Request = request;
			Body = await request.Content!.ReadAsStringAsync(cancellationToken);
			return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(answer, Encoding.UTF8, "application/json"), };
		}
	}
}

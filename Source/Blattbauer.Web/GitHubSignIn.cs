using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.RegularExpressions;

namespace Blattbauer.Web;

/// <summary>
///     Lets the editor sign in with the Blattbauer GitHub App, whose client secret must stay on the server.
/// </summary>
/// <remarks>
///     GitHub's token endpoint does not allow browsers to call it, so the editor sends the code or refresh token here and gets GitHub's answer back.
///     The editor also reads the account and its storage locations through here, so a school's web filter only has to let Blattbauer through.
///     Nothing is stored or logged; the tokens live only in the teacher's browser.
/// </remarks>
public static partial class GitHubSignIn
{
	public const string ClientName = "github-sign-in";

	/// <summary>
	///     IIS on the hosting checks every <c>Authorization</c> header against its own accounts, so the editor sends its token in this one.
	/// </summary>
	private const string TokenHeader = "X-GitHub-Token";

	public static IEndpointRouteBuilder MapGitHubSignIn(this IEndpointRouteBuilder endpoints)
	{
		endpoints.MapGet("/github-app", (IConfiguration configuration) =>
			App(configuration) is { } app ? Results.Ok(new { app.ClientId, app.Slug, }) : Results.NotFound());
		endpoints.MapPost("/github-app/token", RequestTokenAsync);
		endpoints.MapGet("/github-app/api/{**path}", ReadApiAsync);
		endpoints.MapPost("/github-app/revoke", RevokeAsync);
		return endpoints;
	}

	/// <summary>
	///     The app settings from the hosting configuration, or <see langword="null" /> where no app is registered, so the editor offers only access tokens.
	/// </summary>
	private static GitHubApp? App(IConfiguration configuration) =>
		configuration.GetSection("GitHubApp").Get<GitHubApp>() is { ClientId.Length: > 0, ClientSecret.Length: > 0, Slug.Length: > 0, } app ? app : null;

	/// <summary>
	///     Only the account and the storage locations it may reach are read, so the endpoint cannot be misused to reach anything else on GitHub.
	/// </summary>
	[GeneratedRegex(@"\Auser(/installations(/[0-9]+/repositories)?)?\z")]
	private static partial Regex ApiPath();

	private static async Task RequestTokenAsync(HttpContext context, IConfiguration configuration, IHttpClientFactory clientFactory)
	{
		var form = await context.Request.ReadFormAsync(context.RequestAborted);
		var app = App(configuration);
		Dictionary<string, string>? fields = (form["code"].ToString(), form["refresh_token"].ToString()) switch
		{
			({ Length: > 0, } code, _) => new()
			{
				["code"] = code,
				["code_verifier"] = form["code_verifier"].ToString(),
				["redirect_uri"] = form["redirect_uri"].ToString(),
			},
			(_, { Length: > 0, } refreshToken) => new()
			{
				["grant_type"] = "refresh_token",
				["refresh_token"] = refreshToken,
			},
			_ => null,
		};
		if (app is null || fields is null)
		{
			context.Response.StatusCode = app is null ? StatusCodes.Status404NotFound : StatusCodes.Status400BadRequest;
			return;
		}

		fields["client_id"] = app.ClientId;
		fields["client_secret"] = app.ClientSecret;
		using var request = new HttpRequestMessage(HttpMethod.Post, "https://github.com/login/oauth/access_token")
		{
			Content = new FormUrlEncodedContent(fields),
		};
		request.Headers.TryAddWithoutValidation("Accept", "application/json");
		await SendAsync(context, clientFactory, request);
	}

	private static async Task ReadApiAsync(HttpContext context, string path, IConfiguration configuration, IHttpClientFactory clientFactory)
	{
		if (App(configuration) is null || !ApiPath().IsMatch(path) || context.Request.Headers[TokenHeader].ToString() is not { Length: > 0, } token)
		{
			context.Response.StatusCode = StatusCodes.Status403Forbidden;
			return;
		}

		using var request = new HttpRequestMessage(HttpMethod.Get, $"https://api.github.com/{path}{context.Request.QueryString}");
		request.Headers.TryAddWithoutValidation("Authorization", $"Bearer {token}");
		request.Headers.TryAddWithoutValidation("Accept", "application/vnd.github+json");
		await SendAsync(context, clientFactory, request);
	}

	/// <summary>
	///     Signing out ends the token at GitHub too, so a copy left behind on a shared computer is of no use.
	/// </summary>
	private static async Task RevokeAsync(HttpContext context, IConfiguration configuration, IHttpClientFactory clientFactory)
	{
		var form = await context.Request.ReadFormAsync(context.RequestAborted);
		var app = App(configuration);
		if (app is null || form["token"].ToString() is not { Length: > 0, } token)
		{
			context.Response.StatusCode = app is null ? StatusCodes.Status404NotFound : StatusCodes.Status400BadRequest;
			return;
		}

		using var request = new HttpRequestMessage(HttpMethod.Delete, $"https://api.github.com/applications/{app.ClientId}/token")
		{
			Content = JsonContent.Create(new { access_token = token, }),
		};
		request.Headers.Authorization = new AuthenticationHeaderValue("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes($"{app.ClientId}:{app.ClientSecret}")));
		request.Headers.TryAddWithoutValidation("Accept", "application/vnd.github+json");
		await SendAsync(context, clientFactory, request);
	}

	/// <summary>
	///     Passes GitHub's answer on. IIS on the hosting adds a login challenge to every 401, so the browser would show its own password prompt; a rejected token is reported as 403 instead.
	/// </summary>
	private static async Task SendAsync(HttpContext context, IHttpClientFactory clientFactory, HttpRequestMessage request)
	{
		request.Headers.TryAddWithoutValidation("User-Agent", "Blattbauer");
		using var response = await clientFactory.CreateClient(ClientName).SendAsync(request, context.RequestAborted);
		context.Response.StatusCode = response.StatusCode == HttpStatusCode.Unauthorized
			? StatusCodes.Status403Forbidden
			: (int)response.StatusCode;
		context.Response.ContentType = response.Content.Headers.ContentType?.ToString();
		context.Response.Headers.CacheControl = "no-store";
		await response.Content.CopyToAsync(context.Response.Body, context.RequestAborted);
	}

	private sealed class GitHubApp
	{
		public string ClientId { get; init; } = "";

		public string ClientSecret { get; init; } = "";

		public string Slug { get; init; } = "";
	}
}

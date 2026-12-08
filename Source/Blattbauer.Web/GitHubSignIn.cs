namespace Blattbauer.Web;

/// <summary>
///     Lets the editor sign in with the Blattbauer GitHub App, whose client secret must stay on the server.
/// </summary>
/// <remarks>
///     GitHub's token endpoint does not allow browsers to call it, so the editor sends the code or refresh token here and gets GitHub's answer back.
///     Nothing is stored or logged; the tokens live only in the teacher's browser.
/// </remarks>
public static class GitHubSignIn
{
	public const string ClientName = "github-sign-in";

	public static IEndpointRouteBuilder MapGitHubSignIn(this IEndpointRouteBuilder endpoints)
	{
		endpoints.MapGet("/github-app", (IConfiguration configuration) =>
			App(configuration) is { } app ? Results.Ok(new { app.ClientId, app.Slug, }) : Results.NotFound());
		endpoints.MapPost("/github-app/token", RequestTokenAsync);
		return endpoints;
	}

	/// <summary>
	///     The app settings from the hosting configuration, or <see langword="null" /> where no app is registered, so the editor offers only access tokens.
	/// </summary>
	private static GitHubApp? App(IConfiguration configuration) =>
		configuration.GetSection("GitHubApp").Get<GitHubApp>() is { ClientId.Length: > 0, ClientSecret.Length: > 0, Slug.Length: > 0, } app ? app : null;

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
		request.Headers.TryAddWithoutValidation("User-Agent", "Blattbauer");
		using var response = await clientFactory.CreateClient(ClientName).SendAsync(request, context.RequestAborted);
		context.Response.StatusCode = (int)response.StatusCode;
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

using System.Net;

namespace Blattbauer.Web;

/// <summary>
///     Relays the Git smart HTTP protocol between the editor and the Git host, because the hosts do not allow browsers to call them directly.
/// </summary>
/// <remarks>
///     Only the Git endpoints of allowed hosts are relayed, so the proxy cannot be misused to reach anything else. Nothing is stored or logged.
///     IIS on the hosting checks every <c>Authorization</c> header against its own accounts and adds a login challenge to every 401, so the browser would show its own password prompt.
///     The editor therefore sends its credentials in <c>X-Git-Authorization</c>, and a rejected token is reported as 403 instead of 401.
/// </remarks>
public static class GitProxy
{
	public const string ClientName = "git-proxy";

	private static readonly HashSet<string> AllowedHosts = new(StringComparer.OrdinalIgnoreCase) { "github.com", };
	private const string AuthorizationHeader = "X-Git-Authorization";
	private static readonly string[] ForwardedRequestHeaders = ["Accept", "Git-Protocol",];
	private static readonly string[] GitEndpoints = ["/info/refs", "/git-upload-pack", "/git-receive-pack",];

	public static IEndpointRouteBuilder MapGitProxy(this IEndpointRouteBuilder endpoints)
	{
		endpoints.MapMethods("/git-proxy/{host}/{**path}", [HttpMethods.Get, HttpMethods.Post,], ForwardAsync);
		return endpoints;
	}

	private static async Task ForwardAsync(HttpContext context, string host, string path, IHttpClientFactory clientFactory)
	{
		if (!AllowedHosts.Contains(host) || !GitEndpoints.Any(endpoint => path.EndsWith(endpoint, StringComparison.Ordinal)))
		{
			context.Response.StatusCode = StatusCodes.Status403Forbidden;
			return;
		}

		using var request = new HttpRequestMessage(new HttpMethod(context.Request.Method), $"https://{host}/{path}{context.Request.QueryString}");
		foreach (var header in ForwardedRequestHeaders)
		{
			if (context.Request.Headers.TryGetValue(header, out var value))
			{
				request.Headers.TryAddWithoutValidation(header, value.ToArray());
			}
		}

		if (context.Request.Headers.TryGetValue(AuthorizationHeader, out var authorization))
		{
			request.Headers.TryAddWithoutValidation("Authorization", authorization.ToString());
		}

		request.Headers.TryAddWithoutValidation("User-Agent", "git/blattbauer");
		if (HttpMethods.IsPost(context.Request.Method))
		{
			request.Content = new StreamContent(context.Request.Body);
			if (context.Request.ContentType is { } contentType)
			{
				request.Content.Headers.TryAddWithoutValidation("Content-Type", contentType);
			}
		}

		await SendAsync(context, clientFactory, request);
	}

	/// <summary>
	///     Sends the request and passes the answer on as it arrives, with a rejected token reported as 403 instead of 401.
	/// </summary>
	internal static async Task SendAsync(HttpContext context, IHttpClientFactory clientFactory, HttpRequestMessage request)
	{
		using var response = await clientFactory.CreateClient(ClientName)
			.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, context.RequestAborted);
		context.Response.StatusCode = response.StatusCode == HttpStatusCode.Unauthorized
			? StatusCodes.Status403Forbidden
			: (int)response.StatusCode;
		context.Response.ContentType = response.Content.Headers.ContentType?.ToString();
		context.Response.Headers.CacheControl = "no-store";
		await response.Content.CopyToAsync(context.Response.Body, context.RequestAborted);
	}
}

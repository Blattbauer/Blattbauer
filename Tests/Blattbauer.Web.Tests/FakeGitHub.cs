using System.Net;
using System.Text;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace Blattbauer.Web.Tests;

/// <summary>
///     Stands in for GitHub behind the server, answering every request with the same response and keeping the last request.
/// </summary>
internal sealed class FakeGitHub(HttpResponseMessage response) : HttpMessageHandler
{
	public FakeGitHub(string answer, HttpStatusCode status = HttpStatusCode.OK)
		: this(new HttpResponseMessage(status) { Content = new StringContent(answer, Encoding.UTF8, "application/json"), })
	{
	}

	public HttpRequestMessage? Request { get; private set; }

	public byte[]? Body { get; private set; }

	public string? Text => Body is null ? null : Encoding.UTF8.GetString(Body);

	/// <summary>
	///     Hosts the server with the given settings, sending its requests to GitHub here.
	/// </summary>
	public WebApplicationFactory<Program> Serve(params (string Key, string Value)[] settings) =>
		new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
		{
			foreach (var (key, value) in settings)
			{
				builder.UseSetting(key, value);
			}

			builder.ConfigureTestServices(services =>
				services.AddHttpClient(GitProxy.ClientName).ConfigurePrimaryHttpMessageHandler(() => this));
		});

	protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
	{
		Request = request;
		if (request.Content is not null)
		{
			Body = await request.Content.ReadAsByteArrayAsync(cancellationToken);
		}

		return response;
	}
}

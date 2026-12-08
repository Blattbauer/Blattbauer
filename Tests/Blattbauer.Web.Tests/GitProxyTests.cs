using System.Net;
using System.Net.Http.Headers;
using System.Text;

namespace Blattbauer.Web.Tests;

public class GitProxyTests
{
	[Test]
	public async Task InfoRefs_ShouldBeForwardedToGitHubWithCredentials()
	{
		var github = new FakeGitHub(new HttpResponseMessage(HttpStatusCode.OK)
		{
			Content = new StringContent("refs", Encoding.UTF8, "application/x-git-upload-pack-advertisement"),
		});
		await using var factory = github.Serve();
		var client = factory.CreateClient();
		client.DefaultRequestHeaders.Add("X-Git-Authorization", "Basic dG9rZW46eA==");

		var response = await client.GetAsync("/git-proxy/github.com/owner/repo.git/info/refs?service=git-upload-pack");

		await That(response.StatusCode).IsEqualTo(HttpStatusCode.OK);
		await That(await response.Content.ReadAsStringAsync()).IsEqualTo("refs");
		await That(response.Content.Headers.ContentType!.MediaType).IsEqualTo("application/x-git-upload-pack-advertisement");
		await That(github.Request!.RequestUri!.ToString()).IsEqualTo("https://github.com/owner/repo.git/info/refs?service=git-upload-pack");
		await That(github.Request.Headers.Authorization!.ToString()).IsEqualTo("Basic dG9rZW46eA==")
			.Because("IIS on the hosting intercepts the Authorization header, so the editor sends its credentials in X-Git-Authorization");
		await That(github.Request.Headers.UserAgent.ToString()).StartsWith("git/")
			.Because("GitHub only speaks the smart protocol to clients that identify as Git");
	}

	[Test]
	public async Task Push_ShouldForwardTheBody()
	{
		var github = new FakeGitHub(new HttpResponseMessage(HttpStatusCode.OK));
		await using var factory = github.Serve();
		var body = new ByteArrayContent([1, 2, 3,]);
		body.Headers.ContentType = new MediaTypeHeaderValue("application/x-git-receive-pack-request");

		await factory.CreateClient().PostAsync("/git-proxy/github.com/owner/repo.git/git-receive-pack", body);

		await That(github.Request!.Method).IsEqualTo(HttpMethod.Post);
		await That(github.Body).IsEqualTo([1, 2, 3,]);
		await That(github.Request.Content!.Headers.ContentType!.MediaType).IsEqualTo("application/x-git-receive-pack-request");
	}

	[Test]
	[Arguments("/git-proxy/example.org/owner/repo.git/info/refs?service=git-upload-pack")]
	[Arguments("/git-proxy/github.com/owner/repo")]
	[Arguments("/git-proxy/github.com/settings/tokens")]
	public async Task OtherAddresses_ShouldBeRefused(string url)
	{
		var github = new FakeGitHub(new HttpResponseMessage(HttpStatusCode.OK));
		await using var factory = github.Serve();

		var response = await factory.CreateClient().GetAsync(url);

		await That(response.StatusCode).IsEqualTo(HttpStatusCode.Forbidden);
		await That(github.Request).IsNull().Because("the proxy must not become an open relay");
	}

	[Test]
	public async Task Unauthorized_ShouldNotAskTheBrowserForCredentials()
	{
		var unauthorized = new HttpResponseMessage(HttpStatusCode.Unauthorized);
		unauthorized.Headers.WwwAuthenticate.ParseAdd("Basic realm=\"GitHub\"");
		await using var factory = new FakeGitHub(unauthorized).Serve();

		var response = await factory.CreateClient().GetAsync("/git-proxy/github.com/owner/repo.git/info/refs?service=git-upload-pack");

		await That(response.StatusCode).IsEqualTo(HttpStatusCode.Forbidden)
			.Because("IIS on the hosting adds a login challenge to every 401");
		await That(response.Headers.WwwAuthenticate).IsEmpty()
			.Because("the browser would show its own login prompt instead of letting the editor ask for a token");
	}
}

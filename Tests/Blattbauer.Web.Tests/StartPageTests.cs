using Microsoft.AspNetCore.Mvc.Testing;

namespace Blattbauer.Web.Tests;

public class StartPageTests
{
	[Test]
	public async Task Root_ShouldServeTheStartPage()
	{
		await using var factory = new WebApplicationFactory<Program>();

		var page = await factory.CreateClient().GetStringAsync("/");

		await That(page).Contains("<title>Blattbauer</title>");
	}

	[Test]
	public async Task Page_ShouldOnlyRunScriptsAndConnectToBlattbauerItself()
	{
		await using var factory = new WebApplicationFactory<Program>();

		var response = await factory.CreateClient().GetAsync("/");

		var policy = response.Headers.GetValues("Content-Security-Policy").Single();
		await That(policy).Contains("script-src 'self';").Because("the GitHub tokens live in the browser, so no smuggled script may run");
		await That(policy).Contains("connect-src 'self';").Because("nothing may be sent anywhere but to Blattbauer's server");
		await That(policy).Contains("frame-ancestors 'none'");
	}
}

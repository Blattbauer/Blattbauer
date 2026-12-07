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
}

using System.IO.Pipelines;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;
using AgroNode.Mcp.Server;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace AgroNode.Mcp.IntegrationTests;

public class McpServerTests
{
    [Fact]
    public async Task ToolsList_ExposesReadOnlyToolsOnly()
    {
        var responses = await RunAsync(new StubBackendHandler(_ => StubBackendHandler.Json("[]")),
            Request(1, "tools/list"));

        var names = responses[0]["result"]!["tools"]!.AsArray().Select(tool => tool!["name"]!.GetValue<string>()).ToArray();

        Assert.Equal(
            ["ask_llm", "get_device_status", "get_devices", "get_latest_telemetry", "get_telemetry_history"],
            names.Order(StringComparer.Ordinal));
    }

    [Fact]
    public async Task Initialize_ReturnsServerInfo()
    {
        var responses = await RunAsync(new StubBackendHandler(_ => StubBackendHandler.Json("[]")),
            InitializeRequest(1, "2024-11-05"));

        Assert.Equal("agronode-mcp-dotnet", responses[0]["result"]!["serverInfo"]!["name"]!.GetValue<string>());
        Assert.Equal("2024-11-05", responses[0]["result"]!["protocolVersion"]!.GetValue<string>());
    }

    [Fact]
    public async Task Ping_ReturnsEmptyResult()
    {
        var responses = await RunAsync(new StubBackendHandler(_ => StubBackendHandler.Json("[]")), Request(1, "ping"));

        Assert.Empty(responses[0]["result"]!.AsObject());
    }

    [Fact]
    public async Task MalformedMessages_DoNotStopServer()
    {
        var responses = await RunAsync(new StubBackendHandler(_ => StubBackendHandler.Json("[]")),
            "[]", "not json", Request(1, "ping"));

        Assert.NotNull(responses[0]["result"]);
    }

    [Fact]
    public async Task ToolsCall_GetDeviceStatus_ReturnsBackendJson()
    {
        var backend = new StubBackendHandler(_ => StubBackendHandler.Json("{\"deviceId\":\"d1\",\"status\":\"online\"}"));

        var responses = await RunAsync(backend,
            Request(1, "tools/call", new JsonObject
            {
                ["name"] = "get_device_status",
                ["arguments"] = new JsonObject { ["device_id"] = "d1" }
            }));

        var result = responses[0]["result"]!;
        Assert.False(result["isError"]!.GetValue<bool>());
        Assert.Contains("online", result["content"]![0]!["text"]!.GetValue<string>());
        Assert.Equal("/api/devices/d1", backend.Requests.Single().RequestUri!.AbsolutePath);
    }

    [Fact]
    public async Task ToolsCall_InvalidArguments_ReturnToolErrorWithoutCallingBackend()
    {
        var backend = new StubBackendHandler(_ => StubBackendHandler.Json("{}"));

        var responses = await RunAsync(backend,
            Request(1, "tools/call", new JsonObject { ["name"] = "get_device_status", ["arguments"] = new JsonObject() }),
            Request(2, "tools/call", new JsonObject { ["name"] = "does_not_exist" }),
            Request(3, "tools/call", new JsonObject { ["name"] = "ask_llm", ["arguments"] = new JsonObject { ["prompt"] = "hi" } }));

        Assert.True(responses[0]["result"]!["isError"]!.GetValue<bool>());
        Assert.Contains("device_id", responses[0]["result"]!["content"]![0]!["text"]!.GetValue<string>());
        Assert.Equal(-32602, responses[1]["error"]!["code"]!.GetValue<int>());
        Assert.True(responses[2]["result"]!["isError"]!.GetValue<bool>());
        Assert.Contains("disabled", responses[2]["result"]!["content"]![0]!["text"]!.GetValue<string>());
        Assert.Empty(backend.Requests);
    }

    [Fact]
    public async Task UnknownMethod_ReturnsJsonRpcError()
    {
        var responses = await RunAsync(new StubBackendHandler(_ => StubBackendHandler.Json("{}")), Request(1, "nope"));

        Assert.Equal(-32601, responses[0]["error"]!["code"]!.GetValue<int>());
    }

    private static string Request(int id, string method, JsonObject? parameters = null)
    {
        var request = new JsonObject { ["jsonrpc"] = "2.0", ["id"] = id, ["method"] = method };
        if (parameters is not null)
        {
            request["params"] = parameters;
        }

        return request.ToJsonString();
    }

    private static string InitializeRequest(int id, string protocolVersion) =>
        Request(id, "initialize", new JsonObject
        {
            ["protocolVersion"] = protocolVersion,
            ["capabilities"] = new JsonObject(),
            ["clientInfo"] = new JsonObject { ["name"] = "tests", ["version"] = "1" }
        });

    [Theory]
    [InlineData("127.0.0.1", true)]
    [InlineData("localhost", true)]
    [InlineData("[::1]", true)]
    [InlineData("0.0.0.0", false)]
    [InlineData("[::]", false)]
    [InlineData("*", false)]
    [InlineData("192.168.1.10", false)]
    [InlineData("agronode-mcp", false)]
    public void IsLoopback_OnlyAcceptsLocalAddresses(string host, bool expected) =>
        Assert.Equal(expected, Program.IsLoopback(host));

    [Fact]
    public async Task Http_RequiresTokenAndServesTools()
    {
        var backend = new StubBackendHandler(_ => StubBackendHandler.Json("[]"));
        await using var app = Program.BuildHttpApp(
            TestHost.Config(), "http://127.0.0.1:0", "secret", services => TestHost.UseBackend(services, backend));
        await app.StartAsync();

        using var client = new HttpClient { BaseAddress = new Uri(app.Urls.Single()) };
        client.DefaultRequestHeaders.Accept.ParseAdd("application/json");
        client.DefaultRequestHeaders.Accept.ParseAdd("text/event-stream");

        Task<HttpResponseMessage> ListTools() => client.PostAsync(
            "/mcp", new StringContent(Request(1, "tools/list"), Encoding.UTF8, "application/json"));

        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/health")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await ListTools()).StatusCode);

        client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "secret");
        var response = await ListTools();

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("get_devices", await response.Content.ReadAsStringAsync());
    }

    /// <summary>Sends newline-delimited JSON-RPC, as MCP stdio clients do; returns responses with an id, ordered by it.</summary>
    private static async Task<List<JsonNode>> RunAsync(StubBackendHandler backend, params string[] messages)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var input = new Pipe();
        var output = new Pipe();

        var builder = Host.CreateEmptyApplicationBuilder(new HostApplicationBuilderSettings());
        builder.Services.AddAgroNodeServer(TestHost.Config())
            .WithStreamServerTransport(input.Reader.AsStream(), output.Writer.AsStream());
        TestHost.UseBackend(builder.Services, backend);

        using var host = builder.Build();
        await host.StartAsync(timeout.Token);

        foreach (var message in messages)
        {
            await input.Writer.WriteAsync(Encoding.UTF8.GetBytes(message + "\n"), timeout.Token);
        }

        var expected = messages.Count(message => message.Contains("\"id\""));
        var responses = new List<JsonNode>();
        using var reader = new StreamReader(output.Reader.AsStream());

        while (responses.Count < expected && await reader.ReadLineAsync(timeout.Token) is { } line)
        {
            var node = JsonNode.Parse(line)!;
            if (node["id"] is not null)
            {
                responses.Add(node);
            }
        }

        await host.StopAsync(timeout.Token);
        return responses.OrderBy(response => response["id"]!.GetValue<int>()).ToList();
    }
}

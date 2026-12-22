using System.Net;
using System.Security.Cryptography;
using System.Text;
using AgroNode.Mcp.Application;
using AgroNode.Mcp.Infrastructure;
using AgroNode.Mcp.Infrastructure.Configuration;
using AgroNode.Mcp.Server.Mcp;
using AgroNode.Mcp.Server.Security;
using AgroNode.Mcp.Server.Tools;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace AgroNode.Mcp.Server;

public static class Program
{
    public static async Task Main()
    {
        var config = ConfigurationLoader.Load();

        if (string.Equals(Environment.GetEnvironmentVariable("AGRONODE_MCP_TRANSPORT"), "http", StringComparison.OrdinalIgnoreCase))
        {
            var port = Environment.GetEnvironmentVariable("AGRONODE_MCP_HTTP_PORT") ?? "8090";
            var host = Environment.GetEnvironmentVariable("AGRONODE_MCP_HTTP_HOST") ?? "127.0.0.1";
            var token = Environment.GetEnvironmentVariable("AGRONODE_MCP_HTTP_TOKEN");

            if (string.IsNullOrWhiteSpace(token) && !IsLoopback(host))
            {
                await Console.Error.WriteLineAsync(
                    $"Refusing to start: AGRONODE_MCP_HTTP_HOST '{host}' is reachable from the network. " +
                    "Set AGRONODE_MCP_HTTP_TOKEN, or bind to 127.0.0.1.");
                Environment.ExitCode = 1;
                return;
            }

            await using var app = BuildHttpApp(config, $"http://{host}:{port}", token);
            await app.RunAsync();
            return;
        }

        var builder = Host.CreateEmptyApplicationBuilder(new HostApplicationBuilderSettings());

        // stdout carries protocol messages only, so every log line has to go to stderr.
        builder.Logging.SetMinimumLevel(LogLevel.Warning);
        builder.Logging.AddConsole(options => options.LogToStandardErrorThreshold = LogLevel.Trace);
        builder.Services.AddAgroNodeServer(config).WithStdioServerTransport();

        using var stdioHost = builder.Build();
        await stdioHost.RunAsync();
    }

    /// <summary>Anything not provably local (wildcards, host names, other addresses) counts as network-reachable.</summary>
    internal static bool IsLoopback(string host) =>
        string.Equals(host, "localhost", StringComparison.OrdinalIgnoreCase) ||
        (IPAddress.TryParse(host, out var address) && IPAddress.IsLoopback(address));

    internal static WebApplication BuildHttpApp(
        AppConfiguration config,
        string url,
        string? token,
        Action<IServiceCollection>? configureServices = null)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls(url);
        builder.Services.AddAgroNodeServer(config).WithHttpTransport();
        configureServices?.Invoke(builder.Services);

        var app = builder.Build();

        if (!string.IsNullOrWhiteSpace(token))
        {
            var expected = Encoding.UTF8.GetBytes($"Bearer {token}");
            app.Use(async (context, next) =>
            {
                if (context.Request.Path.StartsWithSegments("/mcp") &&
                    !CryptographicOperations.FixedTimeEquals(
                        Encoding.UTF8.GetBytes(context.Request.Headers.Authorization.ToString()), expected))
                {
                    context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                    return;
                }

                await next(context);
            });
        }

        app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
        app.MapMcp("/mcp");

        return app;
    }

    public static IMcpServerBuilder AddAgroNodeServer(this IServiceCollection services, AppConfiguration config)
    {
        services.AddAgroNodeApplication();
        services.AddAgroNodeInfrastructure(config);

        services.AddSingleton(SecurityOptions.FromEnvironment());
        services.AddSingleton<ToolAccessPolicy>();

        services.AddTransient<IMcpToolProvider, DeviceTools>();
        services.AddTransient<IMcpToolProvider, TelemetryTools>();
        services.AddTransient<IMcpToolProvider, AssistantTools>();

        services.AddOptions<McpServerOptions>()
            .Configure<IEnumerable<IMcpToolProvider>, ToolAccessPolicy>((options, providers, policy) =>
            {
                options.ToolCollection ??= [];
                foreach (var tool in providers.SelectMany(provider => provider.GetTools()).Where(policy.IsAllowed))
                {
                    options.ToolCollection.Add(new SdkToolAdapter(tool));
                }
            });

        return services.AddMcpServer(options => options.ServerInfo = new Implementation
        {
            Name = config.Mcp.ServerName,
            Version = config.Mcp.ServerVersion
        });
    }
}

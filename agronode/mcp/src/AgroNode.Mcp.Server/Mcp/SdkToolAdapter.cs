using System.Text.Json;
using System.Text.Json.Nodes;
using ModelContextProtocol.Protocol;
using ModelContextProtocol.Server;

namespace AgroNode.Mcp.Server.Mcp;

/// <summary>Exposes an <see cref="McpTool"/> through the official MCP SDK.</summary>
internal sealed class SdkToolAdapter(McpTool tool) : McpServerTool
{
    public override Tool ProtocolTool { get; } = new()
    {
        Name = tool.Name,
        Description = tool.Description,
        InputSchema = JsonSerializer.SerializeToElement(tool.InputSchema),
        Annotations = new ToolAnnotations { ReadOnlyHint = tool.Access == ToolAccess.ReadOnly }
    };

    public override IReadOnlyList<object> Metadata => [];

    public override async ValueTask<CallToolResult> InvokeAsync(
        RequestContext<CallToolRequestParams> request,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var text = await tool.Handler(ToJsonObject(request.Params?.Arguments), cancellationToken);
            return Result(text, isError: false);
        }
        catch (Exception ex) when (!cancellationToken.IsCancellationRequested)
        {
            // The SDK hides messages of non-MCP exceptions; ours tell the model how to correct the call.
            return Result(ex.Message, isError: true);
        }
    }

    private static CallToolResult Result(string text, bool isError) =>
        new() { Content = [new TextContentBlock { Text = text }], IsError = isError };

    private static JsonObject? ToJsonObject(IDictionary<string, JsonElement>? arguments)
    {
        if (arguments is null)
        {
            return null;
        }

        var result = new JsonObject();
        foreach (var (name, value) in arguments)
        {
            result[name] = JsonSerializer.SerializeToNode(value);
        }

        return result;
    }
}

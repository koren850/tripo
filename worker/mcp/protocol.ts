// The protocol of the connectors: MCP over Streamable HTTP, stateless, with JSON answers. It is the same for a trip's
// (server.ts) and for the whole site's (site.ts): how a request is read, and which message gets which answer.
import type { Answer } from "./common.ts";
import { BRAND } from "../../lib/brand.ts";
import { readBytes } from "../http.ts";
import { ICON } from "./icon.ts";

const MAX_BODY = 300_000; // bytes of one request
const MAX_BATCH = 20; // messages in one request (only clients of older versions send several)
/** The versions of the protocol this server speaks, newest first. Another one asked for gets the newest. */
export const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

type Called = Answer | null;
/** What is particular to a connector. isStillHere: whether its token still works, asked again after every wait.
 *  gone: what is said when it doesn't. hello: a short note that the client shows the model before it uses the
 *  connector. tools: the list of them. call: runs one: its answer, or null when there is no such tool. mustCount:
 *  this call has to be counted against the limits there; the request was counted, and with it the first message, but
 *  nobody has seen yet that there are more of them. */
type Connector = {
  isStillHere: () => boolean;
  gone: string;
  hello: () => string;
  tools: () => object[];
  call: (name: any, args: any, mustCount: boolean) => Called | Promise<Called>;
};

/** The answer to one message, or null when it wants none. */
async function rpc(message: any, url: string, connector: Connector, mustCount: boolean) {
  const reply = (result: object) => ({ jsonrpc: "2.0", id: message.id, result });
  const error = (code: number, text: string) => ({
    jsonrpc: "2.0",
    id: message?.id ?? null,
    error: { code, message: text },
  });
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string")
    return error(-32600, "Invalid request");
  if (message.id === undefined) return null; // a notification
  switch (message.method) {
    case "initialize": {
      const asked = message.params?.protocolVersion;
      return reply({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} },
        serverInfo: {
          name: BRAND.slug,
          title: BRAND.name,
          version: "2.0.0",
          websiteUrl: `${new URL(url).origin}/`,
          icons: [{ src: ICON, mimeType: "image/png", sizes: ["96x96"] }],
        },
        instructions: connector.hello(),
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: connector.tools() });
    case "tools/call": {
      const result = await connector.call(message.params?.name, message.params?.arguments, mustCount);
      return result ? reply(result) : error(-32602, `Unknown tool ${message.params?.name}`);
    }
    case "resources/list":
      return reply({ resources: [] });
    case "prompts/list":
      return reply({ prompts: [] });
  }
  return error(-32601, `Method not found: ${message.method}`);
}

/** An answer to a request that no message was read from. */
export const rpcRefusal = (status: number, code: number, message: string) =>
  Response.json({ jsonrpc: "2.0", id: null, error: { code, message } }, { status });

/** Any request to a connector, once it is known whose it is. */
export async function speak(req: Request, connector: Connector) {
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
  const bytes = await readBytes(req, MAX_BODY);
  if (!bytes) return rpcRefusal(413, -32600, "Request too large");
  if (!connector.isStillHere()) return rpcRefusal(401, -32001, connector.gone);
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return rpcRefusal(400, -32700, "Parse error");
  }
  const messages = Array.isArray(body) ? body : [body];
  const version = req.headers.get("mcp-protocol-version");
  if (version && !VERSIONS.includes(version) && !messages.some((m) => m?.method === "initialize"))
    return rpcRefusal(400, -32600, `Unsupported protocol version. This server speaks ${VERSIONS.join(", ")}`);
  if (messages.length > MAX_BATCH) return rpcRefusal(400, -32600, `At most ${MAX_BATCH} messages in one request`);
  const answers = [];
  // one by one, in order
  for (const [i, message] of messages.entries()) {
    const reply = await rpc(message, req.url, connector, i > 0);
    if (reply) answers.push(reply);
  }
  if (!answers.length) return new Response(null, { status: 202 });
  return Response.json(Array.isArray(body) ? answers : answers[0]);
}

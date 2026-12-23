import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { get, list, saveBatch } from "./catalog.ts";
import { schema, filterSchema, matches } from "../shared.ts";
import { hash } from "./storage.ts";
import { origin } from "./auth.ts";
const id = z.string().uuid(),
  version = z.number().int().positive();
const result = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});
const receipt = ([{ id, version }]: { id: string; version: number }[]) =>
  result({ id, version });
export function tools(read: boolean, write: boolean) {
  const server = new McpServer({ name: "kiroku", version: "0.1.0" });
  if (read) {
    server.registerTool(
      "search_studies",
      {
        inputSchema: {
          filters: filterSchema.optional(),
          offset: z.number().int().nonnegative().default(0),
          limit: z.number().int().min(1).max(50).default(20),
        },
      },
      async ({ filters, offset, limit }) =>
        result(
          (await list())
            .filter((s) => matches(s, filters ?? {}))
            .slice(offset, offset + limit),
        ),
    );
    server.registerTool("get_study", { inputSchema: { id } }, async ({ id }) =>
      result(await get(id)),
    );
    server.registerTool(
      "get_study_url",
      { inputSchema: { id } },
      async ({ id }) => result(origin + "/#/study/" + (await get(id)).id),
    );
  }
  if (write) {
    server.registerTool(
      "create_study",
      { inputSchema: { meta: schema.partial() } },
      async ({ meta }) =>
        receipt(await saveBatch([{ meta, files: [] }], "agent")),
    );
    server.registerTool(
      "update_study",
      { inputSchema: { id, version, meta: schema.partial() } },
      async ({ id, version, meta }) =>
        receipt(await saveBatch([{ id, version, meta, files: [] }], "agent")),
    );
    server.registerTool(
      "upload_attachment",
      {
        inputSchema: {
          id,
          version,
          name: z.string().max(180),
          base64: z.string().max(16000000).base64(),
        },
      },
      async ({ id, version, name, base64 }) =>
        receipt(
          await saveBatch(
            [
              {
                id,
                version,
                meta: {},
                files: [{ name, buffer: Buffer.from(base64, "base64") }],
              },
            ],
            "agent",
          ),
        ),
    );
  }
  return server;
}
export function startMcp(port = 4318) {
  const { MCP_READ_HASH: r, MCP_WRITE_HASH: w } = process.env;
  if (!r && !w) return;
  const app = express();
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.headers.host !== "127.0.0.1:" + port ||
      req.headers.origin ||
      req.headers["x-forwarded-for"]
    )
      return res.sendStatus(403);
    const token = req.get("Authorization")?.match(/^Bearer (\S{32,})$/)?.[1];
    if (!token || ![r, w].includes(hash(token))) return res.sendStatus(401);
    res.locals.digest = hash(token);
    next();
  });
  app.post("/mcp", express.json({ limit: "16mb" }), async (req, res) => {
    const server = tools(res.locals.digest === r, res.locals.digest === w);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.sendStatus(400);
    }
  });
  app.use(
    (
      _e: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => res.sendStatus(400),
  );
  return app.listen(port, "127.0.0.1");
}

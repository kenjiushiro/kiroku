import { Events } from "./history.ts";
import { PatientController } from "./patient.ts";
import { Agents } from "./agents.ts";
import { accountId } from "./account.ts";
import { Shares, Guest } from "./sharing.ts";
import "reflect-metadata";
import {
  Controller,
  Delete,
  Get,
  Post,
  Module,
  Param,
  Req,
  Res,
  UseInterceptors,
  Catch,
  type ArgumentsHost,
  HttpException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { FileInterceptor, FilesInterceptor } from "@nestjs/platform-express";
import express, { type Request, type Response } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { auth, origin } from "./auth.ts";
import { db, get, list, saveBatch, changeAttachment } from "./catalog.ts";
import { storage, limit, Invalid } from "./storage.ts";
import { manifest, uploadDicom } from "./dicom.ts";
import { local, production } from "./profile.ts";
import { seed } from "./seed.ts";
import { inventory } from "./archive.ts";
import { acceptPart, initUploads } from "./dicom-zip.ts";
import { schema, fields, zipChunk } from "../shared.ts";
import { startMcp, installMcp } from "./mcp.ts";
const input = z
  .object({
    meta: schema,
    id: z.string().uuid().optional(),
    version: z.number().int().positive().optional(),
    verified: z
      .array(
        z.enum(
          fields as [(typeof fields)[number], ...(typeof fields)[number][]],
        ),
      )
      .optional(),
    extracted: z.array(z.string()).optional(),
  })
  .strict();
@Catch()
class Errors {
  catch(e: unknown, ctx: ArgumentsHost) {
    const res = ctx.switchToHttp().getResponse<Response>();
    const status =
      e instanceof HttpException
        ? e.getStatus()
        : e instanceof Invalid ||
            e instanceof z.ZodError ||
            e instanceof SyntaxError
          ? 400
          : e instanceof Prisma.PrismaClientKnownRequestError &&
              e.code === "P2025"
            ? 404
            : 500;
    res.status(status).json({
      error:
        e instanceof Invalid
          ? e.message
          : status === 413
            ? "Archivo demasiado grande."
            : "No se pudo procesar la solicitud.",
    });
  }
}
const attachmentParams = z.object({
  id: z.string().uuid(),
  file: z.string().uuid(),
  version: z.coerce.number().int().positive(),
});
@Controller("api/studies")
class Studies {
  @Get() all() {
    return list();
  }
  @Get(":id") study(@Param("id") id: string) {
    return get(z.string().uuid().parse(id));
  }
  @Get(":id/dicom")
  series(@Param("id") id: string) {
    return manifest(z.string().uuid().parse(id));
  }
  @Post(":id/dicom")
  importSeries(
    @Param("id") id: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return uploadDicom(z.string().uuid().parse(id), req, res);
  }
  @Get(":id/dicom/:instance")
  async slice(
    @Param("id") studyId: string,
    @Param("instance") id: string,
    @Res() res: Response,
  ) {
    const record = await db.dicomInstance.findFirstOrThrow({
      where: { accountId: accountId(), id, series: { studyId } },
      select: { id: true },
    });
    res
      .set({
        "Content-Type": "application/dicom",
        "Content-Disposition": "attachment",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      })
      .send(await storage.read(record.id));
  }
  @Delete(":id/files/:file/:version")
  removeFile(@Param() params: Record<string, string>) {
    return changeAttachment(attachmentParams.parse(params));
  }
  @Post(":id/files/:file/:version/move/:target/:targetVersion")
  moveFile(@Param() params: Record<string, string>) {
    return changeAttachment(
      attachmentParams
        .extend({
          target: z.string().uuid(),
          targetVersion: z.coerce.number().int().positive(),
        })
        .parse(params),
    );
  }
  @Get(":id/files/:file") async file(
    @Param("id") studyId: string,
    @Param("file") id: string,
    @Res() res: Response,
  ) {
    const file = await db.attachment.findFirstOrThrow({
      where: { accountId: accountId(), id, studyId },
    });
    const data = await storage.read(file.id);
    res
      .set({
        "Content-Type": file.mime,
        "Content-Disposition": "inline",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      })
      .send(data);
  }
  @Post("dicom-zip/:upload/:offset/:total")
  @UseInterceptors(
    FileInterceptor("chunk", {
      limits: {
        files: 1,
        fileSize: zipChunk + 1,
        fields: 1,
        fieldSize: 32000,
        parts: 3,
      },
    }),
  )
  async uploadZip(
    @Param("upload") id: string,
    @Param("offset") offset: string,
    @Param("total") total: string,
    @Req() req: Request,
  ) {
    const data = input.parse(JSON.parse(req.body.data));
    if (data.id && !data.version) throw new Invalid("Falta versión.");
    if (!req.file) throw new Invalid("Falta una parte del ZIP.");
    return acceptPart(
      id,
      Number(offset),
      Number(total),
      req.file.buffer,
      (parts) => saveBatch([{ ...data, ...parts }]),
    );
  }
  @Post()
  @UseInterceptors(
    FilesInterceptor("files", 8, {
      limits: { fileSize: limit, fields: 1, fieldSize: 32000, parts: 10 },
    }),
  )
  async update(@Req() req: Request) {
    const files = ((req.files as Express.Multer.File[]) ?? []).map((f) => ({
      name: Buffer.from(f.originalname, "latin1").toString("utf8"),
      buffer: f.buffer,
    }));
    if (files.length === 1 && /\.zip$/i.test(files[0].name)) {
      if (req.body.data) throw new Invalid("Importá el ZIP por separado.");
      return saveBatch(await inventory(files[0].buffer), "inventory");
    }
    const data = input.parse(JSON.parse(req.body.data));
    if (data.id && !data.version) throw new Invalid("Falta versión.");
    return saveBatch([{ ...data, files }]);
  }
}
@Module({
  controllers: [Studies, Shares, Guest, Agents, PatientController, Events],
})
class App {}
const app = await NestFactory.create(App, {
  logger: false,
  abortOnError: false,
  bodyParser: false,
});
const server = app.getHttpAdapter().getInstance() as express.Express;
auth(server);
installMcp(server);
server.get("/invitacion", (_, res) =>
  res.sendFile("apps/ui/dist/index.html", {
    root: process.cwd(),
    cacheControl: false,
    lastModified: false,
  }),
);
server.use(
  ["/api/agents", "/api/shares", "/guest", "/api/patient", "/api/events"],
  express.json({ limit: "1mb", inflate: false }),
);
server.use(
  express.static("apps/ui/dist", { etag: false, lastModified: false }),
);
app.useGlobalFilters(new Errors());
const [active] = await db.$queryRaw<
  { name: string }[]
>`SELECT current_schema() AS name`;
if (active.name !== local.schema)
  throw Error("Esquema inesperado. Acceso bloqueado.");
await initUploads();
if (!local.privateMode) await seed();
await app.listen(4317, production ? "0.0.0.0" : "127.0.0.1");
if (!local.privateMode) startMcp();
console.log("Kiroku · " + origin);

export const production = process.env.NODE_ENV === "production";
export function profile(
  mode: string | undefined,
  source: string | undefined,
  nas = production,
) {
  if (nas && mode !== "google") throw Error("El NAS requiere Google.");
  if (!source || !(mode === "demo" || mode === "google"))
    throw Error("Configuración local incompleta.");
  const url = new URL(source);
  if (
    url.hostname !== (nas ? "db" : "127.0.0.1") ||
    url.port !== (nas ? "5432" : "55439") ||
    url.pathname !== "/kiroku" ||
    url.protocol !== "postgresql:"
  )
    throw Error("Destino de base de datos inválido.");
  const privateMode = mode === "google";
  const schema = privateMode ? "kiroku_private" : "public";
  url.search = "";
  url.searchParams.set("schema", schema);
  return {
    privateMode,
    schema,
    database: url.toString(),
    root: privateMode ? ".local/private" : ".local",
  };
}
export const local = profile(process.env.AUTH_MODE, process.env.DATABASE_URL);

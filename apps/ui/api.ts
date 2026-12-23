import type { Study } from "../shared";
export async function api<T>(
  path: string,
  body?: FormData,
  method = body ? "POST" : "GET",
) {
  const res = await fetch(
    path,
    method !== "GET" ? { method, headers: { "X-Kiroku": "1" }, body } : {},
  );
  if (res.status === 401) location.reload();
  if (!res.ok)
    throw Error(
      (await res.json().catch(() => ({}))).error ||
        "No se pudo completar la operación.",
    );
  return res.json() as Promise<T>;
}
export const url = (s: Study, f: Study["files"][number]) =>
  "/api/studies/" + s.id + "/files/" + f.id;
export const format = (date: string | null) =>
  date
    ? new Date(date + "T12:00:00").toLocaleDateString("es-AR", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "Sin fecha";
export const region = (s: Study) =>
  [s.region, s.side === "No aplica" ? null : s.side?.toLowerCase()]
    .filter(Boolean)
    .join(" ");

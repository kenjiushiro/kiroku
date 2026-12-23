import dicomParser from "dicom-parser";

export type Geometry = {
  instance: number;
  position?: number[];
  normal?: number[];
};

const vector = (value: string | undefined, n: number) => {
  const v = value?.split("\\").map(Number);
  return v?.length === n && v.every(Number.isFinite) ? v : undefined;
};
function normal(value: string | undefined) {
  const v = vector(value, 6);
  if (!v) return;
  const [a, b, c, d, e, f] = v;
  return [b * f - c * e, c * d - a * f, a * e - b * d];
}
const dot = (a: number[], b: number[]) =>
  a.reduce((sum, x, i) => sum + x * b[i], 0);
export function sortSlices(slices: Geometry[]) {
  const n = slices[0]?.normal;
  const geometric =
    n &&
    slices.every(
      (s) =>
        s.position?.length === 3 &&
        s.normal?.length === 3 &&
        dot(n, s.normal) > 0.999,
    );
  slices.sort(
    (a, b) =>
      (geometric ? dot(a.position!, n) - dot(b.position!, n) : 0) ||
      a.instance - b.instance,
  );
}
const supported = new Set([
  "1.2.840.10008.1.2",
  "1.2.840.10008.1.2.1",
  "1.2.840.10008.1.2.4.70",
  "1.2.840.10008.1.2.4.57",
]);

export const maxBytes = 512 * 1024 * 1024;
export const maxFile = 20 * 1024 * 1024;
export const maxFiles = 1500;
const validUid = (s?: string): s is string =>
  !!s && s.length <= 64 && /^\d+(?:\.\d+)+$/.test(s);
export function parseSlice(bytes: Uint8Array) {
  if (
    bytes.length > maxFile ||
    bytes.length < 132 ||
    String.fromCharCode(...bytes.subarray(128, 132)) !== "DICM"
  )
    throw Error();
  const d = dicomParser.parseDicom(bytes);
  const study = d.string("x0020000d"),
    uid = d.string("x0020000e"),
    sop = d.string("x00080018");
  const pixels = (d.uint16("x00280010") ?? 0) * (d.uint16("x00280011") ?? 0);
  const bits = d.uint16("x00280100") ?? 0,
    syntax = d.string("x00020010") ?? "";
  const data = d.elements.x7fe00010;
  if (
    !validUid(study) ||
    !validUid(uid) ||
    !validUid(sop) ||
    !pixels ||
    pixels > 4194304 ||
    !data ||
    !supported.has(syntax) ||
    !/^MONOCHROME[12]$/.test(d.string("x00280004") ?? "") ||
    Number(d.string("x00280008") ?? 1) !== 1 ||
    d.uint16("x00280002") !== 1 ||
    ![8, 16].includes(bits)
  )
    throw Error();
  if (syntax.includes(".1.2.4.")) {
    if (
      !data.fragments?.length ||
      data.fragments.some(
        (f) => !f.length || f.position + f.length > bytes.length,
      )
    )
      throw Error();
  } else if (
    data.length < (pixels * bits) / 8 ||
    data.dataOffset + data.length > bytes.length
  )
    throw Error();
  return {
    study,
    uid,
    sop,
    number: d.intString("x00200011") ?? 0,
    description: d.string("x0008103e")?.trim().slice(0, 64) ?? "",
    instance: d.intString("x00200013") ?? 0,
    position: vector(d.string("x00200032"), 3),
    normal: normal(d.string("x00200037")),
  };
}

// Decode the formats used by the synthetic fixtures only.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import dicom from "dicom-parser";
import { Decoder } from "@cornerstonejs/jpeg-lossless-decoder-js";

const folder = process.argv[2];
const totals = { pdf: 0, jpeg: 0, png: 0, dicom: 0 };
for (const id of await readdir(folder)) {
  const bytes = await readFile(join(folder, id));
  if (bytes.toString("ascii", 0, 5) === "%PDF-") {
    assert((await PDFDocument.load(bytes)).getPageCount() > 0);
    totals.pdf++;
  } else if (bytes.toString("ascii", 128, 132) === "DICM") {
    const ds = dicom.parseDicom(new Uint8Array(bytes));
    assert.equal(ds.string("x00020010"), "1.2.840.10008.1.2.4.70");
    const frame = dicom.readEncapsulatedImageFrame(
      ds,
      ds.elements.x7fe00010,
      0,
    );
    const pixels = new Decoder().decode(
      frame.buffer,
      frame.byteOffset,
      frame.byteLength,
      2,
    );
    assert.equal(
      pixels.byteLength,
      ds.uint16("x00280010") * ds.uint16("x00280011") * 2,
    );
    totals.dicom++;
  } else {
    const image = sharp(bytes);
    const { format } = await image.metadata();
    assert(["jpeg", "png"].includes(format));
    assert((await image.raw().toBuffer()).length > 0);
    totals[format]++;
  }
}
console.log("Archivos sintéticos abiertos", totals);

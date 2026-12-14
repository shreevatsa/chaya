// The OCR lab, shreevatsa/scan-test, holds the methods that some tests compare the app against. Those tests look
// for a checkout beside this repository, or at $SCAN_TEST, and skip without one.
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LAB = resolve(process.env.SCAN_TEST || fileURLToPath(new URL("../../../scan-test", import.meta.url)));
export const HAS_LAB = existsSync(join(LAB, "methods"));
export const lab = (...parts) => join(LAB, ...parts);

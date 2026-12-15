// Which app this is. A frozen copy (app/<version>/, made by tools/freeze.sh) sets VERSION to its own name and is never
// changed again, so a book saved by it names an address where that exact app stays available.
export const VERSION = "2026.12.15";
export const SITE = "https://chaya.shreevatsa.net";
export const writtenBy = () => VERSION === "dev" ? `${SITE}/v1/` : `${SITE}/app/${VERSION}/`;

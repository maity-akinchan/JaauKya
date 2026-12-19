import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const sharedRoot = path.resolve(__dirname, "..");
const distIndexUrl = pathToFileURL(path.join(sharedRoot, "dist", "index.js")).href;

const { buildExportedSeedsBundle } = await import(distIndexUrl);

const defaultOutPath = path.join(sharedRoot, "dist", "jaaukya_seeds.json");
const outPath = process.argv[2]
  ? path.resolve(process.cwd(), process.argv[2])
  : defaultOutPath;

const bundle = buildExportedSeedsBundle();
mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(bundle, null, 2) + "\n", "utf8");
console.log(
  `Exported Jaau Kya? seeds (${bundle.regions.length} regions, ${bundle.tripTemplates.length} templates, ${bundle.spots.length} spots, ${bundle.communityThreads.length} threads, ${bundle.events.length} events) -> ${outPath}`
);

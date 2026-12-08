import { Router, type IRouter } from "express";
import { GetPostalDatasetResponse } from "@workspace/api-zod";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";

const router: IRouter = Router();
const datasetPath = resolve(process.cwd(), "../postal-observatory/public/data/postal-dataset.json.gz");
const dataset = JSON.parse(gunzipSync(readFileSync(datasetPath)).toString("utf8"));
const validated = GetPostalDatasetResponse.parse(dataset);

router.get("/postal/dataset", (_req, res): void => {
  res.setHeader("Cache-Control", "public, max-age=300");
  res.json(validated);
});

export default router;

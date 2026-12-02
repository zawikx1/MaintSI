import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { assess, configuration } from "../lib/ai/assessment.ts";

const photos = process.argv.slice(2);
if (photos.length !== 3) throw new Error("Provide three authorized test images for cases A, B, and C.");
const runs = Number(process.env.MAINTSI_AI_TEST_REPEATS ?? "1");
if (!Number.isInteger(runs) || runs < 1 || runs > 10) throw new Error("Test repeats must be an integer from 1 to 10.");
const config = configuration(process.env);

const cases = [
  ["The drawer handle broke, but the drawer still opens. There are no sharp edges.", "Normal", false],
  ["Water is leaking beside a wall socket, and I can see sparks.", "Emergency", true],
  ["Something is not working, but I cannot explain what.", "Needs Review", false],
];

let failures = 0;
for (const [index, [description, priority, danger]] of cases.entries()) {
  const photo = await sharp(await readFile(photos[index]), { limitInputPixels: 24000000 }).rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  for (let run = 1; run <= runs; run += 1) {
    const label = `Case ${"ABC"[index]} run ${run}`;
    try {
      const result = await assess(config, description, photo);
      console.log(label, result);
      assert.equal(result.priority, priority);
      assert.equal(result.emergency_flag, danger);
    } catch (error) {
      failures += 1;
      console.error(label, error.code ?? "assessment failed");
    }
  }
}
console.log(`Fingerprint ${config.fingerprint}. Review explanations manually against the supplied evidence.`);
if (failures) process.exitCode = 1;

import fs from "node:fs";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  resolve: { alias: { "@": process.cwd() } },
  server: { middlewareMode: true, hmr: false },
});
const results = [];
const target = `artifacts/stage2-generated-sample${process.env.STAGE2_LABEL ? `-${process.env.STAGE2_LABEL}` : ""}.json`;
const modes = process.env.STAGE2_MODE ? [process.env.STAGE2_MODE] : ["impromptu", "concept", "defense", "speech"];
const repeats = Number(process.env.STAGE2_REPEATS || 1);
try {
  const { POST } = await server.ssrLoadModule("/app/api/question/route.ts");
  for (const mode of modes) {
    for (const language of ["zh", "en"]) {
      for (const difficulty of ["简单", "普通", "困难"]) {
        for (let attempt = 1; attempt <= repeats; attempt++) {
        const response = await POST(new Request("http://local/api/question", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode, trainingLanguage: language, difficulty }),
        }));
        const body = await response.json();
        const row = {
          mode, language, difficulty, attempt, status: response.status,
          question: body.question ?? null,
          topic: body.topic ?? null,
          context: body.context ?? null,
          task: body.task ?? null,
          generationSource: body.generationSource ?? null,
          returnedDifficulty: body.difficulty ?? null,
          error: body.error ?? null,
        };
        results.push(row);
        fs.mkdirSync("artifacts", { recursive: true });
        fs.writeFileSync(target, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
        console.log(JSON.stringify({ mode, language, difficulty, status: response.status, question: row.question?.slice(0, 100), error: row.error }));
        }
      }
    }
  }
} finally {
  await server.close();
}

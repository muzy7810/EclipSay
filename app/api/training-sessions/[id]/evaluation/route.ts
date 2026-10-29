import { evaluateSavedTraining } from "@/lib/server/training-evaluation";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return evaluateSavedTraining(request, (await context.params).id);
}

import type { BackgroundSnapshot } from '@/lib/background-contract';
import { observeBackgroundConsistency } from '@/lib/server/background-consistency';
import { cleanBackgroundText } from '@/lib/server/background';
import { AuthError } from "@/lib/server/auth/cloudbase";
import { authFailure, authResponse, readAuthJson } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import { executePaid, QuotaError } from "@/lib/server/quota/client";
import { quotaRequestKey } from "@/lib/server/quota/request";
import { scoreConversation } from "@/lib/scoring/scoring-service";
import { inputSchema, ieltsScoringUnits, runIeltsScoring } from "@/lib/server/ielts-scoring";
import { exceedsOrdinaryScoringLimits, parseSavedScoringInput } from "@/lib/server/ordinary-scoring";
import { startEvaluation, finishEvaluation, validateTrainingSnapshot, getTraining } from "@/lib/server/training";

/** Only the database snapshot supplied by the claimed evaluation is scored.
 * Browser bodies cannot carry answers, results or an owner identity here. */
export async function evaluateSavedTraining(request: Request, id: string): Promise<Response> {
  try {
    const body = await readAuthJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)
      || Object.keys(body).some((key) => key !== "expectedVersion")
      || !Number.isSafeInteger((body as Record<string, unknown>).expectedVersion)
      || Number((body as Record<string, unknown>).expectedVersion) < 1
      || !request.headers.has("idempotency-key")) {
      throw new AuthError(400, "TRAINING_INVALID_REQUEST", "评分请求无效。", false);
    }
    const identity = await currentStoredIdentity(request);
    const key = quotaRequestKey(request);
    const saved = await getTraining(identity, id);
    const started = await startEvaluation(identity, id, key, Number((body as Record<string, unknown>).expectedVersion), {
      rubricVersion: saved.session.mode === "ielts" ? "ielts-speaking-practice-v5" : "ordinary-r1",
      promptVersion: saved.session.mode === "ielts" ? "ielts-v5" : saved.session.mode === "defense" ? "ordinary-defense-v03" : "ordinary-v02",
      modelVersion: process.env.DEEPSEEK_MODEL || "deepseek-flash",
    });
    if (!started.execute || !started.token) {
      return authResponse(started.detail, started.evaluation.status === "pending" ? 202 : 200);
    }
    const snapshot = validateTrainingSnapshot(started.detail.snapshot);
    const evaluationId = String(started.evaluation.id);
    let result: Record<string, unknown> | undefined;
    let errorCode: string | undefined;
    try {
      const isIelts = snapshot.mode === "ielts";
      const background=started.detail.session.background_snapshot as BackgroundSnapshot|undefined;
      if(background){snapshot.turns=snapshot.turns.map(turn=>({...turn,question:cleanBackgroundText(turn.question),answer:cleanBackgroundText(turn.answer||''),...(turn.deliveryObservation?{deliveryObservation:{...turn.deliveryObservation,rawTranscript:cleanBackgroundText(turn.deliveryObservation.rawTranscript),...(turn.deliveryObservation.timing?{timing:{...turn.deliveryObservation.timing,...(turn.deliveryObservation.timing.segments?{segments:turn.deliveryObservation.timing.segments.map(segment=>({...segment,text:cleanBackgroundText(segment.text)}))}:{})}}:{})}}:{})}));}
      const first = snapshot.turns[0];
      const ordinary = isIelts ? null : parseSavedScoringInput({
        ...snapshot, ...first, turns: snapshot.turns,
      });
      // Acoustic claims submitted by a browser are not a trusted provider result.
      // Persisted IELTS text is assessable; pronunciation remains unavailable
      // until a server-issued acoustic evidence reference is implemented.
      const ielts = isIelts ? inputSchema.safeParse({ turns: snapshot.turns.map((turn) => ({
        ...turn, rawTranscript: turn.deliveryObservation?.rawTranscript || turn.answer, soe: null,
      })) }) : null;
      if (!process.env.DEEPSEEK_API_KEY) {
        errorCode = "EVALUATION_NOT_CONFIGURED";
      } else if ((!isIelts && !ordinary) || (isIelts && !ielts?.success)) {
        errorCode = !isIelts && exceedsOrdinaryScoringLimits({
          ...snapshot, ...first, turns: snapshot.turns,
        }) ? "EVALUATION_MATERIAL_TOO_LONG" : "EVALUATION_INVALID_MATERIAL";
      } else {
        result = await executePaid({ actor: { kind: "user", id: identity.user.id }, kind: "model",
          idempotencyKey: key,
          units: isIelts && ielts?.success ? ieltsScoringUnits(ielts.data) : 1,
          request: { path: `/api/training-sessions/${id}/evaluation`, evaluationId, snapshot },
          run: async () => {
            const signal = AbortSignal.timeout(110_000);
            if (isIelts && ielts?.success) {
              const response = await runIeltsScoring(ielts.data, signal);
              if (!response.ok) throw new Error("Evaluation result unknown");
              return await response.json() as Record<string, unknown>;
            }
            // Match the legacy HTTP boundary: optional undefined fields are omitted
            // before the strict encrypted quota cache accepts the JSON result.
            const scored=await scoreConversation(ordinary!,signal);
            return await Response.json({...scored,...(background?{backgroundConsistency:observeBackgroundConsistency(background,started.detail.turns)}:{})}).json() as Record<string,unknown>;
          },
        });
      }
    } catch (error) {
      // Only failures known to precede upstream execution permit a new request.
      errorCode = error instanceof QuotaError && ["QUOTA_EXCEEDED", "QUOTA_NOT_EXECUTED", "QUOTA_PREVIEW_BUDGET"].includes(error.code)
        ? error.code : "EVALUATION_UNKNOWN";
    }
    const detail = await finishEvaluation(identity, id, evaluationId, started.token,
      errorCode ? { errorCode } : { result });
    return authResponse(detail);
  } catch (error) { return authFailure(error); }
}

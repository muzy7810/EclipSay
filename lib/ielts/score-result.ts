import { z } from "zod";

const band = z.number().finite().min(1).max(9).refine((value) => Number.isInteger(value * 2));
const criterion = z.object({ band, reason: z.string().min(1).max(2000) });
/** Validate both network and cache boundaries before rendering score fields. */
export const ieltsScoreSchema = z.object({
  fluencyCoherence: criterion,
  lexicalResource: criterion,
  grammaticalRangeAccuracy: criterion,
  pronunciation: criterion.extend({ band: band.nullable() }),
  overallBand: band.nullable(),
  summary: z.string().max(3000),
  nextStep: z.string().max(3000),
  beta: z.literal(true),
});
export type IeltsScore = z.infer<typeof ieltsScoreSchema>;

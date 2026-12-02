import { z } from "zod";

/** The emails in a sequence, in order, each with the wait (in days) before it. */
export const stepsSchema = z
  .array(z.object({ templateId: z.string().uuid(), delayDays: z.number().int().min(0).max(120) }))
  .min(1)
  .max(8);

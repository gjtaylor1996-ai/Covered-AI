// CRM labels and lists. No database access here, so the admin pages (client
// components) can import them directly.

export type CrmStageKey =
  | "prospect" | "contacted" | "in_conversation" | "signed_up" | "onboarded"
  | "payment_started" | "first_shift_posted" | "first_shift_completed" | "partnered" | "not_a_fit";

export const STAGES: CrmStageKey[] = [
  "prospect", "contacted", "in_conversation", "signed_up", "onboarded",
  "payment_started", "first_shift_posted", "first_shift_completed", "partnered", "not_a_fit",
];

export const STAGE_LABELS: Record<CrmStageKey, string> = {
  prospect: "Prospect",
  contacted: "Contacted",
  in_conversation: "In conversation",
  signed_up: "Signed up",
  onboarded: "Onboarded",
  payment_started: "Payment started",
  first_shift_posted: "First shift posted",
  first_shift_completed: "First shift completed",
  partnered: "Partnered",
  not_a_fit: "Not a fit",
};

/** Stages for outreach: ones an admin sets by hand. The rest follow what a venue does in the app. */
export const OUTREACH_STAGES: CrmStageKey[] = ["prospect", "contacted", "in_conversation", "partnered", "not_a_fit"];

export const LEGAL_FORM_LABELS = {
  unknown: "Not checked",
  limited: "Limited company",
  sole_trader: "Sole trader / partnership",
} as const;
export type LegalFormKey = keyof typeof LEGAL_FORM_LABELS;

export const KIND_LABELS = { venue: "Venue", education: "College" } as const;

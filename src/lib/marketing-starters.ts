import type { AutomationTrigger } from "@prisma/client";
import type { Block } from "@/lib/email-builder";
import { getSiteUrl } from "@/lib/site-url";

// Ready-written emails for each automation trigger. Created switched off;
// an admin reviews the wording before turning any on. Kept factual: no
// promises of shifts, pay or response times.

const steps: Block = {
  type: "steps",
  title: "How it works",
  items: [
    { title: "Post the shift", text: "Role, times and rate, in under a minute." },
    { title: "Pick who turns up", text: "Verified staff, ranked by reliability, distance and experience." },
    { title: "Shift covered", text: "They have two hours to accept. You pay only for shifts you book." },
  ],
};
const replyLine: Block = { type: "text", text: "Questions, or something not working? Just reply to this email." };
const signoff: Block = { type: "signoff", closing: "Thanks,", name: "George Taylor", role: "Co-founder, Covered" };

export function starterSet(): { trigger: AutomationTrigger; delayDays: number; name: string; subject: string; previewText: string; blocks: Block[] }[] {
  const login = `${getSiteUrl()}/login`;
  const button = (label: string): Block => ({ type: "button", label, url: login, style: "amber" });
  return [
    {
      trigger: "venue_onboarding_incomplete", delayDays: 2,
      name: "Venue: finish setting up",
      subject: "Finish setting up {{venue_name}} on Covered",
      previewText: "You're nearly there: a few details and you're ready to post shifts.",
      blocks: [
        { type: "greeting" },
        { type: "text", text: "Thanks for signing up to Covered. You're nearly there: add your venue details and a payment card, and you'll be ready to post shifts whenever you need cover.\n\nEvery step can be skipped and finished later." },
        button("Finish setting up"),
        replyLine, signoff,
      ],
    },
    {
      trigger: "venue_no_shift_posted", delayDays: 3,
      name: "Venue: post your first shift",
      subject: "Ready to post your first shift, {{venue_name}}?",
      previewText: "Post a shift in under a minute and choose from verified staff.",
      blocks: [
        { type: "greeting" },
        { type: "text", text: "Thanks for joining Covered. You haven't posted a shift yet, so here's how it works when you next need cover." },
        steps,
        button("Post a shift"),
        { type: "note", text: "We're an early London pilot, so the number of workers in your area is still growing. You only pay for shifts you book." },
        replyLine, signoff,
      ],
    },
    {
      trigger: "venue_inactive", delayDays: 30,
      name: "Venue: we're here when you need cover",
      subject: "Need cover at {{venue_name}}?",
      previewText: "When you're short-staffed, post a shift in under a minute.",
      blocks: [
        { type: "greeting" },
        { type: "text", text: "It's been a while since you posted a shift on Covered. When you're next short-staffed, post the role, times and rate, and choose from verified staff ranked by how reliably they turn up." },
        button("Post a shift"),
        { type: "text", text: "If something put you off, I'd really like to know. Just reply and tell me." },
        signoff,
      ],
    },
    {
      trigger: "worker_onboarding_incomplete", delayDays: 2,
      name: "Worker: finish your profile",
      subject: "{{first_name}}, finish your Covered profile",
      previewText: "Set your role, availability and how far you'll travel.",
      blocks: [
        { type: "greeting" },
        { type: "text", text: "Thanks for signing up to Covered. Finish your profile (your role, the days you're available and how far you'll travel) so venues can see when you're free.\n\nIt's free for workers: venues pay, not you." },
        button("Finish my profile"),
        replyLine, signoff,
      ],
    },
    {
      trigger: "worker_verification_incomplete", delayDays: 2,
      name: "Worker: verify ID and right to work",
      subject: "{{first_name}}, one step before venues can find you",
      previewText: "Venues only see workers whose ID and right to work are checked.",
      blocks: [
        { type: "greeting" },
        { type: "text", text: "Venues on Covered only see workers whose ID and right to work have been checked. You haven't submitted yours yet, so you won't appear in venue searches.\n\nIt takes a few minutes: scan your ID, then add your right-to-work share code (or your passport details if you're a British or Irish citizen)." },
        button("Finish verification"),
        replyLine, signoff,
      ],
    },
    {
      trigger: "worker_payout_not_connected", delayDays: 3,
      name: "Worker: connect payouts",
      subject: "Connect payouts so you can get paid, {{first_name}}",
      previewText: "Link a bank account so you're paid after every shift.",
      blocks: [
        { type: "greeting" },
        { type: "text", text: "You're verified, so venues can now find you on Covered. Before your first shift, connect a bank account through Stripe so you're paid after every shift you complete." },
        button("Connect payouts"),
        replyLine, signoff,
      ],
    },
  ];
}

import type { Block } from "@/lib/email-builder";

// The starter outreach sequence: your own approved wording (intro, a
// follow-up after 4 days, a final note 9 days later), put into the email
// builder. Follow-ups carry their own subject lines rather than a fake
// "Re:", because each is a separate email, not a reply in a thread. No
// commission rates or founding-venue perks: those terms aren't approved.

const SITE = "https://covered-hospitality.vercel.app";
const signoff: Block = { type: "signoff", closing: "Thanks,", name: "George Taylor", role: "Co-founder, Covered" };

export const STARTER_SEQUENCE = {
  name: "London venue outreach",
  steps: [
    {
      delayDays: 0,
      name: "Outreach 1: intro",
      subject: "Covering your shifts: a London pilot",
      previewText: "A better answer to the Saturday no-show.",
      blocks: [
        { type: "greeting" },
        { type: "opening_line" },
        {
          type: "text",
          text:
            "A no-show on a busy night can cost you the whole service, and a CV or star rating tells you nothing about who actually turns up.\n\n" +
            "I'm George, co-founder of Covered. We're opening a small London pilot of a staffing platform that ranks verified hospitality staff by how reliably they turn up. The ranking comes from real shift history, not a self-written profile, and every worker's ID and right to work is checked before they appear in your search.\n\n" +
            "It's free for workers, and venues only pay for the shifts they book. We're looking for a handful of venues to try it first, and your feedback would shape what we build next.\n\n" +
            `Would you be open to a 15-minute call this week, or I can send a short walkthrough if you prefer? You can also see it at [covered-hospitality.vercel.app](${SITE}).`,
        },
        signoff,
        { type: "text", text: "P.S. If this isn't relevant to you, just reply \"no thanks\" and I won't contact you again." },
      ] as Block[],
    },
    {
      delayDays: 4,
      name: "Outreach 2: follow-up",
      subject: "Covering your shifts: a quick follow-up",
      previewText: "Just floating this back to the top of your inbox.",
      blocks: [
        { type: "greeting" },
        {
          type: "text",
          text:
            "Just floating this back to the top of your inbox in case it got buried.\n\n" +
            "In one line: Covered ranks verified hospitality staff by how reliably they turn up, using real shift history, and we're opening a small London pilot. It's free for workers, and venues only pay for the shifts they book.\n\n" +
            "If a quick call isn't convenient, I can send a two-minute walkthrough instead. Just reply \"walkthrough\" and I'll send it over.",
        },
        signoff,
      ] as Block[],
    },
    {
      delayDays: 9,
      name: "Outreach 3: final note",
      subject: "Covering your shifts: my last note",
      previewText: "If the timing isn't right, just say and I won't contact you again.",
      blocks: [
        { type: "greeting" },
        {
          type: "text",
          text:
            "I don't want to clutter your inbox, so this is my last note.\n\n" +
            "If covering last-minute gaps with people you can trust is something {{venue_name}} struggles with, I'd love to show you Covered. If the timing isn't right, no problem at all: reply \"not now\" and I won't contact you again. If it's later in the year, tell me when and I'll get back in touch then.\n\n" +
            "Either way, thanks for reading.",
        },
        { type: "signoff", closing: "", name: "George Taylor", role: "Co-founder, Covered" },
      ] as Block[],
    },
  ],
};

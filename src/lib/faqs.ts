// Public FAQ copy, shown on /faq. Plain text only (it is also published as
// FAQPage structured data), so no markup in the answers.
//
// Keep these answers to what the app really does today. Commission rates,
// pilot perks and guaranteed cover are deliberately not stated: those terms
// are not final. If a rule changes in the app, change the answer here.

export type Faq = { q: string; a: string };
export type FaqAudience = "worker" | "venue";

const BASE: Record<FaqAudience, Faq[]> = {
  worker: [
    {
      q: "Is Covered free for workers?",
      a: "Yes. Workers never pay to use Covered. Venues pay for the shifts they book.",
    },
    {
      q: "What is the Reliability Score?",
      a: "A score built from your real shifts: whether you turn up, whether you are on time, and how much notice you give if you can't make it. Venues see your score, your tier and a short plain-language summary. They don't see your shift history or which other venues you have worked for.",
    },
    {
      q: "Why don't I have a score yet?",
      a: "A score only appears once you have completed 10 shifts, so it is based on enough shifts to be fair. Until then you are shown to venues as new.",
    },
    {
      q: "Can a reference help me?",
      a: "Yes. You can ask someone you have worked for to give a short reference. A person at Covered reviews it, and once it is approved, venues see a reference badge on your profile. They never see who gave it, where you worked or what it said. A reference doesn't change your Reliability Score, which comes only from your shifts on Covered.",
    },
    {
      q: "Can I be guaranteed shifts?",
      a: "No. Covered is an early London pilot and the number of shifts varies by date, area and role. What we can say is that reliable workers rank higher when venues search.",
    },
    {
      q: "What do I need to sign up?",
      a: "You need to be 18 or over and have the right to work in the UK. We check your ID and right to work before your profile is shown to venues.",
    },
    {
      q: "How does a booking work?",
      a: "A venue posts a shift and offers it to someone they pick. You get the offer, accept or decline it, and the shift is confirmed once you accept. Offers have a time limit, so check your notifications.",
    },
    {
      q: "How far will I be asked to travel?",
      a: "You set your own availability and travel radius, and you are not shown shifts outside them.",
    },
    {
      q: "How do I get paid?",
      a: "Once a shift has been completed you are paid automatically through the app. You don't send invoices.",
    },
    {
      q: "What happens if I can't make a shift?",
      a: "Cancel as early as you can. Giving good notice doesn't hurt your score, but cancelling a confirmed shift very close to the start time does count against it.",
    },
    {
      q: "Who sees feedback about me, and who decides if there is a dispute?",
      a: "You see feedback but never who left it. If a shift is disputed, a person at Covered makes the final decision. Your score is worked out from a fixed formula, and nobody can set it by hand.",
    },
  ],
  venue: [
    {
      q: "How does Covered work for a venue?",
      a: "You post a shift, search for verified workers, pick someone and send an offer. They accept, you mark the shift complete afterwards, and payment goes through the app.",
    },
    {
      q: "How much does it cost?",
      a: "You only pay for the shifts you book. We are agreeing pilot terms with our first venues, so please get in touch and we will walk you through them rather than quote a figure that may change.",
    },
    {
      q: "How are workers checked?",
      a: "Every worker's ID and right to work are checked before they appear in your search. Roles that need it can also need further checks.",
    },
    {
      q: "What will I see about a worker's reliability?",
      a: "A score built from a worker's real shifts: attendance, punctuality and the notice they give. You see the score, the tier and a short summary. For privacy, you don't see a worker's raw shift log or which other venues they have worked for.",
    },
    {
      q: "Why is a worker marked as new?",
      a: "A score only appears after a worker has completed 10 shifts. Until then they are shown as new. Their ID and right to work are still checked, and there is a limit on the value of a shift you can offer to a new worker.",
    },
    {
      q: "What is the reference badge?",
      a: "Workers can ask someone they have worked for to give a reference. A person at Covered reviews it, and once it is approved you see a reference badge on that worker's profile. You never see who gave it, where they worked or what it said. It is separate from the Reliability Score, which comes only from shifts on Covered.",
    },
    {
      q: "Can you guarantee cover for a date?",
      a: "No. Covered is an early London pilot and availability varies by date, area and role. When you search, the most reliable workers rank first.",
    },
    {
      q: "How quickly do workers respond?",
      a: "Offers have a time limit, currently two hours to accept. If it runs out, you can offer the shift to someone else.",
    },
    {
      q: "What if a worker doesn't turn up, or there is a problem?",
      a: "You can raise a dispute from your shifts. Disputes are decided by a person at Covered, not automatically.",
    },
    {
      q: "Can I hire someone permanently?",
      a: "Yes. If you want to take on a worker you have booked, there are two options: a one-off conversion fee, or an extended-hire period instead. We always show you both.",
    },
  ],
};

/**
 * The answers shown today. When 16 and 17 year olds are switched on
 * (ALLOW_UNDER_18), the age answer changes and two under-18 answers are added,
 * so this page always matches what the app lets people do.
 */
export function getFaqs(young: boolean): Record<FaqAudience, Faq[]> {
  if (!young) return BASE;
  const worker = BASE.worker.flatMap((f) => {
    if (f.q === "What do I need to sign up?") {
      return [
        {
          q: f.q,
          a: "You need to be 16 or over and have the right to work in the UK. If you are 16 or 17 you also need to have reached school leaving age. We check your ID and right to work before your profile is shown to venues.",
        },
        {
          q: "I'm 16 or 17. What is different for me?",
          a: "Only some roles are open to you, and only daytime and evening shifts, with limits on how long and how often you work, so you stay within the law. Venues are told you are 16 or 17, not your date of birth. Covered doesn't give a Reliability Score to anyone under 18: yours starts building from your 18th birthday.",
        },
      ];
    }
    if (f.q === "Why don't I have a score yet?") return [{ q: f.q, a: f.a + " If you are under 18, your score starts building from your 18th birthday." }];
    return [f];
  });
  const venue = BASE.venue.flatMap((f) =>
    f.q === "How are workers checked?"
      ? [
          f,
          {
            q: "Can I book 16 and 17 year olds?",
            a: "Yes, for some roles and daytime or evening shifts only, within the legal limits on hours and rest, and never behind a bar. Before you offer a shift to a 16 or 17 year old you confirm a short checklist: you have assessed the risks, a named adult will supervise them for the whole shift, they will get their breaks, and the shift fits within their other work and study. You are told they are 16 or 17, not their date of birth, and they don't have a Reliability Score.",
          },
        ]
      : [f]
  );
  return { worker, venue };
}

export const FAQ_CONTACT_EMAIL = "info@coveredhouse.co.uk";

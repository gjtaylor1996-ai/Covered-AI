import type { Metadata } from "next";
import { FAQS, type FaqAudience } from "@/lib/faqs";
import { FaqView } from "./faq-view";

export const metadata: Metadata = {
  title: "FAQs | Covered",
  description:
    "Answers for hospitality workers and venues: the Reliability Score, verification, how booking and payment work, and what to expect from the early London pilot.",
};

export default function FaqPage({ searchParams }: { searchParams: { for?: string } }) {
  const initial: FaqAudience = searchParams.for === "venue" ? "venue" : "worker";

  // Both audiences are published as structured data so search engines can show the answers.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [...FAQS.worker, ...FAQS.venue].map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <FaqView initial={initial} />
    </>
  );
}

import { db } from "@/lib/db";
import { filterToWhere, type CompanyFilter } from "@/lib/crm";

/**
 * Recipients for a newsletter from a saved CRM list: the email contacts of
 * every company the list currently matches, with the company's name and
 * outreach first line. Left out on purpose:
 *   - sole traders and partnerships (UK email rules need their consent first)
 *   - companies marked "not a fit"
 * Anyone unsubscribed, bounced or marked do-not-email is caught later, when
 * the recipients are added (addRecipients) and again at send time.
 */
export async function fetchCrmListRecipients(listId: string) {
  const list = await db.crmList.findUnique({ where: { id: listId } });
  if (!list) return null;
  const base = filterToWhere(list.filter as CompanyFilter);
  const companies = await db.crmCompany.findMany({
    where: { AND: [base, { legalForm: { not: "sole_trader" } }, { stage: { not: "not_a_fit" } }] },
    select: { name: true, firstLine: true, contacts: { select: { email: true, id: true } } },
  });
  const skipped = await db.crmCompany.count({
    where: { AND: [base, { OR: [{ legalForm: "sole_trader" }, { stage: "not_a_fit" }] }] },
  });
  const rows = companies.flatMap((c) =>
    c.contacts.map((ct) => ({ email: ct.email, venueName: c.name, firstLine: c.firstLine, hubspotContactId: null as string | null }))
  );
  return { name: list.name, rows, skippedCompanies: skipped };
}

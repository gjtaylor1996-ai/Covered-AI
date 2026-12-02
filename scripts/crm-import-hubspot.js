// Copies everything from HubSpot into Covered's own CRM tables:
//   companies (with the covered_* fields), contacts, email opt-outs and notes.
// Safe to run again: records are matched on their HubSpot id and updated.
// A re-run overwrites CRM edits made to imported records with HubSpot's
// values, so run it once to move across, then stop using HubSpot.
//
// Usage (PowerShell, from the covered-app folder):
//   $env:HUBSPOT_ACCESS_TOKEN="pat-..."; node scripts/crm-import-hubspot.js --dry-run
//   $env:HUBSPOT_ACCESS_TOKEN="pat-..."; node scripts/crm-import-hubspot.js
// Uses DATABASE_URL from .env. Needs the crm_* tables (prisma migrate deploy).

const { PrismaClient } = require("@prisma/client");

try { process.loadEnvFile(); } catch {}
const token = process.env.HUBSPOT_ACCESS_TOKEN;
const dryRun = process.argv.includes("--dry-run");
if (!token) { console.error("Set HUBSPOT_ACCESS_TOKEN first."); process.exit(1); }
const base = process.env.HUBSPOT_API_BASE || "https://api.hubapi.com";
const db = new PrismaClient();

// Say which database this will write to (host only, no password), so it can't be the wrong one by accident.
try { console.log(`Database: ${new URL(process.env.DATABASE_URL).host}\n`); } catch { console.error("DATABASE_URL isn't set."); process.exit(1); }

async function hs(path) {
  const res = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
  if (!res.ok) { const e = new Error(`${path} -> ${res.status}: ${data?.message ?? text}`.slice(0, 300)); e.status = res.status; throw e; }
  return data;
}
async function all(path) {
  const out = []; let after;
  do {
    const sep = path.includes("?") ? "&" : "?";
    const page = await hs(`${path}${sep}limit=100${after ? `&after=${after}` : ""}`);
    out.push(...(page.results ?? []));
    after = page.paging?.next?.after;
  } while (after);
  return out;
}

const COMPANY_PROPS = [
  "name", "domain", "city", "description", "covered_area", "covered_venue_type", "covered_venue_category", "covered_cuisine",
  "covered_first_line", "covered_fit_tier", "covered_rank", "covered_stage", "covered_record_type", "covered_venue_id",
  "covered_edu_type", "covered_edu_provision", "covered_edu_confirmed", "covered_edu_route", "covered_edu_stage",
  "covered_signed_up_at", "covered_shifts_posted", "covered_shifts_completed",
];
const EDU_STAGE = { "To contact": "prospect", Contacted: "contacted", "In conversation": "in_conversation", Partnered: "partnered", "Not a fit": "not_a_fit" };
const VENUE_STAGES = ["prospect", "contacted", "in_conversation", "signed_up", "onboarded", "payment_started", "first_shift_posted", "first_shift_completed", "not_a_fit"];
const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) ? n : null; };

function mapCompany(p) {
  const education = p.covered_record_type === "Education provider";
  let stage = "prospect";
  if (education) stage = EDU_STAGE[p.covered_edu_stage] ?? "prospect";
  else if (VENUE_STAGES.includes(p.covered_stage)) stage = p.covered_stage;
  return {
    name: str(p.name) ?? "(no name)",
    kind: education ? "education" : "venue",
    stage,
    domain: str(p.domain), city: str(p.city), area: str(p.covered_area),
    venueType: str(p.covered_venue_type), venueCategory: str(p.covered_venue_category), cuisine: str(p.covered_cuisine),
    firstLine: str(p.covered_first_line), fitTier: str(p.covered_fit_tier), rank: num(p.covered_rank),
    eduType: str(p.covered_edu_type), eduProvision: str(p.covered_edu_provision), eduConfirmed: str(p.covered_edu_confirmed), eduRoute: str(p.covered_edu_route),
    description: str(p.description),
    venueId: str(p.covered_venue_id),
    shiftsPosted: num(p.covered_shifts_posted) ?? 0, shiftsCompleted: num(p.covered_shifts_completed) ?? 0,
    signedUpAt: p.covered_signed_up_at ? new Date(p.covered_signed_up_at) : null,
  };
}

(async () => {
  console.log(dryRun ? "DRY RUN: nothing will be written.\n" : "Importing from HubSpot...\n");
  const companies = await all(`/crm/v3/objects/companies?properties=${COMPANY_PROPS.join(",")}`);
  const contacts = await all("/crm/v3/objects/contacts?properties=email,firstname,lastname,phone,jobtitle,hs_email_optout&associations=companies");
  let notes = [];
  try {
    notes = await all("/crm/v3/objects/notes?properties=hs_note_body,hs_timestamp&associations=companies,contacts");
  } catch (e) {
    console.log(`(notes not imported: ${e.status === 403 || e.status === 401 ? "the access key can't read notes" : e.message})`);
  }
  console.log(`HubSpot has ${companies.length} companies, ${contacts.length} contacts, ${notes.length} notes.`);
  if (dryRun) {
    const edu = companies.filter((c) => c.properties.covered_record_type === "Education provider").length;
    const linked = companies.filter((c) => c.properties.covered_venue_id).length;
    console.log(`  ${companies.length - edu} venues (${linked} already signed-up app venues), ${edu} colleges.`);
    console.log(`  ${contacts.filter((c) => c.properties.email).length} contacts with an email, ${contacts.filter((c) => c.properties.hs_email_optout === "true").length} opted out.`);
    await db.$disconnect();
    return;
  }

  // Companies
  const idMap = new Map(); // hubspot company id -> CRM company id
  let created = 0, updated = 0;
  for (const c of companies) {
    const m = mapCompany(c.properties);
    const existingByHub = await db.crmCompany.findUnique({ where: { hubspotId: c.id } });
    const existingByVenue = !existingByHub && m.venueId ? await db.crmCompany.findUnique({ where: { venueId: m.venueId } }) : null;
    const existing = existingByHub ?? existingByVenue;
    // A venueId that doesn't match a real app venue would break the link; only keep it if the venue exists.
    let venueId = m.venueId;
    if (venueId && !(await db.venue.findUnique({ where: { id: venueId }, select: { id: true } }))) venueId = null;
    if (venueId) {
      const holder = await db.crmCompany.findUnique({ where: { venueId } });
      if (holder && holder.id !== existing?.id) venueId = null;
    }
    const data = { ...m, venueId, hubspotId: c.id, source: existing?.source ?? "hubspot_import" };
    const row = existing
      ? await db.crmCompany.update({ where: { id: existing.id }, data })
      : await db.crmCompany.create({ data });
    existing ? updated++ : created++;
    idMap.set(c.id, row.id);
  }
  console.log(`Companies: ${created} created, ${updated} updated.`);

  // Contacts and opt-outs
  let cc = 0, optOuts = 0, noEmail = 0;
  const contactMap = new Map();
  for (const ct of contacts) {
    const email = str(ct.properties.email)?.toLowerCase();
    if (!email) { noEmail++; continue; }
    const companyHub = ct.associations?.companies?.results?.[0]?.id;
    const companyId = companyHub ? idMap.get(String(companyHub)) ?? null : null;
    const data = {
      email, companyId, firstName: str(ct.properties.firstname), lastName: str(ct.properties.lastname),
      phone: str(ct.properties.phone), jobTitle: str(ct.properties.jobtitle), hubspotId: ct.id,
    };
    const row = await db.crmContact.upsert({ where: { email }, create: { ...data, source: "hubspot_import" }, update: data });
    contactMap.set(ct.id, row.id);
    cc++;
    if (ct.properties.hs_email_optout === "true") {
      await db.emailSuppression.upsert({ where: { email }, create: { email, reason: "unsubscribed" }, update: {} });
      optOuts++;
    }
  }
  console.log(`Contacts: ${cc} imported (${noEmail} skipped without an email), ${optOuts} opt-outs added to the do-not-email list.`);

  // Notes
  let nn = 0;
  for (const n of notes) {
    const body = str((n.properties.hs_note_body ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1"));
    if (!body) continue;
    const companyId = idMap.get(String(n.associations?.companies?.results?.[0]?.id)) ?? null;
    const contactId = contactMap.get(String(n.associations?.contacts?.results?.[0]?.id)) ?? null;
    if (!companyId && !contactId) continue;
    const already = await db.crmActivity.findFirst({ where: { type: "note", body: `From HubSpot: ${body}`, companyId, contactId } });
    if (already) continue;
    await db.crmActivity.create({
      data: { type: "note", body: `From HubSpot: ${body}`, companyId, contactId, createdAt: n.properties.hs_timestamp ? new Date(n.properties.hs_timestamp) : undefined },
    });
    nn++;
  }
  console.log(`Notes: ${nn} imported.`);

  const totals = await Promise.all([db.crmCompany.count(), db.crmContact.count(), db.crmCompany.count({ where: { kind: "education" } })]);
  console.log(`\nCRM now holds ${totals[0]} companies (${totals[2]} colleges) and ${totals[1]} contacts.`);
  await db.$disconnect();
})().catch(async (e) => { console.error("Import failed:", e.message); await db.$disconnect(); process.exit(1); });

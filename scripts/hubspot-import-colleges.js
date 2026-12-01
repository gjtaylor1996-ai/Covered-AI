// Imports the London hospitality colleges list into HubSpot as companies kept
// SEPARATE from venues: they get Record type = "Education provider" and their
// own stage field (covered_edu_stage). They never touch the venue pipeline
// (covered_stage is left empty). Idempotent: a company with the same name is
// updated, not duplicated. Also tries to create a "Colleges" list in HubSpot.
// Usage: node scripts/hubspot-import-colleges.js <path-to-csv> [--dry-run]
// CSV columns: Institution, Type, Area of London, Campus or site, Hospitality and
// catering provision found, How well confirmed, Website, Best route for outreach,
// Published contact email, Notes. Needs HUBSPOT_ACCESS_TOKEN with
// crm.schemas.companies.write plus companies and contacts read/write.

const fs = require("node:fs");

try {
  process.loadEnvFile();
} catch {}

const token = process.env.HUBSPOT_ACCESS_TOKEN;
const csvPath = process.argv[2];
const dryRun = process.argv.includes("--dry-run");
if (!csvPath) {
  console.error("Usage: node scripts/hubspot-import-colleges.js <csv> [--dry-run]");
  process.exit(1);
}
if (!token && !dryRun) {
  console.error("HUBSPOT_ACCESS_TOKEN is not set.");
  process.exit(1);
}
const base = process.env.HUBSPOT_API_BASE || "https://api.hubapi.com";
const GROUP = "companyinformation";

const EDU_STAGES = ["To contact", "Contacted", "In conversation", "Partnered", "Not a fit"];
const PROPERTIES = [
  {
    name: "covered_record_type", label: "Record type", type: "enumeration", fieldType: "select",
    options: ["Venue", "Education provider"].map((v, i) => ({ value: v, label: v, displayOrder: i })),
  },
  { name: "covered_edu_type", label: "Education provider type", type: "string", fieldType: "text" },
  { name: "covered_edu_provision", label: "Hospitality and catering provision", type: "string", fieldType: "textarea" },
  { name: "covered_edu_confirmed", label: "How well confirmed", type: "string", fieldType: "text" },
  { name: "covered_edu_route", label: "Best route for outreach", type: "string", fieldType: "textarea" },
  {
    name: "covered_edu_stage", label: "Education outreach stage", type: "enumeration", fieldType: "select",
    options: EDU_STAGES.map((v, i) => ({ value: v, label: v, displayOrder: i })),
  },
];

// Minimal RFC 4180 parser.
function parseCsv(text) {
  const rows = []; let row = []; let field = ""; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(field); rows.push(row); row = []; field = ""; }
    else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const domainOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return null; } };

async function hs(method, path, body, okStatuses = []) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
  if (!res.ok && !okStatuses.includes(res.status)) throw new Error(`${method} ${path} -> ${res.status}: ${data?.message ?? text}`);
  return { status: res.status, data };
}

async function ensureProperties() {
  for (const prop of PROPERTIES) {
    const r = await hs("POST", "/crm/v3/properties/companies", { ...prop, groupName: GROUP }, [409]);
    console.log(r.status === 409 ? "exists  " : "created ", prop.name);
  }
}

async function ensureList() {
  // A dynamic list of all education providers. Needs the crm.lists scopes; skipped quietly if the token lacks them.
  try {
    const r = await hs("POST", "/crm/v3/lists", {
      name: "Covered: London hospitality colleges",
      objectTypeId: "0-2",
      processingType: "DYNAMIC",
      filterBranch: {
        filterBranchType: "OR",
        filters: [],
        filterBranches: [{
          filterBranchType: "AND",
          filters: [{ filterType: "PROPERTY", property: "covered_record_type", operation: { operationType: "ENUMERATION", operator: "IS_ANY_OF", values: ["Education provider"] } }],
          filterBranches: [],
        }],
      },
    }, [400, 403, 409]);
    if (r.status === 200 || r.status === 201) console.log("created list: Covered: London hospitality colleges");
    else console.log(`list not created (${r.status}): ${r.data?.message ?? ""}. Use a Companies filter on Record type instead.`);
  } catch (e) {
    console.log("list not created:", e.message);
  }
}

async function main() {
  const rows = parseCsv(fs.readFileSync(csvPath, "utf8").replace(/^﻿/, ""));
  const header = rows.shift();
  const col = (name) => header.findIndex((h) => h.trim().toLowerCase().startsWith(name.toLowerCase()));
  const idx = {
    name: col("Institution"), type: col("Type"), area: col("Area of London"), site: col("Campus"),
    provision: col("Hospitality and catering"), confirmed: col("How well confirmed"), website: col("Website"),
    route: col("Best route"), email: col("Published contact email"), notes: col("Notes"),
  };
  for (const [k, v] of Object.entries(idx)) if (v === -1) throw new Error(`CSV is missing a "${k}" column`);

  if (!dryRun) await ensureProperties();

  let created = 0, updated = 0, contacts = 0;
  const usedDomains = new Set(); // colleges in one group share a website: keep the domain on the first only, so HubSpot does not flag duplicates
  for (const r of rows) {
    const name = r[idx.name].trim();
    if (!name) continue;
    const description = [r[idx.site].trim() && `Campus or site: ${r[idx.site].trim()}`, r[idx.notes].trim() && `Notes: ${r[idx.notes].trim()}`].filter(Boolean).join("\n");
    const props = {
      name, city: "London",
      domain: domainOf(r[idx.website].trim()) || undefined,
      covered_record_type: "Education provider",
      covered_edu_type: r[idx.type].trim() || undefined,
      covered_area: r[idx.area].trim() || undefined,
      covered_edu_provision: r[idx.provision].trim() || undefined,
      covered_edu_confirmed: r[idx.confirmed].trim() || undefined,
      covered_edu_route: r[idx.route].trim() || undefined,
      description: description || undefined,
    };
    if (props.domain && usedDomains.has(props.domain)) props.domain = undefined;
    if (props.domain) usedDomains.add(props.domain);
    Object.keys(props).forEach((k) => props[k] === undefined && delete props[k]);
    const emails = r[idx.email].split(/[;,]/).map((e) => e.trim()).filter((e) => e.includes("@"));

    if (dryRun) { console.log("would import", name, "|", props.domain ?? "no domain", "|", emails.length ? emails.join(", ") : "no email"); continue; }

    const found = await hs("POST", "/crm/v3/objects/companies/search", {
      filterGroups: [{ filters: [{ propertyName: "name", operator: "EQ", value: name }] }],
      properties: ["covered_record_type", "covered_venue_id", "covered_edu_stage"], limit: 1,
    });
    const existing = found.data.results[0];
    let companyId;
    if (existing) {
      if (existing.properties.covered_venue_id) { console.log("skipped (is a signed-up venue):", name); continue; }
      companyId = existing.id;
      // never overwrite a stage someone has already moved on
      const update = { ...props, ...(existing.properties.covered_edu_stage ? {} : { covered_edu_stage: "To contact" }) };
      await hs("PATCH", `/crm/v3/objects/companies/${companyId}`, { properties: update });
      updated += 1;
    } else {
      companyId = (await hs("POST", "/crm/v3/objects/companies", { properties: { ...props, covered_edu_stage: "To contact" } })).data.id;
      created += 1;
    }
    for (const email of emails) {
      const cp = { email, company: name };
      const patched = await hs("PATCH", `/crm/v3/objects/contacts/${encodeURIComponent(email)}?idProperty=email`, { properties: cp }, [404]);
      const contactId = patched.status === 404 ? (await hs("POST", "/crm/v3/objects/contacts", { properties: cp })).data.id : patched.data.id;
      await hs("PUT", `/crm/v4/objects/contacts/${contactId}/associations/default/companies/${companyId}`);
      contacts += 1;
    }
  }

  if (!dryRun) {
    await ensureList();
    console.log(`Done: ${created} created, ${updated} updated, ${contacts} contacts linked.`);
  } else {
    console.log(`Dry run: ${rows.length} institutions parsed.`);
  }
}

main().catch((err) => { console.error(err.message); process.exit(1); });

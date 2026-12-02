"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MarketingNav } from "../../marketing-nav";
import { BLOCK_LABELS, PLACEHOLDERS, compileEmail, newBlock, type Block } from "@/lib/email-builder";
import { CONTACT_EMAIL } from "@/lib/contact";

const SITE = "https://covered-hospitality.vercel.app";
const APP_LINKS = [
  { label: "Log in (venues and workers land on their dashboard)", url: `${SITE}/login` },
  { label: "Venue sign-up", url: `${SITE}/signup?role=venue` },
  { label: "Worker sign-up", url: `${SITE}/signup` },
  { label: "Home page", url: `${SITE}/` },
];

/** Fills placeholders with sample values for the preview. */
function sample(html: string, as: "venue" | "worker"): string {
  const greeting = as === "worker" ? "Hi Sam," : "Hi team at The Example Arms,";
  return html
    .split("{{greeting}}").join(greeting)
    .split("{{venue_greeting}}").join(greeting)
    .split("{{first_name}}").join(as === "worker" ? "Sam" : "there")
    .split("{{venue_name}}").join("The Example Arms")
    .split("{{first_line_paragraph}}").join("")
    .split("{{postal_address}}").join("[your postal address]")
    .split("{{unsubscribe_url}}").join("#");
}

export default function TemplateEditorPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [loaded, setLoaded] = useState(false);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [previewText, setPreviewText] = useState("");
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [html, setHtml] = useState("");
  const [usedBy, setUsedBy] = useState<{ id: string; name: string; enabled: boolean }[]>([]);
  const [sendingConfigured, setSendingConfigured] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [as, setAs] = useState<"venue" | "worker">("venue");
  const [testEmail, setTestEmail] = useState("");
  const [addType, setAddType] = useState<Block["type"]>("text");

  useEffect(() => {
    (async () => {
      const res = await fetch(`/api/admin/marketing/templates/${params.id}`);
      if (!res.ok) return setError(res.status === 404 ? "Email not found." : "Could not load — are you logged in as an admin?");
      const b = await res.json();
      setName(b.template.name);
      setSubject(b.template.subject);
      setPreviewText(b.template.previewText ?? "");
      setBlocks(b.template.blocks ?? null);
      setHtml(b.template.html ?? "");
      setUsedBy(b.automations);
      setSendingConfigured(b.sendingConfigured);
      setLoaded(true);
    })();
  }, [params.id]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const preview = useMemo(() => {
    const raw = blocks ? compileEmail(blocks, { previewText, contactEmail: CONTACT_EMAIL, siteUrl: SITE }) : html;
    return sample(raw, as);
  }, [blocks, html, previewText, as]);

  const change = <T,>(setter: (v: T) => void) => (v: T) => { setter(v); setDirty(true); setNotice(null); };
  const updateBlock = (i: number, patch: Partial<Block>) => {
    setBlocks((bs) => (bs ? bs.map((b, j) => (j === i ? ({ ...b, ...patch } as Block) : b)) : bs));
    setDirty(true);
    setNotice(null);
  };
  const move = (i: number, d: -1 | 1) => {
    setBlocks((bs) => {
      if (!bs) return bs;
      const j = i + d;
      if (j < 0 || j >= bs.length) return bs;
      const copy = [...bs];
      [copy[i], copy[j]] = [copy[j]!, copy[i]!];
      return copy;
    });
    setDirty(true);
  };
  const remove = (i: number) => { setBlocks((bs) => (bs ? bs.filter((_, j) => j !== i) : bs)); setDirty(true); };
  const add = () => { setBlocks((bs) => [...(bs ?? []), newBlock(addType)]); setDirty(true); };

  async function save() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/marketing/templates/${params.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, subject, previewText, ...(blocks ? { blocks } : { html }) }),
    });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(b.problems?.join(" ") ?? (b.error === "needs_ops_manager" ? "Only an ops manager or super admin can edit emails." : "Could not save."));
    setDirty(false);
    setNotice(usedBy.length ? "Saved. Automations using this email will send the new version." : "Saved.");
  }

  async function post(body: object) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/marketing/templates/${params.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    return { ok: res.ok, b };
  }

  async function sendTest() {
    if (dirty) await save();
    const { ok, b } = await post({ action: "test", email: testEmail, as });
    if (!ok) return setError(b.error === "sending_not_configured" ? "Sending isn't set up yet: add RESEND_API_KEY and NEWSLETTER_FROM in Vercel." : `Test failed${b.detail ? `: ${b.detail}` : "."}`);
    setNotice(`Test sent to ${testEmail}, as a ${as}.`);
  }

  async function toNewsletter() {
    if (dirty) await save();
    const { ok, b } = await post({ action: "to_newsletter" });
    if (!ok) return setError("Could not create the newsletter.");
    router.push(`/admin/newsletters/${b.campaign.id}`);
  }

  async function del() {
    if (!window.confirm(`Delete "${name}"? This can't be undone.`)) return;
    const res = await fetch(`/api/admin/marketing/templates/${params.id}`, { method: "DELETE" });
    if (res.status === 409) return setError("An automation or sequence uses this email. Choose a different email for it first.");
    if (!res.ok) return setError("Could not delete it.");
    router.push("/admin/marketing/templates");
  }

  return (
    <div className="page" style={{ maxWidth: "1240px" }}>
      <MarketingNav />
      <div className="content">
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {!loaded ? (
          !error && <p className="text-muted">Loading…</p>
        ) : (
          <>
            <div className="card">
              <div className="field"><label>Name (only you see this)</label><input value={name} onChange={(e) => change(setName)(e.target.value)} /></div>
              <div className="field"><label>Subject line</label><input value={subject} onChange={(e) => change(setSubject)(e.target.value)} /></div>
              {blocks && <div className="field" style={{ marginBottom: 0 }}><label>Inbox preview text (optional)</label><input value={previewText} onChange={(e) => change(setPreviewText)(e.target.value)} placeholder="The grey line shown after the subject in most inboxes" /></div>}
              <p className="text-muted" style={{ fontSize: "11.5px", margin: "10px 0 0" }}>
                You can type these anywhere, including the subject: {PLACEHOLDERS.map((p) => <span key={p.token}><code>{p.token}</code> {p.meaning}. </span>)}
              </p>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", margin: "12px 0" }}>
              <button className="btn primary" disabled={busy || !dirty} onClick={save}>{busy ? "Saving…" : dirty ? "Save changes" : "Saved"}</button>
              <button className="btn ghost" disabled={busy} onClick={toNewsletter}>Send as a newsletter…</button>
              {notice && <span className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</span>}
            </div>
            {usedBy.length > 0 && (
              <p className="text-muted" style={{ fontSize: "12.5px", marginTop: 0 }}>
                Used by: {usedBy.map((a) => `${a.name}${a.enabled ? " (on)" : ""}`).join(", ")}
              </p>
            )}

            <div className="builder-grid">
              <div>
                {blocks ? (
                  <>
                    {blocks.map((b, i) => (
                      <div key={i} className="card" style={{ padding: "12px 14px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                          <span className="mono" style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.05em" }}>{BLOCK_LABELS[b.type]}</span>
                          <span style={{ display: "flex", gap: "4px" }}>
                            <button className="btn ghost" title="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                            <button className="btn ghost" title="Move down" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>↓</button>
                            <button className="btn ghost" title="Remove" onClick={() => remove(i)}>✕</button>
                          </span>
                        </div>
                        <BlockFields block={b} onChange={(patch) => updateBlock(i, patch)} />
                      </div>
                    ))}
                    <div className="card" style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                      <select value={addType} onChange={(e) => setAddType(e.target.value as Block["type"])} style={{ width: "auto", flex: "1 1 160px" }}>
                        {Object.entries(BLOCK_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      <button className="btn primary" onClick={add}>+ Add block</button>
                    </div>
                    <p className="text-muted" style={{ fontSize: "11.5px" }}>The logo bar and the footer (contact email, postal address and unsubscribe link) are added automatically.</p>
                  </>
                ) : (
                  <div className="card">
                    <div className="field" style={{ margin: 0 }}>
                      <label>Email HTML</label>
                      <textarea value={html} onChange={(e) => change(setHtml)(e.target.value)} style={{ minHeight: "420px", fontFamily: "'IBM Plex Mono', monospace", fontSize: "11.5px" }} />
                    </div>
                  </div>
                )}

                <div className="card">
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
                    <div className="field" style={{ margin: 0, flex: "1 1 200px" }}>
                      <label>Send a test to</label>
                      <input type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="you@example.com" />
                    </div>
                    <button className="btn ghost" disabled={busy || !testEmail || !sendingConfigured} onClick={sendTest}>Send test as a {as}</button>
                  </div>
                  {!sendingConfigured && <p className="text-muted" style={{ fontSize: "11.5px", margin: "6px 0 0" }}>Test sends need RESEND_API_KEY and NEWSLETTER_FROM set in Vercel.</p>}
                </div>
                <p style={{ marginTop: "18px" }}><button className="dispute-link" onClick={del}>Delete this email</button></p>
              </div>

              <div className="builder-preview">
                <div style={{ display: "flex", gap: "6px", alignItems: "center", marginBottom: "8px" }}>
                  <span className="text-muted" style={{ fontSize: "12px" }}>Preview as:</span>
                  <button className={`btn ${as === "venue" ? "primary" : "ghost"}`} onClick={() => setAs("venue")}>Venue</button>
                  <button className={`btn ${as === "worker" ? "primary" : "ghost"}`} onClick={() => setAs("worker")}>Worker</button>
                </div>
                <div className="text-muted" style={{ fontSize: "12px", marginBottom: "6px" }}>
                  Subject: <strong style={{ color: "var(--ink)" }}>{subject.split("{{first_name}}").join(as === "worker" ? "Sam" : "there").split("{{venue_name}}").join("The Example Arms")}</strong>
                </div>
                <iframe title="Email preview" sandbox="" srcDoc={preview} style={{ width: "100%", height: "820px", border: "1px solid rgba(31,38,35,0.12)", borderRadius: "10px", background: "#fff" }} />
              </div>
            </div>
          </>
        )}
      </div>
      <style>{`
        .builder-grid { display: grid; grid-template-columns: minmax(0, 1fr) 660px; gap: 16px; align-items: start; }
        .builder-preview { position: sticky; top: 12px; }
        @media (max-width: 1100px) { .builder-grid { grid-template-columns: minmax(0, 1fr); } .builder-preview { position: static; } }
      `}</style>
    </div>
  );
}

function BlockFields({ block: b, onChange }: { block: Block; onChange: (patch: Partial<Block>) => void }) {
  const ta = (value: string, set: (v: string) => void, rows = 4) => (
    <textarea value={value} rows={rows} onChange={(e) => set(e.target.value)} style={{ minHeight: `${rows * 22}px` }} />
  );
  switch (b.type) {
    case "heading":
      return <input value={b.text} onChange={(e) => onChange({ text: e.target.value })} />;
    case "text":
      return (
        <>
          {ta(b.text, (text) => onChange({ text }), 5)}
          <p className="text-muted" style={{ fontSize: "11px", margin: "4px 0 0" }}>Blank line = new paragraph · **bold** · [link text](https://…)</p>
        </>
      );
    case "opening_line":
      return <p className="text-muted" style={{ fontSize: "12.5px", margin: 0 }}>The company&apos;s personal outreach line from the CRM (for example &quot;Loved the new Sunday roast menu&quot;). Shows nothing if a company has none, so place it right after the greeting.</p>;
    case "greeting":
      return <p className="text-muted" style={{ fontSize: "12.5px", margin: 0 }}>Shows &quot;Hi Sam,&quot; to workers and &quot;Hi team at [venue],&quot; to venues.</p>;
    case "button":
      return (
        <div style={{ display: "grid", gap: "6px" }}>
          <input value={b.label} onChange={(e) => onChange({ label: e.target.value })} placeholder="Button text" />
          <input value={b.url} onChange={(e) => onChange({ url: e.target.value })} placeholder="https://…" list="app-links" />
          <datalist id="app-links">{APP_LINKS.map((l) => <option key={l.url} value={l.url}>{l.label}</option>)}</datalist>
          <select value={b.style} onChange={(e) => onChange({ style: e.target.value as "amber" | "dark" })}>
            <option value="amber">Amber button</option>
            <option value="dark">Dark button</option>
          </select>
        </div>
      );
    case "image":
      return (
        <div style={{ display: "grid", gap: "6px" }}>
          <input value={b.url} onChange={(e) => onChange({ url: e.target.value })} placeholder="Image address (https://…, must be public)" />
          <input value={b.alt} onChange={(e) => onChange({ alt: e.target.value })} placeholder="Description (shown if images are off)" />
          <input value={b.link ?? ""} onChange={(e) => onChange({ link: e.target.value })} placeholder="Link when clicked (optional)" />
        </div>
      );
    case "steps":
      return (
        <div style={{ display: "grid", gap: "6px" }}>
          <input value={b.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="Title (optional)" />
          {b.items.map((it, i) => (
            <div key={i} style={{ display: "grid", gap: "4px", gridTemplateColumns: "1fr 2fr auto" }}>
              <input value={it.title} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} placeholder={`Step ${i + 1}`} />
              <input value={it.text} onChange={(e) => onChange({ items: b.items.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} placeholder="Detail" />
              <button className="btn ghost" disabled={b.items.length <= 1} onClick={() => onChange({ items: b.items.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          {b.items.length < 4 && <button className="btn ghost" onClick={() => onChange({ items: [...b.items, { title: "", text: "" }] })}>+ Step</button>}
        </div>
      );
    case "offer":
      return (
        <div style={{ display: "grid", gap: "6px" }}>
          <input value={b.eyebrow} onChange={(e) => onChange({ eyebrow: e.target.value })} placeholder="Small heading" />
          <input value={b.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="Title" />
          <input value={b.text} onChange={(e) => onChange({ text: e.target.value })} placeholder="Intro line" />
          {ta(b.items.join("\n"), (v) => onChange({ items: v.split("\n") }), 4)}
          <p className="text-muted" style={{ fontSize: "11px", margin: 0 }}>One ticked point per line.</p>
        </div>
      );
    case "note":
      return ta(b.text, (text) => onChange({ text }), 3);
    case "divider":
      return <p className="text-muted" style={{ fontSize: "12.5px", margin: 0 }}>A thin line.</p>;
    case "signoff":
      return (
        <div style={{ display: "grid", gap: "6px", gridTemplateColumns: "1fr 1fr 1fr" }}>
          <input value={b.closing} onChange={(e) => onChange({ closing: e.target.value })} placeholder="Thanks," />
          <input value={b.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Name" />
          <input value={b.role} onChange={(e) => onChange({ role: e.target.value })} placeholder="Role" />
        </div>
      );
  }
}

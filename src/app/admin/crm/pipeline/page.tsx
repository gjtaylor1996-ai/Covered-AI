"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CrmNav } from "../crm-ui";
import { LEGAL_FORM_LABELS, OUTREACH_STAGES, STAGE_LABELS, type CrmStageKey, type LegalFormKey } from "@/lib/crm-constants";

interface Card {
  id: string; name: string; area: string | null; venueType: string | null; fitTier: string | null; legalForm: LegalFormKey;
  venueId: string | null; contacts: number; openTasks: number; overdueTasks: number;
}
interface Column { stage: CrmStageKey; count: number; cards: Card[] }
interface Filters { search: string; area: string; venueType: string; fitTier: string; legalForm: string }
const EMPTY: Filters = { search: "", area: "", venueType: "", fitTier: "", legalForm: "" };

/** Stages a venue reaches by using Covered: nobody drags a card into these. */
const AUTOMATIC: CrmStageKey[] = ["signed_up", "onboarded", "payment_started", "first_shift_posted", "first_shift_completed"];

function query(kind: string, f: Filters, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ kind, ...extra });
  Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
  return p.toString();
}

export default function PipelinePage() {
  const [kind, setKind] = useState<"venue" | "education">("venue");
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [columns, setColumns] = useState<Column[] | null>(null);
  const [options, setOptions] = useState<{ areas: string[]; venueTypes: string[]; fitTiers: string[] }>({ areas: [], venueTypes: [], fitTiers: [] });
  const [dragging, setDragging] = useState<{ id: string; from: CrmStageKey } | null>(null);
  const [over, setOver] = useState<CrmStageKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/admin/crm/pipeline?${query(kind, applied)}`);
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    setColumns((await res.json()).columns);
  }, [kind, applied]);
  useEffect(() => { setColumns(null); load(); }, [load]);

  useEffect(() => {
    fetch("/api/admin/crm/companies?page=1").then((r) => (r.ok ? r.json() : null)).then((b) => b?.options && setOptions(b.options));
  }, []);

  async function move(id: string, from: CrmStageKey, to: CrmStageKey) {
    if (from === to || !columns) return;
    setNotice(null); setError(null);
    const previous = columns;
    // Move the card on screen straight away; put it back if the save fails.
    const card = columns.find((c) => c.stage === from)?.cards.find((c) => c.id === id);
    if (!card) return;
    setColumns(columns.map((c) =>
      c.stage === from ? { ...c, count: c.count - 1, cards: c.cards.filter((x) => x.id !== id) }
      : c.stage === to ? { ...c, count: c.count + 1, cards: [card, ...c.cards] } : c));
    const res = await fetch(`/api/admin/crm/companies/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ stage: to }) });
    if (!res.ok) {
      setColumns(previous);
      const b = await res.json().catch(() => ({}));
      setError(res.status === 403 ? "Only an ops manager or super admin can move companies."
        : b.error === "follows_app" ? "That venue is on Covered, so its stage follows what it does in the app."
        : b.error === "app_stage" ? "Venues reach that stage by using Covered, so it can't be set by hand."
        : "Could not move it.");
      return;
    }
    setNotice(`Moved ${card.name} to ${STAGE_LABELS[to]}.`);
  }

  async function more(stage: CrmStageKey) {
    const col = columns?.find((c) => c.stage === stage);
    if (!col) return;
    const res = await fetch(`/api/admin/crm/pipeline?${query(kind, applied, { stage, skip: String(col.cards.length) })}`);
    if (!res.ok) return;
    const extra: Column = (await res.json()).columns[0];
    setColumns((cs) => cs && cs.map((c) => (c.stage === stage ? { ...c, count: extra.count, cards: [...c.cards, ...extra.cards.filter((x) => !c.cards.some((y) => y.id === x.id))] } : c)));
  }

  const set = (k: keyof Filters) => (v: string) => setFilters((f) => ({ ...f, [k]: v }));
  const total = columns?.reduce((a, c) => a + c.count, 0) ?? 0;

  return (
    <div className="page" style={{ maxWidth: "1400px" }}>
      <CrmNav />
      <div className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <h1 style={{ fontSize: "22px", margin: 0 }}>Pipeline <span className="text-muted" style={{ fontSize: "14px", fontWeight: 400 }}>{columns ? `(${total})` : ""}</span></h1>
          <div style={{ display: "flex", gap: "6px" }}>
            <button className={`btn ${kind === "venue" ? "primary" : "ghost"}`} onClick={() => setKind("venue")}>Venues</button>
            <button className={`btn ${kind === "education" ? "primary" : "ghost"}`} onClick={() => setKind("education")}>Colleges</button>
          </div>
        </div>
        <p className="text-muted" style={{ fontSize: "12.5px" }}>
          Drag a company to the next stage, or use its &quot;Move to…&quot; menu. Stages marked automatic fill themselves as venues use Covered, so you can&apos;t move cards into or out of them.
        </p>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}

        <form className="card" onSubmit={(e) => { e.preventDefault(); setApplied({ ...filters }); }}>
          <div style={{ display: "grid", gap: "8px", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <input placeholder="Search name, area, email…" value={filters.search} onChange={(e) => set("search")(e.target.value)} style={{ gridColumn: "span 2" }} />
            <select value={filters.area} onChange={(e) => set("area")(e.target.value)}><option value="">Any area</option>{options.areas.map((a) => <option key={a}>{a}</option>)}</select>
            {kind === "venue" && <select value={filters.venueType} onChange={(e) => set("venueType")(e.target.value)}><option value="">Any venue type</option>{options.venueTypes.map((a) => <option key={a}>{a}</option>)}</select>}
            <select value={filters.fitTier} onChange={(e) => set("fitTier")(e.target.value)}><option value="">Any fit</option>{options.fitTiers.map((a) => <option key={a}>{a}</option>)}</select>
            <select value={filters.legalForm} onChange={(e) => set("legalForm")(e.target.value)}><option value="">Any company type</option>{Object.entries(LEGAL_FORM_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </div>
          <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
            <button className="btn primary">Apply</button>
            <button type="button" className="btn ghost" onClick={() => { setFilters(EMPTY); setApplied(EMPTY); }}>Clear</button>
          </div>
        </form>

        {columns === null ? (
          !error && <p className="text-muted">Loading…</p>
        ) : (
          <div className="board" role="list">
            {columns.map((col) => {
              const automatic = AUTOMATIC.includes(col.stage);
              const droppable = !automatic && dragging !== null && dragging.from !== col.stage;
              return (
                <div
                  key={col.stage}
                  role="listitem"
                  aria-label={`${STAGE_LABELS[col.stage]}, ${col.count} companies`}
                  className={`board-col${automatic ? " auto" : ""}${over === col.stage && droppable ? " over" : ""}`}
                  onDragOver={(e) => { if (droppable) { e.preventDefault(); setOver(col.stage); } }}
                  onDragLeave={() => setOver((o) => (o === col.stage ? null : o))}
                  onDrop={(e) => { e.preventDefault(); setOver(null); if (droppable && dragging) move(dragging.id, dragging.from, col.stage); setDragging(null); }}
                >
                  <div className="board-col-head">
                    <span>{STAGE_LABELS[col.stage]}</span>
                    <span className="board-count">{col.count}</span>
                  </div>
                  {automatic && <div className="text-muted" style={{ fontSize: "10.5px", margin: "-4px 0 8px" }}>Automatic: follows the app</div>}
                  {col.cards.map((c) => {
                    const canMove = !c.venueId && !automatic;
                    return (
                      <div
                        key={c.id}
                        className="board-card"
                        draggable={canMove}
                        onDragStart={(e) => { if (!canMove) return; e.dataTransfer.setData("text/plain", c.id); e.dataTransfer.effectAllowed = "move"; setDragging({ id: c.id, from: col.stage }); }}
                        onDragEnd={() => { setDragging(null); setOver(null); }}
                        style={{ cursor: canMove ? "grab" : "default", opacity: dragging?.id === c.id ? 0.4 : 1 }}
                      >
                        <Link href={`/admin/crm/companies/${c.id}`} style={{ fontWeight: 600, fontSize: "13px" }} draggable={false}>{c.name}</Link>
                        <div className="text-muted" style={{ fontSize: "11.5px", marginTop: "2px" }}>{[c.area, c.venueType].filter(Boolean).join(" · ")}</div>
                        <div style={{ display: "flex", gap: "4px", flexWrap: "wrap", marginTop: "6px" }}>
                          {c.fitTier && <span className="badge pending" style={{ marginTop: 0 }}>fit {c.fitTier}</span>}
                          {c.legalForm === "sole_trader" && <span className="badge rejected" style={{ marginTop: 0 }}>sole trader</span>}
                          {c.contacts === 0 && <span className="badge rejected" style={{ marginTop: 0 }}>no email</span>}
                          {c.overdueTasks > 0 ? <span className="badge rejected" style={{ marginTop: 0 }}>{c.overdueTasks} overdue</span>
                            : c.openTasks > 0 ? <span className="badge confirmed" style={{ marginTop: 0 }}>{c.openTasks} task{c.openTasks === 1 ? "" : "s"}</span> : null}
                        </div>
                        {canMove && (
                          <select
                            value="" aria-label={`Move ${c.name} to another stage`}
                            onChange={(e) => e.target.value && move(c.id, col.stage, e.target.value as CrmStageKey)}
                            style={{ marginTop: "8px", padding: "3px 6px", fontSize: "11.5px" }}
                          >
                            <option value="">Move to…</option>
                            {OUTREACH_STAGES.filter((s) => s !== col.stage).map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
                          </select>
                        )}
                      </div>
                    );
                  })}
                  {col.cards.length === 0 && <p className="text-muted" style={{ fontSize: "12px", margin: "6px 0" }}>{droppable ? "Drop here" : "Nothing here"}</p>}
                  {col.cards.length < col.count && <button className="btn ghost" style={{ width: "100%", marginTop: "4px" }} onClick={() => more(col.stage)}>Show {Math.min(25, col.count - col.cards.length)} more</button>}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <style>{`
        .board { display: flex; gap: 12px; overflow-x: auto; padding-bottom: 14px; align-items: flex-start; }
        .board-col { flex: 0 0 255px; background: rgba(31,38,35,0.06); border-radius: 12px; padding: 10px; min-height: 120px; border: 2px solid transparent; }
        .board-col.auto { background: rgba(31,38,35,0.03); }
        .board-col.over { border-color: var(--amber, #e19a33); background: rgba(225,154,51,0.12); }
        .board-col-head { display: flex; justify-content: space-between; align-items: center; font-family: IBM Plex Mono, monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 10px; }
        .board-count { background: rgba(31,38,35,0.12); border-radius: 10px; padding: 1px 8px; }
        .board-card { background: var(--card, #fbf9f2); border-radius: 9px; padding: 10px; margin-bottom: 8px; box-shadow: 0 1px 2px rgba(31,38,35,0.12); }
      `}</style>
    </div>
  );
}

// Admin email builder: an email is a list of blocks, compiled into
// email-safe HTML (tables and inline styles, so it renders in Outlook, Gmail
// and Apple Mail) in the Covered design. Pure functions with no server-only
// imports, so the editor can preview live in the browser and the server
// compiles the same way on save.
//
// Text fields support **bold**, [link text](https://url) and blank-line
// paragraphs. Placeholders such as {{greeting}} pass through untouched and
// are filled per recipient at send time.

export type Block =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "greeting" }
  | { type: "opening_line" }
  | { type: "button"; label: string; url: string; style: "amber" | "dark" }
  | { type: "image"; url: string; alt: string; link?: string }
  | { type: "steps"; title: string; items: { title: string; text: string }[] }
  | { type: "offer"; eyebrow: string; title: string; text: string; items: string[] }
  | { type: "note"; text: string }
  | { type: "divider" }
  | { type: "signoff"; closing: string; name: string; role: string };

export const BLOCK_LABELS: Record<Block["type"], string> = {
  heading: "Heading",
  text: "Text",
  greeting: "Greeting (Hi …,)",
  opening_line: "Personal opening line",
  button: "Button",
  image: "Image",
  steps: "Numbered steps",
  offer: "Offer box (dark)",
  note: "Highlighted note",
  divider: "Divider",
  signoff: "Sign-off",
};

export function newBlock(type: Block["type"]): Block {
  switch (type) {
    case "heading": return { type, text: "Your heading" };
    case "text": return { type, text: "Write your message here. Use **bold** and [links](https://covered-hospitality.vercel.app)." };
    case "greeting": return { type };
    case "opening_line": return { type };
    case "button": return { type, label: "Get started", url: "https://covered-hospitality.vercel.app", style: "amber" };
    case "image": return { type, url: "https://covered-hospitality.vercel.app/email/covered-email-hero.png", alt: "Covered" };
    case "steps": return { type, title: "How it works", items: [{ title: "Step one", text: "What happens first." }, { title: "Step two", text: "What happens next." }, { title: "Step three", text: "The result." }] };
    case "offer": return { type, eyebrow: "The London pilot", title: "Be one of our first venues", text: "What you get:", items: ["First benefit", "Second benefit"] };
    case "note": return { type, text: "A short note that stands out." };
    case "divider": return { type };
    case "signoff": return { type, closing: "Thanks,", name: "George Taylor", role: "Founder, Covered" };
  }
}

export const STARTER_BLOCKS: Block[] = [
  { type: "greeting" },
  { type: "text", text: "Write your message here." },
  { type: "button", label: "Open Covered", url: "https://covered-hospitality.vercel.app/login", style: "amber" },
  { type: "signoff", closing: "Thanks,", name: "George Taylor", role: "Founder, Covered" },
];

const C = { ink: "#1f2623", inkSoft: "#3a423e", muted: "#6b7a79", paper: "#e7e1ce", card: "#fbf9f2", amber: "#e19a33", amberDeep: "#9a5f12", box: "#2b3430", grey: "#b9c2bf" };
const FONT = "Arial,Helvetica,sans-serif";
const DISPLAY = "Oswald,'Arial Narrow',Arial,sans-serif";

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Only http(s) and mailto links, so a pasted "javascript:" can't get into an email. */
export function safeUrl(url: string): string {
  const u = url.trim();
  if (/^\{\{[a-z_]+\}\}$/.test(u)) return u; // a placeholder such as {{unsubscribe_url}}
  return /^(https?:\/\/|mailto:)/i.test(u) ? u : "#";
}

/** **bold**, [text](url), and placeholders kept as-is. Everything else escaped. */
function inline(text: string, linkColor: string = C.amberDeep): string {
  let out = esc(text);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    const raw = url.replace(/&amp;/g, "&");
    return `<a href="${esc(safeUrl(raw))}" style="color:${linkColor};">${label}</a>`;
  });
  out = out.replace(/\*\*([^*]+)\*\*/g, `<strong style="color:inherit;">$1</strong>`);
  return out;
}

function paragraphs(text: string, style: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 16px 0;${style}">${inline(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

const row = (inner: string, pad = "18px 40px 8px 40px") =>
  `<tr><td class="pad" style="background:${C.card};padding:${pad};font-family:${FONT};font-size:16px;line-height:26px;color:${C.inkSoft};">${inner}</td></tr>`;

function compileBlock(b: Block): string {
  switch (b.type) {
    case "heading":
      return row(`<div class="h2" style="font-family:${DISPLAY};font-size:28px;line-height:32px;font-weight:700;color:${C.ink};text-transform:uppercase;">${inline(b.text)}</div>`, "26px 40px 4px 40px");
    case "text":
      return row(paragraphs(b.text, ""));
    case "greeting":
      return row(`<p style="margin:0;">{{greeting}}</p>`, "30px 40px 4px 40px");
    case "opening_line":
      // Filled per company with its outreach first line; nothing at all if it has none.
      return `<tr><td class="pad" style="background:${C.card};padding:4px 40px 0 40px;font-family:${FONT};font-size:16px;line-height:26px;color:${C.inkSoft};">{{first_line_paragraph}}</td></tr>`;
    case "button": {
      const amber = b.style !== "dark";
      return row(
        `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:${amber ? C.amber : C.ink};border-radius:6px;"><a href="${esc(safeUrl(b.url))}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:16px;font-weight:700;color:${amber ? C.ink : C.paper};text-decoration:none;">${esc(b.label)}</a></td></tr></table>`,
        "10px 40px 18px 40px"
      );
    }
    case "image": {
      const img = `<img src="${esc(safeUrl(b.url))}" width="520" alt="${esc(b.alt)}" style="display:block;width:100%;max-width:520px;height:auto;border:0;border-radius:8px;">`;
      return row(b.link ? `<a href="${esc(safeUrl(b.link))}">${img}</a>` : img, "12px 40px 12px 40px");
    }
    case "steps": {
      const cells = b.items
        .map((it, i) => {
          const last = i === b.items.length - 1;
          const width = Math.floor(100 / Math.max(1, b.items.length)) - 2;
          return `<td class="stack" width="${width}%" valign="top" style="background:${C.paper};border-radius:10px;padding:18px 16px;font-family:${FONT};">
<div style="width:34px;height:34px;line-height:34px;border-radius:17px;background:${last ? C.amber : C.ink};color:${last ? C.ink : C.amber};text-align:center;font-weight:700;font-size:15px;">${i + 1}</div>
<div style="font-size:15px;font-weight:700;color:${C.ink};padding-top:12px;">${inline(it.title)}</div>
<div style="font-size:14px;line-height:21px;color:${C.inkSoft};padding-top:4px;">${inline(it.text)}</div></td>${last ? "" : `<td class="stack" width="2%" style="font-size:0;line-height:0;height:12px;">&nbsp;</td>`}`;
        })
        .join("");
      return row(
        `${b.title ? `<div class="h2" style="font-family:${DISPLAY};font-size:26px;line-height:30px;font-weight:700;color:${C.ink};text-transform:uppercase;padding-bottom:14px;">${inline(b.title)}</div>` : ""}<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>`,
        "22px 40px 10px 40px"
      );
    }
    case "offer": {
      const items = b.items
        .filter((i) => i.trim())
        .map((i) => `<div style="font-size:15px;line-height:24px;padding-bottom:8px;color:${C.paper};"><span style="color:${C.amber};font-weight:700;">&#10003;</span>&nbsp; ${inline(i, C.amber)}</div>`)
        .join("");
      return row(
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.ink};border-radius:12px;"><tr><td style="padding:24px 24px 18px 24px;font-family:${FONT};">
${b.eyebrow ? `<div style="font-size:11px;letter-spacing:3px;font-weight:700;color:${C.amber};text-transform:uppercase;">${esc(b.eyebrow)}</div>` : ""}
${b.title ? `<div class="h2" style="font-family:${DISPLAY};font-size:26px;line-height:30px;font-weight:700;color:${C.paper};text-transform:uppercase;padding-top:8px;">${inline(b.title, C.amber)}</div>` : ""}
${b.text ? `<p style="margin:10px 0 14px 0;font-size:15px;line-height:24px;color:${C.grey};">${inline(b.text, C.amber)}</p>` : ""}${items}</td></tr></table>`,
        "18px 40px 10px 40px"
      );
    }
    case "note":
      return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-left:3px solid ${C.amber};"><tr><td style="padding:2px 0 2px 16px;font-size:15px;line-height:24px;color:${C.inkSoft};font-family:${FONT};">${inline(b.text).replace(/\n/g, "<br>")}</td></tr></table>`, "14px 40px 14px 40px");
    case "divider":
      return row(`<div style="border-top:1px solid #ddd5bd;font-size:0;line-height:0;">&nbsp;</div>`, "10px 40px 10px 40px");
    case "signoff":
      return row(`<p style="margin:0;">${esc(b.closing)}<br><strong style="color:${C.ink};">${esc(b.name)}</strong><br><span style="color:${C.muted};font-size:14px;">${esc(b.role)}</span></p>`, "14px 40px 30px 40px");
  }
}

/**
 * The whole email: logo bar, the blocks, and a footer with the contact
 * address, postal address placeholder and the required unsubscribe link.
 */
export function compileEmail(blocks: Block[], opts: { previewText?: string; contactEmail: string; siteUrl: string }): string {
  const body = blocks.map(compileBlock).join("\n");
  const pre = opts.previewText?.trim()
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.paper};font-size:1px;line-height:1px;">${esc(opts.previewText.trim())}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>`
    : "";
  const contact = esc(opts.contactEmail);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<style>
body,table,td,a{-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;}
body{margin:0;padding:0;background:${C.paper};} table{border-collapse:collapse;} img{border:0;display:block;} a{color:${C.amberDeep};}
@media (max-width:620px){.wrap{width:100% !important;}.pad{padding-left:22px !important;padding-right:22px !important;}.stack{display:block !important;width:100% !important;box-sizing:border-box;}.h2{font-size:24px !important;line-height:28px !important;}}
</style></head>
<body style="margin:0;padding:0;background:${C.paper};">
${pre}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;">
<tr><td class="pad" style="background:${C.ink};border-radius:12px 12px 0 0;padding:22px 32px;">
<a href="${esc(opts.siteUrl)}/"><img src="${esc(opts.siteUrl)}/email/covered-email-header-dark.png" width="200" height="40" alt="Covered" style="display:block;width:200px;height:40px;"></a>
</td></tr>
${body}
<tr><td style="background:${C.card};border-radius:0 0 12px 12px;padding:0 0 10px 0;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td class="pad" style="padding:22px 12px 8px 12px;font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};text-align:center;">
Covered &middot; {{postal_address}}<br>
<a href="mailto:${contact}" style="color:${C.muted};">${contact}</a>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:16px auto 8px auto;"><tr><td align="center" bgcolor="${C.card}" style="border:1px solid ${C.muted};border-radius:8px;"><a href="{{unsubscribe_url}}" style="display:inline-block;padding:10px 24px;font-family:${FONT};font-size:13px;line-height:18px;font-weight:bold;color:${C.inkSoft};text-decoration:none;">Unsubscribe</a></td></tr></table>
<span style="font-size:11px;color:${C.muted};">One click to stop receiving these emails.</span>
</td></tr>
</table></td></tr></table>
</body></html>`;
}

/** Checks an untrusted blocks array (from the API) and returns a clean copy. */
export function parseBlocks(input: unknown): Block[] | null {
  if (!Array.isArray(input) || input.length > 60) return null;
  const s = (v: unknown, max = 5000) => (typeof v === "string" ? v.slice(0, max) : "");
  const out: Block[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const b = raw as Record<string, unknown>;
    switch (b.type) {
      case "heading": out.push({ type: "heading", text: s(b.text, 200) }); break;
      case "text": out.push({ type: "text", text: s(b.text) }); break;
      case "greeting": out.push({ type: "greeting" }); break;
      case "opening_line": out.push({ type: "opening_line" }); break;
      case "button": out.push({ type: "button", label: s(b.label, 80), url: s(b.url, 1000), style: b.style === "dark" ? "dark" : "amber" }); break;
      case "image": out.push({ type: "image", url: s(b.url, 1000), alt: s(b.alt, 200), link: s(b.link, 1000) || undefined }); break;
      case "steps": {
        const items = Array.isArray(b.items) ? b.items.slice(0, 4) : [];
        out.push({ type: "steps", title: s(b.title, 200), items: items.map((i) => ({ title: s((i as Record<string, unknown>)?.title, 120), text: s((i as Record<string, unknown>)?.text, 400) })) });
        break;
      }
      case "offer": {
        const items = Array.isArray(b.items) ? b.items.slice(0, 8) : [];
        out.push({ type: "offer", eyebrow: s(b.eyebrow, 80), title: s(b.title, 200), text: s(b.text, 600), items: items.map((i) => s(i, 300)) });
        break;
      }
      case "note": out.push({ type: "note", text: s(b.text, 2000) }); break;
      case "divider": out.push({ type: "divider" }); break;
      case "signoff": out.push({ type: "signoff", closing: s(b.closing, 80), name: s(b.name, 80), role: s(b.role, 120) }); break;
      default: return null;
    }
  }
  return out;
}

/** Placeholders an admin can type into any text. */
export const PLACEHOLDERS: { token: string; meaning: string }[] = [
  { token: "{{greeting}}", meaning: "\"Hi Sam,\" for workers, \"Hi team at [venue],\" for venues, otherwise \"Hi there,\"" },
  { token: "{{first_name}}", meaning: "the worker's first name (\"there\" if unknown)" },
  { token: "{{venue_name}}", meaning: "the venue's name" },
];

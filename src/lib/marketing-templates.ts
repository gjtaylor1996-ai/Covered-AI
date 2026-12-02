import { compileEmail, parseBlocks, type Block } from "@/lib/email-builder";
import { validateTemplate } from "@/lib/newsletter";
import { getSiteUrl } from "@/lib/site-url";
import { CONTACT_EMAIL } from "@/lib/contact";

/**
 * Turns an admin's save request into what's stored: builder blocks compiled
 * to HTML, or pasted HTML checked for a working unsubscribe link.
 */
export function buildTemplate(input: { blocks?: unknown; html?: string; previewText?: string | null }):
  | { ok: true; blocks: Block[] | null; html: string }
  | { ok: false; problems: string[] } {
  if (input.blocks !== undefined && input.blocks !== null) {
    const blocks = parseBlocks(input.blocks);
    if (!blocks) return { ok: false, problems: ["The email's blocks couldn't be read."] };
    if (blocks.length === 0) return { ok: false, problems: ["Add at least one block."] };
    const html = compileEmail(blocks, { previewText: input.previewText ?? undefined, contactEmail: CONTACT_EMAIL, siteUrl: getSiteUrl() });
    return { ok: true, blocks, html };
  }
  const html = input.html ?? "";
  if (html.length < 50) return { ok: false, problems: ["Paste the email's HTML, or build it with blocks."] };
  const problems = validateTemplate(html);
  return problems.length ? { ok: false, problems } : { ok: true, blocks: null, html };
}

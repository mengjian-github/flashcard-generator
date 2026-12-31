import type { ReactNode } from "react";

/* Loose shapes: content/*.json is approved copy with sections in order. */
export type AnySection = {
  id?: string;
  title?: string;
  body?: string;
  items?: unknown[];
  steps?: unknown[];
  table?: unknown;
  image?: unknown;
  [key: string]: unknown;
};

export type AnyFaq = { question?: string; answer?: string; q?: string; a?: string };

export function sectionsOf(content: unknown): AnySection[] {
  const c = content as { sections?: unknown };
  return Array.isArray(c?.sections) ? (c.sections as AnySection[]) : [];
}

export function faqOf(content: unknown): AnyFaq[] {
  const c = content as { faq?: unknown };
  return Array.isArray(c?.faq) ? (c.faq as AnyFaq[]) : [];
}

/** Render approved copy's inline [label](href) links and **bold** runs. */
export function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    if (token.startsWith("[")) {
      const mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (mm) out.push(<a key={key++} href={mm[2]}>{mm[1]}</a>);
    } else {
      out.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    }
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function paragraphs(body?: string): ReactNode {
  if (!body) return null;
  const parts = String(body).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return parts.map((p, i) => (
    <p key={i}>{inline(p.replace(/\n/g, " "))}</p>
  ));
}

function itemText(item: unknown): { text: string } {
  if (typeof item === "string") return { text: item };
  if (item && typeof item === "object") {
    const o = item as Record<string, unknown>;
    const text = String(o.text ?? o.title ?? o.body ?? o.label ?? "");
    const sub = o.body && o.title ? String(o.body) : "";
    return { text: sub ? `${text} — ${sub}` : text };
  }
  return { text: String(item ?? "") };
}

export function TableBlock({ table }: { table: unknown }) {
  if (!table || typeof table !== "object") return null;
  const t = table as Record<string, unknown>;
  const headers = (Array.isArray(t.headers) ? t.headers : Array.isArray(t.columns) ? t.columns : []) as unknown[];
  const rows = (Array.isArray(t.rows) ? t.rows : Array.isArray(t.items) ? t.items : []) as unknown[];
  if (!headers.length && !rows.length) return null;
  return (
    <div className="ss-scroll fc-tablewrap" tabIndex={0}>
      <table className="fc-table">
        {headers.length > 0 && (
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th key={i} scope="col">{itemText(h).text}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((r, i) => {
            const rowObj = r && typeof r === "object" && !Array.isArray(r) ? (r as Record<string, unknown>) : null;
            const cells = Array.isArray(r)
              ? r
              : rowObj && Array.isArray(rowObj.cells)
                ? (rowObj.cells as unknown[])
                : rowObj
                  ? Object.values(rowObj)
                  : [r];
            return (
              <tr key={i}>
                {cells.map((c, j) => (
                  <td key={j}>{inline(itemText(c).text)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The inside of one approved section: title, prose, steps, items, table. */
export function SectionInner({ section }: { section: AnySection }) {
  const items = Array.isArray(section.items) ? section.items : [];
  const steps = Array.isArray(section.steps) ? section.steps : [];
  return (
    <>
      {section.title && <h2 className="fc-h2">{inline(String(section.title))}</h2>}
      {paragraphs(section.body)}
      {steps.length > 0 && (
        <ol className="fc-steps">
          {steps.map((s, i) => (
            <li key={i}>
              <span className="fc-step-n" aria-hidden="true">{i + 1}</span>
              <span>{inline(itemText(s).text)}</span>
            </li>
          ))}
        </ol>
      )}
      {items.length > 0 && (
        <ul className="fc-points">
          {items.map((it, i) => (
            <li key={i}>{inline(itemText(it).text)}</li>
          ))}
        </ul>
      )}
      {section.table ? <TableBlock table={section.table} /> : null}
    </>
  );
}

/** One approved section, styled for its role; order comes from the array. */
export function SectionCard({
  section,
  index,
  children,
}: {
  section: AnySection;
  index: number;
  children?: ReactNode;
}) {
  const id = String(section.id ?? `s${index}`);
  return (
    <section id={id} className="fc-section" data-section={id}>
      <SectionInner section={section} />
      {children}
    </section>
  );
}

export function FaqList({ faq, bare }: { faq: AnyFaq[]; bare?: boolean }) {
  if (!faq.length) return null;
  const list = (
    <div className="fc-faq-list">
      {faq.map((f, i) => (
        <details key={i} className="fc-faq-item">
          <summary>{inline(String(f.question ?? f.q ?? ""))}</summary>
          <div className="fc-faq-answer">{paragraphs(String(f.answer ?? f.a ?? ""))}</div>
        </details>
      ))}
    </div>
  );
  if (bare) return list;
  return (
    <section id="faq" className="fc-section fc-faq">
      <h2 className="fc-h2">Questions</h2>
      {list}
    </section>
  );
}

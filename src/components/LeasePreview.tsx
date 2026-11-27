import type { Section } from "@/lib/lease/template";

export default function LeasePreview({ sections }: { sections: Section[] }) {
  return (
    <article className="flex flex-col gap-6 text-[15px] leading-[1.7] text-[#1f2937]">
      {sections.map((s, i) => (
        <section key={i} className="flex flex-col gap-2">
          {i === 0 ? (
            <h3 className="border-b pb-4 text-center text-xl font-semibold tracking-tight" style={{ borderColor: "var(--line)" }}>{s.title}</h3>
          ) : (
            <h3 className="text-base font-bold uppercase tracking-[0.04em]" style={{ color: "var(--accent)" }}>{s.title}</h3>
          )}
          {s.blocks.map((b, j) => {
            if (b.kind === "p") return <p key={j}>{b.text}</p>;
            if (b.kind === "h") return <h4 key={j} className="mt-1 font-semibold">{b.text}</h4>;
            if (b.kind === "list") {
              const L = b.ordered ? "ol" : "ul";
              return (
                <L key={j} className={`${b.ordered ? "list-decimal" : "list-disc"} flex flex-col gap-1 pl-6`}>
                  {b.items.map((it, k) => <li key={k}>{it}</li>)}
                </L>
              );
            }
            return (
              <div key={j} className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  {b.head && (
                    <thead>
                      <tr>{b.head.map((h, k) => <th key={k} className="border px-3 py-2 text-left font-semibold" style={{ borderColor: "var(--line-strong)", background: "#f8fafc" }}>{h}</th>)}</tr>
                    </thead>
                  )}
                  <tbody>
                    {b.rows.map((r, k) => (
                      <tr key={k}>{r.map((c, m) => <td key={m} className="border px-3 py-2 align-top" style={{ borderColor: "var(--line-strong)" }}>{c}</td>)}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </section>
      ))}
    </article>
  );
}

import type { Section } from "@/lib/lease/template";

export default function LeasePreview({ sections }: { sections: Section[] }) {
  return (
    <article className="flex flex-col gap-5 text-[15px] leading-relaxed">
      {sections.map((s, i) => (
        <section key={i} className="flex flex-col gap-2">
          <h3 className={i === 0 ? "text-lg font-semibold" : "font-semibold"}>{s.title}</h3>
          {s.blocks.map((b, j) => {
            if (b.kind === "p") return <p key={j}>{b.text}</p>;
            if (b.kind === "h") return <h4 key={j} className="mt-1 font-medium">{b.text}</h4>;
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
                      <tr>{b.head.map((h, k) => <th key={k} className="border px-2 py-1 text-left font-medium" style={{ borderColor: "var(--line)" }}>{h}</th>)}</tr>
                    </thead>
                  )}
                  <tbody>
                    {b.rows.map((r, k) => (
                      <tr key={k}>{r.map((c, m) => <td key={m} className="border px-2 py-1 align-top" style={{ borderColor: "var(--line)" }}>{c}</td>)}</tr>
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

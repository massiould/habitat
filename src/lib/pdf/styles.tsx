import path from "node:path";
import { Font, StyleSheet, Text, View } from "@react-pdf/renderer";

let registered = false;
export function registerFonts() {
  if (registered) return;
  const dir = path.join(process.cwd(), "assets/fonts");
  Font.register({
    family: "DejaVu",
    fonts: [
      { src: path.join(dir, "DejaVuSans.ttf") },
      { src: path.join(dir, "DejaVuSans-Bold.ttf"), fontWeight: "bold" },
    ],
  });
  Font.registerHyphenationCallback((w) => [w]);
  registered = true;
}

export const s = StyleSheet.create({
  page: { fontFamily: "DejaVu", fontSize: 9.5, lineHeight: 1.45, paddingTop: 48, paddingBottom: 56, paddingHorizontal: 48, color: "#1c1917" },
  header: { position: "absolute", top: 20, left: 48, right: 48, fontSize: 8, color: "#78716c", flexDirection: "row", justifyContent: "space-between" },
  footer: { position: "absolute", bottom: 24, left: 48, right: 48, fontSize: 8, color: "#78716c", flexDirection: "row", justifyContent: "space-between" },
  title: { fontSize: 16, fontWeight: "bold", marginBottom: 6 },
  h2: { fontSize: 11.5, fontWeight: "bold", marginTop: 12, marginBottom: 5 },
  h3: { fontWeight: "bold", marginTop: 5, marginBottom: 3 },
  p: { marginBottom: 4, textAlign: "justify" },
  table: { borderWidth: 0.6, borderColor: "#a8a29e", marginBottom: 6 },
  tr: { flexDirection: "row", borderBottomWidth: 0.6, borderColor: "#a8a29e" },
  trLast: { flexDirection: "row" },
  th: { fontWeight: "bold", backgroundColor: "#f5f5f4" },
  td: { padding: 3, borderRightWidth: 0.6, borderColor: "#a8a29e" },
  li: { flexDirection: "row", marginBottom: 2 },
  bullet: { width: 16 },
  small: { fontSize: 8, color: "#57534e" },
});

export function Header({ left }: { left: string }) {
  return (
    <View style={s.header} fixed>
      <Text>{left}</Text>
    </View>
  );
}

export function Footer({ left }: { left: string }) {
  return (
    <View style={s.footer} fixed>
      <Text>{left}</Text>
      {/* « Page X / Y » est ajouté après rendu (stampPageNumbers) : un texte dynamique fixe fait planter react-pdf */}
    </View>
  );
}

export function Table({ head, rows, widths }: { head?: string[]; rows: string[][]; widths: number[] }) {
  const all = head ? [head, ...rows] : rows;
  return (
    <View style={s.table}>
      {all.map((r, i) => (
        <View key={i} style={i === all.length - 1 ? s.trLast : s.tr} wrap={false}>
          {r.map((c, j) => (
            <Text
              key={j}
              style={[s.td, { width: `${widths[j]}%` }, j === r.length - 1 ? { borderRightWidth: 0 } : {}, head && i === 0 ? s.th : {}]}
            >
              {c}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

export const fmtDateTime = (d: Date) =>
  new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" }).format(d);

#set page(paper: "a4", margin: 18mm, numbering: "1 / 1")
#set text(lang: "es", size: 10pt, fill: rgb("#24292f"))
#let data = sys.inputs
#block(width: 100%, fill: rgb("#101246"), inset: 14pt)[
  #set text(fill: white)
  #text(size: 9pt, tracking: 1pt)[MNEMO · RELEASE ASSURANCE] \
  #text(size: 18pt, weight: "bold")[Acta de aseguramiento de QA]
]
Evaluación del motor: #text(fill: rgb(data.color), size: 14pt, weight: "bold", data.verdict) · Risk score: #data.risk
#for line in json(bytes(data.details)) {
  par(text(line))
}
== Evidencia
#let rows = json(bytes(data.rows))
#table(
  columns: (1.7fr, 1fr, 1fr, 1.5fr, 1fr),
  stroke: 0.5pt + rgb("#cbd5e1"), inset: 5pt,
  fill: (_, y) => if y == 0 { rgb("#e9efff") },
  table.header([ID de fallo], [Categoría], [Confianza], [Regla], [Requiere aprobación]),
  ..rows.flatten().map(v =>
    text(size: 9pt, hyphenate: false,
      v.replace(regex("\\S{12,}"), m => m.text.replace(regex("\\S{10}"), part => part.text + "\u{200b}")))),
)
== Firma (Ed25519)
#block(fill: rgb("#f6f8fa"), width: 100%, inset: 8pt, raw(data.signature))
#if data.key != "" [Firmada con la clave #text(data.key).]
#par[Verificable en #text(data.verify), sin cuenta.]

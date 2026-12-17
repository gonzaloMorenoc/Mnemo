"use client";

import { useState, useSyncExternalStore } from "react";
import { ArrowRight, RotateCcw, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Brand } from "@/components/layout/brand";
import { Atlas } from "@/components/brain/Atlas";
import { KnowledgeGraphView } from "@/components/graph/knowledge-graph-view";
import { VerdictBadge } from "@/components/ui/verdict-badge";
import { CategoryBadge, CATEGORY_LABEL } from "@/components/ui/category-badge";
import { continuity, families, graph, notes, projects, runs } from "./story";
import s from "./demo.module.css";

const sections = ["Project Brain", "Grafo", "Defect DNA", "Autopilot", "Relevo"];
const paths = ["proyecto", "grafo", "defecto", "ejecucion", "relevo"];
const guide = [
  "Compara los dos proyectos. ¿Dónde sería más difícil sustituir al responsable de QA?",
  "Selecciona Reembolso duplicado y sigue su linaje hasta la ejecución W-217.",
  "Consulta el motivo de la etiqueta y abre W-217 para revisar la evidencia.",
  "Compara W-217 con W-218. ¿Qué prueba permitió desbloquear la entrega?",
  "Resuelve la incidencia como si hoy fuera tu primer día en el equipo.",
];
const next = ["Explorar el grafo", "Ver el defecto", "Revisar W-217", "Ensayar el relevo", "Terminar visita"];
const answers = ["Enviar otra solicitud con una clave nueva.", "Consultar el movimiento y reutilizar la clave si falta el abono.", "Devolver los 60 € del pedido original."];
const verdict = (r: typeof runs[number]) => r.incomplete ? "sin_confirmar" : r.failures.length ? "no-apto" : "apto";

function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

export function Demo() {
  const hash = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => "");
  const [version, reset] = useState(0);
  return <Visit key={version} hash={hash} restart={() => {
    window.history.replaceState(null, "", location.pathname);
    reset(v => v + 1);
    window.scrollTo(0, 0);
  }} />;
}

function Visit({ hash, restart }: { hash: string; restart: () => void }) {
  const [path, id] = hash.split("/");
  const section = Math.max(0, paths.indexOf(path));
  const [guided, setGuided] = useState(false);
  const [project, setProject] = useState(0);
  const [labels, setLabels] = useState(families.map(f => f.category));
  const [answer, setAnswer] = useState<number>();
  const [blocked, setBlocked] = useState(false);
  const [receipt, setReceipt] = useState(false);
  const index = continuity(project);
  const familyId = section === 2 && ["1","2"].includes(id) ? Number(id) : 0;
  const family = families[familyId];
  const run = runs.find(r => r.id === id) ?? runs[1];

  function go(step: number, item?: string) {
    const target = paths[step] + (item ? "/" + item : "");
    if (hash !== target) window.location.assign("#" + target);
    setReceipt(false);
    if (step !== section) window.scrollTo(0, 0);
  }

  return <div className={"mnemo-public " + s.demo}>
    <header className={s.top}>
      <Link prefetch={false} href="/" aria-label="Mnemo, inicio"><Brand /></Link>
      <span className={s.stamp}>Demo · Datos ficticios</span>
      <button onClick={restart}><RotateCcw size={15} /> Reiniciar demo</button>
      <Link prefetch={false} href="/signup">Crear cuenta <ArrowUpRight size={15} /></Link>
    </header>
    <main>
      <nav aria-label="Secciones de la demo">
        {sections.map((name, i) => <button key={name} aria-current={section === i ? "page" : undefined}
          onClick={() => go(i)}><small>0{i + 1}</small>{name}</button>)}
      </nav>
      <div className={s.guide}>
        {guided ? <>
          <span><b>Paso {section + 1} de 5</b> · {guide[section]}</span>
          <button onClick={() => setGuided(false)}>Salir de la guía</button>
          <button className={s.primary} onClick={() => {
            if (section === 4) setGuided(false);
            go((section + 1) % 5);
          }}>{next[section]} <ArrowRight size={15}/></button>
        </> : <>
          <span>Explora a tu ritmo. Los cambios se pierden al salir o recargar.</span>
          <button onClick={() => { setGuided(true); go(0); }}>Visita guiada · 2 min <ArrowRight size={16}/></button>
        </>}
      </div>
      {section === 0 && <>
        <div className={s.hero}>
          <div>
            <small>Tienda Bruma · 16 dic 2026 · 10:15</small>
            <h1>Un pedido.<br/><em>Dos reembolsos.</em></h1>
            <p>Hoy te haces cargo de las pruebas de pagos. El banco ha abonado dos veces 24 € tras un corte de red. ¿Se puede publicar la versión web?</p>
            <button className={s.primary} onClick={() => go(1)}>Seguir la pista <ArrowRight size={16}/></button>
            <button onClick={() => go(3)}>Ver W-217</button>
          </div>
          <div className={s.art}><Atlas /></div>
        </div>
        <div className={s.columns}>
          <section><h2>Continuidad del equipo</h2>
            <p>Conocimiento disponible al inicio del caso, sobre 100. Elige un proyecto para consultar el desglose.</p>
            {projects.map((name, i) => <button key={name} className={s.row} aria-pressed={project === i} onClick={() => setProject(i)}>
              {name}<strong>{continuity(i).score}</strong>
            </button>)}
          </section>
          <section><small>{projects[project]} · Índice inicial</small>
            {index.parts.map(([name, n, d, w]) => <div key={name} className={s.metric}>
              <span>{name} · {w}%</span><b>{n}/{d}</b><progress aria-label={name} value={n} max={d} />
            </div>)}
          </section>
        </div>
        <section key={project}>
          <small className={s.caption}>Respuestas preparadas · {projects[project]}</small>
          <h2>Preguntar a la memoria</h2>
          {notes.map(n => n.project === project && <details key={n.title}>
            <summary>{n.question}</summary>
            <p>{n.body}</p>
            <small className={s.caption}>Fuente · {n.domain} / {n.title}</small>
            {n.family !== undefined && <button onClick={() => go(2, String(n.family))}>Ver defecto ↗</button>}
          </details>)}
        </section>
      </>}
      {section === 1 && <>
        <h1>Grafo de conocimiento</h1>
        <p>Abre una ficha para leerla o elige un defecto para investigar su origen.</p>
        <KnowledgeGraphView graph={graph} onLineage={key => go(2, key)} describeNote={key => {
          const note = notes[Number(key.slice(5))];
          return projects[note.project] + " · " + note.body;
        }} />
      </>}
      {section === 2 && <>
        <h1>Defect DNA</h1>
        <div className={s.columns}>
          <section><h2>Familias de defectos</h2>
            {families.map((f, i) => <button key={f.title} className={s.row} aria-pressed={i === familyId}
              onClick={() => go(2, String(i))}>{f.title}<CategoryBadge category={labels[i]}/></button>)}
            <p>Prueba a cambiar la clasificación. Solo afecta a tu visita.</p>
            <label>Etiqueta de la familia
              <select value={labels[familyId]} onChange={e => setLabels(labels.map((v, i) => i === familyId ? e.target.value : v))}>
                {Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
          </section>
          <section><article><small>Decisión original · {family.test}</small>
            <h2>{family.title}</h2><p>{family.reason || "El equipo aún no ha documentado el motivo."}</p>
            <b>Qué hacer</b><p>{family.fix}</p>
          </article><h2>Linaje</h2>
            {runs.filter(r => r.failures.includes(familyId)).map(r => <button className={s.row} key={r.id} onClick={() => go(3, r.id)}>
              {r.id} · {projects[r.project]}<span>{r.date} ↗</span>
            </button>)}
          </section>
        </div>
      </>}
      {section === 3 && <>
        <h1>Autopilot</h1>
        <div className={s.columns + " " + s.execution}>
          <section><h2>Ejecuciones</h2>
            {runs.map(r => <button key={r.id} className={s.row} aria-pressed={r === run} onClick={() => go(3, r.id)}>
              <span>{r.id} · {projects[r.project]}<br/><time>{r.date}</time></span><VerdictBadge verdict={verdict(r)}/>
            </button>)}
          </section>
          <section><article><small>{run.id} · {projects[run.project]}</small>
            <h2>{run.incomplete ? "Informe incompleto" : run.failures.length ? "Entrega bloqueada" : "Regresión superada"}</h2>
            <p>{run.total - run.failures.length} de {run.total} pruebas recibidas han pasado.</p>
            {run.failures.map(i => <button className={s.row} key={i} onClick={() => go(2, String(i))}>
              {families[i].test} ↗ <CategoryBadge category={labels[i]}/></button>)}
            {run.incomplete ? <p>El banco dejó de responder. Faltan resultados para confirmar la entrega.</p>
              : run.failures.length ? <>
                <p>Dos abonos de 24 € para la misma referencia. Falta cubrir el reintento tras un corte.</p>
                <button aria-pressed={blocked} onClick={() => setBlocked(!blocked)}>
                  {blocked ? "Ticket simulado · Deshacer" : "Simular ticket de reembolso"}</button>
              </> : <>
                <p>Se reutilizó la clave de idempotencia. La nueva prueba retryAfterTimeout confirma un único abono de 24 €. La prueba del cupón también pasó.</p>
                <button onClick={() => setReceipt(!receipt)} aria-expanded={receipt}>Ver acta de ejemplo</button>
                {receipt && <p>W-218 · Apto · 121 pruebas superadas · Simulación sin firma ni validez externa.</p>}
              </>}
          </article>
          <button className={s.primary} onClick={() => run.id === "W-218" ? go(4) : go(3, "W-218")}>
            {run.id === "W-218" ? "Ensayar el relevo" : "Ver corrección web · W-218"} <ArrowRight size={16}/>
          </button></section>
        </div>
      </>}
      {section === 4 && <>
        <h1>Ensayo de relevo</h1>
        <div className={s.columns}>
          <section><small>Turno de tarde · Pagos</small>
            <h2>El banco tarda en responder. ¿Qué haces antes de repetir la devolución?</h2>
            {answers.map((a, i) => <button key={a} className={s.row} aria-pressed={answer === i} onClick={() => setAnswer(i)}>{a}</button>)}
          </section>
          <article aria-live="polite">
            <small>Memoria del equipo · Respuesta preparada</small>
            {answer === undefined ? <p>Elige una acción para contrastarla con lo que aprendió el equipo.</p> : <>
              <h2>{answer === 1 ? "Relevo superado" : "Revisa el riesgo de duplicar el pago"}</h2>
              <p>{notes[1].body}</p>
              <button onClick={() => go(2)}>Fuente · Reembolso duplicado ↗</button>
              <button onClick={() => setAnswer(undefined)}>Repetir</button>
            </>}
          </article>
        </div>
      </>}
    </main>
    <footer>Bruma · Escenario de prueba 01. Las acciones se simulan en tu navegador. No se envían tickets ni se firman actas.</footer>
  </div>;
}

"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, RotateCcw, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { Brand } from "@/components/layout/brand";
import { Atlas } from "@/components/brain/Atlas";
import { KnowledgeGraphView } from "@/components/graph/knowledge-graph-view";
import { VerdictBadge } from "@/components/ui/verdict-badge";
import { CategoryBadge, CATEGORY_LABEL } from "@/components/ui/category-badge";
import { continuity, type Scenario } from "./story";
import { Lab, views, type View } from "./Lab";
import { Impact } from "./Impact";
import { scenarios } from "./scenarios";
import s from "./demo.module.css";

const sections = ["Project Brain", "Grafo", "Defect DNA", "Autopilot", "Relevo", "Impacto", "Análisis"];
const paths = ["proyecto", "grafo", "defecto", "ejecucion", "relevo", "impacto", "analisis"];
const verdict = (r: Scenario["runs"][number]) => r.incomplete ? "sin_confirmar" : r.failures.length ? "no-apto" : "apto";

function resolveLocation(hash: string, { families, runs, initialRun }: Scenario) {
  const [path, id, ...extra] = (hash || paths[0]).split("/");
  const section = paths.indexOf(path);
  const familyId = id === undefined ? 0 : families.findIndex((_, i) => String(i) === id);
  const run = runs.find(r => r.id === (id ?? initialRun));
  const view = id ?? "entrega";
  const valid = !extra.length && section >= 0 && (section === 2 ? familyId >= 0
    : section === 3 ? !!run : section === 6 ? Object.hasOwn(views, view) : id === undefined);
  return { section: valid ? section : -1, familyId, run, view: view as View };
}

// Cambia solo el fragmento y conserva el historial sin desmontar la visita.
function navigateToFragment(fragment: string) {
  window.location.hash = fragment;
}

function subscribe(update: () => void) {
  window.addEventListener("hashchange", update);
  return () => window.removeEventListener("hashchange", update);
}

export function Demo() {
  const hash = useSyncExternalStore(subscribe, () => location.hash.slice(1), () => "");
  const [version, reset] = useState(0);
  const [slug, ...rest] = hash.split("/");
  const selected = scenarios.find(item => item.slug === slug);
  const scenario = selected ?? scenarios[0];
  const prefix = selected ? slug + "/" : "";
  return <Visit key={scenario.slug + version} scenario={scenario} prefix={prefix}
    hash={selected ? rest.join("/") : hash} restart={() => {
      window.history.replaceState(null, "", location.pathname + location.search + (selected ? "#" + slug : ""));
      reset(v => v + 1);
      window.scrollTo(0, 0);
    }} />;
}

function Visit({ hash, scenario, prefix, restart }: {
  hash: string; scenario: typeof scenarios[number]; prefix: string; restart: () => void;
}) {
  const { families, runs, notes, projects, graph, initialRun, correctedRun, answers } = scenario;
  const { section, familyId, run, view } = resolveLocation(hash, scenario);
  const guide = [
    `Compara los dos proyectos. ¿Dónde sería más difícil sustituir al responsable de QA?`,
    `Selecciona ${families[0].title} y sigue su linaje hasta la ejecución ${initialRun}.`,
    `Consulta el motivo de la etiqueta y abre ${initialRun} para revisar la evidencia.`,
    `Compara ${initialRun} con ${correctedRun}. ¿Qué prueba permitió desbloquear la entrega?`,
    `Resuelve la incidencia como si hoy fuera tu primer día en el equipo.`,
    "Contrasta tu decisión con la prueba de regresión y consulta el informe de ejemplo.",
  ];
  const next = [`Explorar el grafo`, `Ver el defecto`, `Revisar ${initialRun}`, `Ensayar el relevo`, "Ver impacto", `Terminar visita`];
  const main = useRef<HTMLElement>(null);
  const detail = useRef<HTMLElement>(null);
  const previous = useRef<string | null>(null);
  const guideBar = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (previous.current === hash) return;
    const before = previous.current;
    previous.current = hash;
    if (before === null && !prefix && !hash) return;
    if (before === null || section === 6 || resolveLocation(before, scenario).section !== section) {
      main.current?.querySelector("h1")?.focus({ preventScroll: true });
      if (section === 6 && before !== null) main.current?.querySelector("h1")?.scrollIntoView?.({ block: "start" });
      else window.scrollTo(0, 0);
    } else if (!guideBar.current?.contains(document.activeElement) && window.matchMedia?.("(max-width: 760px)").matches) {
      detail.current?.focus({ preventScroll: true });
      detail.current?.scrollIntoView?.({ block: "start" });
    }
  }, [hash, prefix, section, scenario]);
  const [guided, setGuided] = useState(false);
  const [fromLab, setFromLab] = useState(false);
  const [project, setProject] = useState(0);
  const [labels, setLabels] = useState(families.map(f => f.category));
  const [answer, setAnswer] = useState<number>();
  const [tickets, setTickets] = useState<string[]>([]);
  const [receipt, setReceipt] = useState(false);
  const index = continuity(project, scenario);
  const family = families[familyId];
  const ticket = run && tickets.includes(run.id);
  const compare = section === 3 && run?.id !== correctedRun;
  const guideAction = compare
    ? run?.id === initialRun ? `Ver corrección web · ${correctedRun}` : `Volver al caso · ${initialRun}`
    : next[section];

  function go(step: number, item?: string) {
    if (step === 6) setGuided(false);
    if (step === 4) setFromLab(section === 6);
    const target = paths[step] + (item ? "/" + item : "");
    if (hash !== target) navigateToFragment(prefix + target);
    setReceipt(false);
    if (step === section && hash === target) window.scrollTo(0, 0);
  }

  return <div className={"mnemo-public " + s.demo}>
    <header className={s.top}>
      <Link prefetch={false} href="/" aria-label="Mnemo, inicio"><Brand /></Link>
      <span className={s.stamp}>Demo · Datos ficticios</span>
      <button onClick={restart}><RotateCcw size={15} /> Reiniciar demo</button>
      <Link prefetch={false} href="/signup">Crear cuenta <ArrowUpRight size={15} /></Link>
    </header>
    <main ref={main}>
      <div className={s.cases} role="group" aria-label="Casos por sector">
        {scenarios.map(item => <a key={item.slug} href={"#" + item.slug}
          aria-current={scenario.slug === item.slug ? "true" : undefined}>{item.sector}</a>)}
      </div>
      <nav aria-label="Secciones de la demo">
        {sections.map((name, i) => <button key={name} aria-current={section === i ? "page" : undefined}
          onClick={() => go(i)}><small>0{i + 1}</small>{name}</button>)}
      </nav>
      {section < 0 ? <article role="alert">
        <h1 tabIndex={-1}>Enlace de demo no disponible</h1>
        <p>Esta vista no existe en el caso de {scenario.company}. Puedes volver al proyecto sin perder tus cambios.</p>
        <button className={s.primary} onClick={() => go(0)}>Volver al proyecto</button>
      </article> : <div ref={guideBar} className={s.guide}>
        {guided && section < guide.length ? <>
          <span><b>Paso {section + 1} de {guide.length}</b> · {guide[section]}</span>
          <button onClick={() => setGuided(false)}>Salir de la guía</button>
          <button className={s.primary} onClick={() => {
            if (section === guide.length - 1) setGuided(false);
            if (compare) go(3, run?.id === initialRun ? correctedRun : initialRun);
            else go((section + 1) % guide.length);
          }}>{guideAction} <ArrowRight size={15}/></button>
        </> : <>
          <span>Sin registro. Al cambiar de sector, salir o recargar se reinicia el caso.</span>
          <button onClick={() => { setGuided(true); setAnswer(undefined); go(0); }}>Visita guiada · 2 min <ArrowRight size={16}/></button>
        </>}
      </div>}
      {section === 0 && <>
        <div className={s.hero}>
          <div>
            <small>{scenario.company} · 16 dic 2026 · 10:15</small>
            <h1 tabIndex={-1}>{scenario.heading[0]}<br/><em>{scenario.heading[1]}</em></h1>
            <p>{scenario.intro}</p>
            <button className={s.primary} onClick={() => go(1)}>Seguir la pista <ArrowRight size={16}/></button>
            <button onClick={() => go(3, initialRun)}>Ver {initialRun}</button>
            <button onClick={() => go(6)}>Analizar la entrega <ArrowRight size={16}/></button>
          </div>
          <div className={s.art}><Atlas /></div>
        </div>
        <div className={s.columns}>
          <section><h2>Continuidad del equipo</h2>
            <p>Conocimiento disponible al inicio del caso, sobre 100. Elige un proyecto para consultar el desglose.</p>
            {projects.map((name, i) => <button key={name} className={s.row} aria-pressed={project === i} onClick={() => setProject(i)}>
              {name}<strong>{continuity(i, scenario).score}</strong>
            </button>)}
          </section>
          <section><small>{projects[project]} · Índice inicial</small>
            {index.parts.map(([name, n, d, w]) => <div key={name} className={s.metric}>
              <span>{name} · {w}%</span><b>{n}/{d}</b><progress aria-label={name} value={n} max={d} />
            </div>)}
          </section>
        </div>
        <section key={project} className={s.questions}>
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
        <h1 tabIndex={-1}>Grafo de conocimiento</h1>
        <p>Abre una ficha para leerla o elige un defecto para investigar su origen.</p>
        <KnowledgeGraphView graph={graph} onLineage={key => go(2, key)} describeNote={key => {
          const note = notes[Number(key.slice(5))];
          return projects[note.project] + " · " + note.body;
        }} />
      </>}
      {section === 2 && <>
        <h1 tabIndex={-1}>Defect DNA</h1>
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
          <section ref={detail} tabIndex={-1} aria-label="Detalle de la familia">
            <article><small>Decisión original · {family.test}</small>
              <h2>{family.title}</h2>
              <CategoryBadge category={family.category} />
              <p>{family.reason || "El equipo aún no ha documentado el motivo."}</p>
              <b>Qué hacer</b><p>{family.fix}</p>
            </article>
            <h2>Linaje</h2>
            {runs.filter(r => r.failures.includes(familyId)).map(r => <button className={s.row} key={r.id} onClick={() => go(3, r.id)}>
              {r.id} · {projects[r.project]}<span>{r.date} ↗</span>
            </button>)}
          </section>
        </div>
      </>}
      {section === 3 && run && <>
        <h1 tabIndex={-1}>Autopilot</h1>
        <div className={s.columns + " " + s.execution}>
          <section><h2>Ejecuciones</h2>
            {runs.map(r => <button key={r.id} className={s.row} aria-pressed={r === run} onClick={() => go(3, r.id)}>
              <span>{r.id} · {projects[r.project]}<br/><time>{r.date}</time></span><VerdictBadge verdict={verdict(r)}/>
            </button>)}
          </section>
          <section ref={detail} tabIndex={-1} aria-label="Detalle de la ejecución">
            <article><small>{run.id} · {projects[run.project]} · {run.date}</small>
              <h2>{run.incomplete ? "Informe incompleto" : run.failures.length ? "Entrega bloqueada" : "Regresión superada"}</h2>
              <p>{run.total - run.failures.length} de {run.total} pruebas recibidas han pasado.</p>
              {run.failures.map(i => <button className={s.row} key={i} onClick={() => go(2, String(i))}>
                {families[i].test} ↗ <CategoryBadge category={labels[i]}/></button>)}
              {run.incomplete ? <p>{families[run.failures[0]].title}. Faltan resultados para confirmar la entrega.</p>
                : run.failures.length ? <>
                  <p>{families[run.failures[0]].reason}</p>
                  <button aria-pressed={ticket} onClick={() => setTickets(previous => previous.includes(run.id)
                    ? previous.filter(id => id !== run.id) : [...previous, run.id])}>
                    {ticket ? "Ticket simulado · Deshacer" : "Simular ticket " + scenario.ticket}</button>
                  {ticket && <p role="status">Incidencia de ejemplo para {run.id} · {projects[run.project]}. No se ha enviado a Jira.</p>}
                </> : <>
                  <p>{scenario.evidence}</p>
                  <button onClick={() => setReceipt(!receipt)} aria-expanded={receipt}>Ver acta de ejemplo</button>
                  {receipt && <p>{run.id} · Apto · {run.total} pruebas superadas · Simulación sin firma ni validez externa.</p>}
                </>}
            </article>
            {run.project === 1 ? <p>La corrección de la web aún no se ha verificado en la aplicación móvil.</p>
              : !guided && <button className={s.primary} onClick={() => run.id === correctedRun ? go(4) : go(3, correctedRun)}>
                {run.id === correctedRun ? "Ensayar el relevo" : `Ver corrección web · ${correctedRun}`} <ArrowRight size={16}/>
              </button>}
            {run.id === correctedRun && <button onClick={() => go(3, initialRun)}>Comparar con {initialRun}</button>}
          </section>
        </div>
      </>}
      {section === 4 && <>
        <h1 tabIndex={-1}>Ensayo de relevo</h1>
        {fromLab && !guided && <button className={s.primary} onClick={() => go(6, "equipo")}>Volver al onboarding</button>}
        <div className={s.columns}>
          <section><small>Turno de tarde · {notes[0].domain}</small>
            <h2>{scenario.question}</h2>
            {answers.map((a, i) => <button key={a} className={s.row} aria-pressed={answer === i} onClick={() => setAnswer(i)}>{a}</button>)}
          </section>
          <article aria-live="polite">
            <small>Memoria del equipo · Respuesta preparada</small>
            {answer === undefined ? <p>Elige una acción para contrastarla con lo que aprendió el equipo.</p> : <>
              <h2>{answer === scenario.correct ? "Relevo superado" : scenario.retry}</h2>
              <p>{notes[1].body}</p>
              <button onClick={() => go(2)}>Fuente · {families[0].title} ↗</button>
              <button onClick={() => setAnswer(undefined)}>Repetir</button>
              <button className={s.primary} onClick={() => go(5)}>Consultar resultado <ArrowRight size={16}/></button>
            </>}
          </article>
        </div>
      </>}
      <Lab scenario={scenario} view={section === 6 ? view : null} answer={answer}
        open={id => go(6, id)} run={id => go(3, id)} practice={() => go(4)} />
      {section === 5 && <Impact scenario={scenario} answer={answer} onAnalysis={() => go(6)}
        onRun={id => go(3, id)} onRetry={() => { setAnswer(undefined); go(4); }} />}
    </main>
    <footer>{scenario.company} · {scenario.sector}. Las acciones se simulan en tu navegador. No se envían tickets ni se firman actas.</footer>
  </div>;
}

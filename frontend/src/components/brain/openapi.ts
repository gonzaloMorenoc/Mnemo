import { JSON_SCHEMA, load } from "js-yaml";

export const maxBytes = 1024 * 1024;
type ObjectMap = Record<string, unknown>;
type Operations = Map<string, Set<string>>;
type Change = { operation: string; reason: string; risk: boolean };

function object(value: unknown): ObjectMap {
  if (!value || Array.isArray(value) || typeof value !== "object") throw Error("Estructura OpenAPI incorrecta.");
  return value as ObjectMap;
}

function list(value: unknown): unknown[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw Error("Se esperaba una lista en el contrato.");
  return value;
}

function read(text: string) {
  if (new TextEncoder().encode(text).length > maxBytes) throw Error("Cada archivo admite hasta 1 MiB.");
  let root: ObjectMap;
  try {
    root = object(load(text, { schema: JSON_SCHEMA }));
  } catch {
    throw Error("Comprueba la sintaxis JSON o YAML y las claves duplicadas.");
  }
  if (!/^3\.[01]\.\d+$/.test(String(root.openapi))) throw Error("Usa OpenAPI 3.0 o 3.1 con paths.");
  const operations: Operations = new Map();
  let budget = 30000;
  function step() {
    if (--budget < 0) throw Error("Contrato demasiado complejo. Divide las operaciones.");
  }
  function resolve(value: unknown): ObjectMap {
    step();
    let node = object(value);
    const visited = new Set();
    while ("$ref" in node) {
      step();
      const ref = node.$ref;
      if (typeof ref !== "string" || !ref.startsWith("#/") || visited.has(ref)) {
        throw Error("Solo se admiten referencias locales sin ciclos.");
      }
      visited.add(ref);
      node = root;
      for (const token of ref.slice(2).split("/")) {
        step();
        const key = token.replaceAll("~1", "/").replaceAll("~0", "~");
        if (!Object.hasOwn(node, key)) throw Error("Referencia local sin resolver.");
        node = object(node[key]);
      }
    }
    return node;
  }
  for (const [path, raw] of Object.entries(object(root.paths))) {
    if (path.startsWith("x-")) continue;
    if (!path.startsWith("/") || path.length > 500) throw Error("Ruta OpenAPI no válida.");
    const route = resolve(raw);
    for (const [method, operation] of Object.entries(route)) {
      if (!/^(get|post|put|delete|patch|head|options|trace)$/.test(method)) continue;
      const op = resolve(operation);
      const required = new Set<string>();
      const params = new Map<string, boolean>();
      for (const entry of [...list(route.parameters), ...list(op.parameters)]) {
        const p = resolve(entry);
        if (typeof p.name !== "string" || typeof p.in !== "string") throw Error("Parámetro sin nombre o ubicación.");
        params.set(p.in + " · " + p.name, p.required === true || p.in === "path");
      }
      for (const [key, mandatory] of params) if (mandatory) required.add(key);
      if (op.requestBody !== undefined) {
        const body = resolve(op.requestBody);
        if (body.required === true) required.add("cuerpo");
        for (const [mime, media] of Object.entries(object(body.content))) {
          const schema = object(media).schema;
          function walk(value: unknown, prefix: string, depth: number) {
            if (depth > 20 || prefix.length > 500) throw Error("Esquema recursivo o demasiado profundo.");
            const s = resolve(value);
            if (s.anyOf || s.oneOf) throw Error("Revisa manualmente los esquemas alternativos oneOf o anyOf.");
            for (const name of list(s.required)) {
              step();
              if (typeof name !== "string" || name.length > 500) throw Error("Campo obligatorio incorrecto.");
              required.add(prefix + name);
            }
            for (const part of list(s.allOf)) walk(part, prefix, depth + 1);
            for (const [name, child] of Object.entries(object(s.properties ?? {}))) {
              walk(child, prefix + name + ".", depth + 1);
            }
            if (s.items) walk(s.items, prefix + "[].", depth + 1);
          }
          if (schema !== undefined) walk(schema, mime + " · ", 0);
        }
      }
      operations.set(method.toUpperCase() + " " + path, required);
    }
  }
  return operations;
}

export function compareContracts(before: string, after: string) {
  const prior = read(before), next = read(after);
  const changes: Change[] = [];
  for (const [operation, fields] of prior) {
    const current = next.get(operation);
    if (!current) changes.push({ operation, reason: "Operación eliminada", risk: true });
    else for (const field of current) {
      if (!fields.has(field)) changes.push({ operation, reason: "Nuevo requisito · " + field, risk: true });
    }
  }
  for (const operation of next.keys()) {
    if (!prior.has(operation)) changes.push({ operation, reason: "Operación nueva", risk: false });
  }
  return changes.sort((a, b) => Number(b.risk) - Number(a.risk));
}

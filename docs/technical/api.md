# Mnemo · QA Memory — referencia de API (`/v2`)

Referencia de todas las rutas que monta el backend. Fuente de verdad: `src/api_v2.py` (único router, incluido por `asgi.py`) y los modelos de `src/multitenant_models.py`.

El punto de entrada es `asgi:app` (`uvicorn asgi:app`), que monta **solo** el router `/v2`.

---

## Autenticación

| Esquema | Cómo | Dónde |
|---|---|---|
| **JWT** | `Authorization: Bearer <jwt-supabase>` (validado contra el JWKS de Supabase) | Todas las rutas salvo las de abajo |
| **Pública** | Sin credenciales | `GET /v2/health`, `GET /v2/certificates/pubkey`, `POST /v2/certificates/verify` |
| **HMAC** | Firma `X-Hub-Signature-256` del cuerpo con `CI_WEBHOOK_SECRET` | `POST /v2/ci/webhook` |
| **Token de ingesta** | `Authorization: Bearer mnemo_it_…` o cabecera `X-Mnemo-Token` | `POST /v2/ci/ingest` |

En la columna *Auth* de las tablas: **miembro** = el usuario debe pertenecer a la org (la comprobación la hace el repositorio; según el endpoint, un no-miembro recibe 403, 404 o una lista vacía); **owner/admin** = además exige ese rol en la org.

## Errores comunes

| Código | Cuándo |
|---|---|
| 400 | Datos inválidos detectados en el servicio (`ValueError`) |
| 401 | Sin token, token inválido/caducado, firma HMAC incorrecta o token de ingesta inválido/revocado |
| 403 | No es miembro, o falta el rol owner/admin |
| 404 | Recurso inexistente o ajeno (run, familia, certificado, ítem, proyecto…) |
| 409 | Conflicto (instalación de GitHub ya vinculada a otra org; import sin integración Atlassian) |
| 413 | Subida o cuerpo por encima de la cota (`INGEST_MAX_BYTES` / `CI_MAX_BODY_BYTES`, 10 MiB por defecto) |
| 422 | Validación del cuerpo (Pydantic) o regla de negocio concreta (ver cada endpoint) |
| 429 | Cuota de import excedida |
| 500 | Fallo al renderizar el PDF del acta |
| 502 | Error de base de datos (`Database error`) o de una API externa (GitHub, Jira, Xray) |
| 503 | Stack multitenant sin configurar (`Multi-tenant KB not configured`), clave de firma ausente, integración externa sin configurar o IA no disponible donde no hay degradación posible |

## Degradación sin LLM

El LLM es opcional en casi toda la API. Si el proveedor no se puede construir o falla, los endpoints devuelven un resultado determinista en lugar de un 500:

- **Sin IA (degradan a determinista):** narrativa de assurance (`narrative: null`), briefing, `defects/ask`, `knowledge/ask`, onboarding, plan de pruebas, `automation/generate`, recomendaciones de `graph/gaps`, ticket y self-heal de acciones.
- **Requieren IA (503 si no hay):** `POST /v2/defects/{id}/root-cause` y `POST /v2/knowledge/proposals/{id}/refine` (la propuesta queda intacta).
- **Nunca usan IA:** el veredicto firmado del acta, el índice de continuidad y el acta de traspaso, el import desde Atlassian.

---

## Salud

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `GET` | `/v2/health` | `{status, model, llm, multi_tenant_enabled}`. Con `?probe=true` hace una llamada mínima real al LLM e informa del error crudo; sin `probe` solo valida la configuración | Pública |

---

## Organizaciones

| Método | Ruta | Cuerpo | Respuesta | Auth |
|---|---|---|---|---|
| `GET` | `/v2/orgs` | — | `OrganizationResponse[]` | JWT |
| `POST` | `/v2/orgs` | `{name}` (2–120) | `OrganizationResponse`; el creador queda como `owner` | JWT |
| `POST` | `/v2/orgs/join` | `{join_code}` (4–32) | `OrganizationResponse`; entra como `viewer`; 404 si el código no existe o ha caducado | JWT |
| `POST` | `/v2/orgs/{org_id}/join-code/rotate` | — | `{join_code, join_code_expires_at}`; invalida el anterior (caduca a los 7 días) | JWT owner/admin |
| `GET` | `/v2/orgs/{org_id}/members` | — | `[{user_id, role, email, display_name, created_at}]` | JWT owner/admin |
| `PATCH` | `/v2/orgs/{org_id}/members/{user_id}` | `{role}` | `{user_id, role}`; 403 si un admin toca a un owner o alguien se sube a sí mismo; 409 si la org se quedaría sin owner | JWT owner/admin |
| `DELETE` | `/v2/orgs/{org_id}/members/{user_id}` | — | `{removed: true}`; mismas reglas (cualquiera puede salir él mismo, salvo el último owner) | JWT owner/admin |

`OrganizationResponse = {id, name, join_code, join_code_expires_at, role, created_at}`; `join_code` y su caducidad solo llegan a owner/admin (para el resto, `null`).

### Proyectos

| Método | Ruta | Cuerpo | Respuesta | Auth |
|---|---|---|---|---|
| `GET` | `/v2/projects?org_id=&include_archived=true` | — | `[{id, key, name, description, is_example, archived, created_at, last_run_at, runs, knowledge}]` | JWT + miembro |
| `POST` | `/v2/projects` | `{org_id, key, name?, description?}`: `key` y `name` de una línea (1–200, sin caracteres de control) | 201 con el proyecto; 409 si la clave ya existe | JWT owner/admin |
| `PATCH` | `/v2/projects/{id}` | `{name?, description?, archived?}` | El proyecto; 404 si no existe | JWT owner/admin |

La **clave** (`key`) es la que manda el CI en `project` y va dentro de las actas firmadas: no se cambia nunca. Las ingestas crean el proyecto solas si no existe; un admin edita el nombre visible y archiva. Un proyecto archivado deja de ofrecerse en el selector, pero sus datos y actas siguen intactos.

**Matriz de permisos** (`src/orgs/permissions.py`, aplicada con `enforce(...)` de `src/orgs/access.py`): `viewer` solo lee; `member` hace el trabajo diario de QA (subir informes, etiquetar, crear/editar conocimiento, resolver desempates, generar planes y tests); preguntar a la memoria (`/defects/ask`, `/knowledge/ask`) es leer, así que también puede el `viewer`; `owner`/`admin` además configuran integraciones y tokens, publican el gate, aprueban acciones, emiten actas, abren PRs de automatización (`/automation/pr`) y gestionan miembros.

---

## Ingesta y CI

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `POST` | `/v2/ingest/report` | Multipart: `file`, `project`, `org_id`, `source` (por defecto `auto`). → `IngestReportResponse {run_id, ingested, known, novel, deduplicated, triage, verdict, gate, memory}`. Encadena el mismo pipeline que `/ci/ingest` (ver abajo). Orden: JWT → cota `Content-Length` (413) → campos (422) → membresía (403) → lectura del archivo y embeddings | JWT + miembro |
| `POST` | `/v2/ingest/jira/file` | Multipart: `file` (export de Jira), `project`, `org_id` → `JiraIngestResponse {run_id, ingested, known, novel, skipped}` | JWT + miembro |
| `POST` | `/v2/ingest/jira/pull` | `{org_id, project}`: pull vía la integración Jira configurada → `JiraIngestResponse`; 502 si falla la API de Jira | JWT + miembro |
| `GET` | `/v2/runs?org_id=&project=&limit=&offset=` | Histórico de runs (más reciente primero) con el veredicto del acta más reciente, `risk_score` y nº de fallos. `limit` por defecto 50, acotado a 1–100; lista vacía si no es miembro | JWT + miembro |
| `POST` | `/v2/ci/webhook` | Artefacto JSON de CI firmado (ver abajo) → `CiWebhookResponse` | HMAC |
| `POST` | `/v2/ci/ingest` | Ingesta genérica: multipart `file` + `project` (+ `source`, por defecto `auto`; opcionales `commit_sha` y `branch`) | Token de ingesta |
| `POST` | `/v2/ingest/tokens` | `{org_id, name, scope?, project?, expires_in_days?}` → crea un token. `scope` = `ingest` (CI, por defecto, prefijo `mnemo_it_`) o `read` (asistentes de IA por MCP, prefijo `mnemo_rt_`). `project` solo para `read` (422 si no existe o es de ingesta); `expires_in_days` 1–365. El token en claro **solo se devuelve aquí**; en BD vive su sha256 | JWT + owner/admin |
| `GET` | `/v2/ingest/tokens?org_id=&scope=` | Lista los tokens de la org (sin el claro), con `scope`, `project` y `expires_at`; `scope` filtra por ámbito | JWT + miembro |
| `POST` | `/v2/ingest/tokens/{token_id}/revoke` | Revoca un token → `{revoked: true}`; 403 si no existe, ya estaba revocado o falta el rol | JWT + owner/admin |

Las rutas de subida aplican `INGEST_MAX_BYTES` (413). La ingesta de reports es idempotente: reentregar el mismo artefacto devuelve `deduplicated: true` sin repetir el pipeline.

### `POST /v2/ci/webhook`

Cuerpo `CiRunArtifact`: `{project, org_id, commit_sha, source (por defecto "playwright"), run_uid?, part_index?, part_count?, tests: [{test_name, status: pass|fail|flaky|skipped, retried, error_type?, message?, trace?, file?, line?, dom?}]}` (máx. 10 000 tests).

Orden de comprobaciones: `CI_SERVICE_ORG_ID` configurado (503 sin leer el cuerpo; la vía multi-organización es `/v2/ci/ingest` con token) → cota `CI_MAX_BODY_BYTES` (413, también para cuerpos troceados: la corta el ASGI) → firma HMAC (401) → `CI_SERVICE_USER_ID` configurado (503) → validación del artefacto (422) → artefactos de otra org que no sea `CI_SERVICE_ORG_ID` (403). Cada parte se identifica por `(org_id, run_uid, part_index)`. Para una matriz, enviar el mismo `run_uid`, proyecto, fuente y commit en todas las partes, con `part_index` de 1 a `part_count` (máximo 256). Ambos campos valen 1 por defecto. El servidor consolida los resultados y pospone el triaje, la firma y la publicación mientras `pending_parts` sea positivo. Una reentrega idéntica es idempotente. Reutilizar la identidad con contenido incompatible devuelve 409.

Respuesta `CiWebhookResponse = {run_id, ingested, known, novel, results_recorded, snapshots_saved, deduplicated, triage, verdict, gate}`.

### `POST /v2/ci/ingest`

Cualquier CI se enchufa **con un token, sin instalar nada propietario**: se sube el report tal cual lo genera el runner (JUnit, TestNG, Robot, Allure, Playwright, Cypress o Cucumber, con autodetección).

Orden: autenticación por token (401; 403 si la org del token no tiene ningún owner/admin) → cota por `Content-Length` (413) → parseo del multipart (422 si faltan `file` o `project`; 400 si `project` supera 200 caracteres, si `commit_sha` no es un SHA hexadecimal de 7-40 caracteres o si `branch` supera 255 o lleva caracteres de control). El multipart se parsea a mano **después** de autenticar, para que un anónimo no pueda forzar el volcado de archivos enormes.

```bash
curl -sS -H "Authorization: Bearer $MNEMO_INGEST_TOKEN" \
     -F file=@test-results/junit.xml \
     -F project=mi-proyecto \
     -F commit_sha=$GITHUB_SHA -F branch=$GITHUB_REF_NAME \
     https://<backend>/v2/ci/ingest
# → {"run_id": "…", "ingested": …, "known": …, "novel": …, "deduplicated": false,
#    "triage": {...}, "verdict": "apto|apto-con-reservas|no-apto|sin_confirmar", "gate": "…",
#    "memory": {"remembered": 1, "families": [{family_id, title, label_text, url}],
#               "text": "Mnemo tiene memoria del equipo sobre 1 familia…", "detail": false} | null}
```

Para imprimirlo en el log del job: `… | jq -r '.memory.text // empty'`. Por token (y por el webhook) el bloque es un **resumen sin contenido** —recuento, títulos y enlace a la app—: un token no es una persona miembro y el log del CI puede ser público. Las razones y lecciones se ven en la app, en el check de un repo privado y en la subida web (`/ingest/report`, que devuelve el detalle).

Con `commit_sha`, el run queda ligado al commit: el gate puede publicar el check en el PR, el manifiesto del acta lo lleva (y `branch`, si viene) y el triaje detecta intermitencias en el mismo SHA. Para JUnit, Playwright, Cypress y Allure se guarda además el resultado de cada test, pasados incluidos (`test_results`), que alimenta las señales `retry_passed_in_run` e `intermittent_same_sha`; Robot, TestNG y Cucumber aún no lo aportan.

El token es una **credencial de la organización**, no de la persona que lo creó: la ingesta se autoriza por la org del token (válido y no revocado). El pipeline corre con el creador si sigue siendo owner/admin y, si no (p. ej. dejó la organización), con el owner —o, en su defecto, el admin— vigente más antiguo; `created_by` queda solo para auditoría. Para cortar el acceso hay que **revocar el token**: ni la salida ni la degradación de quien lo creó lo desactivan. Tabla `ingest_tokens` (migración `024`): RLS con lectura para miembros y escritura solo admin, sin grants de escritura a `authenticated`; la gestión va siempre por la API.

### Pipeline post-ingesta (webhook, `/ci/ingest` y `/ingest/report`)

Si el run es nuevo —o llega deduplicado pero se quedó sin triaje (tiene fallos y ningún veredicto) o sin acta—, los tres endpoints encadenan **ingesta → triaje → acta firmada → gate**, cada etapa best-effort: si una falla queda en el log, su campo de la respuesta vuelve `null` y lo ya commiteado se conserva.

**Memoria en el flujo** (`src/memory/`): con lo que el equipo dejó escrito sobre cada familia del run —etiqueta y su razón (autor por nombre visible y fecha), hasta 3 lecciones activas enlazadas, en cuántos runs y proyectos apareció—, Mnemo devuelve el bloque `memory` en la respuesta (`null` si no hay nada escrito; máx. 5 familias, las que más fallos aportan) y el gate añade la sección «Lo que Mnemo recuerda» al check run. **Solo en repositorios privados** (consulta cacheada 10 min por repo): en uno público el check lo ve cualquiera, así que lleva un enlace a la app sin el detalle; la misma regla aplica a la sección «Lo que sabe el equipo» del ticket propuesto. Solo cuentan como lecciones los tipos de conocimiento que lo son (nunca `dato_prueba` ni `contacto`), y la razón citada es la de la etiqueta vigente. Es solo presentación (no cambia el veredicto ni lo firmado) y best-effort. El texto sale saneado (credenciales, tokens, datos personales) y con menciones y HTML neutralizados.

Después de enviar la respuesta, una `BackgroundTask` genera **propuestas de conocimiento** para hasta 3 familias sin lección (el CI no espera al LLM). Se omite si el stack multitenant o el LLM no están configurados; los fallos solo se registran en el log.

---

## Servidor MCP (asistentes de IA, solo lectura)

`POST /mcp` — transporte *Streamable HTTP* de MCP **sin estado** y con respuestas JSON (versiones 2024-11-05 a 2025-11-25). `GET` y `DELETE` → 405. Guía de conexión para Claude Code, Cursor y Copilot: [`docs/guias/mcp.md`](../guias/mcp.md).

- **Auth:** `Authorization: Bearer mnemo_rt_…` (token de ámbito `read`, válido, no revocado ni caducado) → 401 con `WWW-Authenticate` si no. Un token de ingesta no vale aquí, ni uno de lectura en `/v2/ci/ingest`. Las lecturas corren con el owner/admin vigente de la org (como la ingesta); 403 si no hay ninguno.
- **Orden:** `Origin` (si viene y no está en `MCP_ALLOWED_ORIGINS` → 403, defensa contra *DNS rebinding*) → límite por token, antes de tocar la BD (`MCP_RATE_PER_MINUTE`, por defecto 60, ráfaga `MCP_BURST` 20 → 429 con `Retry-After`) → token en BD (antes de leer el cuerpo) → JSON-RPC. Cuerpo máximo 64 KB.
- **Métodos:** `initialize`, `ping`, `tools/list`, `tools/call`; notificaciones → 202. Sin lotes.
- **Herramientas** (todas de solo lectura, deterministas, **sin LLM**: el asistente del cliente redacta):

| Herramienta | Argumentos | Devuelve |
|---|---|---|
| `list_projects` | — | Proyectos activos que alcanza el token (clave, nombre, runs, último run, conocimiento) |
| `search_memory` | `query`, `project?`, `limit?` (1–20) | Fuentes (conocimiento + familias) por significado, con relevancia |
| `get_failure_memory` | `test_name?`, `error_message?`, `error_type?`, `file?`, `trace?`, `project?` | Familias que encajan (por huella exacta, nombre del test o parecido del mensaje) con etiqueta, razón humana, lecciones, runs y proyectos |
| `get_project_overview` | `project?` | Índice de continuidad con desglose e inventario + última acta (puntuación y fecha) |

Con un token atado a un proyecto, todo se limita a ese proyecto (más el conocimiento de toda la organización) y pedir otro es un error. Una familia que también falla en otro proyecto sale solo con su etiqueta y las lecciones del proyecto (`compartida: true`): su razón, autor, título y fechas pueden ser de ese otro proyecto (`triage_corrections` no guarda proyecto), y en `search_memory` se omite. Los kinds `dato_prueba` y `contacto` nunca salen por MCP. La salida se limpia de caracteres invisibles (control, formato, uso privado), pasa por `sanitize_for_llm`, neutraliza imágenes Markdown, se recorta y va marcada como **dato** (`aviso`), nunca instrucciones. Cada llamada se registra (token, org, proyecto, herramienta, resultado, ms), sin el texto.

## Triaje

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `GET` | `/v2/triage/run/{run_id}` | Veredictos de triaje del run → `TriageVerdictResponse[] {id, failure_id, category, confidence, rule_applied, requires_approval, llm_assisted, status, evidence_bundle}` | JWT + miembro |
| `POST` | `/v2/triage/run/{run_id}/resolve` | Resuelve los tiebreaks pendientes del run → `{resolved, pending}` | JWT + miembro |

---

## Assurance y briefing

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `GET` | `/v2/assurance/run/{run_id}` | `{run_id, ingested, known, novel, risk, top_families[], narrative}`. `risk = "atencion"` si hay familias nuevas; si no, `"ok"`. `narrative` es `null` sin LLM. 404 si el run no existe | JWT + miembro |
| `GET` | `/v2/runs/{run_id}/briefing` | Resumen ejecutivo: `{verdict, summary, recommendation, highlights[], citations[]}`. `verdict` vale `"sin certificar"` si el run no tiene acta. Degrada sin LLM. 404 si el run no existe | JWT + miembro |

---

## Defectos y calibración

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `GET` | `/v2/defects?org_id=` | Familias de defecto → `{id, title, status, occurrence_count, first_seen, last_seen, label, has_lesson, projects[]}[]` | JWT + miembro |
| `GET` | `/v2/defects/{defect_id}` | Linaje: `{family: {id, title, status, occurrence_count, root_cause, label_reason}, failures: [{id, test_name, error_type, project, source, created_at}]}` | JWT + miembro |
| `PATCH` | `/v2/defects/{family_id}/label` | `{label, reason?}` → `{family_id, label}`. Ver nota | JWT + miembro |
| `POST` | `/v2/defects/{defect_id}/root-cause` | Causa raíz por LLM → `{defect_id, root_cause, cached}`. Devuelve la cacheada salvo `?regenerate=true`. 404 si no existe; 503 si la IA no está disponible o no produce resultado | JWT + miembro |
| `GET` | `/v2/defects/{defect_id}/memory` | Lo que el equipo recuerda de la familia → `{family_id, title, label, label_text, reason, reason_by, reason_by_active, reason_at, lessons[], projects[], runs, has_memory, related[]}`. `related` = hasta 3 elementos de conocimiento parecidos que no son ya lección (`?related=false` lo omite y no carga el modelo). 404 si no existe | JWT + miembro (viewer incluido) |
| `POST` | `/v2/defects/ask` | `{org_id, question, project?}` (≤2000) → `{answer, citations[], families[]}`: búsqueda semántica sobre las familias (k=8) + respuesta del LLM; degrada sin LLM | JWT + miembro (viewer incluido) |
| `GET` | `/v2/calibration/metrics?org_id=` | Métricas del lazo de aprendizaje → `{total, aciertos, accuracy, familias_calibradas, por_categoria}`; 404 si la org no existe o no es miembro | JWT + miembro |

**Etiquetado.** `label` ∈ `flaky` / `real` / `maintenance` / `infra` / `unknown` (otro valor → 422; familia inexistente o ajena → 404). El cambio se registra como corrección humana frente a la predicción del motor, que alimenta la calibración. Si llega `reason`, el endpoint **embebe la razón** (best-effort: si el modelo falla, la etiqueta se guarda igual con el vector a `NULL` y `scripts/reembed.py` lo completa después). La búsqueda semántica de familias tiene en cuenta ese vector, y la razón vuelve como `label_reason` en el linaje.

**Root cause → propuesta.** Cuando se calcula una causa raíz nueva, se deja además una propuesta de lección en la bandeja de conocimiento (best-effort; nunca rompe la respuesta).

---

## Acciones (self-heal)

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `POST` | `/v2/actions/run/{run_id}/propose` | Cuenta las propuestas guardadas por tipo en `{quarantine, ticket, self_heal, skipped}`. Devuelve 409 si el triaje ha cambiado y conserva la bandeja vigente | JWT + miembro |
| `GET` | `/v2/actions?org_id=&status=` | Acciones de la org; `status` opcional ∈ `proposed` / `approved` / `rejected` / `materializing` / `materialized` (otro valor → 400) | JWT + miembro |
| `POST` | `/v2/actions/{action_id}/approve` | Aprueba y materializa (p. ej. quarantine → PR en GitHub) → `{approved, materialized, artifact_ref}`. 400 datos inválidos, 503 GitHub App sin configurar, 502 error de la API de GitHub | JWT + miembro |
| `POST` | `/v2/actions/{action_id}/reject` | `{reason}` → `{rejected}` | JWT + miembro |

Por categoría del triaje: `flaky` → cuarentena, `real` → ticket con causa raíz, `maintenance` → self-heal. Las partes con LLM (causa raíz del ticket, explicación del self-heal) se construyen en el momento de uso y degradan si el LLM no está.

---

## Certificados (actas) y verificación pública

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `POST` | `/v2/certificates/run/{run_id}` | Emite el acta firmada del run → `CertificateResponse`. 422 si el run no existe o tiene fallos sin triar; 503 sin clave de firma | JWT + **owner/admin** |
| `GET` | `/v2/certificates/{run_id}` | Lee el acta → `CertificateResponse`; 404 si no existe | JWT + miembro |
| `GET` | `/v2/certificates/{run_id}/html` | Acta renderizada en HTML; 404 si no existe | JWT + miembro |
| `GET` | `/v2/certificates/{run_id}/pdf` | Descarga en PDF (`certificate-{run_id}.pdf`); 404 si no existe, 500 si falla el render | JWT + miembro |
| `GET` | `/v2/certificates/pubkey` | `{algorithm: "ed25519", public_key_pem}`; 503 si no hay clave pública configurada | **Pública** |
| `POST` | `/v2/certificates/verify` | `{canonical_json, signature}` → `{valido}` | **Pública** |
| `POST` | `/v2/gate/run/{run_id}` | Publica el resultado del gate como check en el commit de GitHub → `{verdict, conclusion, check_run_url}`. 422 datos inválidos, 503 GitHub App sin configurar, 502 error de GitHub | JWT + miembro |

`CertificateResponse = {run_id, verdict, risk_score, canonical_json, signature, created_at, share}`. `share` es el acta empaquetada (base64url) para viajar en el fragmento de un enlace de verificación; cadena vacía si no cabe en un enlace usable.

`verdict` ∈ `apto` / `apto-con-reservas` / `no-apto` / `sin_confirmar`. El acta es **schema `mnemo.cert.v3`** e incluye un **`execution_manifest`** firmado (`{total, passed, failed, skipped, flaky, complete, source_format, artifact_sha256, commit_sha}`): registra qué se ejecutó, no solo los fallos. Un run limpio sin manifiesto completo (no se puede probar que corrieron tests) da **`sin_confirmar`**, no `apto`; un run con fallos sigue siendo rojo. Emitir a mano exige owner/admin; la auto-emisión del pipeline de CI no.

El gate publica `failure` para `no-apto` y `sin_confirmar`, `neutral` para `apto-con-reservas` y `success` para `apto`. La ejecución debe tener contadores coherentes y al menos una prueba efectiva.

`pubkey` y `verify` son **sin auth a propósito**: la verificación es criptografía pura (firma + payload + clave pública, sin datos de ningún tenant) y su valor está en que un tercero (cliente, auditor) pueda comprobar un acta sin cuenta en Mnemo, también desde la página `/verify` del frontend u offline con la clave pública. `verify` es agnóstico del schema: sirve igual para actas de release y de traspaso. Como depende del servicio de certificados, devuelve 503 si el stack multitenant no está configurado.

---

## Project Brain y ensayos de relevo

Requiere las migraciones `041_handover_drills.sql`, `042_handover_repeats.sql` y `043_handover_draft_saved_at.sql`. Salvo la cartera, las rutas reciben `org_id` (UUID) y `project` (clave de un proyecto activo, hasta 300 caracteres) en la consulta. La sesión identifica a la persona. Las escrituras se registran en PostgreSQL y el cliente vuelve a consultar el panel salvo para el guardado de borradores.

| Método | Ruta | Respuesta | Auth |
|---|---|---|---|
| `GET` | `/v2/brain` | Índice, pruebas observadas, señales priorizadas, referencias, tareas sugeridas, ensayos visibles y bloqueos | JWT + miembro de la organización |
| `GET` | `/v2/brain/portfolio` | Solo recibe `org_id`. Agregados de proyectos activos de la organización | JWT y owner/admin |
| `GET` | `/v2/brain/report` | Resumen agregado del proyecto en una lectura consistente, sin paginación ni notas | JWT y owner/admin |
| `POST` | `/v2/brain/drills` | `{"ok":true}` y, para `save`, la nueva `version` y `draft_saved_at` (fecha ISO 8601) | JWT y rol según la acción |

El panel incluye `health` con `days`, `partial`, `critical` (fichas marcadas), `total`, `urgent`, `counts` por categoría e `items`. Las claves ausentes de `counts` equivalen a cero hallazgos en la muestra. Cada elemento contiene `kind`, `priority` (1 alta, 2 media, 3 baja), `reason`, `action`, `refs` y `affected`. Puede incluir extractos de conflicto o el nombre, fecha y ejecución de una prueba de ejemplo. Los identificadores de autores no forman parte de la respuesta. Consulta los [criterios de revisión](../functional/project-brain.md#knowledge-health--salud-del-conocimiento).

La cartera devuelve `org_id` y `projects`. Cada fila contiene `id`, `key`, `name`, `last_review`, `blockers`, `repeated` (subconjunto de bloqueos abiertos), `evidence` y su desglose `ready`, `pending`, `changed`. Los valores nulos indican ausencia de datos. El servidor comprueba la pertenencia y el rol en la misma transacción de lectura que calcula los indicadores.

El informe devuelve `project`, `project_id`, `generated_at`, `total`, `open_blockers`, los estados de seguimiento (`ready`, `unresolved`, `pending`, `changed`, `compared`) y los resultados comparables (`recovered`, `assisted`, `blocked`). `outdated` cuenta soluciones que perdieron vigencia tras validar. Las sumas `before_minutes`, `after_minutes`, `before_help` y `after_help` son nulas sin pares comparables. El navegador prepara el HTML sin firma.

El panel devuelve `task_signature` (huella SHA-256 de las tareas propuestas), `reviewer_available` (hay otro administrador o propietario) y `pending_count` (total de envíos ajenos que la sesión puede revisar). Para cada aviso de pruebas, `affected` cuenta los nombres afectados y `examples` contiene hasta tres de ellos. El campo `run_id` corresponde al primer ejemplo si hay un resultado asociado.

El cuerpo JSON usa el discriminador `action`. Un usuario con rol `viewer` solo tiene lectura. Por proyecto, cada participante puede tener un único ensayo en borrador o enviado. Las modificaciones del ensayo exigen el par `drill_id` y `version` devuelto por el panel. El servidor bloquea la fila y comprueba la versión antes de aplicar cambios.

| Acción | Datos y reglas |
|---|---|
| `practice` | Requiere `track`, `task_signature` y el mismo `domain` opcional de la consulta de aprendizaje. El servidor reconstruye las tareas del usuario. Devuelve 409 si la selección ha cambiado o hay otro ensayo abierto. |
| `start` | El servidor genera de una a cinco tareas del proyecto. Si se envía la huella opcional `task_signature` del panel y las tareas han cambiado, responde 409 sin crear el ensayo. |
| `save` o `submit` | El participante envía `answers` en el orden de las tareas. Cada respuesta incluye `outcome` (independent, assisted o blocked), `minutes` (1–1440), `interventions` (0–100) y `note` (1–800 caracteres). En un envío, `independent` exige cero intervenciones y `assisted` exige al menos una. Solo `save` permite tareas nulas y respuestas incompletas con cero minutos, nota vacía o intervenciones pendientes. |
| `discard` o `withdraw` | El participante elimina su borrador o recupera como borrador un ensayo que sigue pendiente de revisión. |
| `validate` o `return` | Otro owner/admin revisa el envío con `feedback` de 1–800 caracteres. Validar cierra el ensayo y crea un bloqueo por cada tarea bloqueada. Devolver permite editar y reenviar. |
| `resolve` | Owner/admin envía `drill_id`, `task_index` (desde cero), `item_id` y `revision` de la ficha activa del proyecto que documenta la solución. El cierre se verifica contra esa revisión y un bloqueo todavía abierto. El bloqueo se reabre si la revisión cambia o la ficha deja de ser válida. |
| `repeat` | Un miembro distinto del autor envía las mismas cuatro referencias que en `resolve`. El servidor reconstruye una única tarea con `solution` y conserva la revisión. Solo puede revisar un owner/admin ajeno a ambos participantes. |

El panel ofrece `repeat_options` a miembros y `recovery` a responsables. El informe agrupa por bloqueo original y devuelve `total`, `compared`, `recovered`, `changed` y hasta 20 pares sin notas. Los estados son `open`, `ready`, `pending`, `changed` y `compared`. La validación conserva `comparable` según la vigencia de la solución en ese momento. `current` indica si sigue vigente hoy.

Errores específicos de estas rutas incluyen 403 por rol o transición prohibida, 404 por recurso fuera de alcance, 409 por conflicto de versión o estado, 422 por formato y 502 ante un fallo de PostgreSQL. [Procedimiento, visibilidad y límites](../functional/project-brain.md).

## Continuidad y acta de traspaso

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `GET` | `/v2/continuity?org_id=` | Sin `project`: `{projects: [...]}`, los proyectos con runs o conocimiento (lista vacía si no es miembro) | JWT + miembro |
| `GET` | `/v2/continuity?org_id=&project=` | Índice de continuidad del proyecto → `{score, dimensions[], inventario}`. 404 si el proyecto no existe o el usuario no es miembro (mismo 404 en ambos casos, para no revelar qué orgs existen) | JWT + miembro |
| `POST` | `/v2/continuity/handover` | `{org_id, project (1–200), de?, para? (≤120 cada uno)}` → emite y firma el acta de traspaso: `{canonical_json, signature, share, score, created_at}`. `de` y `para` (quién se va y quién llega) se recortan y, si quedan vacíos, se firman como `null`. 403 sin rol, 404 proyecto inexistente, 503 sin clave de firma | JWT + **owner/admin** |
| `GET` | `/v2/continuity/handover/latest?org_id=&project=` | Última acta del proyecto con su enlace regenerado → `{canonical_json, signature, score, project, created_at, share, integridad}`; 404 si no hay ninguna o no es miembro | JWT + miembro |

**Índice.** Determinista y 100 % SQL (sin LLM): misma entrada, mismo número. Cuatro dimensiones, cada una `{key, label, num, den, ratio, weight}`:

| `key` | Mide | Peso |
|---|---|---|
| `memoria_defectos` | Familias recurrentes (≥2 apariciones) con conocimiento activo vinculado | 0,35 |
| `razon_etiquetas` | Familias etiquetadas por un humano cuya corrección tiene razón escrita | 0,25 |
| `oficio` | Cuántos de los tipos `runbook`, `dato_prueba`, `contacto`, `decision` tienen al menos un elemento con contenido | 0,25 |
| `reglas_respaldadas` | Reglas de negocio y riesgos con una lección o patrón del mismo dominio | 0,15 |

`score` es la media ponderada (0–100) sobre las dimensiones medibles (con denominador). Con menos de 2 dimensiones medibles vale `null` («sin datos suficientes»). Umbrales de calidad, para que el índice no se infle con notas vacías: una razón de etiqueta cuenta si tiene al menos 20 caracteres, y un tipo de oficio cuenta si al menos uno de sus elementos suma 40 caracteres entre `challenge` y `approach` (`src/continuity/index.py`). `inventario` = `{familias, familias_con_leccion, conocimiento_por_kind, dominios, etiquetas, etiquetas_con_razon}`.

**Acta de traspaso.** Schema `mnemo.traspaso.v3`; el payload firmado lleva `{schema, org_id, project, created_at, emitted_by, continuity: {score, dimensions}, inventario, contenido: {n, sha256, por_tipo}, traspaso: {de, para}, mnemo_version, key_id}`. El desglose y los pesos viajan dentro, así que el acta es recalculable y comparable con otras emitidas con pesos distintos.

- `contenido` es la huella de lo depositado (`src/continuity/manifest.py`): `n` elementos (conocimiento activo del proyecto con dominio y vínculos, más familias con sus ejecuciones y decisión vigente), `por_tipo` su recuento por tipo, y `sha256` la raíz calculada sobre la huella de cada elemento.
- `integridad` (solo en `handover/latest`) = `{intacto, n_acta, n_actual}`: Mnemo recalcula la huella actual y la compara con la firmada. Vale `null` en las actas `mnemo.traspaso.v1`, que no firmaban contenido.

Se verifica por la misma puerta pública que el acta de release. Las actas v2 conservan su cálculo original de la huella y las v1 siguen verificando. El verificador no mira el esquema y elige la clave por el `key_id` firmado.

---

## Conocimiento (memoria de QA)

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `POST` | `/v2/knowledge` | Crea un ítem: `{org_id, kind, title, challenge?, approach?, outcome?, domain?, tags[], project?, defect_family_id?, run_id?}`. 400 si el kind no es válido; 403 si no es miembro | JWT + miembro |
| `GET` | `/v2/knowledge?org_id=&kind=&domain=&project=&status=&defect_family_id=` | Lista ítems (filtros opcionales) | JWT + miembro |
| `GET` | `/v2/knowledge/insights?org_id=&project=&days=90` | Revisión de antigüedad, discrepancias e impacto. Requiere un proyecto concreto. Devuelve 404 si no está disponible y 422 si faltan parámetros | JWT + miembro |
| `GET` | `/v2/knowledge/{item_id}?org_id=` | Un ítem; `org_id` es obligatorio (422 si falta); 404 si no existe | JWT + miembro |
| `GET` | `/v2/knowledge/{item_id}/revisions?org_id=` | Historial descendente con `revision`, `recorded_at`, `actor_id` y `content`. 404 si no está disponible | JWT + miembro |
| `PATCH` | `/v2/knowledge/{item_id}` | `{org_id, expected_revision?, …campos}` edita `kind`, `title`, `challenge`, `approach`, `outcome`, `domain`, `tags`, `project` o `status` (`activo` / `obsoleto`). 404 si no existe o sin permiso | JWT + autor, u owner/admin |
| `DELETE` | `/v2/knowledge/{item_id}?org_id=` | Borrado definitivo del ítem y sus revisiones → `{deleted: true}`; misma autoridad que la edición | JWT + autor, u owner/admin |
| `POST` | `/v2/knowledge/search` | `{org_id, query, k, project?}` (k 1–100, por defecto 8): búsqueda semántica unificada sobre ítems y familias de defecto → `[{id, type: knowledge|defect, title, content, confidence}]` | JWT + miembro |
| `POST` | `/v2/knowledge/ask` | `{org_id, question, project?}`: devuelve `answer`, `citations`, `sources` y `retrieved` de la misma consulta. Incluye la revisión del conocimiento citado | JWT + miembro (viewer incluido) |

**Ámbito.** En preguntas, búsqueda semántica, onboarding y planes, `project` incluye el conocimiento del proyecto y el compartido con la organización (`project` nulo). Las búsquedas de defectos con proyecto excluyen familias que también aparecen en otros proyectos. El catálogo de fichas usa coincidencia exacta. La ausencia del filtro permite consultar toda la organización. Para separar clientes con permisos distintos, utiliza organizaciones independientes y destinos de publicación con los mismos participantes.

**Revisiones.** La migración 039 registra una primera versión de los ítems existentes con autor desconocido. El cliente debe reenviar la `revision` leída como `expected_revision` al editar. Un 409 indica que debe consultar la ficha actual y conciliar los cambios. Omitir el campo mantiene compatibilidad con clientes anteriores y solo protege frente a cambios durante la petición. Para borrar un valor opcional envía `null`. Omitirlo lo conserva. Los campos obligatorios y las etiquetas rechazan `null`.

**Evidencia.** Las citas deben pertenecer al contexto de esa petición. Preguntas, onboarding y planes excluyen fichas de tipo `contacto` y `dato_prueba` antes de enviar el contexto al modelo. Una pregunta sin citas válidas devuelve una abstención. Los planes se pueden elaborar solo con la historia de usuario y señalan la falta de respaldo en `gaps`. Verificar los identificadores no demuestra que cada afirmación esté sustentada por el texto.

**Importación.** Desde la migración 040 (PostgreSQL 15 o posterior), una referencia externa se deduplica dentro de su organización y proyecto. Las aprobaciones y rechazos previos se conservan al reimportar en el mismo proyecto. Aplica la migración junto con el cambio del servidor, porque cambia la clave de conflicto del importador.

`kind` ∈ `regla_negocio`, `flujo`, `riesgo`, `glosario`, `leccion`, `reto`, `patron`, `runbook`, `dato_prueba`, `contacto`, `decision`. El contenido de las familias en la búsqueda incluye la razón de la etiqueta humana.

### Revisión de la memoria

En **Conocimiento → Revisión** selecciona un proyecto en la cabecera. La consulta se calcula al abrir la vista o actualizarla. No modifica datos, no consulta Jira o Confluence y no utiliza un proveedor de IA. Incluye las fichas del proyecto y las compartidas con la organización. Excluye contactos y datos de prueba.

La respuesta incluye `project`, `days`, `analyzed`, `partial` y tres listas. Cada referencia identifica la ficha y su revisión, título, proyecto, dominio y origen.

- `stale` muestra fichas activas sin editar durante al menos `days` días completos (1–3650, por defecto 90). Cuando no hay ediciones se utiliza la fecha de creación. Es un criterio de revisión y no un vencimiento automático.
- `conflicts` ofrece ejemplos de discrepancias entre fichas activas del mismo dominio, con las dos frases originales. Busca negaciones, términos opuestos y cantidades enteras con unidades reconocidas en frases casi idénticas. Las frases de hasta dos palabras requieren el mismo título. Dos fichas sin dominio también pueden compararse. El detector no interpreta excepciones, paráfrasis ni equivalencias entre unidades. Revisa las condiciones antes de editar.
- `impacts` compara la última revisión con la inmediatamente anterior. Incluye retiradas y omite revisiones anteriores de otros proyectos o tipos privados. Relaciona riesgos activos por dominio anterior o actual y por familia de defectos. Busca pruebas por familia de defectos observada en ese proyecto o por la etiqueta exacta `test:nombre de prueba` en cualquiera de las dos versiones. Un nombre repetido en suites distintas se agrupa. Cada prueba cuenta una vez.

**Ejemplo de uso.** Añade `test:login_otp` a una regla. Cambia su límite de 3 a 5 intentos y ejecuta la prueba en el proyecto seleccionado. En Impacto comprueba la revisión, el resultado y el identificador de ejecución. Si otra ficha del dominio mantiene la misma frase con 3 intentos, Discrepancias mostrará ambas versiones para contrastarlas.

**Lectura de los resultados.** `passing` cuenta solo las pruebas vinculadas cuyo último resultado es `pass` y cuyo registro de ejecución es posterior al cambio. Ante empates se prioriza fallo, intermitencia, omisión y finalmente aprobado. `before` indica un registro previo o simultáneo y `unknown` indica ausencia de resultados. La hora de ingesta puede diferir de la ejecución real. Este recuento orienta la regresión y no acredita cobertura funcional ni modifica el control de publicación.

**Alcance.** Se consideran las 500 fichas más recientes, hasta 128 patrones por ficha y hasta 20.000 filas de resultados y fallos en las 100 ejecuciones más recientes. Se devuelven hasta 50 avisos por categoría. `partial` avisa al superar alguno de esos límites. Para cada impacto se incluyen hasta 10 riesgos y 15 pruebas, con sus totales en `risk_count` y `test_count`. Las fichas anteriores a la migración 039 solo tienen historial a partir de su primera revisión registrada.

### Propuestas («la IA propone, el humano aprueba»)

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `GET` | `/v2/knowledge/proposals?org_id=&status=` | Bandeja de propuestas (`status` por defecto `pending`) | JWT + miembro |
| `POST` | `/v2/knowledge/proposals/generate` | `{org_id, family_ids?, cap}` (cap 1–20, por defecto 5): genera propuestas desde familias sin lección, una llamada LLM por familia → `{created, failed, remaining}` | JWT + miembro |
| `POST` | `/v2/knowledge/proposals/{id}/approve` | `{kind (por defecto leccion), title, challenge?, approach?, domain?, outcome?, tags[]}`: aprueba e inserta en la memoria de forma atómica. 403 si falta el rol o ya no está pendiente | JWT + owner/admin |
| `POST` | `/v2/knowledge/proposals/{id}/reject` | `{reason}` (≤500) → `{rejected: true}`; 403 si falta el rol o ya no está pendiente (una propuesta resuelta no se reabre) | JWT + owner/admin |
| `POST` | `/v2/knowledge/proposals/{id}/refine` | Una llamada LLM que condensa la propuesta y sugiere `kind`/`domain`. 404 si no existe o ya está resuelta; 503 si el LLM cae (la propuesta queda como estaba) | JWT + miembro |
| `POST` | `/v2/knowledge/import` | `{org_id, refs[], project?}` (1–10, cada una ≤500; `project` ≤200, obligatorio para páginas de Confluence —sin él, error por ref— y, para Jira, sustituye a la clave del proyecto) → `{created[], refreshed[], skipped[], errors[{ref, reason}]}` | JWT + miembro |

Además de `generate`, las propuestas nacen automáticamente al calcular una causa raíz y tras cada ingesta de CI (ver *Pipeline post-ingesta*).

**Import.** Determinista y sin LLM (el refinado es por propuesta). Acepta claves de Jira (`PAY-123`) y URLs de páginas de Confluence **del site configurado**; el host de una URL pegada nunca se usa para pedir datos. Deja las propuestas en la bandeja con enlace al original; los errores van por referencia en la respuesta. 409 sin integración Atlassian, 429 al superar 60 importaciones (secciones) por hora y org, 502 si falla la API de Jira.

---

## Onboarding

La práctica individual usa `GET /v2/brain/learning` con `org_id`, `project`, `track` (general, functional o technical) y `domain` opcional. Requiere una sesión con acceso al proyecto activo. Devuelve `domains`, `current` (draft, submitted o null), `total`, `counts`, `steps`, `task_signature`, `role`, `project` y `partial`. Los recuentos se calculan antes de seleccionar hasta cinco tareas. Solo participan resultados validados propios de ensayos ordinarios. No devuelve respuestas ni notas individuales. La acción `practice` de `POST /v2/brain/drills` permite iniciar el ensayo con rol de miembro, administrador o propietario.

La práctica se limita a la memoria activa del proyecto y se calcula sin LLM. Las consultas temáticas siguientes también pueden usar fichas compartidas.

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `POST` | `/v2/onboarding/domain-summary` | `{org_id, topic, project?}` → `{rules, systems, existing_tests, historical_bugs, risks, citations}` sobre la memoria del proyecto. Sin LLM: listas vacías y las fuentes encontradas como citas | JWT + miembro |
| `POST` | `/v2/onboarding/learning-path` | `{org_id, topic, project?}` → `{days: [{day, items}], citations}`. Sin LLM: un día con aviso y las fuentes como citas | JWT + miembro |

---

## Plan de pruebas y Xray

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `POST` | `/v2/test-plan/regression` | JSON con `org_id`, `project`, `story?`, `changes?` y `limit?`. Requiere historia o cambios. Devuelve 404 para proyectos no disponibles y 422 para entradas inválidas | JWT + miembro |
| `POST` | `/v2/test-plan/generate` | Multipart: `org_id`, `project` opcional, `case_format` (`manual` por defecto, alias `steps`, o `gherkin`) y la historia de usuario con prioridad `hu_text` > `jira_url` > `file`. → `{plan, citations}`. El plan incluye `origin_org_id`. 400 si no hay HU o está vacía; 403 si no es miembro. Sin LLM devuelve un plan de respaldo con las fuentes | JWT + miembro |
| `POST` | `/v2/test-plan/export/xray` | `{org_id, plan, case_format, project_key}` → `{keys}`. 403 si falta `plan.origin_org_id`, difiere del destino o falta acceso. Regenerar planes antiguos. 503 si Xray no está configurado, 502 si falla el import | JWT + miembro |

La integración Xray vive en `org_integrations` con `provider='xray'` (migración `019`). No tiene endpoints de configuración propios: solo se usa desde el export.

---

### Priorizar regresión

**QA Impact Analysis** está disponible también en **Project Brain → Impacto** (`/app/brain#impacto`). La respuesta añade `impact` con los totales antes del límite de recomendaciones. `direct` cuenta candidatas con coincidencia de ruta en un diagnóstico o en una ficha vinculada. El resto coincide por contexto. `failing` y `unverified` cuentan respectivamente pruebas cuyo último resultado es un fallo y pruebas sin ejecución efectiva. Una omisión por sí sola no acredita ejecución.

`impact.counts` clasifica las rutas normalizadas y distintas. `unlinked` indica ausencia de relación exacta, `declared` una relación sin ejecución efectiva y `executed` al menos una prueba vinculada con historial no omitido. `impact.paths` detalla hasta 100 rutas, empezando por las que necesitan revisión manual, con hasta tres pruebas de ejemplo. Las candidatas añaden `relation`, `files`, `executed` y `last_failure_id`. La interfaz permite comparar el último resultado con un fallo anterior y exportar la selección en texto plano. Tanto el plan como el JSON pueden incluir rutas del repositorio y títulos de fichas. Revisa su contenido antes de compartirlos.

Selecciona un proyecto y abre **Plan de pruebas → Priorizar regresión**. El primer acceso copia la historia introducida en modo texto. Puedes combinarla con rutas relativas al repositorio, una por línea, o pegar un diff unificado. El servidor analiza texto, sin ejecutar el código, persistir el diff en la memoria ni enviarlo a un modelo.

```json
{
  "org_id": "00000000-0000-0000-0000-000000000001",
  "project": "checkout",
  "story": "Limitar los intentos de pago",
  "changes": "src/checkout/payment.ts",
  "limit": 10
}
```

En una ficha activa de riesgo del proyecto, añade las etiquetas `path:src/checkout/payment.ts` y `test:login_otp`. Con la petición anterior, la coincidencia de ruta aporta 50 puntos, la etiqueta suma 10 y el tipo de riesgo añade otros 10. Si el último resultado fue un fallo y no hay más señales, la prueba obtiene 85 puntos.

| Componente de `weights` | Regla |
|---|---|
| `file` | 65 por coincidencia exacta con el archivo de una prueba que falló en el proyecto |
| `memory` | Solo la mejor ficha. 50 por ruta explícita, 32 por término en título, dominio o etiquetas, o 20 por dos términos en el cuerpo. Suma 10 por vínculo explícito o 5 por familia de defectos y 10 si es un riesgo |
| `name` | 18 por término coincidente con el nombre de la prueba, hasta 36 |
| `latest` | 15 por fallo, 8 por intermitencia o 4 por omisión |
| `recurrence` | 2 por cada ejecución fallida adicional, hasta 10 |

El historial solo refuerza candidatas relacionadas por archivo, memoria o nombre. Se agrupan resultados por nombre de prueba y ejecución, con prioridad para el fallo en caso de discrepancia. Las coincidencias de texto separan identificadores camelCase y omiten acentos, palabras comunes y términos cortos. El método no analiza dependencias del código. Los puntos son una heurística de ordenación, sin calibración probabilística.

La respuesta incluye `recommendations` por puntuación descendente y nombre como desempate, hasta tres fichas con revisión por prueba, `observed` (nombres vistos), `matched` (total antes del límite), `partial`, `unlinked_count` y hasta diez fichas relevantes sin vínculo en `unlinked`. La interfaz permite descargar este JSON. Un resultado vacío requiere revisar la cobertura.

**Límites y ámbito.** Se admiten 10.000 caracteres de historia, 60.000 de cambios y entre 1 y 50 recomendaciones (10 por defecto). Se usa la misma ventana que Revisión de la memoria. Solo participan fichas activas del proyecto y compartidas, salvo contactos y datos de prueba. Las etiquetas de fichas compartidas requieren una prueba observada en ese proyecto. Un vínculo exclusivo del proyecto sin historial figura como `observed: false`. Si distintas suites reutilizan un nombre, sus resultados se agrupan. Las asociaciones por familia dependen de fallos registrados. El inventario de archivos indexado por organización queda fuera de esta consulta.

---

## Automatización e indexación del repo

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `POST` | `/v2/automation/generate` | `{case, org_id, style_sample?}` → `{code, filename, notes}`: test Playwright (`.spec.ts`). 400 si `case` está vacío. Sin LLM devuelve una plantilla con `test.fixme()` a completar | JWT (sin check duro de org) |
| `POST` | `/v2/automation/pr` | `{org_id, code, filename (*.spec.ts), title?}` → `{pr_url}`: abre un draft PR que añade `tests/{filename}`. 403 si no es miembro, 503 GitHub sin configurar, 502 error de GitHub | JWT + miembro |
| `POST` | `/v2/repo/index` | `{org_id}`: indexa los tests del repo GitHub de la org como assets. 403 si no es miembro, 503 GitHub sin configurar, 502 error de GitHub | JWT + miembro |
| `GET` | `/v2/repo/tests?org_id=` | Assets de test indexados de la org | JWT + miembro |

Estilo de `automation/generate`, en cascada: `style_sample` manual → tests reales del repositorio como ejemplos → convenciones estándar. Los ejemplos del repositorio solo se recuperan para miembros: un no miembro no recibe 403, pero obtiene el test sin ejemplos del repositorio.

---

## Grafo y huecos

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `GET` | `/v2/graph?org_id=&focus=&limit=` | Grafo de conocimiento (nodos: dominios, familias, ítems; aristas: relaciones). `limit` por defecto 200, acotado a 500 en servidor | JWT + miembro |
| `GET` | `/v2/graph/gaps?org_id=&recommendations=` | Huecos de cobertura. Con `recommendations=false` no se llama al LLM (solo la lista); si el LLM falla se usan recomendaciones fijas por tipo de hueco | JWT + miembro |

---

## Integraciones

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `POST` | `/v2/integrations/jira` | `{org_id, base_url, email, token, jql (por defecto "issuetype = Bug")}`: upsert → `{configured, base_url, email, jql}`. 400 si la URL base no pasa la validación | JWT + miembro |
| `GET` | `/v2/integrations/jira?org_id=` | Configuración Jira (nunca el token) | JWT + miembro |
| `GET` | `/v2/integrations/github/install-url?org_id=` | Inicio de la vinculación: `{state, install_url, authorize_url}` con un `state` firmado (HMAC) para (org, usuario) que caduca en 10 min. 503 sin `GITHUB_APP_SLUG`/`GITHUB_APP_CLIENT_ID` | JWT |
| `POST` | `/v2/integrations/github` | `{org_id, installation_id, repo_full_name (owner/repo), state, code}`: upsert → `{configured, repo_full_name, installation_id}`. `state` y `code` son obligatorios en multi-tenant. Ver nota | JWT + owner/admin |
| `GET` | `/v2/integrations/github?org_id=` | Configuración GitHub de la org | JWT + miembro |

**Vinculación de GitHub (prueba de posesión).** En multi-tenant ya no basta con que la cuenta de la instalación coincida con el owner del repo: el primero que reclamaba un `installation_id` ajeno se lo quedaba. Flujo:

1. El frontend pide `GET /v2/integrations/github/install-url?org_id=` y manda al usuario a `install_url` (instalación nueva) o a `authorize_url` (App ya instalada).
2. La GitHub App debe tener activado «Request user authorization (OAuth) during installation» y su *Callback URL* apuntando a una página del frontend. GitHub redirige allí con `installation_id`, `code` y `state`.
3. El frontend manda esos valores, con `repo_full_name`, a `POST /v2/integrations/github`.
4. El backend comprueba el `state` (firma, caducidad, misma org y mismo usuario: 403 si no), canjea el `code` por un token de usuario de GitHub (`GITHUB_APP_CLIENT_ID`/`GITHUB_APP_CLIENT_SECRET`) y exige que la instalación aparezca en `GET /user/installations` (403 si no). Después, la comprobación de siempre (cuenta de la instalación = owner del repo) y el upsert (409 si ya está vinculada a otra org; solo lo ve quien ha demostrado acceso).

Errores: 400 sin `state`/`code`, 403 por `state` inválido o sin acceso, 503 si falta OAuth de la App o el secreto del `state` (`GITHUB_STATE_SECRET`, o derivado de `MNEMO_SECRET_KEY`). En self-host single-tenant no se exige la prueba (no hay otros tenants). Las vinculaciones ya existentes no se tocan. En el frontend, Integraciones → GitHub → «Conectar con GitHub» hace el paso 1 (guarda org y repositorio en `sessionStorage`) y la página `/app/integrations/github/callback` hace el paso 3; si GitHub no devuelve `installation_id` (flujo «solo autorizar») o el navegador no conserva el repositorio, la página los pide antes de enviar.

## Ajustes de IA por organización

| Método | Ruta | Descripción | Auth |
|---|---|---|---|
| `GET` | `/v2/orgs/{org_id}/llm-settings` | `{org_id, allow_external_llm, provider, provider_is_external, global_external_allowed}` | JWT + owner/admin |
| `PUT` | `/v2/orgs/{org_id}/llm-settings` | `{allow_external_llm: bool}`. Con `false`, las funciones de IA de la org degradan como «sin LLM» aunque el despliegue tenga un proveedor externo (Groq, OpenAI, Anthropic). Un Ollama local no se ve afectado | JWT + owner/admin |

Todo prompt que sale a un proveedor externo pasa antes por un único guardián (`src/llm/guard.py`, aplicado en `src/llm/factory.py`): sanea secretos y datos personales (tokens, claves, PEM, DNI/NIE, IBAN, teléfonos, emails) y aplica el ajuste de la org de los datos. Sin fila en `org_llm_settings` (migración 035) rige la política global `ALLOW_EXTERNAL_LLM`.

---

## Frontend ↔ Backend

El frontend Next.js llama a `/api/v2/*` (rutas proxy en `frontend/src/app/api/v2/**/route.ts`), que reenvían a `<NEXT_PUBLIC_API_BASE_URL>/v2/*` propagando el `Authorization`. La salud se expone en `/api/health` (proxy a `/v2/health`, sin `probe`). Funciones de cliente en `frontend/src/lib/api/endpoints.ts`; tipos en `frontend/src/lib/api/types.ts`.

Rutas del backend **sin proxy** en Next:

- Por diseño (las llama el CI, no el navegador): `POST /v2/ci/webhook`, `POST /v2/ci/ingest`.
- Con JWT, hoy «solo backend»: `POST /v2/triage/run/{run_id}/resolve`, `GET /v2/certificates/{run_id}/html` y `POST /v2/defects/ask`.

Páginas frontend: `/verify` (pública) · `/app` · `/app/assurance` · `/app/autopilot` · `/app/brain` · `/app/calibration` · `/app/continuity` · `/app/defects` · `/app/graph` · `/app/guia` · `/app/integrations` · `/app/knowledge` · `/app/onboarding` · `/app/org` · `/app/settings` · `/app/test-plan` · `/app/verify`.

### GET /v2/brain/analysis

Requiere sesión, org_id y project. El proxy Next expone /api/v2/brain/analysis. Devuelve cards, events, team, truncated, partial y release en una transacción de lectura repetible. El proyecto debe estar activo y el usuario pertenecer a la organización. Devuelve 404 si no está disponible. Sin ejecuciones, release es null. Los contadores assessed e independent son null para miembros sin permisos de administración. No incluye notas ni identificadores de participantes.

Se aplican los límites de la ventana de conocimiento (500 fichas, 100 ejecuciones, 20 000 resultados), 50 pruebas por ficha (more indica el resto), 200 eventos (truncated) y las primeras 100 señales de entrega (total indica el recuento completo en la muestra). No requiere migraciones ni servicios adicionales.

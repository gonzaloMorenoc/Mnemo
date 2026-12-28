# Mnemo · Próximas tareas

Propuesta del 17 de diciembre de 2026. El primer objetivo es demostrar que un equipo puede recuperar conocimiento y utilizarlo en un relevo real. El segundo es facilitar una prueba comercial con una consultora sin mezclar datos de clientes.

**Pregunta para el piloto** — Cuando una tarea queda bloqueada y el equipo mejora la documentación, ¿puede otro QA resolverla sin pedir ayuda?

El orden es una recomendación. Las estimaciones son días de trabajo de una persona familiarizada con el proyecto, incluidas las pruebas. Excluyen esperas de revisión, entrevistas y coordinación con clientes. Cada fila puede convertirse en una incidencia independiente.

## 1. Estabilizar la experiencia pública

**M03 y M04** · Comparación de las dos compilaciones e informe de ejemplo implementados en local. Pendiente comprobar la ejecución en GitHub Actions y la revisión que sirve cada dominio al publicar. [Guía de verificación](../demo/acceso-publico.md#comparar-las-dos-versiones).

**Seguimiento del 28 de diciembre** · La PR #158 se integró el 20 de diciembre. Queda verificar M01 en los dominios públicos. M02 está implementada en la rama `codex/plan-pruebas-publicas` con 17 pruebas de Chromium superadas en local. Falta confirmar la [ejecución automática](../../.github/workflows/frontend-ci.yml) en GitHub Actions. [Cómo repetir las pruebas](../demo/acceso-publico.md#pruebas-para-abrirla-al-público).

| ID | Tarea | Criterio de aceptación | Esfuerzo |
|---|---|---|---|
| M01 | Cerrar la [PR #158](https://github.com/gonzaloMorenoc/Mnemo/pull/158) | Obtener la revisión requerida, integrar la corrección y comprobar CI en main. Probar enlace directo, recarga y Atrás en los tres sectores. Si ya está fusionada, registrar el resultado y cerrar. | 0,5 d |
| M02 | Automatizar la prueba de la portada y la demo | En cada PR que afecte al frontend, servir la compilación local con Playwright. Probar los dos enlaces de cada sector, reinicio y navegación móvil. Bloquear peticiones inesperadas dentro de la demo. Guardar la traza si falla. | 1–2 d |
| M03 | Evitar divergencias entre la demo independiente y la aplicación | Comprobar la exportación estática en CI sin credenciales. Ambas versiones deben abrir los mismos casos y mostrar los mismos identificadores. Registrar el commit publicado en cada dominio. | 1–2 d |
| M04 | Cerrar cada caso con una explicación del resultado | Al terminar, mostrar el fallo, la prueba que pasó y la decisión de relevo. Permitir consultar la evidencia o cambiar de sector con teclado y en móvil. Identificar claramente los resultados simulados. | 1–2 d |

## 2. Demostrar que la memoria resuelve bloqueos

**M06 · 28 de diciembre** · [Autoguardado y recuperación](../functional/project-brain.md) implementados en la PR #159. Aplicar `043_handover_draft_saved_at.sql` después de la 042 y antes de actualizar la API. Las respuestas sin confirmar permanecen en memoria.

**Seguimiento del 17 de diciembre** · M07, M08 y M09 implementadas y verificadas en local. El [informe ejecutivo](../functional/project-brain.md#exportar-el-informe-para-el-cliente) se descarga en HTML imprimible. Antes de usarlas en un entorno compartido, aplicar la migración `042_handover_repeats.sql` y desplegar el backend y el frontend. Falta validar con participantes reales en M05. [Guía de la repetición](../functional/project-brain.md#comprobar-si-la-solución-funciona).

Partir del [flujo actual de Project Brain](../functional/project-brain.md). Ya existen ensayos, validación independiente y fichas que resuelven bloqueos. Conservar su historial.

| ID | Tarea | Criterio de aceptación | Esfuerzo |
|---|---|---|---|
| M05 | Preparar un piloto con una consultora | Elegir un proyecto, dos participantes y un revisor. Definir tres tareas reproducibles con datos de prueba y criterios de éxito antes de empezar. Registrar un ensayo inicial validado, incluidos minutos e intervenciones. | 1 d |
| M06 | Proteger los borradores de relevo | Guardar cambios automáticamente indicando estado, error y última confirmación. Recuperar la última versión confirmada al recargar. Simular dos pestañas y una pérdida de conexión sin sobrescribir respuestas ni exponer notas a otra cuenta. | 2–3 d |
| M07 | Repetir una tarea bloqueada con otro QA | Desde un bloqueo documentado, crear un nuevo ensayo vinculado al original y a la revisión de la solución. El segundo participante recibe la tarea sin ver la respuesta anterior. Un tercero valida el resultado. Si cambia la fuente, señalarlo. | 3–5 d |
| M08 | Comparar el relevo antes y después | Para cada tarea repetida mostrar resultado, ayuda, minutos y fuentes de ambos ensayos. Separar tareas pendientes, no comparables y validadas. Una tarea sin repetición nunca cuenta como éxito. Depende de M07. | 2–3 d |
| M09 | Preparar un informe para el cliente | Exportar un resumen de M08 con fecha, alcance, recuentos, bloqueos pendientes y enlaces sujetos a permisos. Excluir notas privadas y nombres por defecto. Diferenciarlo del acta de traspaso firmada. | 2–3 d |

**Ejemplo de aceptación de M07 y M08.** Un QA se bloquea porque desconoce cómo reproducir un corte de red. El equipo añade el procedimiento. Otra persona repite la prueba y reproduce el doble abono sin ayuda. Tras la revisión, el informe muestra una tarea recuperada. Si necesitó ayuda, el informe conserva ese resultado.

**Métrica principal.** Dividir las tareas inicialmente bloqueadas que otro QA completó sin ayuda entre las tareas bloqueadas con una primera repetición comparable y validada. Contar una sola vez cada tarea original. Mostrar también cuántas se repitieron del total. Si se recuperan 2 de 3 tareas repetidas sobre 10 bloqueos, presentar ambos recuentos. Con cero repeticiones, mostrar «Sin datos». Los tiempos son declarados y no equivalen a ahorro económico demostrado.

## 3. Preparar la adopción por consultoras

**Seguimiento del 17 de diciembre** · M11 y M12 implementadas en local. Las pruebas usan clientes ficticios con la misma clave de proyecto y una cuenta con roles diferentes. Cubren búsqueda, grafo, ensayos, informes y cartera. Antes de un piloto con datos reales, repetir las pruebas en el entorno de destino con datos sintéticos. [Guía de cartera](../functional/project-brain.md#revisar-la-cartera-de-una-organización).

| ID | Tarea | Criterio de aceptación | Esfuerzo |
|---|---|---|---|
| M10 | Decidir el modelo de distribución | Comparar evaluación con licencia comercial, código abierto y licencia dual. Documentar la decisión del titular, el alcance del piloto y las condiciones para terceros. Mantener el texto de [LICENSE](../../LICENSE) hasta que haya una decisión expresa. | 1 d de análisis |
| M11 | Validar la separación de clientes | Crear pruebas con dos organizaciones y proyectos homónimos. Verificar que cambiar de organización, buscar, recorrer el grafo, consultar ensayos y exportar informes respeta los permisos. Exigir esta prueba antes de usar datos de clientes. | 2–3 d |
| M12 | Crear una vista de cartera para responsables de QA | En una organización autorizada, ordenar proyectos por bloqueos, fecha del último ensayo y evidencia pendiente. Distinguir «Sin datos» de cero. Cada recuento debe abrir su detalle. Depende de M08 y M11. | 3–5 d |
| M13 | Importar contratos OpenAPI y detectar cambios | Probar con dos versiones sintéticas. Señalar una operación eliminada y un campo obligatorio nuevo, enlazar las pruebas afectadas y pedir revisión antes de modificar la memoria. Priorizar si el piloto confirma trabajo habitual con APIs. | 4–6 d |

## Primera entrega propuesta

1. Cerrar M01 y M02. En paralelo, acordar M05 y aclarar M10 antes de ofrecer el piloto a terceros.
2. Ejecutar M11 antes de introducir datos de clientes. Con datos ficticios se puede empezar de inmediato.
3. Implementar M07 y M08 para completar un ciclo medible. Adelantar M06 si los participantes trabajan en varias sesiones.
4. Revisar los resultados con el responsable de QA. Si necesita justificar el relevo ante el cliente, seguir con M09. Si gestiona varios proyectos, priorizar M12. Reservar M03 y M04 para la siguiente actualización pública.

No fijar un objetivo porcentual hasta tener una línea base. Registrar también las tareas que no se pudieron repetir y el motivo.

## Seguimiento de funcionalidades · 28 de diciembre

Knowledge Health y QA Impact Analysis están integradas. El onboarding inteligente se revisa en la PR #162. M13, Knowledge Timeline, Bus Factor Analysis, Release Intelligence y QA Copilot se han implementado en la rama codex/brain-intelligence. Véanse el [alcance y los límites](../functional/project-brain.md#análisis-del-proyecto). La validación con una consultora y la elección de licencia siguen pendientes de decisión.

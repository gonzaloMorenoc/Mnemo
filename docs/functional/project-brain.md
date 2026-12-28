# Project Brain · Piloto de relevo de QA

**Objetivo** — comprobar si otra persona puede tomar una decisión de QA con la memoria disponible y localizar qué le impide trabajar sin ayuda.

## Onboarding inteligente

Elige un proyecto activo y abre **Onboarding → Tu itinerario de QA**. El objetivo **Conocer el proyecto** combina fichas funcionales y técnicas. **Validar el negocio** selecciona flujos, reglas y riesgos. **Diagnosticar fallos** selecciona procedimientos, decisiones, lecciones y patrones. El filtro de área limita las fichas al dominio elegido.

El itinerario usa hasta 500 fichas activas locales y hasta cinco fallos históricos de pruebas distintas entre las últimas 100 ejecuciones y 20.000 resultados. Un fallo sigue sirviendo de ejercicio aunque una ejecución posterior haya pasado. Al filtrar por dominio solo entran incidencias asociadas mediante una etiqueta `test:nombre` o una familia de defectos. Las fichas compartidas con toda la organización, los contactos y los datos de prueba quedan fuera de la práctica.

1. Abre **Qué debes demostrar** y lee la ficha o consulta la ejecución. Las tareas bloqueadas aparecen primero, seguidas de aquellas en las que necesitaste ayuda y las que aún no tienen validación.
2. Pulsa **Iniciar práctica** y después **Continuar mi ensayo**. El itinerario crea un ensayo de relevo de hasta cinco tareas. Si ya hay un borrador o un envío pendiente, abre ese ensayo antes de empezar otro.
3. Trabaja en un entorno de pruebas, registra tu evidencia y envíala para revisión. Otro administrador o propietario debe validar el resultado. Los bloqueos validados entran en el seguimiento del proyecto igual que en los demás ensayos.
4. Vuelve a **Onboarding** y pulsa **Actualizar ruta**. La autonomía muestra cuántas tareas vigentes resolviste sin ayuda según la última validación de cada una. Las repeticiones de bloqueos se evalúan por separado. Una nueva revisión vuelve a dejar la ficha pendiente. Al cambiar el objetivo, el dominio o la ventana de evidencia también puede cambiar el total.

La práctica funciona sin un modelo de IA. La consulta por tema, el resumen y la ruta por días siguen disponibles debajo del itinerario.

## Knowledge Health · Salud del conocimiento

Elige un proyecto y abre **Project Brain → Salud** (`/app/brain#salud`). Empieza por **Solo prioridad alta**. Cada fila explica el motivo y, al abrirla, ofrece una acción y las fuentes con su revisión. Si tienes permiso, puedes corregirlas desde el panel. El análisis se vuelve a calcular al actualizar las fichas. Para incorporar resultados nuevos de CI pulsa **Actualizar**.

| Señal | Qué se comprueba | Cómo contrastarla |
|---|---|---|
| Contradicciones posibles | Dos frases de un dominio difieren en una cantidad, negación o término opuesto. | Compara los extractos y verifica si se aplican al mismo caso. |
| Áreas críticas | Una ficha etiquetada `critico`, `crítico`, `flujo-critico`, `flujo-crítico` o `critical` carece de un procedimiento con enfoque en su dominio y de pasos propios como flujo o procedimiento. | Documenta los pasos. La ausencia de etiquetas impide identificar qué áreas considera críticas el equipo. |
| Evidencia de pruebas | La última ejecución vinculada no superó la prueba después del cambio en los últimos 90 días. También se avisa de riesgos, reglas y flujos sin prueba vinculada. | Revisa la ejecución destacada. El recuento incluye todas las pruebas afectadas de la ficha. |
| Autoría concentrada | Al menos dos fichas del mismo dominio y un único autor en las revisiones registradas de ese ámbito. Se omiten los dominios con autoría incompleta. | Usa el relevo para comprobar si otra persona puede aplicar lo documentado. |
| Vigencia | Han pasado 90 días o más desde la última actualización o creación. | Comprueba si la ficha sigue siendo válida antes de cambiarla. |

Los fallos recientes posteriores al cambio, las contradicciones posibles y las áreas críticas sin procedimiento tienen prioridad alta. La antigüedad por sí sola tiene prioridad baja. Los demás avisos tienen prioridad media. Se cuentan hallazgos, por lo que una misma ficha puede aparecer varias veces. Las barras representan la proporción del total de avisos.

El análisis considera hasta 500 fichas activas del proyecto, 100 ejecuciones y 20.000 resultados. Excluye contactos, datos de prueba y fichas compartidas con toda la organización. Si el panel avisa de una muestra parcial, comprueba los datos fuera de esa muestra antes de decidir. Se muestran hasta 40 hallazgos por categoría y cuatro fichas de ejemplo por dominio.

## QA Impact Analysis · Decidir qué volver a probar

En **Project Brain → Impacto**, escribe una historia, pega una lista de rutas o un diff de Git, o combina ambas entradas. Evita credenciales y datos personales. Pulsa **Recomendar pruebas**.

Por ejemplo, vincula una ficha del proyecto a `path:src/pay.ts` y `test:card`. Analiza las rutas `src/pay.ts` y `src/tax.ts`, una por línea. Si el historial contiene una ejecución de `card`, comprueba el vínculo de la primera ruta y abre la evidencia. La segunda queda para revisión manual si solo hay coincidencias por nombre. Los vínculos son históricos y no verifican que la nueva versión funcione.

1. Revisa primero las rutas **Sin vínculo** y **Sin ejecutar**. Añade pruebas o documentación donde falten. Un cambio exclusivamente funcional se analiza por contexto sin inventar archivos.
2. Abre los fundamentos de cada recomendación y contrasta sus fichas, el último resultado y el fallo anterior cuando exista.
3. Ajusta la selección y pulsa **Descargar plan**. El texto incluye una lista de comprobación y los archivos del análisis. **Descargar JSON** conserva todas las recomendaciones devueltas, incluso las desmarcadas.

No se ejecutan pruebas ni se calcula un grafo de dependencias del código. El límite de candidatas controla qué pruebas puedes seleccionar, mientras que los totales corresponden al análisis previo al límite.

## Revisar la cartera de una organización

En **Project Brain → Ver cartera**, un propietario o administrador puede consultar los proyectos activos de la organización seleccionada. Cambiar de cliente cierra la vista. Para comparar, filtra por nombre o clave y pulsa el título de una columna. Otra pulsación invierte el orden. Las filas sin datos quedan al final.

- **Bloqueos abiertos** cuenta las tareas sin una solución vigente, incluidos los bloqueos que aparecieron durante una repetición. Sin ensayos validados aparece «Sin datos». Un cero indica que no quedan bloqueos abiertos.
- **Último ensayo** indica la fecha de la última validación ordinaria. Las repeticiones se evalúan aparte.
- **Evidencia pendiente** suma las tareas por repetir, en curso y no comparables por cambio de fuente. Si nunca hubo bloqueos originales aparece «Sin datos». Un cero significa que ningún caso está en esos tres estados. Los bloqueos sin solución figuran en la primera columna. No sumes las dos columnas porque una solución puede perder vigencia durante una repetición.

Pulsa un valor para desplegar su desglose y elige **Abrir relevo** para consultar las tareas del proyecto. La cartera no muestra notas, identidades ni respuestas individuales.

## Preparar el piloto

1. Elige un proyecto activo en **Memoria → Project Brain**. Usa una organización independiente si el cliente necesita permisos distintos. Los permisos se asignan por organización.
2. En **Conocimiento**, añade un procedimiento del entorno, una regla de negocio y un riesgo del mismo proyecto. Usa un dominio común, por ejemplo «pagos». Para enlazar una prueba añade la etiqueta `test:partialRefund` con su nombre exacto en CI.
3. Importa una ejecución de pruebas con ese nombre. Abre el panel y contrasta el resultado con el enlace a la ejecución y la revisión de la ficha. Si la regla cambia después, el panel permite detectar la falta de una prueba posterior.
4. Prepara dos cuentas. La persona que realiza el ensayo necesita al menos el rol de miembro. Quien lo revisa debe ser otra persona con rol de administrador o propietario.

## Realizar y revisar un ensayo

En **Resumen**, despliega una fila de **Por revisar** para contrastar la ficha y su evidencia. El filtro separa pruebas y memoria. Si hay más de 30 avisos, se aplica a los 30 prioritarios. Las cuatro capas de la ilustración identifican las dimensiones del índice. Las barras y los recuentos muestran sus valores.

En **Relevo**, revisa las tareas e inicia el ensayo. Si han cambiado entre la vista previa y el inicio, actualiza el panel y vuelve a comprobarlas. Se propone revisar la última ejecución con resultados y trabajar con la ficha activa más reciente de cada tipo, en orden de procedimiento, regla, flujo, riesgo, decisión y lección, hasta cinco tareas. Las referencias conservan la revisión original. Si cambia o desaparece, revisa el aviso antes de tomar una decisión.

Realiza cada tarea en pruebas. El recorrido permite volver a una tarea o saltar a otra. Registra el resultado, los minutos y las intervenciones. Para una tarea autónoma indica cero intervenciones. Con ayuda debe haber al menos una. Si te bloqueas explica qué información necesitas. Emplea datos ficticios y evita pegar credenciales, contactos o datos personales en las notas.

**El ensayo guarda tus cambios automáticamente** tras 1,2 segundos sin escribir. Puedes seguir escribiendo durante el guardado o pulsar **Guardar borrador** para adelantarlo. Se admiten tareas incompletas. La última confirmación indica cuándo guardó el servidor. Al recargar se recupera esa versión, también en las repeticiones.

Si pierdes la conexión, mantén la pestaña abierta. Al volver la red se comprueba el panel y se reanuda el guardado. Si falla, pulsa **Reintentar guardado**. Las ediciones pendientes se conservan temporalmente en memoria, separadas por organización, cuenta y ensayo. Recargar o cerrar la pestaña elimina los cambios sin confirmar.

Si otra pestaña guardó antes, se detienen las escrituras. Copia las notas que quieras conservar, pulsa **Actualizar** y después **Cargar versión guardada**. Esta última acción reemplaza la copia local.

Puedes enviarlo cuando todas las tareas tengan respuesta y retirarlo mientras siga pendiente. Los responsables ven hasta diez envíos pendientes, empezando por los más antiguos. Desde el panel pueden justificar la validación del conjunto o pedir cambios. Cada participante ve sus ensayos y los responsables ven los del proyecto, con un historial de hasta diez validados.

Al validar, cada tarea bloqueada abre un asunto pendiente. Documenta la solución, actualiza el panel y pide a un administrador o propietario que vincule la ficha. El panel muestra los veinte bloqueos abiertos más antiguos del ámbito visible. Si la ficha cambia de revisión, se borra, queda obsoleta, pasa a ser privada o sale del proyecto, el bloqueo vuelve a aparecer. Repite el ensayo con otro QA para comprobar si la solución funciona.

## Comprobar si la solución funciona

Prepara tres cuentas. El primer QA registra un bloqueo y una persona responsable valida el ensayo y vincula la solución. Otra persona con rol `member` entra en Relevo sin un ensayo activo, elige **Repetir tarea** y consulta la ficha. Solo recibe el enunciado y las referencias. Los administradores pueden consultar el historial del proyecto, por lo que su papel en este recorrido es revisar. La validación exige un administrador o propietario distinto de ambos participantes.

El panel ofrece las 20 tareas disponibles más antiguas. Cada bloqueo admite una repetición en curso. El participante puede descartarla mientras esté en borrador. Si la solución cambia antes de validar, el resultado queda como no comparable. Vincula la nueva revisión y vuelve a probar. Si cambia después, la comparación permanece en el historial con un aviso.

En **¿Funcionó la solución?**, el primer indicador mide las tareas resueltas sin ayuda sobre las primeras repeticiones comparables validadas. El segundo muestra cuántos bloqueos originales llegaron a esa comparación. Un segundo bloqueo sigue requiriendo atención, pero no incrementa el total de tareas originales. El detalle muestra hasta 20 pares. Los recuentos incluyen todo el proyecto. El historial conserva por separado hasta diez ensayos ordinarios y diez repeticiones. La última repetición no reemplaza la autonomía del último ensayo ordinario en Resumen.

## Exportar el informe para el cliente

En **Project Brain → Relevo**, un administrador o propietario puede pulsar **Descargar informe HTML**. El servidor comprueba los permisos de nuevo y calcula los totales del proyecto en ese instante. La fecha está en UTC. Abre el archivo en el navegador para leerlo sin conexión o usa Imprimir y elige Guardar como PDF.

El resumen incluye la clave de proyecto y un enlace al panel que exige acceso a la organización correspondiente. Omite nombres de participantes, respuestas, notas, comentarios y fichas. Quien reciba una copia podrá leer los recuentos aunque no tenga cuenta. Comprueba que la clave del proyecto y las cifras se puedan compartir antes de enviarla.

Los tiempos e intervenciones suman únicamente los pares comparables. Los bloqueos abiertos incluyen también los surgidos al repetir y los reabiertos. No sumes ese recuento al de tareas pendientes. Una ficha modificada después de validar queda señalada sin alterar el resultado histórico. Para acreditar un traspaso utiliza el acta firmada. El informe es informativo.

## Interpretar los indicadores

- **Continuidad** conserva el índice del acta de traspaso. Mide documentación, incluidas cantidades agregadas de fichas de oficio. Con menos de dos dimensiones medibles aparece «Sin datos».
- **Autonomía** mide el porcentaje de tareas realizadas sin ayuda sobre todas las tareas del último ensayo validado visible. Tres autónomas, una asistida y una bloqueada dan un 60 %. Las duraciones e intervenciones son declaradas. La validación es humana y el ensayo se guarda por separado del acta firmada.
- **Pruebas** toma el último resultado por nombre en la ventana. Un diagnóstico aporta contexto y solo implica fallo a falta de estado explícito. Los resultados pueden proceder de versiones diferentes. Para autorizar una entrega consulta la ejecución y su acta.
- **Lagunas** señala posibles contradicciones, falta de procedimiento, ausencia de respaldo en el dominio, pruebas vinculadas que fallan, cambios sin verificar y fichas con 90 días sin actualizar. Los vínculos se basan en etiquetas y familias de defectos. Las pruebas se evalúan por separado y se agrupan por ficha y motivo. Un fallo anterior o simultáneo a la última revisión deja el cambio pendiente de verificar. Cada aviso muestra hasta tres ejemplos y, si existe, enlaza a la ejecución del primero. Una alerta invita a revisar la evidencia. La ausencia de alertas no garantiza cobertura.

El análisis considera hasta 500 fichas activas recientes propias del proyecto, excluye contactos y datos de prueba, y usa hasta 20.000 filas de resultados y diagnósticos de las últimas 100 ejecuciones. El límite se aplica después de filtrar por estado y tipo. El panel indica cuándo el análisis es parcial y prioriza hasta 30 señales. El cálculo del índice utiliza el inventario completo. El panel y la generación de tareas funcionan sin enviar datos a un modelo externo.

[Contrato de la API](../technical/api.md#project-brain-y-ensayos-de-relevo)

## Análisis del proyecto

En Project Brain, abre **Análisis** con un proyecto activo. Las vistas consultan una instantánea de la organización y el proyecto seleccionados. Se excluyen contactos, datos de prueba y fichas compartidas. Actualizar vuelve a consultar la evidencia.

- **Entrega** compara las dos ejecuciones más recientes por nombre exacto de prueba. Pasar de superada a fallida cuenta como regresión. Una prueba ausente se distingue de una omitida. Una candidata fallida recomienda detenerse. Una muestra incompleta, evidencia de 90 días o más, falta de referencia, intermitencias, omisiones, ausencias o fichas críticas sin pruebas posteriores superadas exigen revisión. Comprueba que las suites son comparables. Mnemo nunca publica una versión.
- **Cronología** muestra hasta 200 revisiones de las fichas activas, con fecha, campos modificados y acceso a la ficha vigente. Busca por título actual, dominio o campo. La primera revisión puede ser la línea base de una importación.
- **Dependencia del equipo** está disponible para administradores y propietarios. El mínimo de personas autónomas por ficha de un dominio estima cuántas bajas simultáneas podrían dejar una tarea sin cobertura demostrada. Es una aproximación al bus factor. Si falta alguna evaluación, el mínimo queda sin calcular. Solo cuenta el último ensayo ordinario validado por persona, ficha y versión entre miembros actuales. Las repeticiones de bloqueos se evalúan aparte. Filtra por criticidad y prepara otra persona desde onboarding.
- **Contratos OpenAPI** acepta dos archivos JSON o YAML 3.0/3.1 de hasta 1 MiB cada uno. Compara operaciones por verbo y ruta, parámetros obligatorios y requisitos del cuerpo, incluidos campos anidados, referencias locales simples y allOf. Las alternativas oneOf/anyOf, las referencias externas y los ciclos requieren revisión manual. No es un validador completo de compatibilidad. Verifica tipos, respuestas y seguridad aparte. El navegador no envía los archivos al servidor. Para revisar el impacto, etiqueta una ficha con `api:POST /pagos` y `test:cobro_valido`. También se admiten pruebas con nombre idéntico a la operación. Abre la ficha, comprueba los resultados y edita explícitamente si procede. La comparación no guarda cambios.
- **Copiloto QA** permite elegir la entrega o una ficha y ver el contexto antes de preguntar. La consulta utiliza la IA y el buscador existentes del proyecto, incluida la memoria compartida de la organización. Solo se presentan respuestas con citas verificadas contra las fuentes recuperadas. Comprueba el contenido antes de tomar decisiones.

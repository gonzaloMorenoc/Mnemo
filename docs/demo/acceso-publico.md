# Demo sin registro

[Comercio](https://mnemo-qa-demo.vercel.app/#comercio) · [Banca](https://mnemo-qa-demo.vercel.app/#banca) · [Seguros](https://mnemo-qa-demo.vercel.app/#seguros)

Los tres sectores usan datos ficticios. Elige un caso en la barra superior. Al cambiar de sector se descartan los cambios de la visita. Reiniciar mantiene el sector elegido. El fragmento del enlace identifica la vista, sin incluir respuestas ni tickets. Por ejemplo, `/demo#banca/ejecucion/B-412` abre las transferencias simultáneas y `/demo#seguros/ejecucion/S-806` muestra la doble franquicia. Los enlaces sin sector siguen abriendo comercio.

La publicación independiente de Vercel se actualiza por separado de la aplicación. Con las dependencias de frontend instaladas, ejecuta `bash scripts/build-public-demo.sh` desde la raíz. Usa únicamente el directorio `out` indicado al final para actualizar el proyecto `mnemo-qa-demo`. La exportación excluye la sesión y dirige los enlaces de inicio y registro a la aplicación principal.

## Comercio

Abre `/demo` o pulsa «Explorar demo» en la portada. El recorrido guiado cubre seis vistas en unos dos minutos. También puedes compartir una vista concreta, como `/demo#ejecucion/W-217` o `/demo#relevo`.

La tienda Bruma es ficticia. Los cambios viven en memoria y se pierden al recargar o pulsar «Reiniciar demo». La demo pública es independiente del [guion con sesión](guion.md). Las pruebas de extremo a extremo de ese guion conservan sus propios datos.

El caso de comercio se define en `frontend/src/app/demo/story.ts`. Los de banca y seguros se encuentran en `scenarios.ts`. Al cambiar las fichas, revisa las preguntas asociadas, los índices iniciales y las pruebas de `Demo.test.tsx`. La simulación conserva el veredicto histórico aunque el visitante cambie la clasificación de una familia. Cada ticket de prueba pertenece solo a la ejecución donde se creó. La corrección de W-218 acredita el resultado de la web. En móvil la última ejecución, M-094, sigue incompleta.

Los enlaces directos aceptan `#proyecto`, `#grafo`, `#defecto`, `#ejecucion`, `#relevo` y `#impacto`. Para abrir un caso concreto se puede añadir un identificador de familia, como `#defecto/1`, o de ejecución, como `#ejecucion/M-094`. Una referencia desconocida muestra un aviso y permite volver al proyecto conservando los cambios de la visita.

## Análisis interactivo sin registro

En cada sector, abre **Análisis** desde la navegación, desde la portada del caso o al final de Impacto. Este recorrido es opcional y conserva la visita guiada de seis pasos.

| Ejemplo de enlace | Qué puedes hacer |
|---|---|
| `/demo#banca/analisis` | Decidir entre web y móvil con las ejecuciones recibidas. Abrir la evidencia y usar Atrás para recuperar la decisión. |
| `/demo#comercio/analisis/contrato` | Comparar dos contratos ficticios con el comparador de OpenAPI de Mnemo. Seleccionar pruebas para el campo obligatorio y la ruta retirada. |
| `/demo#seguros/analisis/memoria` | Seguir la cronología de la ficha y detectar la verificación pendiente en móvil. |
| `/demo#banca/analisis/equipo` | Practicar el itinerario funcional o técnico y ver qué conviene repetir. El riesgo de depender de una sola persona procede de un historial ficticio independiente. |
| `/demo#comercio/analisis/copiloto` | Elegir preguntas preparadas y abrir la ficha o la ejecución que respalda la respuesta. No se envían consultas a un modelo. |

La exportación independiente usa los mismos fragmentos en la raíz. El plan de pruebas y las respuestas solo duran durante la visita al sector. Ninguna decisión modifica la memoria ni publica una entrega.

## Cierre e informe de ejemplo

Tras responder, pulsa **Consultar resultado**. Impacto reúne la decisión local, la evidencia de la web y la ejecución móvil sin confirmar. Un enlace como `/demo#banca/impacto` abre el resumen sin compartir la respuesta. Si la visita acaba de empezar aparece «Decisión pendiente». La historia del equipo es ficticia y se mantiene separada de las acciones del visitante. El informe HTML se genera en el navegador, sin sesión, datos de clientes ni enlaces a paneles privados.

## Comparar las dos versiones

Frontend CI compila la aplicación y la exportación independiente desde el mismo commit. Playwright compara los textos, los identificadores, la revisión de Git y los HTML descargados en cada sector. Para repetirlo en local desde la raíz, usa estos comandos.

```bash
(cd frontend && MNEMO_DEMO_COMMIT="$(git rev-parse HEAD)" npm run build)
bash scripts/build-public-demo.sh
# Sustituye la ruta por el directorio público impreso al final.
(cd frontend && DEMO_STATIC_DIR=/ruta/al/out npm run e2e:public)
```

En cada publicación, comprueba la etiqueta HTML `mnemo-demo-commit` de `https://mnemo-beta-one.vercel.app/demo` y de `https://mnemo-qa-demo.vercel.app/`. La aplicación toma la revisión de Vercel o GitHub y la exportación toma el HEAD de Git. Publica desde una copia limpia. Los despliegues son independientes, por lo que verificar dos compilaciones locales no acredita que estén publicadas. Una versión que indica `local` o carece de etiqueta queda sin verificar.

## Un caso que se pueda investigar

El equipo de una tienda ficticia va a publicar una versión de su aplicación de pagos. La persona responsable del área acaba de dejar el proyecto. Una devolución parcial se abona dos veces cuando el banco tarda en responder.

| Desde dónde | Qué puede hacer la persona que visita la demo | Evidencia que debe encontrar |
| --- | --- | --- |
| Portada | Pulsar «Explorar demo» y elegir un recorrido breve o libre | Un proyecto abierto, un aviso de datos ficticios y el control «Reiniciar demo» |
| Project Brain | Decidir si se puede publicar la última entrega | Un fallo recurrente y una regla sin prueba de regresión |
| Grafo | Buscar «devolución» y seguir las dos conexiones con el defecto | Una regla de negocio y una lección sobre idempotencia |
| Defect DNA | Comparar el historial web y móvil | El motivo de la etiqueta, la prueba que falló y su ejecución de origen |
| Autopilot | Abrir esa ejecución y comparar con la siguiente | El informe fallido, el cambio aplicado, la repetición satisfactoria y la evidencia del veredicto |
| Relevo | Responder qué comprobar antes de reintentar el abono | Una devolución del simulador con la fuente que justifica cada criterio |

## Datos de prueba

- Preparar una versión reproducible de la historia con dos proyectos, identificadores estables, importes ficticios y fechas relativas a un mismo día de referencia.
- Incluir al menos un fallo de producto, una prueba intermitente y un fallo de infraestructura. Añadir una ejecución incompleta para explicar «Sin confirmar».
- Contrastar un proyecto documentado con otro en el que falten pruebas o decisiones. Calcular cada índice con las reglas reales de Mnemo y comprobarlo mediante pruebas.
- Comprobar que todos los enlaces funcionan en ambas direcciones y que las fechas, el número de fallos, el acta de ejemplo y el resultado del relevo coinciden con la historia.
- Mantener separados los datos de esta experiencia y los que usa la demo con sesión. Usar solo nombres, informes y repositorios inventados.

## Criterios de aislamiento

Servir un conjunto de datos sintéticos versionado en una ruta pública independiente, con componentes compartidos con la aplicación. Mantener los cambios de cada visitante en memoria, incluir un reinicio de un clic y descartar el estado al salir. Evitar cuentas compartidas, credenciales en el navegador y conexiones a organizaciones reales.

Simular las acciones con efectos externos y explicar qué ocurriría en el producto. Las consultas de la visita guiada tendrán respuestas preparadas con sus fuentes identificadas. Mostrar de forma explícita los límites de la demo antes de una acción simulada. La creación de cuenta seguirá siendo opcional y nunca copiará la sesión de ejemplo a la nueva organización.

## Pruebas para abrirla al público

Desde `frontend`, instala Chromium con `npx playwright install chromium` y ejecuta `npm run build && npm run e2e:public`. Playwright levanta la compilación local en el puerto 3217 y la detiene al terminar. Este comando selecciona solo las pruebas públicas e ignora cualquier URL de producción. En GitHub Actions las trazas y capturas de fallos se conservan siete días.

La suite recorre los dos enlaces de cada sector en escritorio y móvil. Al abrir directamente la demo bloquea peticiones inesperadas, comprueba los enlaces compartidos y verifica el historial, el relevo y el reinicio.

1. Una ventana privada llega al primer caso desde la portada sin introducir datos personales.
2. Dos visitantes pueden cambiar etiquetas o repetir el relevo de forma independiente. «Reiniciar demo» restaura exactamente el estado inicial.
3. El recorrido completo funciona con teclado y en móvil. Todos los enlaces compartidos apuntan a rutas de la demo y permiten empezar desde un estado válido.
4. Una prueba de navegador registra las peticiones y falla ante cualquier llamada a autenticación, escritura real, generación de firmas, proveedores de IA, GitHub, Jira o servicios de clientes.
5. La verificación pública de actas auténticas mantiene su flujo actual. La demo identifica sus actas como ejemplos y no emite certificados reales.

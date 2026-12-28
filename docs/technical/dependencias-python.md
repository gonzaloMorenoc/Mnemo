# Dependencias del backend

Producción y GitHub Actions usan CPython 3.13 en Linux x86-64. El Dockerfile instala únicamente requirements-linux.lock con hashes y sin compilar paquetes desde fuentes. Las imágenes locales de otra arquitectura mantienen requirements.txt y resuelven sus propias dependencias transitivas. No se debe reutilizar el bloqueo Linux x86-64 en macOS o ARM.

Para trabajar en un entorno virtual local, instala las dependencias de ejecución y las de pruebas juntas.

```bash
python -m pip install -r requirements.txt -r requirements-test.txt
python -m pip check
python -m pytest -m "not integration" -q
```

## Actualizar

1. Cambia las versiones directas en requirements.txt o requirements-test.txt. Mantén psycopg en una línea con sus extras para el workflow de migraciones.
2. Con uv 0.14.0 ejecuta `bash scripts/lock-python.sh`. El script resuelve desde cero las dos listas y limita el entorno de pruebas a versiones compatibles con producción. Revisa también los cambios transitivos.
3. En Linux x86-64 instala cada archivo con `python -m pip install --only-binary=:all: --require-hashes -r requirements-linux.lock` y luego con requirements-test.lock. Ejecuta `python -m pip check` después de cada instalación.
4. En un entorno separado instala pip-audit 2.10.1 y ejecuta `pip-audit --strict --disable-pip --no-deps -r requirements-linux.lock`. Repite con requirements-test.lock. La opción --no-deps evita resolver de nuevo los archivos que ya incluyen la clausura transitiva. El segundo inventario puede compartir paquetes con el primero. No sumes sus recuentos sin deduplicar.
5. Incluye los archivos de bloqueo y los cambios de pruebas en la misma PR. Comprueba los controles de integración con PostgreSQL y el modelo multilingüe antes de fusionar.

El job de pruebas unitarias bloquea la entrega si detecta avisos o si la consulta falla. Conserva los dos JSON como artefactos durante 14 días. Si falla la consulta, comprueba los registros y repite el job. Un fallo de red no equivale a una auditoría limpia. El alcance se limita a paquetes Python y no cubre el sistema operativo de la imagen ni dependencias JavaScript.

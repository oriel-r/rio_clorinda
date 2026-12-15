# Política de Seguridad

La seguridad de **Clorinda en Alerta** y de quienes utilizan la plataforma es una prioridad. Agradecemos a la comunidad por reportar vulnerabilidades de manera responsable.

## Cómo reportar una vulnerabilidad

> [!CAUTION]
> **No abras un Issue público ni un Pull Request** para reportar una falla de seguridad. La divulgación pública prematura pone en riesgo a los usuarios.

Reportá cualquier vulnerabilidad de forma confidencial mediante **GitHub Private Vulnerability Reporting** (Security Advisories):

- Abrí un reporte privado en: <https://github.com/oriel-r/rio_clorinda/security/advisories/new>

### Qué incluir en el reporte

Para ayudarnos a reproducir y corregir el problema rápidamente, por favor incluí:

- Descripción clara de la vulnerabilidad y su impacto potencial.
- Ruta(s), endpoint(s) o componente(s) afectado(s).
- Pasos exactos o prueba de concepto mínima para reproducirlo.
- Sugerencia de mitigación (opcional).

## Qué esperar

- Confirmaremos la recepción del reporte tan pronto como sea posible (objetivo: dentro de las 72 horas).
- Mantendremos la comunicación dentro del advisory privado hasta preparar la corrección y coordinar su publicación.
- Cuando la falla se resuelva, se publicará el aviso correspondiente reconociendo tu aporte si así lo deseás.

## Alcance

Aplica al código fuente en `src/`, migraciones en `drizzle/`, configuración de Cloudflare Workers (`wrangler.jsonc`) y flujos de GitHub Actions (`.github/workflows/`).

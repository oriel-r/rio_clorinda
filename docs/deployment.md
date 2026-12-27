# Despliegue

`wrangler.jsonc` es genérico: no contiene IDs reales, secretos ni dominio de
producción. Los workflows de deploy generan `wrangler.prod.jsonc` y
`wrangler.staging.jsonc` (ambos gitignored) a partir de ese archivo y de los
secretos/variables de los Environments `production` y `staging` de GitHub.

## Recursos en Cloudflare

Creá estos recursos en la misma cuenta antes del primer deploy:

- **D1**: base `rio-clorinda-db`. Guardá el `database_id` como secret
  `CLOUDFLARE_D1_DATABASE_ID`.
- **R2 media**: bucket para las fotos (`clorinda-en-alerta-media` por defecto).
  Configurá una regla de lifecycle que expire `pending/` a 1 día y aplicá CORS:

  ```bash
  pnpm exec wrangler r2 bucket cors set <BUCKET_MEDIA> --file scripts/r2-media-cors.json
  ```

- **R2 tiles**: bucket público con el PMTiles y los glyphs/sprites del mapa.
  Aplicá CORS para `GET`/`HEAD` con `range` e `if-match`:

  ```bash
  pnpm exec wrangler r2 bucket cors set <BUCKET_TILES> --file scripts/r2-cors.json
  ```

- **Colas**: creá primero la DLQ y después la cola principal:

  ```bash
  pnpm exec wrangler queues create rio-clorinda-image-moderation-dlq
  pnpm exec wrangler queues create rio-clorinda-image-moderation
  ```

- **Turnstile**: creá un widget para el dominio de producción y guardá su site
  key (pública) y secret key.
- **Custom domain** (opcional): el dominio debe ser una zona activa en la misma
  cuenta. El deploy lo declara desde `CLOUDFLARE_CUSTOM_DOMAIN`. Configurá
  SSL/TLS en **Full (Strict)**, *Always Use HTTPS* y las Cache Rules de
  `tiles.` y `media.` si usás CDN propia.

Editá `scripts/r2-cors.json` y `scripts/r2-media-cors.json` con tus dominios
reales antes de aplicarlos.

## GitHub Environment `production`

Restringí el environment a la rama `main`. Cargá solo nombres; nunca valores en
el repo.

**Secrets obligatorios**

| Secret | Uso |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Workers Scripts, D1 y Queues; agregá Zone/DNS si usás custom domain |
| `CLOUDFLARE_ACCOUNT_ID` | ID de la cuenta |
| `CLOUDFLARE_D1_DATABASE_ID` | UUID de la base D1 |
| `SESSION_SECRET` | Firma de cookies y hashes; mínimo 32 caracteres |
| `TURNSTILE_SECRET_KEY` | Secret key del widget Turnstile |

**Secrets opcionales**

| Secret | Uso |
| --- | --- |
| `OPERATOR_TOKEN` | Habilita `PUT /api/settings/:key` y `POST /api/sentinel/sync`; sin él responden `503` |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | Subidas firmadas a R2; sin ellas el presignado responde `503` |
| `GOOGLE_VISION_API_KEY` | Moderación de fotos con SafeSearch; sin ella se publican sin moderar |
| `CDSE_CLIENT_ID` / `CDSE_CLIENT_SECRET` | Credenciales OAuth opcionales de Copernicus CDSE para Sentinel-1 y Sentinel-2; si no se definen, se usa Microsoft Planetary Computer (sin credenciales) para obtener imágenes reales de Copernicus Sentinel |

`R2_ACCOUNT_ID` se carga automáticamente desde `CLOUDFLARE_ACCOUNT_ID`; no lo
dupliques.

**Variables**

| Variable | Uso |
| --- | --- |
| `VITE_TURNSTILE_SITE_KEY` | Obligatoria; site key pública |
| `VITE_MAP_PMTILES_URL` | URL pública del PMTiles versionado |
| `VITE_MAP_GLYPHS_URL` / `VITE_MAP_SPRITE_BASE_URL` | Assets opcionales del basemap |
| `MEDIA_PUBLIC_BASE_URL` | CDN pública de fotos; sin ella se sirven por proxy |
| `PRODUCTION_URL` | Habilita el smoke test y enlaza el deploy |
| `CLOUDFLARE_CUSTOM_DOMAIN` | Hostname del Custom Domain; sin él queda `workers.dev` |
| `CLOUDFLARE_WORKER_NAME` / `CLOUDFLARE_D1_DATABASE_NAME` | Nombres personalizados |
| `MEDIA_BUCKET_NAME` | Bucket R2 de media |
| `IMAGE_MODERATION_QUEUE_NAME` / `IMAGE_MODERATION_DLQ_NAME` | Nombres de colas |

Las variables de Actions son públicas; los secrets están cifrados y solo los
administra el owner del repositorio.

Para habilitar el deploy automático, creá la variable de repositorio
`ENABLE_PRODUCTION_DEPLOY=true`. También podés disparar el workflow manualmente
sobre `main`.

## Staging

Staging corre en un Worker separado (`rio-clorinda-staging`) expuesto solo por
`https://rio-clorinda-staging.<subdominio>.workers.dev`, sin dominio propio, sin
crons y con recursos aislados de producción:

| Recurso | Nombre |
| --- | --- |
| Worker | `rio-clorinda-staging` |
| D1 | `rio-clorinda-db-staging` |
| R2 media | `clorinda-en-alerta-media-staging` |
| Cola de moderación / DLQ | `rio-clorinda-image-moderation-staging` / `rio-clorinda-image-moderation-staging-dlq` |
| Rate limits | namespaces `2001` y `2002` |

No tiene CDN de media: las fotos se sirven por el proxy del Worker. Turnstile
usa las claves de prueba oficiales (`1x00000000000000000000AA` y
`1x0000000000000000000000000000000AA`). El seed es sintético y determinista
(`scripts/seed-staging.sql`); nunca copies dumps ni datos de producción.

### Provisión idempotente

Requisitos: `gh` autenticado con permiso sobre el repo, Wrangler autenticado
(`wrangler login` o `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`) y
`CLOUDFLARE_API_TOKEN` disponible en el entorno en la primera ejecución para
cargarlo como secret del Environment `staging`.

```bash
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... pnpm staging:provision
```

El comando crea o reutiliza D1/R2/colas, genera `wrangler.staging.jsonc`
(gitignored), aplica migraciones, crea el Environment `staging` restringido a la
rama `development`, carga secrets/variables sin imprimir valores y activa
`ENABLE_STAGING_DEPLOY=true` a nivel repo. `SESSION_SECRET` se genera solo si
falta y no se rota en ejecuciones repetidas. El subdominio `workers.dev` se usa
para derivar `STAGING_URL`; si no se puede consultar, definila manualmente.

Después cargá los datos de prueba:

```bash
pnpm staging:seed
```

La carga es idempotente: centros de evacuación, marcadores, estaciones de
bombeo/eventos y settings sintéticos con IDs fijos.

Variables opcionales para staging: `STAGING_MAP_PMTILES_URL`,
`STAGING_MAP_GLYPHS_URL`, `STAGING_MAP_SPRITE_BASE_URL`,
`STAGING_SESSION_SECRET`, `STAGING_TURNSTILE_SECRET_KEY`,
`STAGING_OPERATOR_TOKEN`, `STAGING_R2_ACCESS_KEY_ID` +
`STAGING_R2_SECRET_ACCESS_KEY`, `STAGING_GOOGLE_VISION_API_KEY`. Sin
credenciales R2 el presignado de fotos queda deshabilitado; sin Google Vision la
moderación de fotos queda deshabilitada.

### Deploy automático

[`.github/workflows/deploy-staging.yml`](../.github/workflows/deploy-staging.yml)
se dispara solo cuando se **mergea** una PR hacia `development`
(`pull_request` `closed` + `merged == true`); un push directo a `development`
no despliega. Hace `pnpm check`, genera `wrangler.staging.jsonc`, compila con el
commit mergeado, aplica migraciones, despliega el Worker, sube los secretos de
runtime y prueba `/api/health`.

## Flujo de deploy

El workflow [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml):

1. Ejecuta `pnpm check`.
2. Valida secretos y genera `wrangler.prod.jsonc`.
3. Compila y verifica el `database_id` del bundle.
4. Aplica migraciones D1 y despliega el Worker.
5. Sube los secretos de runtime y prueba `/api/health` si `PRODUCTION_URL` está
   definida.

### Deploy manual

```bash
CLOUDFLARE_D1_DATABASE_ID=tu-uuid \
CLOUDFLARE_CUSTOM_DOMAIN=tu-dominio.com \
MEDIA_PUBLIC_BASE_URL=https://media.tu-dominio.com \
node scripts/generate-prod-wrangler.ts

pnpm db:migrate:remote
pnpm deploy
```

También podés partir de `wrangler.prod.example.jsonc` y completar a mano
`database_id`, nombres de buckets/colas y `routes`. No uses una copia vieja de
`wrangler.prod.jsonc`.

## Mapa y fotos

Generá y subí el PMTiles con nombre versionado y caché inmutable:

```bash
pnpm map:extract -- --date=YYYYMMDD
pnpm exec wrangler r2 object put <BUCKET_TILES>/clorinda-YYYYMMDD.pmtiles \
  --file clorinda-YYYYMMDD.pmtiles \
  --content-type application/octet-stream \
  --cache-control "public, max-age=31536000, immutable" --remote
node scripts/mirror-map-assets.mjs <BUCKET_TILES>
```

Las fotos se suben directo a R2 con URLs firmadas. Si configurás
`MEDIA_PUBLIC_BASE_URL`, se sirven por la CDN; al borrar un marcador purgá la
URL en Cloudflare. Sin CDN se sirven por el proxy del Worker.

## Tareas programadas

Solo producción corre crons cada 15 minutos (`*/15 * * * *`). Staging se genera
sin `triggers.crons`.

- sincronización hidrométrica de las fuentes vencidas;
- limpieza de sesiones y actividad anti-abuso;
- barrido de moderación de fotos pendientes.

Las fuentes con cadencia de 5 o 10 minutos también se refrescan bajo demanda al
consultar `GET /api/hydrometry/snapshot`, por lo que los datos siguen frescos
con tráfico activo.

## Verificación

```bash
curl -fsS https://tu-dominio.com/api/health
curl -I https://tu-dominio.com
curl -I https://tiles.tu-dominio.com/clorinda-YYYYMMDD.pmtiles
```

Verificá además que el mapa carga, que una foto se sube sin errores de CORS y
que la segunda visita usa caché de CDN.

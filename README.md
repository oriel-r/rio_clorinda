# Clorinda en Alerta

Aplicación web full-stack construida sobre **Cloudflare Workers**, **D1 (SQLite)**, **Hono**, **Drizzle ORM** y **React 19**.

> [!NOTE]
> El entorno de desarrollo local y toda la suite de tests funcionan completamente offline mediante Miniflare y D1 local. No necesitás cuenta de Cloudflare ni credenciales de producción para contribuir.

## Stack tecnológico

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Zustand, Base UI / shadcn
- **Backend / Edge:** Cloudflare Workers, Durable Objects (WebSockets con Hibernation API), Hono, Zod (`@hono/zod-validator`)
- **Base de datos:** Cloudflare D1 + Drizzle ORM / Drizzle Kit
- **Testing y calidad:** Vitest (`worker` con `@cloudflare/vitest-plugin`, `react-app` con `jsdom`, `shared` con `node`), ESLint, TypeScript `tsc -b`
- **Gestor de paquetes:** `pnpm` (v12+)

## Requisitos previos

- **Node.js** 26+ (o versión compatible con el `tsconfig`/tooling del repo)
- **pnpm** (`corepack enable` o instalación oficial de `pnpm@12.29.0`)

## Inicio rápido (desarrollo local)

1. Instalá las dependencias:

   ```bash
   pnpm install
   ```

2. (Opcional) Si necesitás variables/secretos locales para el Worker, copiá los archivos de ejemplo:

   ```bash
   cp .dev.vars.example .dev.vars
   cp .env.example .env.local
   ```

   Para desarrollo local funcionan las claves de prueba de Cloudflare Turnstile
   (`VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA` y
   `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA`), con
   `SESSION_SECRET` de al menos 32 caracteres. Ver
   [`docs/report-verification.md`](docs/report-verification.md).

3. Aplicá las migraciones de Drizzle en la base D1 local:

   ```bash
   pnpm db:migrate:local
   ```

4. Levantá el servidor de desarrollo (frontend + Worker local):

   ```bash
   pnpm dev
   ```

5. Antes de abrir un Pull Request, verificá que todo el pipeline local esté en verde:

   ```bash
   pnpm check
   ```

## Scripts disponibles

| Script | Descripción |
| --- | --- |
| `pnpm dev` | Inicia Vite con el plugin local de Cloudflare Workers |
| `pnpm build` | Compila TypeScript (`tsc -b`) y genera el bundle de cliente + Worker |
| `pnpm preview` | Ejecuta build y previsualiza el resultado localmente |
| `pnpm lint` | Ejecuta ESLint sobre todo el repositorio |
| `pnpm typecheck` | Ejecuta verificación de tipos (`tsc -b`) |
| `pnpm test` | Ejecuta todas las suites de Vitest (`worker`, `react-app`, `shared`) |
| `pnpm test:coverage` | Ejecuta Vitest con reporte de cobertura |
| `pnpm db:generate` | Genera nuevas migraciones SQL con `drizzle-kit` |
| `pnpm db:check` | Valida consistencia de esquema y migraciones Drizzle |
| `pnpm db:migrate:local` | Aplica migraciones sobre la D1 local de Miniflare |
| `pnpm db:studio` | Abre Drizzle Studio contra la base local más reciente |
| `pnpm cf-typegen` | Regenera `worker-configuration.d.ts` desde `wrangler.jsonc` |
| `pnpm check` | Verificación completa: `lint` + `db:check` + `test` + `build` + `wrangler deploy --dry-run` |

## Estructura del proyecto

```text
├── drizzle/                  # Migraciones SQL y snapshots de Drizzle ORM
├── src/
│   ├── react-app/            # SPA en React (rutas, stores, lib, componentes UI)
│   ├── shared/               # Contratos y esquemas Zod compartidos entre cliente y Worker
│   └── worker/               # API Hono en Cloudflare Workers
│       ├── core/             # DI, middlewares y setup de errores/router
│       ├── db/               # Registro centralizado de esquemas y relaciones
│       ├── modules/          # Módulos de dominio (rutas, servicio, repo, esquema, validación)
│       └── platform/         # Adaptadores para Cloudflare (D1, env, logger)
├── .dev.vars.example         # Plantilla de secretos locales (no se commitea .dev.vars)
├── wrangler.jsonc            # Configuración pública genérica (sin IDs reales de producción)
└── wrangler.prod.example.jsonc # Plantilla para configurar despliegues propios
```

## Despliegue a producción (self-hosting / CI)

El archivo `wrangler.jsonc` trackeado en el repositorio **no contiene IDs reales ni secretos**. Para desplegar una instancia propia en Cloudflare:

### Opción 1: GitHub Actions (recomendada)

El workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) verifica el proyecto completo (`pnpm check`) antes de tocar producción y despliega desde `main` usando el GitHub Environment `production`.

1. **Activar despliegue automático en tu repositorio (opt-in para no romper forks):**
   - En **Settings → Secrets and variables → Actions → Variables** del repositorio, creá la variable `ENABLE_PRODUCTION_DEPLOY` con valor `true` para habilitar el despliegue automático en cada push a `main` (también podés dispararlo manualmente vía `workflow_dispatch` sobre `main`).
2. **Configurar el Environment `production`** (**Settings → Environments → production**):
   - **Deployment branches and tags:** restringir a **Selected branches** → `main` (y opcionalmente activar **Required reviewers**).
   - **Secrets obligatorios:**
     - `CLOUDFLARE_API_TOKEN` — Account API Token con permisos mínimos sobre Workers Scripts y D1
     - `CLOUDFLARE_ACCOUNT_ID` — ID de tu cuenta de Cloudflare
     - `CLOUDFLARE_D1_DATABASE_ID` — UUID de tu base D1 en Cloudflare
     - `SESSION_SECRET` — secreto de al menos 32 caracteres para firmar la cookie anónima y hashear IPs (`openssl rand -base64 32`)
     - `TURNSTILE_SECRET_KEY` — secret key del widget Turnstile (el workflow falla antes del deploy si falta)
   - **Secrets opcionales:**
     - `OPERATOR_TOKEN` — bearer token para `PUT /api/settings/:key`; si falta, esa ruta responde `503`
     - `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` — credenciales S3 del API token acotado al bucket `clorinda-en-alerta-media`. El workflow reutiliza el secret `CLOUDFLARE_ACCOUNT_ID` ya obligatorio y lo sube además como `R2_ACCOUNT_ID`, que es el nombre que el Worker lee en runtime para firmar las URLs de R2; no hace falta duplicarlo en GitHub. Si faltan, el presignado de imágenes responde `503` y el deploy continúa.
   - El workflow valida `SESSION_SECRET`, `TURNSTILE_SECRET_KEY` y `VITE_TURNSTILE_SITE_KEY` antes de construir, y sube los secretos de runtime con `wrangler secret bulk`. No hay namespaces KV que configurar: los contadores anti-abuso viven en D1 y los rate limiters en `wrangler.jsonc`.

     > [!IMPORTANT]
     > Los secretos de runtime viven en **Cloudflare** (son los que lee el Worker). GitHub es solo la fuente que usa el workflow para cargarlos en cada deploy. Alternativamente, podés cargarlos una única vez en Cloudflare (`wrangler secret put <NOMBRE> --config ./wrangler.prod.jsonc` o Dashboard → tu Worker → Settings → Variables and Secrets) y persisten entre deploys sin tocar GitHub. Nunca van en `wrangler.jsonc` ni en el repo; en local van en `.dev.vars` (gitignored).
   - **Variables del environment:**
     - `VITE_TURNSTILE_SITE_KEY` — **obligatoria**: site key público del widget Turnstile para `clorindaenalerta.com` (el build falla si está vacía)
     - `VITE_MAP_PMTILES_URL` — URL pública del archivo versionado `clorinda-YYYYMMDD.pmtiles` en R2 (inyectada durante `pnpm build`). Producción: `https://tiles.clorindaenalerta.com/clorinda-YYYYMMDD.pmtiles`
     - `MEDIA_PUBLIC_BASE_URL` — Base pública del CDN de fotos de marcadores (custom domain del bucket de media); el generador de `wrangler.prod.jsonc` la inyecta como `vars` del Worker. Producción: `https://media.clorindaenalerta.com`
     - `PRODUCTION_URL` — (Opcional) URL pública del entorno (habilita el smoke test post-deploy contra `/api/health` y enlaza la URL en el deployment de GitHub). Producción: `https://clorindaenalerta.com`
     - `CLOUDFLARE_WORKER_NAME` — (Opcional) Nombre personalizado del Worker
     - `CLOUDFLARE_D1_DATABASE_NAME` — (Opcional) Nombre personalizado de la base D1
     - `VITE_MAP_GLYPHS_URL` — (Opcional) URL base de fuentes `.pbf` para el mapa
     - `VITE_MAP_SPRITE_BASE_URL` — (Opcional) URL base de sprites para el mapa
    - **Custom domains y caché (una sola vez, en el Dashboard de Cloudflare):** seguí la guía paso a paso de [`docs/cloudflare-custom-domain.md`](docs/cloudflare-custom-domain.md) (apex + `www`, custom domains de R2 para `tiles.` y `media.`, Cache Rules y CORS).

La protección anti-abuso anónima (cookie firmada, cuotas atómicas en D1, topes duros, propiedad de marcadores, Turnstile y `OPERATOR_TOKEN`) está documentada en [`docs/report-verification.md`](docs/report-verification.md).

## Configuración del mapa (Protomaps PMTiles en Cloudflare R2)

La aplicación utiliza **MapLibre GL JS** + **Protomaps** (licencias BSD-3-Clause y datos OpenStreetMap bajo ODbL) leyendo un archivo `clorinda-YYYYMMDD.pmtiles` recortado sobre Clorinda y su zona aledaña directamente desde un bucket público de Cloudflare R2.

1. Instalá [`go-pmtiles`](https://github.com/protomaps/go-pmtiles/releases) y generá el recorte regional (cambiá `YYYYMMDD` por un build diario válido de Protomaps). El archivo sale versionado (`clorinda-YYYYMMDD.pmtiles`, tope z14) para publicarlo inmutable:

   ```bash
   pnpm map:extract -- --date=YYYYMMDD
   ```

2. Creá un bucket en Cloudflare R2 y habilitale acceso público (Custom Domain o subdominio `r2.dev`).
3. Editá `scripts/r2-cors.json` con tu dominio de producción y aplicá la política CORS al bucket (permite `range` e `if-match` para HTTP Range requests):

   ```bash
   pnpm exec wrangler r2 bucket cors set <TU_BUCKET_R2> --file scripts/r2-cors.json
   ```

4. Subí el archivo versionado a R2 con caché inmutable (el nombre con fecha nunca se sobrescribe: una versión nueva es otro archivo), espejá glyphs/sprites en el mismo bucket, y apuntá las variables a esas URLs antes de deployar:

   ```bash
   pnpm exec wrangler r2 object put <TU_BUCKET_R2>/clorinda-YYYYMMDD.pmtiles --file clorinda-YYYYMMDD.pmtiles --content-type application/octet-stream --cache-control "public, max-age=31536000, immutable" --remote
   node scripts/mirror-map-assets.mjs <TU_BUCKET_R2>   # imprime los comandos de subida
   # VITE_MAP_PMTILES_URL=https://tiles.…/clorinda-YYYYMMDD.pmtiles
   # VITE_MAP_GLYPHS_URL=https://tiles.…/fonts/{fontstack}/{range}.pbf
   # VITE_MAP_SPRITE_BASE_URL=https://tiles.…/sprites/v4
   ```

5. Configurá la URL pública en `.env.local` para desarrollo local (usando `.env.example` como base) y en la variable `VITE_MAP_PMTILES_URL` del environment `production` en GitHub:

   ```bash
   cp .env.example .env.local
   ```

## Fotos de marcadores (Cloudflare R2)

Al crear un marcador se pueden adjuntar hasta 3 fotos. El navegador las reduce y convierte a WebP en el cliente, pide URLs PUT firmadas a `POST /api/media/presign` y las sube **directamente a R2** (sin pasar por el Worker), que emite URLs cortas (10 min) con `Content-Type` firmado. El bucket de medios es privado: las imágenes se sirven por proxy (`GET /api/markers/:id/images/:imageId`) salvo que se configure una URL pública.

1. Creá el bucket `clorinda-en-alerta-media` en Cloudflare R2 (el binding `MEDIA` de `wrangler.jsonc` ya apunta a ese nombre) y una regla de lifecycle que expire los objetos del prefijo `pending/` a 1 día, para limpiar subidas abandonadas.
2. Creá credenciales S3 de R2 (API token acotado a ese bucket) y cargalas como secretos del Worker (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ACCOUNT_ID`). Sin estas credenciales, el endpoint de presignado responde `503` y el resto de la API sigue funcionando. En local van en `.dev.vars` (ver `.dev.vars.example`); en producción van en Cloudflare (ver la sección de despliegue).
3. Aplicá la política CORS para subidas directas desde el navegador (editá `scripts/r2-media-cors.json` con tu dominio de producción):

   ```bash
   pnpm exec wrangler r2 bucket cors set clorinda-en-alerta-media --file scripts/r2-media-cors.json
   ```

4. Conectá el Custom Domain `media.clorindaenalerta.com` al bucket y definí `MEDIA_PUBLIC_BASE_URL=https://media.clorindaenalerta.com` (variable del environment `production` en GitHub): la API pasa a devolver URLs públicas directas servidas por la CDN de Cloudflare, sin cambios de datos, porque la DB solo guarda la `key` del objeto. Las fotos se guardan con `Cache-Control: public, max-age=31536000, immutable` (las keys llevan UUID y nunca se sobrescriben), así que navegador y borde las cachean por un año. Tené en cuenta que con el custom domain las imágenes quedan legibles por URL directa: si borrás un marcador, purgá también la URL en *Caching → Purge Cache*.

### Opción 2: Despliegue manual local

1. Copiá la plantilla de producción (este archivo está ignorado por Git):

   ```bash
   cp wrangler.prod.example.jsonc wrangler.prod.jsonc
   ```

2. Completá `database_id` (y ajustá `name` / `database_name` si corresponde) en `wrangler.prod.jsonc`.
3. Aplicá migraciones remotas y desplegá:

   ```bash
   pnpm db:migrate:remote
   pnpm deploy
   ```

## Instalación como aplicación (PWA)

La app es una Progressive Web App instalable desde el navegador (Android/Chrome, desktop e iOS Safari), sin pasar por tiendas:

- En la **primera apertura** se muestra un banner que recomienda la instalación; también se puede instalar desde **Ajustes → Instalar app**.
- En **Android/Chrome y desktop**, el botón dispara el diálogo nativo de instalación. En **iOS**, el banner y Ajustes indican los pasos manuales (*Compartir → Agregar a pantalla de inicio*); la app arranca en modo standalone, sin la chrome del navegador.
- `vite-plugin-pwa` (Workbox, modo `generateSW`) precachea el app shell y cachea en runtime solo los `GET /api/hydrometry/snapshot`, `GET /api/markers` y `GET /api/pumping-stations` (NetworkFirst, con fallback offline). Las mutaciones nunca se cachean.
- El **mapa no funciona offline**: las tiles PMTiles (R2) y los glyphs/sprites se siguen pidiendo a la red. Sin conexión se ven los últimos datos hidrométricos cacheados, pero el fondo del mapa queda vacío.
- Cuando hay una versión nueva, la app muestra un aviso para recargar. Como el navegador solo busca novedades al abrir la app, el chequeo se fuerza periódicamente mientras está visible y al volver a primer plano (con un mínimo de 60 s entre chequeos), para que el aviso aparezca sin cerrar y reabrir. El service worker (`/sw.js`) se sirve sin caché HTTP para no quedar atrapado en versiones viejas (ver `public/_headers`).
- Los iconos PNG se generan desde `public/favicon.svg` con `pnpm pwa:icons` (script `scripts/generate-pwa-icons.mjs`).

## Actualizaciones en tiempo real

La app usa un único Durable Object (`RealtimeHub`, binding `REALTIME`, objeto `"public"`) para avisar cambios de `markers`, `pumping-stations` y `hydrometry` por WebSocket (`/api/realtime/ws`). Los cambios se publican **después de confirmar la escritura en D1** (API, cola de moderación y cron), pero son *best-effort*: si el Durable Object no responde, las lecturas y escrituras REST/D1 siguen funcionando igual.

- El servidor usa la **Hibernation API** (`ctx.acceptWebSocket` / `ctx.getWebSockets`, sin estado en memoria, timers propios ni almacenamiento) y solo envía avisos livianos `{ v: 1, type: "change", resource, at }`; nunca envía datos de negocio ni payloads pesados. El cliente no envía heartbeats y solo refresca las consultas activas de TanStack Query, con *debounce* de eventos y resincronización al reconectar.
- El cliente no abre el WebSocket si está offline, la pestaña está oculta, `Save-Data` está activo o la conexión reporta `2g`/`slow-2g`; pausa la conexión al ocultar la pestaña o salir de la página y usa backoff exponencial con jitter y un cortador de circuito tras fallas rápidas. Si no hay tiempo real, se mantiene el polling REST de respaldo (y el caché NetworkFirst del service worker); si está conectado, el polling baja a un chequeo de seguridad de 15 minutos.
- Los refrescos disparados por tiempo real envían el header `x-clorinda-realtime-sync: 1`, que una regla Workbox `NetworkOnly` anterior a `NetworkFirst` usa para esquivar el caché del service worker y traer datos autoritativos. Las lecturas normales, el modo offline y las actualizaciones de la PWA no cambian.
- La migración del Durable Object (`v1`, clase SQLite `RealtimeHub`) viaja en `wrangler.jsonc` y `wrangler.prod.example.jsonc`; `wrangler deploy` la aplica al desplegar.

## Contribuir

¡Las contribuciones son bienvenidas! Por favor revisá antes:

- [Guía de contribución](CONTRIBUTING.md)
- [Código de conducta](CODE_OF_CONDUCT.md)
- [Política de seguridad](SECURITY.md)

## Licencia

Distribuido bajo la licencia [MIT](LICENSE).

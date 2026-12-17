# Clorinda en Alerta

Aplicación web full-stack construida sobre **Cloudflare Workers**, **D1 (SQLite)**, **Hono**, **Drizzle ORM** y **React 19**.

> [!NOTE]
> El entorno de desarrollo local y toda la suite de tests funcionan completamente offline mediante Miniflare y D1 local. No necesitás cuenta de Cloudflare ni credenciales de producción para contribuir.

## Stack tecnológico

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, TanStack Query, Zustand, Base UI / shadcn
- **Backend / Edge:** Cloudflare Workers, Durable Objects (WebSockets con Hibernation API), Queues, R2, Rate Limiting, Hono, Zod (`@hono/zod-validator`)
- **Base de datos:** Cloudflare D1 + Drizzle ORM / Drizzle Kit
- **Testing y calidad:** Vitest (`worker` con `@cloudflare/vitest-plugin`, `react-app` con `jsdom`, `shared` y `scripts` con `node`), ESLint, TypeScript `tsc -b`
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
   `SESSION_SECRET` de al menos 32 caracteres. Ver `.dev.vars.example` y
   `.env.example`.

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
| `pnpm test` | Ejecuta todas las suites de Vitest (`worker`, `react-app`, `shared`, `scripts`) |
| `pnpm test:watch` | Ejecuta Vitest en modo watch |
| `pnpm test:coverage` | Ejecuta Vitest con reporte de cobertura |
| `pnpm db:generate` | Genera nuevas migraciones SQL con `drizzle-kit` |
| `pnpm db:check` | Valida consistencia de esquema y migraciones Drizzle |
| `pnpm db:migrate:local` | Aplica migraciones sobre la D1 local de Miniflare |
| `pnpm db:migrate:remote` | Aplica migraciones sobre la D1 remota definida en `wrangler.prod.jsonc` |
| `pnpm staging:provision` | Provisiona recursos, Environment y secrets/variables de staging de forma idempotente |
| `pnpm staging:seed` | Carga datos sintéticos e idempotentes en la D1 de staging |
| `pnpm db:studio` | Abre Drizzle Studio contra la base local más reciente |
| `pnpm cf-typegen` | Regenera `worker-configuration.d.ts` desde `wrangler.jsonc` |
| `pnpm map:extract` | Extrae el recorte regional de Protomaps (`clorinda-YYYYMMDD.pmtiles`) |
| `pnpm pwa:icons` | Regenera los iconos PNG de la PWA desde `public/favicon.svg` |
| `pnpm deploy` | Compila y despliega con el `wrangler.prod.jsonc` local |
| `pnpm check` | Verificación completa: `lint` + `db:check` + `test` + `build` + `wrangler deploy --dry-run` |

## Estructura del proyecto

```text
├── drizzle/                  # Migraciones SQL y snapshots de Drizzle ORM
├── docs/                     # Guía de despliegue
├── e2e/                      # Suite E2E (worker + React)
├── scripts/                  # Utilidades de build, mapas, PWA y deploy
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

## Despliegue

La configuración de producción no vive en el repo: `wrangler.jsonc` es genérico y `wrangler.prod.jsonc` se genera desde los secretos/variables de GitHub con `scripts/generate-prod-wrangler.ts`. El workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) verifica el proyecto (`pnpm check`), aplica migraciones, despliega y hace smoke test desde `main` usando el Environment `production`.

- **CI:** activá `ENABLE_PRODUCTION_DEPLOY=true` como variable del repositorio o dispará el workflow manualmente sobre `main`.
- **Manual:** generá `wrangler.prod.jsonc`, aplicá migraciones y desplegá:

  ```bash
  CLOUDFLARE_D1_DATABASE_ID=tu-uuid \
  CLOUDFLARE_CUSTOM_DOMAIN=tu-dominio.com \
  MEDIA_PUBLIC_BASE_URL=https://media.tu-dominio.com \
  node scripts/generate-prod-wrangler.ts

  pnpm db:migrate:remote
  pnpm deploy
  ```

Staging usa un Worker, D1, R2, colas y rate limits propios, sin dominio ni crons, expuesto en `https://rio-clorinda-staging.<subdominio>.workers.dev`. Se provisiona con `pnpm staging:provision`, se puebla con `pnpm staging:seed` y se despliega solo al mergear una PR hacia `development` con el Environment `staging`. Más detalles en [`docs/deployment.md`](docs/deployment.md).

Los recursos de Cloudflare, los secretos/variables, el mapa, las fotos y la verificación post-deploy están en [`docs/deployment.md`](docs/deployment.md).

Las tareas programadas solo corren en producción cada 15 minutos (`*/15 * * * *`): sincronización hidrométrica, limpieza de actores y barrido de moderación.

## Instalación como aplicación (PWA)

La app es una Progressive Web App instalable desde el navegador (Android/Chrome, desktop e iOS Safari), sin pasar por tiendas:

- En la **primera apertura** se muestra un banner que recomienda la instalación; también se puede instalar desde **Ajustes → Instalar app**.
- En **Android/Chrome y desktop**, el botón dispara el diálogo nativo de instalación. En **iOS**, el banner y Ajustes indican los pasos manuales (*Compartir → Agregar a pantalla de inicio*); la app arranca en modo standalone, sin la chrome del navegador.
- `vite-plugin-pwa` (Workbox, modo `generateSW`) precachea el app shell. De la API cachea en runtime solo los `GET /api/hydrometry/snapshot`, `GET /api/markers` y `GET /api/pumping-stations` (NetworkFirst, con fallback offline); además cachea con CacheFirst el chunk del mapa, el worker de MapLibre, los glyphs/sprites y las fotos públicas servidas desde el CDN configurado (`MEDIA_PUBLIC_BASE_URL`). Las mutaciones nunca se cachean.
- El **mapa puede funcionar offline**: los rangos PMTiles visitados se guardan en Cache Storage por 7 días y desde el panel de capas se puede descargar el mapa completo de la zona de Clorinda con el botón de descarga offline para usar sin conexión. Sin descarga previa, las zonas del mapa que nunca visitaste quedan vacías; los glyphs/sprites y las fotos ya vistas también quedan cacheados por el service worker.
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

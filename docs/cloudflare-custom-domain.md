# Dominio `clorindaenalerta.com`: guía manual de Cloudflare

Esta guía es la parte que se aplica a mano en el Dashboard de Cloudflare y en
GitHub. La parte de código ya está aplicada en el repo:

- `wrangler.jsonc` declara el Custom Domain del apex
  (`clorindaenalerta.com`), así cada deploy de CI lo mantiene.
- `scripts/r2-cors.json` y `scripts/r2-media-cors.json` ya permiten el origen
  `https://clorindaenalerta.com` (y `www`).
- El generador de producción inyecta `MEDIA_PUBLIC_BASE_URL` como `vars` del
  Worker, y las fotos se guardan en R2 con
  `Cache-Control: public, max-age=31536000, immutable`.
- `index.html` hace `preconnect` a `tiles.` y `media.`.

## Arquitectura de hosts

| Host | Destino | Visible desde |
|---|---|---|
| `clorindaenalerta.com` | Worker `rio-clorinda` (app + API) | Público |
| `www.clorindaenalerta.com` | Redirect 301 al apex | — |
| `tiles.clorindaenalerta.com` | Bucket R2 del `clorinda-YYYYMMDD.pmtiles` | Público (solo lectura) |
| `media.clorindaenalerta.com` | Bucket `clorinda-en-alerta-media` | Público por URL (CDN) |

## 0. Requisitos

- El dominio tiene que ser una **zona activa en la misma cuenta de
  Cloudflare** que el Worker y R2. Si lo compraste afuera
  (registrador externo): Cloudflare → *Add a site* → copiar los
  nameservers que te da Cloudflare → pegarlos en el registrador → esperar
  hasta que el estado sea *Active*. Si lo compraste en Cloudflare
  Registrar, la zona ya existe.

## 1. Conectar la app al apex

1. **Workers & Pages → `rio-clorinda` → Settings → Domains & Routes →
   Add → Custom Domain**.
2. Escribí `clorindaenalerta.com` y confirmá. No crees registros A/AAAA a
   mano: el Custom Domain crea el registro proxied y el certificado solo.
3. Esperá a que el estado sea *Active* y probá `https://clorindaenalerta.com`
   (puede tardar unos minutos; la URL `*.workers.dev` sigue funcionando
   mientras tanto).

> El deploy de CI (`.github/workflows/deploy.yml`) ya declara este dominio
> vía `wrangler.jsonc`. Si un deploy desde CI fallara por permisos de
> dominio, dale al token de GitHub permiso **Zone → DNS → Edit** acotado a
> la zona `clorindaenalerta.com` (además de Workers/D1).

## 2. `www` → apex (redirect)

1. **DNS → Records → Add record**: tipo `A`, nombre `www`, contenido
   `192.0.2.1`, proxied (nube naranja). Es solo un placeholder para que el
   host exista en la zona.
2. **Rules → Redirect Rules → Create rule**:
   - Si el host es igual a `www.clorindaenalerta.com`
     (*Custom filter expression*: `http.host` `eq`
     `www.clorindaenalerta.com`, o el editor por campos si está disponible).
   - Acción: *URL Redirect* → Static → **301** →
     `https://clorindaenalerta.com` preservando el path
     (wildcard `/*` → `https://clorindaenalerta.com/${1}`).
3. Probá `http://www.clorindaenalerta.com/algo` y verificá el 301 al apex.

## 3. CDN del mapa (`tiles.`)

1. **R2 → tu bucket del PMTiles → Settings → Custom Domains →
   Connect Domain** → `tiles.clorindaenalerta.com`.
2. Verificá que el objeto exista y responda desde el dominio nuevo:

   ```bash
   curl -I https://tiles.clorindaenalerta.com/clorinda-YYYYMMDD.pmtiles
   curl -I -H "Range: bytes=0-1023" https://tiles.clorindaenalerta.com/clorinda-YYYYMMDD.pmtiles
   ```

3. Cuando el mapa ya cargue desde el dominio nuevo, apagá el acceso
   `r2.dev` del bucket (Settings → *Public access* → `r2.dev` → Disable).
4. Regenerá y subí siempre con nombre versionado por fecha y caché
   inmutable de 1 año. Como el nombre nunca se reutiliza, el navegador y
   la CDN pueden cachear los Range del PMTiles por un año; una versión
   nueva del mapa es un archivo nuevo + actualizar
   `VITE_MAP_PMTILES_URL` + deploy:

   ```bash
   pnpm map:extract -- --date=YYYYMMDD   # genera clorinda-YYYYMMDD.pmtiles (z14)
   pnpm exec wrangler r2 object put <BUCKET_PMTILES>/clorinda-YYYYMMDD.pmtiles \
     --file clorinda-YYYYMMDD.pmtiles \
     --content-type application/octet-stream \
     --cache-control "public, max-age=31536000, immutable" --remote
   node scripts/mirror-map-assets.mjs <BUCKET_PMTILES>   # glyphs/sprites propios, mismo TTL
   # VITE_MAP_GLYPHS_URL=https://tiles.clorindaenalerta.com/fonts/{fontstack}/{range}.pbf
   # VITE_MAP_SPRITE_BASE_URL=https://tiles.clorindaenalerta.com/sprites/v4
   ```

   Verificá que la segunda visita a un Range no vuelva a origen:
   `cf-cache-status` no debería decir `DYNAMIC` en tiles/glyphs
   cacheados, y la respuesta debe traer el `Cache-Control` immutable.

## 4. CDN de fotos (`media.`)

1. **R2 → `clorinda-en-alerta-media` → Settings → Custom Domains →
   Connect Domain** → `media.clorindaenalerta.com`.
2. Confirmá la regla de *lifecycle* del bucket: prefijo `pending/` →
   expirar a 1 día (limpia subidas abandonadas).
3. Tené presente el cambio de modelo: con el custom domain, las fotos son
   legibles por URL directa (`media.clorindaenalerta.com/markers/...`),
   ya no pasan por el proxy del Worker. A cambio, Cloudflare las cachea en
   el borde (ver regla de caché abajo) y no gastan ejecuciones del Worker.
   Si borrás un marcador, la foto se borra de R2 pero la copia cacheada en
   la CDN puede vivir hasta su TTL: purgá la URL en
   **Caching → Purge Cache → Custom Purge**.

## 5. CORS de ambos buckets

Con el código ya actualizado, aplicá las políticas (desde el repo):

```bash
pnpm exec wrangler r2 bucket cors set <BUCKET_PMTILES> --file scripts/r2-cors.json
pnpm exec wrangler r2 bucket cors set clorinda-en-alerta-media --file scripts/r2-media-cors.json
```

- PMTiles: `GET`/`HEAD` con `range` e `if-match` (lectura del mapa).
- Media: `PUT` con `content-type` (subida firmada directa del navegador).
  La subida sigue yendo a `https://<account>.r2.cloudflarestorage.com`;
  lo que cambia es solo el `Origin` permitido.

## 6. Cache Rules (la parte que más acelera)

En **Caching → Cache Rules** de la zona, creá estas dos reglas (en este
orden, arriba de cualquier otra):

1. **Fotos** — *If* `Hostname` *equals* `media.clorindaenalerta.com`:
   - Cache eligibility: **Eligible for cache**
   - Edge TTL: **Override**, 30 días (1 mes)
   - Browser TTL: **Override**, 30 días

   Las fotos son inmutables (key con UUID, nunca se sobrescriben), así que
   este TTL largo es seguro. Las fotos nuevas además ya traen
   `Cache-Control: immutable` de origen.

2. **Mapa** — *If* `Hostname` *equals* `tiles.clorindaenalerta.com`:
   - Cache eligibility: **Eligible for cache**
   - Edge TTL: **Respect origin** (el objeto ya trae immutable de 1 año)
   - Browser TTL: **Respect origin**

   El PMTiles y los glyphs/sprites se publican con nombre versionado e
   immutable, así que el TTL largo es seguro: la versión nueva llega por
   URL nueva (variable de entorno + deploy), no por expiración. Si la
   respuesta 206 (Range) muestra `cf-cache-status: DYNAMIC` en visitas
   repetidas, la regla no está aplicando a requests parciales: revisá el
   orden de reglas y que no haya otra regla de caché antes.

Verificá con `curl -I https://media.clorindaenalerta.com/markers/...`
buscando `cf-cache-status: HIT` en la segunda visita.

## 7. SSL/TLS de la zona

- **SSL/TLS → Overview**: modo **Full (Strict)**.
- **SSL/TLS → Edge Certificates**: *Always Use HTTPS* activado;
  *Automatic HTTPS Rewrites* activado; *Minimum TLS Version* 1.2.
- Dejá **HSTS desactivado** hasta terminar esta guía y verificar todo;
  después se puede activar con *Max-Age* creciente.

## 8. Variables en GitHub (una sola vez)

En el repo: **Settings → Environments → production → Variables**:

| Variable | Valor |
|---|---|
| `PRODUCTION_URL` | `https://clorindaenalerta.com` |
| `VITE_MAP_PMTILES_URL` | `https://tiles.clorindaenalerta.com/clorinda-YYYYMMDD.pmtiles` (inmutable por versión) |
| `VITE_MAP_GLYPHS_URL` | `https://tiles.clorindaenalerta.com/fonts/{fontstack}/{range}.pbf` |
| `VITE_MAP_SPRITE_BASE_URL` | `https://tiles.clorindaenalerta.com/sprites/v4` |
| `MEDIA_PUBLIC_BASE_URL` | `https://media.clorindaenalerta.com` |

Los *secrets* no cambian. `VITE_MAP_PMTILES_URL` se incrusta en el bundle
durante el build: cambiarla requiere un deploy nuevo. Si el deploy
automático está activo (`ENABLE_PRODUCTION_DEPLOY=true`), basta pushear a
`main`; si no, dispará el workflow a mano (*Actions → Deploy Production →
Run workflow*).

> **Deploy manual**: tu `wrangler.prod.jsonc` local quedó de una copia vieja
> (no tiene `r2_buckets` ni `crons`). No despliegues con ese archivo: o
> dejá que CI lo genere, o recopialo desde `wrangler.prod.example.jsonc`
> y completá el `database_id` real.

## 9. Verificación final

```bash
curl -I https://clorindaenalerta.com
curl https://clorindaenalerta.com/api/health
curl -I https://www.clorindaenalerta.com        # debe dar 301 al apex
curl -I https://tiles.clorindaenalerta.com/clorinda-YYYYMMDD.pmtiles
```

Y en el navegador (navegador incógnito):

1. La app abre en el apex y el mapa carga las tiles.
2. Creá un marcador con foto: la subida no debe fallar por CORS y la foto
   se debe ver (viene de `media.clorindaenalerta.com`).
3. *DevTools → Network*: en la segunda visita, fotos y activos sirven
   desde caché (`cf-cache-status: HIT` / `200 (disk cache)`).

Nota PWA: la app instalada desde `*.workers.dev` es otro origen; hay que
reinstalarla desde el dominio nuevo.

## 10. Problemas frecuentes

| Síntoma | Causa probable | Fix |
|---|---|---|
| Mapa en blanco | `VITE_MAP_PMTILES_URL` vieja o sin redeploy | Cargar la variable nueva y desplegar |
| Error CORS al subir foto | CORS del bucket media sin aplicar | Paso 5; origen exacto `https://clorindaenalerta.com` |
| `cf-cache-status: DYNAMIC` en fotos/tiles | Falta la Cache Rule o el host no coincide | Paso 6, revisar hostname exacto |
| El deploy de CI falla al tocar el dominio | Token sin permiso de zona | Permiso **Zone:DNS:Edit** acotado (paso 1) |
| Loop de redirect en `www` | Redirect rule mal armada | Debe apuntar al apex sin volver a `www` |
| Foto borrada sigue visible | Copia en caché de la CDN | *Caching → Purge Cache → Custom Purge* con la URL |

## Rollback rápido

- **Fotos sin CDN**: borrá la variable `MEDIA_PUBLIC_BASE_URL` en GitHub y
  redesplegá; la API vuelve a servir por el proxy del Worker.
- **Mapa**: volvé `VITE_MAP_PMTILES_URL` a la URL `r2.dev` anterior
  (mientras no apagues `r2.dev`) y redesplegá.
- La app sigue disponible en `*.workers.dev` hasta que lo desactives
  (opcional, una semana después de verificar: *Worker → Settings →
  Domains & Routes → desactivar `workers.dev`*).

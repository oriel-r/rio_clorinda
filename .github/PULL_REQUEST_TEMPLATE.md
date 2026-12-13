## Resumen

<!-- Describí brevemente qué hace este PR y por qué es necesario. -->

- Issue relacionado: <!-- Closes # -->

## Tipo de cambio

- [ ] `feat`: nueva funcionalidad
- [ ] `fix`: corrección de error
- [ ] `refactor`: refactorización sin cambio de comportamiento
- [ ] `test`: agregado o mejora de tests
- [ ] `docs`: documentación
- [ ] `chore`: mantenimiento / dependencias / tooling

## Checklist obligatorio

- [ ] El PR apunta a la rama `development` (no a `main`).
- [ ] Los commits / título del PR siguen Conventional Commits en inglés.
- [ ] Ejecuté `pnpm check` localmente y pasó sin errores.
- [ ] Agregué o actualicé los tests correspondientes en Vitest.
- [ ] Si modifiqué esquemas Drizzle (`*.schema.ts`), generé y verifiqué la migración (`pnpm db:generate` y `pnpm db:check`).
- [ ] Confirmé que no hay secretos, `.env*`, `.dev.vars`, `wrangler.prod.jsonc` ni IDs reales de Cloudflare (`database_id`, `account_id`).

## Uso de IA (declaración obligatoria)

- [ ] No utilicé IA para generar este código.
- [ ] Utilicé herramientas de IA de forma asistida: leí, entendí y verifiqué manualmente cada línea enviada y todos los tests.
  - Herramienta / alcance: <!-- Ej.: Copilot / Claude / Gemini para boilerplate de tests o refactor puntual -->

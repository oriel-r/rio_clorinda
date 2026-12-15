# Guía de Contribución — Clorinda en Alerta

¡Gracias por tu interés en contribuir a **Clorinda en Alerta**! Este documento define las reglas, el flujo de trabajo y los criterios técnicos para mantener el proyecto limpio, seguro y sostenible.

## Antes de empezar

1. **Reportá bugs o proponé cambios grandes primero:**
   - Para errores concretos, abrí un Issue usando el formulario de *Reporte de bug*.
   - Para funcionalidades nuevas, cambios en el esquema de base de datos (`drizzle/`) o cambios de arquitectura, abrí primero un Issue de *Solicitud de funcionalidad* para alinear el diseño antes de invertir tiempo en código.
   - Para fixes pequeños, mejoras de tests o documentación podés abrir directamente un Pull Request.
2. **Revisá el [Código de Conducta](CODE_OF_CONDUCT.md).**
3. **Nunca reportes vulnerabilidades de seguridad en Issues o PRs públicos:** seguí la [Política de Seguridad](SECURITY.md).

## Flujo de ramas y Pull Requests

Usamos un modelo basado en **Fork → Pull Request hacia `development`**:

- `main`: rama estable de producción (solo recibe integraciones/releases del mantenedor).
- `development`: rama de integración donde apuntan **todos los Pull Requests**.

Pasos recomendados:

1. Hacé un **fork** del repositorio y clonalo localmente.
2. Creá una rama descriptiva desde `development`:

   ```bash
   git checkout development
   git pull origin development
   git checkout -b feat/nombre-corto
   ```

3. Realizá tus cambios, agregá tests y ejecutá la verificación completa:

   ```bash
   pnpm check
   ```

4. Abrí un **Pull Request** apuntando a la rama `development` completando todas las secciones de la plantilla (incluyendo la declaración de uso de IA).
5. Los PRs se integran mediante **Squash Merge** siguiendo Conventional Commits.

## Estándares técnicos

- **Usá siempre `pnpm`:** no generes `package-lock.json` ni `yarn.lock`.
- **Código autodocumentado (SSOT):** evitá comentarios obvios sobre *cómo* funciona el código; comentá únicamente el *por qué* de decisiones de negocio o restricciones no evidentes.
- **TypeScript estricto:** mantené tipado estricto sin `any` y respetá las fronteras entre `src/react-app`, `src/worker` y `src/shared`.
- **Tests obligatorios:** todo cambio de comportamiento (endpoints, validaciones, repositorios, componentes UI o contratos compartidos) debe incluir tests deterministas en Vitest.
- **Migraciones Drizzle:** si modificás archivos `*.schema.ts`, generá la migración correspondiente con `pnpm db:generate` y validá con `pnpm db:check`.
- **Conventional Commits (en inglés):** los mensajes de commit y títulos de PR deben seguir el formato estándar:
  - `feat(worker): ...`, `fix(frontend): ...`, `refactor(shared): ...`, `test(worker): ...`, `docs: ...`, `chore: ...`.
- **`pnpm check` en verde:** no se mergean PRs con fallos de lint, Drizzle check, tests, build o dry-run de Wrangler.

## Política sobre contribuciones asistidas por IA

Se permiten contribuciones asistidas por herramientas de inteligencia artificial bajo tres condiciones obligatorias:

1. **Transparencia:** debés declarar en la plantilla del Pull Request si utilizaste IA de forma significativa y qué herramientas/partes fueron asistidas.
2. **Responsabilidad humana:** debés haber leído, entendido y revisado **cada línea** que enviás. El mantenedor espera que puedas explicar tus decisiones de diseño durante la revisión.
3. **Verificación real:** todo código enviado debe estar respaldado por ejecución real de `pnpm check` y tests relevantes. Los Pull Requests masivos, genéricos, sin foco o sin verificación ("AI slop") serán cerrados sin revisión.

## Higiene de infraestructura y secretos

El desarrollo local funciona completamente sin cuenta ni credenciales de Cloudflare. Por seguridad:

- **Nunca** incluyas en commits ni en PRs archivos `.env*`, `.dev.vars`, `wrangler.prod.jsonc`, `wrangler.local.jsonc` ni secretos reales.
- **Nunca** agregues identificadores reales de infraestructura (`database_id`, `account_id`, tokens, webhooks o URLs privadas) en `wrangler.jsonc` ni en ningún archivo trackeado.
- Si necesitás simular variables locales del Worker, usá `.dev.vars` a partir de `.dev.vars.example`.

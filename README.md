# Finanzas (PWA tipo YNAB)

App personal de finanzas, 100 % local en el iPhone (IndexedDB con Dexie), sin servidor.

- `npm run dev`: desarrollo
- `npm test`: pruebas (Vitest)
- `npm run coverage`: cobertura
- `npm run build`: compilación para producción

Capas: `src/domain` (reglas financieras puras), `src/data` (Dexie y repositorios),
`src/application` (casos de uso), `src/ui` (React).

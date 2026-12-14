# Finanzas (PWA tipo YNAB)

App personal de finanzas con metodología YNAB, pensada para iPhone. Funciona sin internet y **todos los datos viven solo en el dispositivo** (IndexedDB con Dexie). No hay servidor, base de datos en la nube ni suscripciones.

Publicada en: https://eats1031.github.io/finanzas-ynab/

## Instalarla en el iPhone

1. Abre **Safari** (tiene que ser Safari) y entra a https://eats1031.github.io/finanzas-ynab/
2. Toca el botón **Compartir** (el cuadrado con la flecha hacia arriba).
3. Baja y toca **Agregar a inicio** (en iOS reciente puede estar en "Más" o "Ver más").
4. Deja el nombre "Finanzas" y toca **Agregar**.
5. Abre la app **desde el ícono de la pantalla de inicio** y haz ahí el diagnóstico inicial.

> Importante: la app instalada guarda sus datos aparte de Safari. Lo que registres en la pestaña de Safari no aparece en la app instalada, por eso el diagnóstico se hace desde el ícono.

## Respaldos

En **Ajustes → Respaldos**:

- **Hacer respaldo completo (JSON)** abre el menú Compartir: elige **Guardar en Archivos → iCloud Drive**.
- **Exportar movimientos (CSV)** para abrir en Excel o Numbers.
- **Restaurar desde un respaldo** reemplaza todos los datos por los del archivo (pide confirmación).
- La app te avisa si pasan más de 3, 7 o 14 días (configurable) sin respaldo.

Haz un respaldo antes de cambiar de iPhone o de borrar la app: si se borra el ícono, iOS borra también sus datos.

## Actualizaciones

Cada cambio que se sube a `main` pasa por lint, pruebas y compilación en GitHub Actions, y si todo pasa se publica solo. La app instalada se actualiza en segundo plano la próxima vez que la abras con internet; tus datos no se tocan.

## Desarrollo

- `npm run dev`: servidor de desarrollo
- `npm test`: pruebas (Vitest)
- `npm run coverage`: cobertura
- `npm run lint` y `npm run typecheck`
- `npm run build`: compilación para producción

Capas:

- `src/domain`: reglas financieras puras (YNAB, tasas E.A., saldos, conciliación, análisis). Sin React ni base de datos.
- `src/data`: Dexie (esquema y migraciones), repositorios, respaldos JSON/CSV.
- `src/application`: casos de uso atómicos (registrar movimiento, asignar, conciliar, diagnóstico).
- `src/ui`: React + Tailwind.

### Reglas YNAB implementadas

- Disponible = arrastre positivo del mes anterior + asignado + actividad.
- Compra con TC/Addi: baja la categoría y la parte cubierta pasa a "Disponible para pagar …". Lo no cubierto es deuda sin respaldo.
- Dentro de un mes, el efectivo de la categoría cubre primero los gastos en efectivo y lo que sobra respalda las compras a crédito.
- El sobregasto en efectivo se descuenta de Por Asignar del mes siguiente.
- Pagos de tarjeta y transferencias entre cuentas no son gasto.
- Invariante probada con pruebas de propiedades: Por Asignar + Σ disponible + sobregasto con crédito del mes = efectivo en cuentas.

# Mango · API

Backend de **Mango**, una app de finanzas personales para Argentina: ingresos, gastos, cuentas, tarjetas en cuotas, ahorros en pesos, dólares y USDT, análisis en términos reales (descontando inflación) y un asistente de IA que responde con los números del usuario.

App: [wallet-frnt-v1](https://github.com/nicolasromeroo/wallet-frnt-v1) (React + Capacitor, web y Android).

---

## Lo interesante

**Ledger de partida doble.** El saldo no es `Σ ingresos − Σ gastos`. Cada operación es un asiento con movimientos que suman exactamente cero, en `NUMERIC(19,4)`. Los asientos son inmutables: corregir es revertir. Hay claves de idempotencia y bloqueo por cuenta, y los saldos se calculan, nunca se guardan sueltos. Más detalle en [docs/01-ledger.md](docs/01-ledger.md).

**IA que no inventa cifras.** El asistente (Mango IA) es un LLM con *tool calling*. El modelo elige qué herramientas de solo lectura llamar, y cada número sale de una de ellas:
- Las herramientas reciben el `userId` del JWT, nunca del modelo.
- La IA no escribe: los tickets escaneados y las sugerencias solo prellenan formularios que el usuario confirma.
- Los prompts están versionados (`src/ai/prompts.ts`), y cada interacción registra versión, latencia, tokens y costo, sin guardar contenido.
- Hay una evaluación reproducible contra el modelo real (`npm run ai:eval`).
- El proveedor es intercambiable (Gemini, OpenAI, Groq, Ollama) con variables de entorno.

Más detalle en [docs/03-ia.md](docs/03-ia.md).

**Análisis pensado para Argentina:**
- Gasto real con inflación del INDEC y gasto en dólares MEP, vía argentinadatos.com y dolarapi.com, con caché y degradación si la fuente falla.
- Detección de gastos fijos y proyección del mes con rango probable.
- Separación del efecto cantidad y del efecto precio por categoría.
- Colchón de emergencia y cuánto podés gastar por día descontando cuotas que vencen.

**Tarjetas y cuotas.** Resúmenes por mes según los días de cierre y vencimiento, cuotas con tasa implícita (aprox. CFT), pago de resumen que marca las cuotas y compromisos a 12 meses.

**Calidad y operación:**
- **CI:** migraciones sobre base vacía, chequeo de *drift* entre el schema y las migraciones, typecheck, lint del núcleo, tests unitarios y e2e de invariantes financieras contra PostgreSQL real.
- **Despliegue:** migraciones versionadas con *release script* idempotente.
- **Docker:** compose para autohospedar con backups diarios.
- **Ley 25.326:** auditoría de operaciones y baja de cuenta que borra todo.

---

## Stack

| Capa | Tecnología |
|---|---|
| Framework | NestJS 11 · TypeScript · `@nestjs/cqrs` |
| Base de datos | PostgreSQL 16 · Prisma 5 (migraciones versionadas) |
| IA | API compatible con OpenAI (Gemini por defecto): tool calling, visión, SSE |
| Auth | JWT · bcrypt · rate limiting por endpoint |
| Docs de API | Swagger en `/docs` (fuera de producción) |
| Tests | Jest: 37 unitarios + 64 e2e contra PostgreSQL |
| Infra | Docker · GitHub Actions · Seenode (API) + Vercel (web) |

## Estructura

```
src/
├── ledger/          # asientos, movimientos, saldos, idempotencia (el núcleo)
├── accounts/        # cuentas: efectivo, banco, billetera, tarjeta, ahorro; transferencias
├── transactions/    # gastos (con reparto por categorías) e ingresos
├── cards/           # tarjetas de crédito, cuotas, resúmenes y compromisos
├── reconciliation/  # "revisar saldo": corrige diferencias con un asiento explícito
├── analysis/        # análisis en términos reales, fijos, proyección, concentración
├── macro/ · fx/     # inflación y cotizaciones (fuentes externas con caché)
├── ai/              # asistente, clasificación, lectura de tickets, observaciones
├── reports/         # consultas agregadas que usan la app y las herramientas de la IA
├── audit/           # registro de operaciones sensibles
├── auth/            # registro, login, borrado de datos y de cuenta
└── scripts/         # seeds, migración de datos legacy, evaluación de IA
```

## Correrlo en local

Requisitos: Node 22+ y Docker. La guía completa está en [DESARROLLO.md](DESARROLLO.md).

```bash
cp .env.example .env.development      # completá JWT_SECRET (openssl rand -base64 48)
npm ci
npm run db:up                         # PostgreSQL en Docker
npx dotenv -e .env.development -- prisma migrate deploy
npm run seed:showcase                 # cuenta con 6 meses de datos: vitrina@mango.local / mango1234
npm run start:dev                     # http://localhost:3000 · Swagger en /docs
```

Para activar Mango IA, completá `AI_API_KEY` (por ejemplo, una clave de Gemini) en `.env.development`.

## Tests

```bash
npm test                              # unitarios
npm run test:e2e                      # e2e (usa .env.test y una base wallet_test)
npm run ai:eval                       # evaluación del asistente contra el modelo real (requiere clave)
```

## Despliegue

- **Seenode + Vercel:** ver [docs/02-runbook-produccion.md](docs/02-runbook-produccion.md). `start:prod` aplica las migraciones antes de arrancar.
- **Autohospedado:** `docker-compose.selfhost.yml` levanta base, API, web y backups.
- **CORS:** la app de Android se sirve desde `https://localhost` (Capacitor) y tiene que estar en `CORS_ORIGINS`. Ver `.env.production.example`.

## Licencia

MIT

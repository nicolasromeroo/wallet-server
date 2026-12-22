/**
 * Usuario "vitrina" con 6 meses de historia realista, para capturas de la tienda,
 * la landing y demos en vivo. Pasa por los servicios reales (respeta todas las
 * invariantes del ledger) y es determinístico: siempre genera los mismos montos.
 *
 *   npm run seed:showcase              → vitrina@mango.local / mango1234
 *   npm run seed:showcase -- --reset   → borra la cuenta vitrina y la regenera
 *
 * Sin --reset, si el usuario existe no hace nada.
 *
 * Cuenta para la revisión de Google Play (en el servidor de producción): solo con
 * --allow-production y con email y contraseña propios, nunca los de ejemplo.
 *   SHOWCASE_EMAIL=revision@tu-dominio.com SHOWCASE_PASSWORD='…' \
 *   NODE_ENV=production DATABASE_URL='…' npm run seed:showcase -- --allow-production
 */
import { Logger, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AccountsService } from 'src/accounts/accounts.service';
import { AuthService } from 'src/auth/auth.service';
import { CardsModule } from 'src/cards/cards.module';
import { CardsService } from 'src/cards/cards.service';
import { InstallmentsService } from 'src/cards/installments.service';
import { LedgerModule } from 'src/ledger/ledger.module';
import { PrismaModule } from 'src/prisma/prisma.module';
import { PrismaService } from 'src/prisma/prisma.service';
import { ReconciliationService } from 'src/reconciliation/reconciliation.service';
import { TransactionsService } from 'src/transactions/transactions.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.development', '.env'],
    }),
    PrismaModule,
    LedgerModule,
    CardsModule,
    // Solo para AuthService.deleteAccount (--reset); acá no se firma ningún token.
    JwtModule.register({ secret: 'seed-only' }),
  ],
  providers: [
    AccountsService,
    TransactionsService,
    ReconciliationService,
    InstallmentsService,
    AuthService,
  ],
})
class SeedModule {}

const EMAIL = process.env.SHOWCASE_EMAIL || 'vitrina@mango.local';
const PASSWORD = process.env.SHOWCASE_PASSWORD || 'mango1234';
const MONTHS = 6;

/** PRNG determinístico (mulberry32): mismos montos en cada corrida. */
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    if (!process.argv.includes('--allow-production')) {
      throw new Error(
        'En producción solo corre con --allow-production (cuenta de revisión).',
      );
    }
    if (
      !process.env.SHOWCASE_EMAIL ||
      (process.env.SHOWCASE_PASSWORD ?? '').length < 12
    ) {
      throw new Error(
        'En producción definí SHOWCASE_EMAIL y SHOWCASE_PASSWORD (12+ caracteres): la de ejemplo es pública.',
      );
    }
  }
  const log = new Logger('seed:showcase');
  const app = await NestFactory.createApplicationContext(SeedModule, {
    logger: ['error', 'warn', 'log'],
  });
  const prisma = app.get(PrismaService);
  const accounts = app.get(AccountsService);
  const tx = app.get(TransactionsService);
  const cards = app.get(CardsService);

  const existing = await prisma.user.findUnique({ where: { email: EMAIL } });
  if (existing) {
    if (!process.argv.includes('--reset')) {
      log.log(
        `${EMAIL} ya existe; nada que hacer (usá --reset para regenerarla).`,
      );
      await app.close();
      return;
    }
    // Mismo camino que "Eliminar cuenta" en la app.
    await app.get(AuthService).deleteAccount(existing.id);
    log.log(`${EMAIL} borrada; regenerando.`);
  }
  const u = (
    await prisma.user.create({
      data: {
        email: EMAIL,
        name: 'Sofía',
        password: await bcrypt.hash(PASSWORD, 12),
      },
    })
  ).id;

  const now = new Date();
  const rand = rng(20261221);
  const between = (a: number, b: number, step = 100) =>
    Math.round((a + rand() * (b - a)) / step) * step;
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  /** Fecha del día `day` del mes `m` meses atrás, al mediodía local. */
  const at = (m: number, day: number) =>
    new Date(now.getFullYear(), now.getMonth() - m, day, 12);
  const past = (d: Date) => d.getTime() <= now.getTime();
  /** Un día del mes `m` que caiga en alguno de los días de semana pedidos (0 = domingo). */
  const onWeekday = (m: number, dows: number[]) => {
    const last = new Date(
      now.getFullYear(),
      now.getMonth() - m + 1,
      0,
    ).getDate();
    const days = Array.from({ length: last }, (_, i) => i + 1).filter((d) =>
      dows.includes(at(m, d).getDay()),
    );
    return at(m, pick(days));
  };
  const ym = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const start = at(MONTHS - 1, 1);
  start.setDate(start.getDate() - 1);
  const opening = start.toISOString();

  const cash = await accounts.create(u, {
    name: 'Efectivo',
    type: 'CASH',
    openingBalance: '45000',
    openingDate: opening,
    color: '#2e9150',
  });
  const bank = await accounts.create(u, {
    name: 'Banco',
    type: 'BANK',
    openingBalance: '620000',
    openingDate: opening,
    color: '#6a4ce2',
  });
  const wallet = await accounts.create(u, {
    name: 'Billetera virtual',
    type: 'WALLET',
    openingBalance: '30000',
    openingDate: opening,
    color: '#008f76',
  });
  const card = await accounts.create(u, {
    name: 'Tarjeta de crédito',
    type: 'CREDIT_CARD',
    creditLimit: '1500000',
    closingDay: 24,
    dueDay: 5,
    openingDate: opening,
    color: '#257de0',
  });
  const savings = await accounts.create(u, {
    name: 'Fondo de emergencia',
    type: 'SAVINGS',
    openingBalance: '900000',
    openingDate: opening,
    color: '#d95a1a',
  });

  const cats = await tx.categories(u, 'EXPENSE');
  const c = (slug: string) => cats.find((x) => x.slug === slug)!.id;
  const incomeCats = await tx.categories(u, 'INCOME');
  const ic = (slug: string) => incomeCats.find((x) => x.slug === slug)!.id;

  type Split = [slug: string, pct?: number];
  const spend = async (
    accountId: string,
    total: number,
    description: string,
    date: Date,
    split: Split[],
  ) => {
    if (!past(date)) return 0;
    await tx.createExpense(u, {
      accountId,
      total: String(total),
      description,
      date: date.toISOString(),
      lines: split.map(([slug, pct], i) =>
        i === split.length - 1
          ? { categoryId: c(slug), remainder: true }
          : { categoryId: c(slug), percentage: String(pct) },
      ),
    });
  };
  const move = async (
    from: string,
    to: string,
    amount: number,
    date: Date,
    description?: string,
  ) => {
    if (!past(date)) return;
    await accounts.transfer(u, {
      fromAccountId: from,
      toAccountId: to,
      amount: String(amount),
      date: date.toISOString(),
      description,
    });
  };

  // Descripciones variadas, como las escribiría una persona: si todas dijeran
  // "Delivery", el análisis las tomaría (con razón) como un gasto fijo.
  const DELIVERY = [
    'Pizza',
    'Sushi',
    'Hamburguesas',
    'Empanadas',
    'Comida árabe',
    'Helado',
    'Milanesas',
    'Comida peruana',
    'Tacos',
    'Ramen',
    'Pastas',
    'Ensaladas',
  ] as const;
  const SALIDAS = [
    'Cena con amigas',
    'Bar',
    'Cumple de Juli',
    'Teatro',
    'Recital',
    'Brunch',
    'Cerveza artesanal',
    'Parrilla',
    'Café con Caro',
    'Cine',
  ] as const;

  for (let m = MONTHS - 1; m >= 0; m--) {
    // Inflación mensual ~2,4 %: los meses viejos cuestan menos en pesos.
    const k = Math.pow(1.024, -m);
    const $ = (n: number) => Math.round((n * k) / 100) * 100;

    // Resumen de la tarjeta que vence este mes: se paga como en la app (marca
    // las cuotas como pagadas), así la tarjeta no figura con atrasos.
    const payDay = at(m, 4);
    if (m < MONTHS - 1 && past(payDay)) {
      await cards
        .payStatement(u, card.id, ym(payDay), {
          fromAccountId: bank.id,
          date: payDay.toISOString(),
        })
        .catch(() => undefined); // nada pendiente ese mes
    }

    if (past(at(m, 2))) {
      await tx.createIncome(u, {
        accountId: bank.id,
        amount: String($(1_280_000)),
        description: 'Sueldo',
        date: at(m, 2).toISOString(),
        categoryId: ic('SUELDO'),
      });
    }
    if (m % 2 === 0 && past(at(m, 13))) {
      await tx.createIncome(u, {
        accountId: wallet.id,
        amount: String($(between(220_000, 360_000, 1000))),
        description: 'Diseño web freelance',
        date: at(m, 13).toISOString(),
        categoryId: ic('FREELANCE'),
      });
    }

    await move(bank.id, savings.id, $(130_000), at(m, 3), 'Ahorro del mes');
    await move(bank.id, cash.id, $(70_000), at(m, 6), 'Extracción');
    await move(bank.id, wallet.id, $(150_000), at(m, 4), 'Para el mes');

    // Fijos de verdad: alquiler, servicios, suscripción y el súper semanal.
    await spend(bank.id, $(430_000), 'Alquiler', at(m, 5), [['HOGAR']]);
    await spend(
      bank.id,
      $(between(58_000, 76_000)),
      'Luz, gas e internet',
      at(m, 9),
      [['SERVICIOS']],
    );
    await spend(card.id, $(23_900), 'Streaming y música', at(m, 10), [
      ['SUSCRIPCIONES'],
    ]);
    for (const day of [4, 11, 18, 25]) {
      const acc = day === 18 ? card.id : wallet.id;
      await spend(acc, $(between(46_000, 72_000)), 'Supermercado', at(m, day), [
        ['ALMACEN', 55],
        ['COMIDA', 28],
        ['LIMPIEZA'],
      ]);
    }
    await spend(wallet.id, $(26_000), 'Alimento para Luna', at(m, 8), [
      ['MASCOTAS'],
    ]);
    for (const day of [1, 15]) {
      await spend(cash.id, $(9_000), 'Carga SUBE', at(m, day), [['COLECTIVO']]);
    }

    // Variables: se concentran el fin de semana, como en la vida real.
    for (let i = 0; i < 3 + Math.floor(rand() * 3); i++) {
      await spend(
        wallet.id,
        $(between(9_000, 21_000)),
        pick(DELIVERY),
        onWeekday(m, [5, 6, 0]),
        [['COMIDA']],
      );
    }
    for (let i = 0; i < 2 + Math.floor(rand() * 3); i++) {
      await spend(
        i % 2 ? wallet.id : card.id,
        $(between(14_000, 48_000)),
        pick(SALIDAS),
        onWeekday(m, [4, 5, 6]),
        [['ENTRETENIMIENTO']],
      );
    }
    for (let i = 0; i < 2 + Math.floor(rand() * 3); i++) {
      await spend(
        wallet.id,
        $(between(5_500, 12_500)),
        'Viaje en auto',
        onWeekday(m, [1, 3, 5, 6]),
        [['UBER']],
      );
    }
    await spend(
      cash.id,
      $(between(12_000, 31_000)),
      'Farmacia',
      at(m, 3 + Math.floor(rand() * 24)),
      [['SALUD']],
    );
    if (m === 3 || m === 1) {
      await spend(
        card.id,
        $(between(70_000, 110_000)),
        'Ropa',
        onWeekday(m, [6]),
        [['ROPA']],
      );
    }
    if (m === 2)
      await spend(bank.id, $(48_000), 'Curso de inglés', at(m, 7), [
        ['EDUCACION'],
      ]);

    // Una compra en cuotas: aparece en Tarjetas, en compromisos y en los próximos resúmenes.
    if (m === 2 && past(at(m, 16))) {
      await tx.createExpense(u, {
        accountId: card.id,
        total: '300000',
        description: 'Auriculares con cancelación de ruido',
        date: at(m, 16).toISOString(),
        lines: [{ categoryId: c('TECNOLOGIA'), remainder: true }],
        installments: { count: 6, installmentAmount: '56000' },
      });
    }
  }

  log.log(`Listo: ${EMAIL} con ${MONTHS} meses de movimientos.`);
  await app.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

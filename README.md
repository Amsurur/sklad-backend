# Склад и продажи: backend

REST API для учебного проекта M2 W4: склад, магазины, касса и оптовые заказы.
Node.js, TypeScript, Fastify, PostgreSQL, Prisma, Zod.

## Запуск для разработки

Нужны Node.js 22+ и Docker.

```bash
cp .env.example .env
npm install
docker compose up -d --wait db
npm run db:deploy
npm run db:generate
npm run db:seed
npm run dev
```

- API: http://localhost:4000/api/v1
- Swagger: http://localhost:4000/docs
- OpenAPI JSON: http://localhost:4000/docs/json

Логины после seed: `admin`, `kassa1`, `kassa2`. Пароли лежат в `.env`.

## Запуск целиком в Docker

```bash
cp .env.example .env
docker compose up -d --build
docker compose exec app node dist/prisma/seed.js
```

## Команды

| Команда              | Что делает                                                         |
| -------------------- | ------------------------------------------------------------------ |
| `npm test`           | Тесты. Работают с отдельной базой `sklad_test`, она создаётся сама |
| `npm run lint`       | ESLint и Prettier                                                  |
| `npm run typecheck`  | Проверка типов, включая тесты                                      |
| `npm run db:migrate` | Новая миграция после изменения `schema.prisma`                     |
| `npm run db:reset`   | **Удалить все данные** в базе разработки и заполнить заново        |

## Что готово

Все endpoints из ТЗ, включая P2 (возвраты, списки партий и накладных). Не сделан
только deploy: для него нужны хостинг, база и свои значения из `.env.example`
(`NODE_ENV=production`, новый `JWT_ACCESS_SECRET`, `CORS_ORIGIN`, `TRUST_PROXY`).

## Как устроен код

- `src/modules/<имя>/`: `schema.ts` (контракт), `routes.ts`, `service.ts` (логика).
- `src/modules/routes.ts`: группы по ролям. Новый route админа добавляется в `adminRoutes`.
- `src/lib/stock.ts`: списание по FIFO. Любое изменение остатков идёт через него.
- `src/lib/money.ts`: суммы и расчёт реальной цены.
- `src/lib/numbers.ts`: номера документов.
- `src/lib/alive.ts`: удаление. Запись без истории стирается, с историей получает
  `deletedAt`, поэтому в новых запросах к товарам, магазинам и оптовикам нужен
  фильтр `deletedAt: null`.

import type { FastifyPluginAsync } from 'fastify';
import { requireRole } from '../plugins/auth.js';
import { authRoutes } from './auth/routes.js';
import { batchesRoutes } from './batches/routes.js';
import { cashiersRoutes } from './cashiers/routes.js';
import { orderLinksRoutes } from './order-links/routes.js';
import { ordersRoutes } from './orders/routes.js';
import { posRoutes } from './pos/routes.js';
import { productsRoutes } from './products/routes.js';
import { publicRoutes } from './public/routes.js';
import { receiptsRoutes } from './receipts/routes.js';
import { reportsRoutes } from './reports/routes.js';
import { posReturnsRoutes, returnsRoutes } from './returns/routes.js';
import { shipmentsRoutes } from './shipments/routes.js';
import { shopsRoutes } from './shops/routes.js';
import { wholesalersRoutes } from './wholesalers/routes.js';

// Роль проверяется один раз для всей группы, поэтому новый route внутри группы
// нельзя случайно оставить открытым.

const adminRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', requireRole('ADMIN'));
  await app.register(productsRoutes);
  await app.register(receiptsRoutes);
  await app.register(batchesRoutes);
  await app.register(shopsRoutes);
  await app.register(cashiersRoutes);
  await app.register(shipmentsRoutes);
  await app.register(wholesalersRoutes);
  await app.register(orderLinksRoutes);
  await app.register(ordersRoutes);
  await app.register(returnsRoutes);
  await app.register(reportsRoutes);
};

const cashierRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', requireRole('CASHIER'));
  await app.register(posRoutes);
  await app.register(posReturnsRoutes);
};

export const apiRoutes: FastifyPluginAsync = async (app) => {
  await app.register(authRoutes);
  await app.register(publicRoutes);
  await app.register(adminRoutes);
  await app.register(cashierRoutes);
};

// Имена ответов в Swagger. Совпадают с типами в ТЗ для frontend.

import { z } from 'zod';
import { errorSchema, lineSchema, refSchema } from '../lib/schemas.js';
import { authResponseSchema, tokensSchema, userSchema } from './auth/schema.js';
import { cashierSchema } from './cashiers/schema.js';
import { orderLinkSchema } from './order-links/schema.js';
import { orderDetailsSchema, orderSchema } from './orders/schema.js';
import { posProductSchema, saleSchema } from './pos/schema.js';
import {
  batchSchema,
  movementSchema,
  productDetailsSchema,
  productSchema,
} from './products/schema.js';
import { publicLinkSchema, publicOrderSchema } from './public/schema.js';
import { receiptDetailsSchema, receiptSchema } from './receipts/schema.js';
import { returnSchema } from './returns/schema.js';
import { dashboardSchema } from './reports/schema.js';
import { shipmentDetailsSchema, shipmentSchema } from './shipments/schema.js';
import { shopSchema } from './shops/schema.js';
import { paymentSchema, wholesalerSchema } from './wholesalers/schema.js';

const names = {
  ApiError: errorSchema,
  Ref: refSchema,
  Line: lineSchema,
  User: userSchema,
  Tokens: tokensSchema,
  AuthResponse: authResponseSchema,
  Product: productSchema,
  ProductDetails: productDetailsSchema,
  Batch: batchSchema,
  Movement: movementSchema,
  Receipt: receiptSchema,
  ReceiptDetails: receiptDetailsSchema,
  Shop: shopSchema,
  Cashier: cashierSchema,
  Shipment: shipmentSchema,
  ShipmentDetails: shipmentDetailsSchema,
  Wholesaler: wholesalerSchema,
  Payment: paymentSchema,
  OrderLink: orderLinkSchema,
  PublicLink: publicLinkSchema,
  PublicOrder: publicOrderSchema,
  Order: orderSchema,
  OrderDetails: orderDetailsSchema,
  PosProduct: posProductSchema,
  Sale: saleSchema,
  ReturnRequest: returnSchema,
  Dashboard: dashboardSchema,
};

/** Общий registry Zod: в нём же лежат пояснения из .describe() */
for (const [id, schema] of Object.entries(names)) {
  z.globalRegistry.add(schema, { ...z.globalRegistry.get(schema), id });
}

FROM node:22-slim AS base
WORKDIR /app
# OpenSSL нужен Prisma
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

FROM base AS runtime
COPY package.json package-lock.json ./
COPY src/prisma ./src/prisma
RUN npm ci --omit=dev && npx prisma generate
COPY --from=build /app/dist ./dist
USER node
EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/server.js"]

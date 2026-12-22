# Supineiro — imagem única (API + site). O docker-compose de deploy/ escolhe o que cada contêiner roda.
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
COPY packages/ui/package.json packages/ui/
RUN npm ci --no-audit --no-fund
COPY . .
# O site fala com a API pelo mesmo endereço (/api/v1), então a imagem serve para qualquer domínio.
ARG NEXT_PUBLIC_API_URL=/api/v1
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NEXT_TELEMETRY_DISABLED=1 \
    DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN npm run prisma:generate && npm run build && rm -rf apps/web/.next/cache

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /data/uploads /data/whatsapp && chown node:node /data/uploads /data/whatsapp && chmod 700 /data/whatsapp
USER node
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["sh", "deploy/start-api.sh"]

#!/bin/sh
# Sobe a API: aplica as migrações, confere permissões/perfis/catálogo (seed idempotente) e inicia.
set -e
cd /app/apps/api
echo "Supineiro: aplicando migrações do banco..."
/app/node_modules/.bin/prisma migrate deploy --schema=prisma/schema.prisma
echo "Supineiro: conferindo permissões, perfis e catálogo de exercícios..."
/app/node_modules/.bin/tsx prisma/seed.ts
echo "Supineiro: iniciando a API."
exec node dist/main.js

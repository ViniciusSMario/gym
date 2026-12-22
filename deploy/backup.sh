#!/usr/bin/env bash
# Supineiro — backup completo: banco de dados + arquivos enviados (fotos, GIFs, vídeos).
#
#   Instalação com Docker (padrão):   ./deploy/backup.sh
#   Instalação sem Docker:            DATABASE_URL=... STORAGE_LOCAL_DIR=apps/api/uploads ./deploy/backup.sh --local
#
# Gera backups/shapeiro-backup-AAAA-MM-DD_HHMMSS.tar.gz com banco.dump, arquivos.tar e manifesto.txt
# (com a soma sha256 de cada parte, conferida na restauração). Guarda os BACKUP_KEEP mais novos (padrão 14).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
MODE=docker
[ "${1:-}" = "--local" ] && MODE=local
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backups}"
BACKUP_KEEP="${BACKUP_KEEP:-14}"
PREFIX="${BACKUP_PREFIX:-shapeiro-backup}"
COMPOSE="${SHAPEIRO_COMPOSE:-docker compose}"

sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
falha() { echo "Backup NÃO feito: $*" >&2; exit 1; }

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR" 2>/dev/null || true
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
STAMP="$(date +%Y-%m-%d_%H%M%S)"
OUT="$BACKUP_DIR/$PREFIX-$STAMP.tar.gz"

if [ "$MODE" = docker ]; then
  cd "$HERE"
  $COMPOSE exec -T postgres pg_isready -U shapeiro -d shapeiro >/dev/null || falha "o banco (contêiner postgres) não está rodando."
  echo "Copiando o banco..."
  $COMPOSE exec -T postgres pg_dump -U shapeiro -d shapeiro -Fc --no-owner > "$WORK/banco.dump"
  echo "Copiando os arquivos enviados..."
  $COMPOSE exec -T api tar -C /data/uploads -cf - . > "$WORK/arquivos.tar"
  MIGRATION="$($COMPOSE exec -T postgres psql -U shapeiro -d shapeiro -Atc \
    "select migration_name from _prisma_migrations where finished_at is not null order by migration_name desc limit 1")"
else
  [ -n "${DATABASE_URL:-}" ] || falha "defina DATABASE_URL."
  DB_URL="${DATABASE_URL%%\?*}"
  UPLOADS="${STORAGE_LOCAL_DIR:-$ROOT/apps/api/uploads}"
  echo "Copiando o banco..."
  pg_dump "$DB_URL" -Fc --no-owner > "$WORK/banco.dump"
  echo "Copiando os arquivos enviados..."
  if [ -d "$UPLOADS" ]; then tar -C "$UPLOADS" -cf "$WORK/arquivos.tar" .; else tar -cf "$WORK/arquivos.tar" -T /dev/null; fi
  MIGRATION="$(psql "$DB_URL" -Atc \
    "select migration_name from _prisma_migrations where finished_at is not null order by migration_name desc limit 1")"
fi

[ -s "$WORK/banco.dump" ] || falha "a cópia do banco veio vazia."
VERSION="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$ROOT/package.json" | head -1)"
cat > "$WORK/manifesto.txt" <<MANIFESTO
shapeiro-backup 1
data=$STAMP
versao=$VERSION
migracao=$(echo "$MIGRATION" | tr -d '\r')
banco.dump=$(sha "$WORK/banco.dump")
arquivos.tar=$(sha "$WORK/arquivos.tar")
MANIFESTO

(umask 077; tar -C "$WORK" -czf "$OUT" manifesto.txt banco.dump arquivos.tar)
echo "Backup pronto: $OUT ($(du -h "$OUT" | cut -f1))"

# Mantém só os mais novos deste tipo.
ls -1t "$BACKUP_DIR"/"$PREFIX"-*.tar.gz 2>/dev/null | tail -n +"$((BACKUP_KEEP + 1))" | while read -r velho; do
  rm -f "$velho"; echo "Apagado backup antigo: $(basename "$velho")"
done

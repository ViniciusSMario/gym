#!/usr/bin/env bash
# Supineiro — restaura um backup feito pelo deploy/backup.sh. APAGA os dados atuais e põe os do backup.
#
#   Instalação com Docker (padrão):   ./deploy/restore.sh backups/shapeiro-backup-....tar.gz
#   Instalação sem Docker:            DATABASE_URL=... STORAGE_LOCAL_DIR=... ./deploy/restore.sh arquivo.tar.gz --local
#
# Antes de apagar, faz um backup de segurança do que existe agora (backups/antes-da-restauracao-*.tar.gz).
# Para rodar sem a pergunta de confirmação (ex.: teste automatizado), use SHAPEIRO_CONFIRMAR=sim.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ARQUIVO="${1:-}"
MODE=docker
[ "${2:-}" = "--local" ] && MODE=local
COMPOSE="${SHAPEIRO_COMPOSE:-docker compose}"

sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
falha() { echo "Restauração NÃO feita: $*" >&2; exit 1; }

[ -n "$ARQUIVO" ] && [ -f "$ARQUIVO" ] || falha "informe o arquivo do backup (ex.: ./deploy/restore.sh backups/shapeiro-backup-2026-12-13_030000.tar.gz)."
ARQUIVO="$(cd "$(dirname "$ARQUIVO")" && pwd)/$(basename "$ARQUIVO")"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

tar -C "$WORK" -xzf "$ARQUIVO" manifesto.txt banco.dump arquivos.tar || falha "o arquivo não é um backup do Supineiro."
grep -q '^shapeiro-backup 1$' "$WORK/manifesto.txt" || falha "o arquivo não é um backup do Supineiro."
for parte in banco.dump arquivos.tar; do
  esperado="$(sed -n "s/^$parte=//p" "$WORK/manifesto.txt")"
  [ "$(sha "$WORK/$parte")" = "$esperado" ] || falha "$parte está corrompido (soma sha256 não confere)."
done
echo "Backup conferido:"; sed -nE 's/^(data|versao|migracao)=/  \1: /p' "$WORK/manifesto.txt"

if [ "${SHAPEIRO_CONFIRMAR:-}" != "sim" ]; then
  printf 'Isso APAGA os dados atuais e põe os do backup. Digite RESTAURAR para continuar: '
  read -r resposta
  [ "$resposta" = "RESTAURAR" ] || falha "cancelado."
fi

echo "Fazendo backup de segurança do estado atual..."
if [ "$MODE" = docker ]; then
  BACKUP_PREFIX=antes-da-restauracao BACKUP_KEEP=3 "$HERE/backup.sh" || echo "(sem backup de segurança: o banco atual não respondeu)"
else
  BACKUP_PREFIX=antes-da-restauracao BACKUP_KEEP=3 "$HERE/backup.sh" --local || echo "(sem backup de segurança: o banco atual não respondeu)"
fi

if [ "$MODE" = docker ]; then
  cd "$HERE"
  echo "Parando o site e a API..."
  $COMPOSE stop web api >/dev/null
  echo "Restaurando o banco..."
  $COMPOSE exec -T postgres psql -U shapeiro -d postgres -v ON_ERROR_STOP=1 -q \
    -c "DROP DATABASE IF EXISTS shapeiro WITH (FORCE)" -c "CREATE DATABASE shapeiro OWNER shapeiro"
  $COMPOSE exec -T postgres pg_restore -U shapeiro -d shapeiro --no-owner --exit-on-error < "$WORK/banco.dump"
  echo "Restaurando os arquivos enviados..."
  $COMPOSE run --rm --no-deps -T --entrypoint sh api -c \
    'find /data/uploads -mindepth 1 -delete && tar -C /data/uploads -xf -' < "$WORK/arquivos.tar"
  echo "Ligando a API e o site (a API aplica migrações novas, se houver)..."
  $COMPOSE up -d api web >/dev/null
else
  [ -n "${DATABASE_URL:-}" ] || falha "defina DATABASE_URL."
  DB_URL="${DATABASE_URL%%\?*}"
  DB_NAME="${DB_URL##*/}"
  ADMIN_URL="${DB_URL%/*}/postgres"
  UPLOADS="${STORAGE_LOCAL_DIR:-$HERE/../apps/api/uploads}"
  echo "Restaurando o banco $DB_NAME (pare a API antes)..."
  psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q \
    -c "DROP DATABASE IF EXISTS \"$DB_NAME\" WITH (FORCE)" -c "CREATE DATABASE \"$DB_NAME\""
  pg_restore -d "$DB_URL" --no-owner --exit-on-error "$WORK/banco.dump"
  echo "Restaurando os arquivos enviados em $UPLOADS..."
  mkdir -p "$UPLOADS"
  find "$UPLOADS" -mindepth 1 -delete
  tar -C "$UPLOADS" -xf "$WORK/arquivos.tar"
fi
echo "Restauração concluída."

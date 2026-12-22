#!/usr/bin/env bash
# Supineiro — academia de demonstração, com dados inventados e separada da instalação de verdade.
#
#   ./deploy/demo.sh          cria (ou recria do zero, com as datas de hoje)
#   ./deploy/demo.sh parar    desliga e apaga a demonstração
#
# Usa a imagem já montada pela instalação. O endereço, a porta e a senha ficam em deploy/.env.demo,
# criado na primeira vez. Tem outro banco e outros volumes: não encosta nos dados da academia.
set -euo pipefail
cd "$(dirname "$0")"

PROJETO=supineiro-demo
CONFIG=.env.demo
if [ ! -f "$CONFIG" ]; then
  umask 077
  aleatorio() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
  cat > "$CONFIG" <<FIM
# Demonstração do Supineiro. Não vai para o GitHub.
# 127.0.0.1 em vez de localhost: assim o login daqui não derruba o do sistema de verdade no mesmo navegador.
SHAPEIRO_URL=http://127.0.0.1:8090
SHAPEIRO_SITE=:80
SHAPEIRO_HTTP_PORT=8090
SHAPEIRO_HTTPS_PORT=8453
COOKIE_SECURE=false
POSTGRES_PASSWORD=$(aleatorio 24)
JWT_ACCESS_SECRET=$(aleatorio 48)

# Senha das cinco contas abaixo. Troque antes de pôr a demonstração na internet.
#   Dono:       dono@demo.test
#   Recepção:   recepcao@demo.test
#   Professor:  professor@demo.test  e  julia@demo.test
#   Aluna:      aluna@demo.test      (em /app/entrar)
DEMO_SENHA=demo-$(aleatorio 4)
FIM
fi

compose() { docker compose -p "$PROJETO" --env-file "$CONFIG" "$@"; }

if [ "${1:-}" = parar ]; then
  compose down -v
  echo "Demonstração desligada e apagada. A configuração continua em deploy/$CONFIG."
  exit 0
fi
[ -z "${1:-}" ] || { echo "Uso: ./deploy/demo.sh [parar]" >&2; exit 1; }

compose down -v --remove-orphans >/dev/null 2>&1 || true
echo "Subindo a demonstração..."
compose up -d --wait api
DEMO_SENHA="$(sed -n 's/^DEMO_SENHA=//p' "$CONFIG")" compose exec -T -e DEMO_SENHA -w /app/apps/api api /app/node_modules/.bin/tsx prisma/demo.ts </dev/null
compose up -d
for _ in $(seq 1 60); do
  compose exec -T web node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" </dev/null >/dev/null 2>&1 && break
  sleep 1
done
echo "Pronta em $(sed -n 's/^SHAPEIRO_URL=//p' "$CONFIG"). Contas e senha em deploy/$CONFIG."

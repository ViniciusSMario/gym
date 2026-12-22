#!/bin/bash
# Mac e Linux
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then echo "Instale o Node.js (nodejs.org, versão LTS) e abra este arquivo de novo."; read -r; exit 1; fi
(sleep 2; command -v open >/dev/null && open http://localhost:4380) &
while true; do node supineiro-catraca.mjs; echo "A ponte parou. Abrindo de novo em 5 segundos."; sleep 5; done

<p align="center"><a href="#bugs-e-prs"><img src="https://img.shields.io/badge/%F0%9F%90%9E%20Bugs%20e%20PRs-leia%20antes-ef4444?style=for-the-badge" alt="Bugs e PRs: leia antes"></a></p>

<div align="center">

<img src=".github/readme/mascote.png" width="150" alt="Shapeiro, o kettlebell de pelúcia" />

# Shapeiro

**Do check-in ao shape. Sistema para academias, grátis, aberto e rodando no seu PC ou VPS.**

Treino no celular do aluno, avaliação física com manequim 3D, catraca, WhatsApp, mensalidades e CrossFit no mesmo lugar, sem mensalidade e sem limite de alunos.

[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-22c55e?style=flat-square)](./LICENSE)
[![Docker](https://img.shields.io/badge/Docker-um%20comando-2496ed?style=flat-square&logo=docker&logoColor=white)](#instalação-rápida)
[![Next.js 15](https://img.shields.io/badge/Next.js-15-16181d?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org)
[![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169e1?style=flat-square&logo=postgresql&logoColor=white)](https://www.postgresql.org)
[![Testes](https://img.shields.io/badge/testes-421%20passando-22c55e?style=flat-square)](#comandos-disponíveis)
[![Open source](https://img.shields.io/badge/open%20source-0800-eb6d4e?style=flat-square)](#bugs-e-prs)

<br />

<a href="#instalação-rápida"><img src="https://img.shields.io/badge/%E2%AC%87%20Como%20instalar-d9532f?style=for-the-badge" alt="Como instalar" height="44" /></a>
&nbsp;
<a href="https://deidegraca.com.br/shapeiro"><img src="https://img.shields.io/badge/%E2%96%B6%20Testar%20a%20demo-16181d?style=for-the-badge" alt="Testar a demo" height="44" /></a>
&nbsp;
<a href="https://x.com/mongarde_"><img src="https://img.shields.io/badge/Siga%20no%20X-000000?style=for-the-badge&logo=x&logoColor=white" alt="Seguir @mongarde_ no X" height="44" /></a>

<br /><br />

<img src=".github/readme/capa.jpg" alt="Do check-in ao shape. Shapeiro, de graça." width="100%" />

</div>

## 🚧 Pedágio

O Shapeiro é grátis. O pedágio não custa nada, só faz isso aqui antes de instalar:

- [ ] [Seguir o @mongarde_ no X](https://x.com/mongarde_)
- [ ] [Visitar o deidegraca.com.br](https://deidegraca.com.br)
- [ ] ⭐ Dar uma estrela aqui no Shapeiro

## Instalação rápida

Precisa do [Docker](https://docs.docker.com/get-docker/). No Windows, rode dentro do WSL 2.

```bash
git clone https://github.com/matheusmongarde/shapeiro.git
cd shapeiro/deploy
[ -f .env ] || printf 'SHAPEIRO_URL=http://localhost\nSHAPEIRO_SITE=:80\nCOOKIE_SECURE=false\nPOSTGRES_PASSWORD=%s\nJWT_ACCESS_SECRET=%s\n' $(openssl rand -hex 24) $(openssl rand -hex 32) > .env
docker compose up -d --build
```

Abra <http://localhost> e crie a conta de quem manda na academia. As senhas do sistema são geradas na hora e ficam no `deploy/.env`. A primeira vez leva alguns minutos.

Vai colocar num servidor, com domínio e HTTPS? Veja [Num servidor](#num-servidor-vps-use-um-domínio-com-https).

## Atualizações

- **16/12/2026 · Primeira versão. 🏋️** O Shapeiro sai do forno: app do aluno com treino do dia e cronômetro de descanso, avaliação física com manequim 3D, 324 exercícios, check-in com **catraca**, **WhatsApp** com funil de interessados, planos, mensalidades, fechamento do dia, agenda de aulas e CrossFit com modo TV.

## Sobre

Sistema de gestão para uma academia, box ou estúdio. Junta o celular do aluno, a recepção, o professor e o dono numa aplicação só, com os dados no seu computador ou servidor.

> Cada pessoa abre no que é dela: o **aluno** vê o treino de hoje; a **recepção**, quem entrou e quem deve; o **professor**, as fichas e quem precisa de atenção; o **dono**, o mês inteiro.

Esta é a versão básica, completa para o dia a dia e sua para usar e mudar. A que cresce e ganha novidade é a da [Korely](https://korely.com.br).

## O app do aluno

<p align="center"><img src=".github/readme/app-do-aluno.webp" alt="App do aluno: início, treino do dia, evolução com manequim 3D e QR de check-in" width="100%" /></p>

Abre no navegador do celular, sem loja de aplicativos. A recepção libera o acesso na ficha e o aluno entra por um QR. Ali ele faz o treino do dia, anota carga e repetições, vê a animação do exercício, acompanha o corpo mudando e mostra o QR para entrar na academia.

## O que o sistema reúne

- **Recepção:** cadastro, venda do plano num fluxo só, check-in por nome ou QR, congelamento, cancelamento e troca de plano.
- **Catraca:** Control iD com rosto, digital, cartão e QR do app; outras marcas por relé de rede. Quem está devendo é barrado e a tela diz o motivo. Sem internet, segue com a última lista.
- **WhatsApp:** conversas com a ficha do aluno ao lado, respostas prontas, foto e PDF, funil de interessados e avisos automáticos.
- **Mensalidades:** cobranças geradas sozinhas, quem venceu, quem está em aberto e o "Fechar o dia" com o dinheiro da gaveta conferido.
- **Treinos:** 324 exercícios com foto ou vídeo, modelos prontos, ficha de cada aluno para imprimir ou mandar para o celular.
- **Avaliação física:** anamnese, dobras ou bioimpedância, perímetros, fotos e o manequim 3D com as medidas da pessoa.
- **Evolução:** metas com prazo, frequência, recordes, gráfico de carga e o antes e depois lado a lado.
- **Agenda de aulas:** semana inteira, vagas por turma e reserva.
- **CrossFit:** WOD do dia, benchmarks, RX e Scale, pódio e modo TV com cronômetro.
- **Dono:** recebido no mês, atrasos, frequência, regras da academia numa tela só e auditoria de tudo que mexe com dinheiro ou acesso.

## Telas

Telas reais, numa academia de teste. Os alunos são inventados.

| | |
| --- | --- |
| ![Evolução do aluno](.github/readme/evolucao.webp) | ![Início do dono](.github/readme/inicio.webp) |
| **Evolução:** peso, gordura e medidas contra a avaliação anterior, com o manequim 3D. | **Início do dono:** quanto entrou, quem atrasou e quem está vindo treinar. |
| ![Check-in com catraca](.github/readme/checkin.webp) | ![Funil do WhatsApp](.github/readme/funil.webp) |
| **Check-in e catraca:** quem entrou, quem foi barrado e por quê. | **WhatsApp:** do "quanto custa?" até a matrícula. |
| ![Ficha de treino](.github/readme/treinos.webp) | ![Mensalidades](.github/readme/mensalidades.webp) |
| **Treinos:** ficha com séries, carga e descanso. | **Mensalidades:** vencidas, em aberto e pagas, com o botão Receber. |
| ![Agenda de aulas](.github/readme/agenda.webp) | ![Ranking do CrossFit](.github/readme/crossfit.webp) |
| **Agenda:** a semana e as vagas de cada turma. | **CrossFit:** ranking do WOD, com recorde pessoal. |

<p align="center"><img src=".github/readme/modo-tv.webp" alt="Modo TV do CrossFit com o cronômetro" width="100%" /></p>
<p align="center"><b>Modo TV:</b> o cronômetro do WOD em tela cheia, com bipe.</p>

## Saiba antes de instalar

> [!WARNING]
> **Catraca:** a ligação com a Control iD foi testada num simulador, ainda não numa catraca física. Teste com calma antes de confiar a entrada a ela, e confira com o instalador se ela destrava sozinha em incêndio ou falta de energia.
>
> **WhatsApp:** a conexão por QR Code não é a API oficial da Meta. Disparo em massa pode bloquear o número.

## Tecnologias

- **Interface:** Next.js 15, React 19, TypeScript, Tailwind CSS e three.js (manequim 3D).
- **Servidor:** NestJS 11 e Prisma 6, com contratos em Zod compartilhados entre a API e as telas.
- **Banco:** PostgreSQL 17.
- **Integrações:** Control iD, relé de rede e WhatsApp (Baileys).
- **Instalação:** Docker Compose, com Caddy cuidando do HTTPS.

## Requisitos

- Um computador ou servidor ligado o dia todo, com pelo menos 2 GB de memória e 10 GB livres.
- Docker com Compose (Linux, macOS ou Windows com WSL 2).
- Para a catraca, um computador na recepção com Node.js, na mesma rede dela.

## Instalação e execução

### Num servidor (VPS), use um domínio com HTTPS

Aponte o domínio para o servidor, abra as portas 80 e 443 e preencha o `deploy/.env` a partir do exemplo:

```bash
git clone https://github.com/matheusmongarde/shapeiro.git
cd shapeiro/deploy
cp .env.example .env
nano .env
docker compose up -d --build
```

| Variável | O que pôr |
| --- | --- |
| `SHAPEIRO_URL` | O endereço que a equipe digita, ex. `https://academia.exemplo.com.br`. |
| `SHAPEIRO_SITE` | O domínio sem `https://`. O certificado sai sozinho. |
| `POSTGRES_PASSWORD` | O resultado de `openssl rand -hex 24`. |
| `JWT_ACCESS_SECRET` | O resultado de `openssl rand -base64 48`. |
| `TZ` | Fuso da academia (padrão `America/Sao_Paulo`). |

Só na rede da academia, sem domínio? Está no [guia de instalação](INSTALAR.md), junto com catraca, WhatsApp e problemas comuns.

### Atualizar

Na pasta do projeto:

```bash
./deploy/backup.sh
git pull
cd deploy && docker compose up -d --build
```

### Desenvolvimento

Precisa do Node.js 22 ou mais novo e de um PostgreSQL 17 com o banco e o usuário já criados.

```bash
npm ci
cp .env.example .env && chmod 600 .env   # troque os CHANGE_ME
node --env-file=.env ./node_modules/prisma/build/index.js generate --schema apps/api/prisma/schema.prisma
node --env-file=.env ./node_modules/prisma/build/index.js migrate deploy --schema apps/api/prisma/schema.prisma
node --env-file=.env --import tsx apps/api/prisma/seed.ts
npm run build:packages
npm run dev:api    # http://localhost:3001
npm run dev:web    # em outro terminal, http://localhost:3000
```

## Primeiro acesso

1. Abra o endereço: a tela **Primeiro acesso** pede o nome da academia e os dados do dono. Ela só funciona uma vez.
2. Confira as **regras da academia**: tolerância, descontos e entrada.
3. Cadastre os **planos e preços**.
4. Crie os acessos da **equipe**: professor e recepção.
5. Matricule o primeiro aluno e libere o app dele na ficha.

**Esqueceu a senha?** O dono troca a da equipe na tela **Equipe**. Se foi a do dono, dá para trocar [pelo servidor](INSTALAR.md#10-trocar-senha-pelo-servidor).

## Comandos disponíveis

| Comando | Uso |
| --- | --- |
| `npm run dev:api` / `npm run dev:web` | Inicia a API e a interface para desenvolvimento. |
| `npm run build` | Gera os pacotes, a API e a interface de produção. |
| `npm run typecheck` | Verifica os tipos TypeScript. |
| `npm test` | Contratos, regras de negócio e manequim (272 testes). |
| `npm run test:e2e --workspace=@shapeiro/api` | Integração com PostgreSQL de verdade (149 testes). Use um banco só de teste. |

## Estrutura do projeto

```text
apps/api/             API em NestJS, regras de negócio e integrações
apps/api/prisma/      Banco, migrações e o catálogo de exercícios
apps/web/             Painel, app do aluno e modo TV
packages/contracts/   Contratos em Zod usados pela API e pelas telas
packages/ui/          Componentes compartilhados
deploy/               Docker Compose, HTTPS, backup e restauração
```

## Dados e segurança

- Tudo fica no seu computador ou servidor. Faça backup com `./deploy/backup.sh` e guarde uma cópia fora da máquina.
- **Não publique o `.env`, backups nem a sessão do WhatsApp** em commits, pacotes ou prints. A sessão vale como a senha do número.
- A API se recusa a subir com senha de exemplo, e cada perfil só recebe o que pode ver.
- Avaliação física e foto do aluno são dados sensíveis pela LGPD, e a academia responde por eles. Fora da rede local, use sempre HTTPS.

## Documentação relacionada

- [Guia de instalação](INSTALAR.md): servidor, rede da academia, backup, catraca, WhatsApp e problemas comuns
- [Créditos dos exercícios](apps/web/public/exercicios/CREDITOS.md)

## Projeto

Shapeiro é desenvolvido por [Matheus Mongarde](https://github.com/matheusmongarde).

### Créditos

- Mascote feito com o [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar), de Dominik Scholz (MIT).
- Exercícios do [wger](https://wger.de), com autor e licença de cada um em [CREDITOS.md](apps/web/public/exercicios/CREDITOS.md).
- Manequim 3D com a malha do [MakeHuman](http://www.makehumancommunity.org/) (CC0), tirada do [Anny](https://github.com/naver/anny) (Apache 2.0).
- Fonte [Barlow](https://github.com/jpt/barlow) (SIL Open Font License 1.1).

### Comunidade

Entre na [comunidade do X no WhatsApp](https://chat.whatsapp.com/GBKvnYBUEaaBqsJtzibh4r) para trocar ideias e receber as novidades primeiro.

## Bugs e PRs

**Este projeto é de vocês.** O código está inteiro aqui, de graça. Baixe, modifique, adapte para o seu cliente, venda, monte sua empresa em cima dele e vá ganhar dinheiro. Sério, fique à vontade: foi para isso que ele foi aberto.

**Issues e Pull Requests estão desligados.** 🙏 Não é abandono, é de propósito: esta versão fica como está. Quer algo diferente? Faça um fork e deixe do seu jeito.

**Achou um bug?** Conta na [comunidade do WhatsApp](https://chat.whatsapp.com/GBKvnYBUEaaBqsJtzibh4r) ou chama o [@mongarde_](https://x.com/mongarde_) no X. 🧡

<div align="center">

<img src=".github/readme/logo.svg" width="130" alt="Símbolo do Supineiro: alguém fazendo supino" />

# Supineiro

**Você cuida do treino, ele cuida da academia.**

Treino no celular do aluno, avaliação física com manequim 3D, catraca, WhatsApp, mensalidades e CrossFit no mesmo lugar, com a logo e a cor da sua academia.

</div>

## Instalação rápida

Precisa do [Docker](https://docs.docker.com/get-docker/). No Windows, rode dentro do WSL 2.

```bash
git clone https://github.com/ViniciusSMario/gym.git
cd gym/deploy
[ -f .env ] || printf 'SHAPEIRO_URL=http://localhost\nSHAPEIRO_SITE=:80\nCOOKIE_SECURE=false\nPOSTGRES_PASSWORD=%s\nJWT_ACCESS_SECRET=%s\n' $(openssl rand -hex 24) $(openssl rand -hex 32) > .env
docker compose up -d --build
```

Abra <http://localhost> e crie a conta de quem manda na academia. As senhas do sistema são geradas na hora e ficam no `deploy/.env`. A primeira vez leva alguns minutos.

Vai colocar num servidor, com domínio e HTTPS? Veja [Num servidor](#num-servidor-vps-use-um-domínio-com-https).

## Sobre

Sistema de gestão para uma academia, box ou estúdio. Junta o celular do aluno, a recepção, o professor e o dono numa aplicação só, com os dados no seu computador ou servidor.

> Cada pessoa abre no que é dela: o **aluno** vê o treino de hoje; a **recepção**, quem entrou e quem deve; o **professor**, as fichas e quem precisa de atenção; o **dono**, o mês inteiro.

## O app do aluno

<p align="center"><img src=".github/readme/app-do-aluno.webp" alt="App do aluno: início, treino do dia, evolução com manequim 3D e QR de check-in" width="100%" /></p>

Abre no navegador do celular e instala na tela inicial, sem loja de aplicativos. A recepção libera o acesso na ficha e o aluno entra por um QR. Ali ele faz o treino do dia com a carga da última vez à vista, vê a animação do exercício e sabe na hora quando bateu um recorde. Também reserva e cancela aulas, confere o plano e as mensalidades, acompanha o corpo mudando e mostra o QR para entrar na academia.

## O que o sistema reúne

- **Recepção:** cadastro, venda do plano num fluxo só, check-in por nome ou QR, congelamento, cancelamento e troca de plano.
- **Importação:** traz os alunos do sistema antigo por planilha (.xlsx ou .csv), com plano, valor e vencimento, e mostra tudo para conferir antes de gravar.
- **Catraca:** Control iD com rosto, digital, cartão e QR do app; outras marcas por relé de rede. Quem está devendo é barrado e a tela diz o motivo. Sem internet, segue com a última lista.
- **WhatsApp:** conversas com a ficha do aluno ao lado, respostas prontas, foto e PDF, funil de interessados e avisos automáticos, inclusive para quem parou de treinar, mostrando quantos voltaram.
- **Mensalidades:** cobranças geradas sozinhas, quem venceu, quem está em aberto e o "Fechar o dia" com o dinheiro da gaveta conferido. O aluno paga por Pix copia e cola ou QR no app, e a recepção confirma quando o dinheiro cai.
- **Contrato e atestado:** o aluno lê e aceita o contrato no celular e manda a foto do atestado; a equipe confere. Dá para exigir os dois para entrar.
- **Treinos:** 324 exercícios com foto ou vídeo, modelos prontos, ficha de cada aluno para imprimir ou mandar para o celular.
- **Avaliação física:** anamnese, dobras ou bioimpedância, perímetros, fotos e o manequim 3D com as medidas da pessoa.
- **Evolução:** metas com prazo, frequência, recordes, gráfico de carga e o antes e depois lado a lado.
- **Agenda de aulas:** semana inteira, vagas por turma e reserva pela recepção ou pelo próprio aluno.
- **CrossFit:** WOD do dia, benchmarks, RX e Scale, pódio e modo TV com cronômetro.
- **Marca da academia:** logo, nome e cor no login, no painel, no app do aluno e nas fichas impressas.
- **Na tela inicial:** o painel e o app do aluno instalam como aplicativo no celular, no tablet e no computador, com o nome e o ícone da academia.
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
git clone https://github.com/ViniciusSMario/gym.git
cd gym/deploy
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

### Demonstração

Para mostrar o sistema a alguém sem abrir os dados de verdade:

```bash
./deploy/demo.sh          # cria, ou recria com as datas de hoje
./deploy/demo.sh parar    # desliga e apaga
```

Sobe uma academia inventada em `http://127.0.0.1:8090`, com outro banco e outros arquivos. As contas e a senha ficam em `deploy/.env.demo`. Mais no [guia](INSTALAR.md).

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
| `npm test` | Contratos, regras de negócio e manequim (277 testes). |
| `npm run test:e2e --workspace=@shapeiro/api` | Integração com PostgreSQL de verdade (154 testes). Use um banco só de teste. |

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

## Origem e licença

O Supineiro é baseado no [Shapeiro](https://github.com/matheusmongarde/shapeiro), de Matheus Mongarde, publicado sob a licença [MIT](./LICENSE). O código interno ainda usa `shapeiro` em nomes técnicos (pacotes, variáveis do `.env`, banco e contêineres), para não quebrar instalações que já existem.

### Créditos

- Símbolo animado com o [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar), de Dominik Scholz (MIT).
- Exercícios do [wger](https://wger.de), com autor e licença de cada um em [CREDITOS.md](apps/web/public/exercicios/CREDITOS.md).
- Manequim 3D com a malha do [MakeHuman](http://www.makehumancommunity.org/) (CC0), tirada do [Anny](https://github.com/naver/anny) (Apache 2.0).
- Fonte [Barlow](https://github.com/jpt/barlow) (SIL Open Font License 1.1).

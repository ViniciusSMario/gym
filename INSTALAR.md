# Instalação — Supineiro

Guia para colocar o Supineiro no ar numa academia. A instalação usa Docker: um comando sobe o banco, a API, o site e o HTTPS.

## 1. O que você precisa
- Um computador ou servidor ligado o dia todo, com Linux, macOS ou Windows (com WSL 2):
  - pelo menos 2 GB de memória;
  - 10 GB livres de disco;
  - o Docker instalado (Docker Engine com o plugin Compose, ou Docker Desktop).
- Para acessar de qualquer lugar, um domínio (ex.: `academia.exemplo.com.br`) apontando para o IP do servidor, com as portas 80 e 443 abertas. Sem domínio, dá para usar só dentro da academia (veja o item 7).
- O `git` para baixar o código, ou o `.zip` da página de versões.

## 2. Baixar
```sh
git clone https://github.com/ViniciusSMario/gym.git
cd gym
```
Se baixou o `.zip`, descompacte e entre na pasta.

## 3. Configurar
```sh
cd deploy
cp .env.example .env
chmod 600 .env
```
Abra o `deploy/.env` e preencha:

| Variável | O que pôr |
| --- | --- |
| `SHAPEIRO_URL` | o endereço que a equipe digita no navegador, ex. `https://academia.exemplo.com.br` (dá para pôr mais de um, separados por vírgula) |
| `SHAPEIRO_SITE` | o domínio sem `https://`, ex. `academia.exemplo.com.br` |
| `POSTGRES_PASSWORD` | o resultado de `openssl rand -hex 24` |
| `JWT_ACCESS_SECRET` | o resultado de `openssl rand -base64 48` |
| `TZ` | fuso da academia (padrão `America/Sao_Paulo`) |

A API se recusa a subir se algum valor de exemplo (`CHANGE_ME...`) ficar no arquivo. O `deploy/.env` guarda as senhas: não mande para ninguém nem envie para o GitHub (ele já está no `.gitignore`).

## 4. Subir
Ainda dentro de `deploy/`:
```sh
docker compose up -d --build
```
A primeira vez leva alguns minutos, porque o Docker monta a imagem. A cada vez que a API sobe, ela:
- aplica as migrações do banco;
- confere as permissões, os perfis (Dono, Professor e Recepção) e o catálogo com os 324 exercícios.

Para acompanhar: `docker compose ps` (tudo `healthy`/`running`) e `docker compose logs -f api`.

## 5. Primeiro acesso
Abra o endereço no navegador. Na primeira vez, o sistema leva para **Primeiro acesso**: nome da academia, dados do dono e senha. Essa tela só funciona uma vez. Depois disso, o dono entra pelo login e cadastra a equipe em **Usuários**.

## 5.1 Marca da academia
Com o dono: **Academia → Logo e cor**. Envie a logo (PNG, JPG, WebP ou SVG) e escolha a cor. Elas aparecem na tela de entrada, no menu, no app do aluno, nas fichas impressas e no ícone de quem instala o app no celular. Quem já tinha o app na tela inicial pode precisar adicionar de novo para ver o ícone novo.

## 5.2 Instalar na tela inicial
O painel e o app do aluno instalam como aplicativo, cada um com o próprio ícone: o do aluno é a logo da academia (ou o símbolo sobre fundo escuro), e o do painel vem com o fundo na cor da academia. No painel, use **Instalar aplicativo**, no pé do menu. No app do aluno, o convite aparece em **Hoje** e fica em **Minha conta**. No iPhone, o sistema mostra o passo a passo do Safari.

No Android e no computador, a instalação completa **exige HTTPS** (ou `localhost`). Num endereço `http://192.168...`, o navegador cria só um atalho, que abre como página comum.

O nome do produto, que aparece só antes de a academia ser cadastrada, fica em `packages/contracts/src/product.ts`.

## 5.3 Trazer os alunos de outro sistema
Com o dono: **Alunos → Importar planilha**. Aceita `.xlsx` e `.csv`, até 5.000 alunos por vez.

1. Exporte a lista de alunos do sistema antigo. Não precisa mudar nada nela: as colunas são reconhecidas pelo título e dá para ajustar na tela. Quem não tem de onde exportar usa o botão **Baixar modelo**.
2. Crie antes os planos em **Planos**, ou diga na tela a qual plano cada nome da planilha corresponde.
3. Confira quem entra, quem fica de fora e por quê. Nada é gravado antes de **Importar**.

Como o sistema trata cada caso:
- **Em dia:** entra com o plano valendo até o vencimento da planilha. A próxima mensalidade sai dessa data. Não cobra matrícula, não entra no caixa nem conta como venda do mês.
- **Vencido há até 60 dias:** entra como inadimplente, com a mensalidade em aberto.
- **Vencido há mais tempo, cancelado, inativo ou trancado:** entra só com o cadastro, sem plano e sem dívida.
- **Já cadastrado ou repetido:** fica de fora. Dá para corrigir a planilha e mandar de novo.

Faça um backup antes: a importação não se desfaz de uma vez. O arquivo é lido no navegador e não fica guardado no servidor. Não traga informação de saúde pela planilha: ela depende da autorização do aluno.

## 6. Backup e restauração
### Backup
```sh
./deploy/backup.sh
```
(rodado na raiz do projeto). Ele gera `backups/shapeiro-backup-AAAA-MM-DD_HHMMSS.tar.gz`, com:
- o banco inteiro;
- os arquivos enviados (fotos de avaliação, GIFs e vídeos de exercícios);
- um manifesto com a soma de conferência de cada parte.

Ficam os 14 mais novos; mude com `BACKUP_KEEP=30 ./deploy/backup.sh`.

**Automático todo dia às 3h** (Linux/macOS): rode `crontab -e` e acrescente a linha abaixo, trocando o caminho:
```
0 3 * * * cd /caminho/do/gym && ./deploy/backup.sh >> backups/backup.log 2>&1
```
Copie os backups para fora do servidor (HD externo, outro computador ou nuvem). Um backup que fica só no mesmo disco não protege de defeito no disco. O arquivo tem dados pessoais e de saúde dos alunos: guarde com o mesmo cuidado das senhas.

### Restauração
```sh
./deploy/restore.sh backups/shapeiro-backup-2026-12-13_030000.tar.gz
```
O script:
1. confere se o arquivo está inteiro;
2. pede para digitar `RESTAURAR`;
3. faz um backup de segurança do estado atual (`backups/antes-da-restauracao-*.tar.gz`);
4. apaga os dados atuais e põe os do backup;
5. liga a API e o site de novo.

Um backup de uma versão mais antiga do Supineiro funciona: a API aplica as migrações que faltam ao subir. O contrário não: não restaure um backup de uma versão mais nova num Supineiro mais antigo.

**Teste a restauração de vez em quando**, de preferência num computador separado. Backup que nunca foi restaurado não é garantia.

## 7. Sem domínio: só no computador ou na rede da academia
- **Só neste computador:** `SHAPEIRO_URL=http://localhost` e `SHAPEIRO_SITE=:80`.
- **Pela rede local** (ex.: o servidor tem o IP `192.168.0.10`): `SHAPEIRO_URL=http://192.168.0.10`, `SHAPEIRO_SITE=:80` e `COOKIE_SECURE=false`.
  - Sem HTTPS, quem estiver na mesma rede Wi-Fi pode, em tese, ver o tráfego. Use uma rede só da equipe, não a dos alunos.
  - Com domínio, prefira sempre HTTPS.
  - Acesse sempre pelo mesmo endereço do `SHAPEIRO_URL`. Por outro endereço, o login recusa a origem.
- Se a porta 80 já estiver em uso, mude com `SHAPEIRO_HTTP_PORT=8080` e ponha a porta no `SHAPEIRO_URL` (`http://192.168.0.10:8080`).

## 8. Atualizar para uma versão nova
```sh
./deploy/backup.sh
git pull
cd deploy && docker compose up -d --build
```
As migrações rodam sozinhas. Veja antes o que mudou em **Atualizações**, no README.

## 8.1 Catraca
1. Dê um IP fixo para a catraca e para o computador da recepção no roteador.
2. No Supineiro, com o dono: **Check-in → Catracas → Nova catraca**. Baixe a ponte e copie o código.
3. No computador da recepção, descompacte, abra `iniciar-catraca` (precisa do Node.js LTS), cole o código e informe o IP da catraca.
4. Clique em **Abrir uma vez para testar** e coloque a ponte para abrir junto com o computador.

Outras marcas: um relé de rede (Shelly, por exemplo) ligado por um eletricista ou pelo instalador na entrada de botoeira. Em incêndio ou falta de energia a catraca precisa destravar sozinha: confira com quem instalou.

## 8.2 WhatsApp
Com o dono: **WhatsApp → Conexão → Conectar número** e leia o QR com o celular da academia. Depois de restaurar um backup, leia de novo. Não é a API oficial da Meta: o número pode ser bloqueado se for usado para disparo em massa.

**Avisos para quem sumiu** (WhatsApp → Avisos): "Aluno sumido" e "Sumido: segunda tentativa" nascem desligados. Ao ligar, quem já estava sumido há até 90 dias também recebe, no máximo 15 por dia. O sistema precisa registrar as entradas (recepção, app ou catraca): se ninguém entrou nos últimos 3 dias, nenhum aviso desses sai.

## 8.3 Pix, contrato e atestado
- **Pix:** Academia → Dados → Pix no app. O dinheiro cai direto na conta da academia. O "já paguei" do aluno é só um recado: confira no banco antes de dar baixa.
- **Contrato:** Academia → Contrato. O texto que vem pronto é um ponto de partida: complete os trechos entre colchetes e peça a um advogado para revisar. Depois, se quiser, ligue em Regras a exigência de contrato assinado para entrar. Quem não assinou passa a ser barrado na hora.
- **Atestado:** o aluno manda pelo app e a equipe confere em Alunos → Atestados para conferir. A recepção também pode guardar o papel entregue no balcão. É dado de saúde: só vê o arquivo quem tem permissão de documentos.

## 8.4 Demonstração
`./deploy/demo.sh` sobe uma academia inventada, separada da de verdade: outro banco, outros arquivos e outro endereço (`http://127.0.0.1:8090`). Use para apresentar o sistema.
- As contas (dono, recepção, professor e aluna) e a senha ficam em `deploy/.env.demo`, criado na primeira vez.
- Rode de novo para apagar o que mexeram e trazer as datas para hoje. `./deploy/demo.sh parar` desliga e apaga.
- Usa a imagem já montada da instalação. Depois de atualizar o sistema, rode de novo.
- Os telefones têm um DDD que não existe, para nenhum botão de WhatsApp cair em alguém. Não conecte um número de verdade na demonstração.
- Para pôr na internet, mude `SHAPEIRO_URL`, `SHAPEIRO_SITE` e as portas no `deploy/.env.demo`, apague a linha `COOKIE_SECURE=false` e troque a senha.

## 9. Problemas comuns
| Sintoma | O que fazer |
| --- | --- |
| `docker compose up` reclama de `POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET` ou `SHAPEIRO_URL` | falta preencher o `deploy/.env` |
| API reinicia sem parar | `docker compose logs api`; "Configuração de produção incompleta" mostra o que falta |
| Login volta para a tela de entrada | o endereço do navegador é diferente do `SHAPEIRO_URL`; ou a instalação é na rede local sem `COOKIE_SECURE=false` |
| HTTPS não sai | o domínio precisa apontar para o servidor e as portas 80 e 443 precisam estar abertas; veja `docker compose logs caddy` |
| Esqueci a senha | quem cuida da equipe troca em **Usuários** → editar → Nova senha. Se ninguém consegue entrar, troque pelo servidor (item 10) |

## 10. Trocar senha pelo servidor
Se ninguém consegue entrar (por exemplo, o único dono esqueceu a senha), troque direto no servidor:
```sh
cd deploy
docker compose exec api /app/node_modules/.bin/tsx apps/api/prisma/reset-password.ts dono@academia.com
```
A senha nova é pedida duas vezes e não aparece na tela. As sessões abertas dessa pessoa caem, e a troca fica na auditoria.

## 11. Desligar e remover
- `docker compose down` desliga e mantém os dados.
- `docker compose down -v` **apaga tudo**: banco, arquivos e certificados. Faça um backup antes.

## Sem Docker (desenvolvimento)
Para rodar e mexer no código direto no computador (Node 22 e PostgreSQL 17), veja a seção "Desenvolvimento" do `README.md`. O backup também funciona assim:
```sh
DATABASE_URL=... STORAGE_LOCAL_DIR=apps/api/uploads ./deploy/backup.sh --local
```
E a troca de senha pelo servidor: `node --env-file=.env --import tsx apps/api/prisma/reset-password.ts dono@academia.com`.

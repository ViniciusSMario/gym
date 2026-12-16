/**
 * Pedágio do Shapeiro: a tela de agradecimento que o dono vê.
 * O Shapeiro é de graça; o "pedágio" é seguir quem fez e conhecer onde ele solta os projetos.
 * Para trocar pelos seus dados, edite só este arquivo. O painel não confere o "seguir" — só abre o X.
 */
export const PEDAGIO = {
  /** Seu usuário no X, sem o @. */
  xUsuario: 'mongarde_',
  /** Onde fica a versão completa (Korely). Deixe vazio para esconder o botão. */
  korely: 'https://korely.com.br',
  /** Cafezinho opcional por Pix. Deixe 'chave' vazio para esconder o card. */
  pix: {
    /** Sua chave Pix (aparece embaixo e no botão "Copiar chave"). */
    chave: '8501130a-4a48-4ff2-918f-2c0c57333622',
    /** O "copia e cola" (BR Code) que vira o QR e o botão principal. */
    copiaECola:
      '00020126580014br.gov.bcb.pix01368501130a-4a48-4ff2-918f-2c0c573336225204000053039865802BR5916MATHEUS MONGARDE6006BRASIL62070503***63042DF7',
  },
  /** Onde os projetos ficam vitrinados (aparecem como links). Deixe só os que usar. */
  vitrines: [
    { titulo: 'mamaevireidev.com.br', url: 'https://mamaevireidev.com.br' },
    { titulo: 'deidegraca.com.br', url: 'https://deidegraca.com.br' },
  ],
} as const;

export const linkSeguir = (x: string) => `https://x.com/intent/follow?screen_name=${encodeURIComponent(x)}`;

export const pedagioConfigurado = () => PEDAGIO.xUsuario.length > 0 && !PEDAGIO.xUsuario.startsWith('SEU_');

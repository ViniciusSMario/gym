import type { AvatarDefinition } from 'open-bot-avatar';

/**
 * Mascote do Shapeiro: uma kettlebell com olhos, no formato do Open Bot Avatar (MIT,
 * github.com/DominikScholz/open-bot-avatar). O corpo redondo gira como esfera e carrega o rosto;
 * a alça é uma peça própria com o vão vazado. Validado com validateAvatar e com folga de olhos 18,5.
 */
export const SHAPEIRO_AVATAR: AvatarDefinition = {
  version: 1,
  id: 'kettlebell',
  name: 'Shapeiro',
  body: {
    path: 'M50 32C68 32 82 45 82 61C82 72 77 80 72 85C70 87 68 88 65 88H35C32 88 30 87 28 85C23 80 18 72 18 61C18 45 32 32 50 32Z'
      + 'M50 9C70 9 79 16 79 27C79 36 77 44 75 52H25C23 44 21 36 21 27C21 16 30 9 50 9Z'
      + 'M68 30C68 22 60 18 50 18C40 18 32 22 32 30V40H68Z',
  },
  eyes: { x: 50, y: 62, spacing: 17, scale: 1.2 },
};

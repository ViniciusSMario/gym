import type { AvatarDefinition } from 'open-bot-avatar';

/**
 * Símbolo do produto: alguém fazendo supino, com a barra acima do rosto. Fica no formato do Open Bot Avatar
 * (MIT, github.com/DominikScholz/open-bot-avatar), então serve para o logo plano e para o mascote que se mexe.
 */
export const PRODUCT_AVATAR: AvatarDefinition = {
  version: 1,
  id: 'supino',
  name: 'Supineiro',
  body: {
    path: 'M12.5 22H87.5A4.5 4.5 0 0 1 92 26.5V26.5A4.5 4.5 0 0 1 87.5 31H12.5A4.5 4.5 0 0 1 8 26.5V26.5A4.5 4.5 0 0 1 12.5 22Z'
      + 'M19 8H19A5 5 0 0 1 24 13V40A5 5 0 0 1 19 45H19A5 5 0 0 1 14 40V13A5 5 0 0 1 19 8Z'
      + 'M81 8H81A5 5 0 0 1 86 13V40A5 5 0 0 1 81 45H81A5 5 0 0 1 76 40V13A5 5 0 0 1 81 8Z'
      + 'M35 25H35A6 6 0 0 1 41 31V64A6 6 0 0 1 35 70H35A6 6 0 0 1 29 64V31A6 6 0 0 1 35 25Z'
      + 'M65 25H65A6 6 0 0 1 71 31V64A6 6 0 0 1 65 70H65A6 6 0 0 1 59 64V31A6 6 0 0 1 65 25Z'
      + 'M25 67A25 25 0 1 1 75 67A25 25 0 1 1 25 67Z',
  },
  eyes: { x: 50, y: 67, spacing: 18, scale: 1.2 },
};

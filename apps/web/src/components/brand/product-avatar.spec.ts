import { validateAvatar } from 'open-bot-avatar';
import { expect, it } from 'vitest';
import { PRODUCT_AVATAR } from './product-avatar';

it('o símbolo do produto cabe nas regras do mascote animado', () => {
  expect(validateAvatar(PRODUCT_AVATAR)).toMatchObject({ ok: true });
});

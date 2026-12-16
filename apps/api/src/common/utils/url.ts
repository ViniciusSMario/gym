/**
 * Validação de URLs de assets (logo, favicon, avatar) centralizada em @shapeiro/contracts:
 * somente https:// ou caminho relativo seguro (/...). Rejeita http:, javascript:, data:, etc.
 */
export { isSafeAssetUrl, SafeAssetUrlSchema } from '@shapeiro/contracts';

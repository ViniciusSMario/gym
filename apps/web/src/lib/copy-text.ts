/**
 * Copia um texto. Fora de HTTPS (academia que usa o endereço da rede local) o navegador esconde
 * `navigator.clipboard`, então cai no jeito antigo, com um campo invisível selecionado.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* sem permissão: tenta o jeito antigo */ }
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  // Dentro da gaveta aberta: o foco preso nela não deixaria selecionar um campo no body
  const host = document.querySelector('[role="dialog"]') ?? document.body;
  host.appendChild(field);
  field.select();
  field.setSelectionRange(0, text.length);
  try { return document.execCommand('copy'); } catch { return false; } finally { field.remove(); }
}

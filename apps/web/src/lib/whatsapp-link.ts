/** Link do WhatsApp para um telefone do Brasil, com ou sem o 55; `text` já abre escrito na conversa. */
export function whatsappLink(phone: string, text?: string): string {
  const digits = phone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
  return `https://wa.me/55${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Campos dos modelos de mensagem ({{nome_contato}}, {{nome_empresa}}, {{tipo_empresa}}; aceita também nome/empresa/tipo e chave simples). */
export function fillTemplate(text: string, data: { contact?: string | null; company: string; type?: string | null }): string {
  return text.replace(/\{\{?\s*([a-z_]+)\s*\}?\}/gi, (match, key: string) => {
    switch (key.toLowerCase()) {
      case "nome": case "name": case "nome_contato": return data.contact?.trim() || data.company;
      case "empresa": case "company": case "nome_empresa": return data.company;
      case "tipo": case "tipo_empresa": return data.type?.trim() || match;
      default: return match; // campo desconhecido fica visível para quem envia corrigir
    }
  });
}

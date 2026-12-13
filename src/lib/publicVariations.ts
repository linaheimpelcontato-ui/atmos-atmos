/** Só as opções que o cliente pode ver no site (regra 25, decisão #51): Inativo e A verificar ficam de fora. */
export function publicVariations<T extends { is_active?: boolean | null }>(list: T[] | null | undefined): T[] {
  return (list || []).filter(v => v && v.is_active !== false);
}

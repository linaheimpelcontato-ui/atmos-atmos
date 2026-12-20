-- O site grava a foto do favorito (item_image_url) desde o início, mas a coluna nunca existiu:
-- o upsert falhava calado e o favorito de quem está logado ficava só no navegador (achado na
-- verificação geral, decisão #65). Sem ele no banco ficavam vazios a aba Favoritos do cliente,
-- o ranking de mais favoritados, a etiqueta "Wishlist iniciada" e o aviso ao ManyChat.
-- Os favoritos guardados no navegador sobem no próximo acesso logado (junção do WishlistContext).
ALTER TABLE public.wishlist_items ADD COLUMN IF NOT EXISTS item_image_url text;

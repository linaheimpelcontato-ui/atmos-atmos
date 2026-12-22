import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { trackWishlistAdd, trackWishlistRemove } from "@/lib/analytics";
import AuthModal from "@/components/auth/AuthModal";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useLanguage } from "@/contexts/LanguageContext";
import { fetchPublicProducts } from "@/lib/publicProducts";
import { buildReadyItineraries, itineraryCountByProduct, productKeys, type CatalogProduct } from "@/lib/itineraryRecommend";

export type WishlistItemType = "waterfall" | "experience" | "accommodation" | "service" | "itinerary";

export interface WishlistItem {
  id: string;
  type: WishlistItemType;
  name: string;
  details?: string;
  imageUrl?: string;
}

interface WishlistContextType {
  items: WishlistItem[];
  addItem: (item: WishlistItem) => void;
  removeItem: (id: string) => void;
  isInWishlist: (id: string) => boolean;
  clearWishlist: () => void;
  count: number;
}

const WishlistContext = createContext<WishlistContextType | undefined>(undefined);

export const WishlistProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { language } = useLanguage();

  // Decisão #44: o aviso ao favoritar diz em quantos roteiros Atmos o item está, com link.
  const announceSaved = useCallback(async (item: WishlistItem) => {
    if (item.type === "itinerary") {
      toast({ title: language === "en" ? `${item.name} saved to your favorites` : language === "es" ? `${item.name} guardado en tus favoritos` : `${item.name} salvo nos seus favoritos` });
      return;
    }
    let count = 0;
    let productId = item.id;
    try {
      const products = (await qc.fetchQuery({ queryKey: ["public-products", undefined], queryFn: () => fetchPublicProducts(), staleTime: 5 * 60 * 1000 })) as unknown as CatalogProduct[];
      const prod = products.find((p) => productKeys(p).includes(item.id));
      if (prod) productId = prod.id;
      count = itineraryCountByProduct(buildReadyItineraries(products)).get(productId) ?? 0;
    } catch { /* sem catálogo: só a primeira parte do aviso */ }
    const title = language === "en" ? `${item.name} saved to your favorites` : language === "es" ? `${item.name} guardado en tus favoritos` : `${item.name} salvo nos seus favoritos`;
    if (count === 0) { toast({ title }); return; }
    const description = language === "en" ? `It's in ${count} Atmos itinerar${count === 1 ? "y" : "ies"}` : language === "es" ? `Está en ${count} itinerario${count === 1 ? "" : "s"} Atmos` : `Está em ${count} roteiro${count === 1 ? "" : "s"} Atmos`;
    toast({
      title, description,
      action: (
        <ToastAction altText={language === "en" ? "See" : "Ver"} onClick={() => { window.location.assign(`/roteiros?com=${encodeURIComponent(productId)}`); }}>
          {language === "en" ? "See" : "Ver"}
        </ToastAction>
      ),
    });
  }, [qc, language]);
  
  // Initialize state directly from localStorage to avoid one-frame empty state
  const [items, setItems] = useState<WishlistItem[]>(() => {
    const saved = localStorage.getItem("atmos_wishlist");
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        return [];
      }
    }
    return [];
  });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  // Decisão #33: o favorito pedido antes do login sobrevive ao login com Google (que recarrega a página).
  const [pendingItem, setPendingItemState] = useState<WishlistItem | null>(() => {
    try { const raw = sessionStorage.getItem("atmos_pending_favorite"); return raw ? JSON.parse(raw) : null; } catch { return null; }
  });
  const setPendingItem = useCallback((item: WishlistItem | null) => {
    try { if (item) sessionStorage.setItem("atmos_pending_favorite", JSON.stringify(item)); else sessionStorage.removeItem("atmos_pending_favorite"); } catch { /* sem sessionStorage */ }
    setPendingItemState(item);
  }, []);
  const prevUserRef = useRef<string | null>(null);

  // Sync to localStorage immediately on change
  useEffect(() => {
    localStorage.setItem("atmos_wishlist", JSON.stringify(items));
  }, [items]);

  // Load items from DB when user logs in and merge with local state
  useEffect(() => {
    if (user && user.id !== prevUserRef.current) {
      const fetchAndSync = async () => {
        const { data, error } = await supabase
          .from("wishlist_items")
          .select("*")
          .eq("user_id", user.id);

        if (!error && data) {
          const dbItems: WishlistItem[] = data.map((row) => ({
            id: row.item_id,
            type: row.item_type as WishlistItemType,
            name: row.item_name,
            details: row.item_details ?? undefined,
            imageUrl: (row as any).item_image_url ?? undefined,
          }));
          
          setItems(prevLocalItems => {
            // Priority: Items that exist in BOTH (latest version)
            // Plus items that exist only in DB (from other sessions)
            // Plus items that exist only locally (guest session)
            const merged = [...dbItems];
            
            prevLocalItems.forEach(localItem => {
              const inDB = merged.some(dbItem => dbItem.id === localItem.id);
              if (!inDB) {
                merged.push(localItem);
                // Background sync local items TO cloud
                saveItemToDB(localItem, user.id);
              }
            });
            
            return merged;
          });
        }
      };

      fetchAndSync();
      prevUserRef.current = user.id;
    } else if (!user && prevUserRef.current) {
      // Just logged out — optional: clear or keep local
      prevUserRef.current = null;
    }
  }, [user]);

  // Handle pending items after authentication
  useEffect(() => {
    if (pendingItem && user) {
      const itemToLink = pendingItem;
      setPendingItem(null);
      
      setItems(prev => {
        if (prev.some(i => i.id === itemToLink.id)) return prev;
        saveItemToDB(itemToLink, user.id);
        return [...prev, itemToLink];
      });
      void announceSaved(itemToLink);
    }
  }, [user, pendingItem]);

  const saveItemToDB = async (item: WishlistItem, userId: string) => {
    try {
      const { error } = await supabase.from("wishlist_items").upsert({
        user_id: userId,
        item_id: item.id,
        item_type: item.type,
        item_name: item.name,
        item_details: item.details ?? null,
        item_image_url: item.imageUrl ?? null,
      }, { onConflict: "user_id,item_id" });
      // O supabase-js devolve o erro em vez de lançar: sem isto a falha passava calada.
      if (error) console.error("Supabase sync error:", error);
    } catch (err) {
      console.error("Supabase sync error:", err);
    }
  };

  const addItem = useCallback((item: WishlistItem) => {
    if (!user) {
      setPendingItem(item);
      setAuthModalOpen(true);
      return;
    }

    if (items.some((i) => i.id === item.id)) return;
    setItems((prev) => {
      if (prev.some((i) => i.id === item.id)) return prev;
      saveItemToDB(item, user.id);
      trackWishlistAdd(item.type, item.name);
      return [...prev, item];
    });
    void announceSaved(item);
  }, [user, items, announceSaved]);

  const removeItem = useCallback((id: string) => {
    const item = items.find((i) => i.id === id);
    if (item) trackWishlistRemove(item.type);
    
    setItems((prev) => prev.filter((i) => i.id !== id));
    
    if (user) {
      // A consulta do supabase-js só é enviada com then/await.
      void supabase
        .from("wishlist_items")
        .delete()
        .eq("user_id", user.id)
        .eq("item_id", id)
        .then(({ error }) => { if (error) console.error("Supabase sync error:", error); });
    }
  }, [user, items]);

  const isInWishlist = useCallback(
    (id: string) => items.some((i) => i.id === id),
    [items]
  );

  const clearWishlist = useCallback(() => {
    setItems([]);
    localStorage.removeItem("atmos_wishlist");
    if (user) {
      void supabase.from("wishlist_items").delete().eq("user_id", user.id)
        .then(({ error }) => { if (error) console.error("Supabase sync error:", error); });
    }
  }, [user]);

  const handleAuthSuccess = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  return (
    <WishlistContext.Provider
      value={{ items, addItem, removeItem, isInWishlist, clearWishlist, count: items.length }}
    >
      {children}
      <AuthModal
        open={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingItem(null);
        }}
        onSuccess={handleAuthSuccess}
      />
    </WishlistContext.Provider>
  );
};

export const useWishlist = () => {
  const context = useContext(WishlistContext);
  if (!context) {
    throw new Error("useWishlist must be used within a WishlistProvider");
  }
  return context;
};

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const sb = supabase as any;
export type ProfileExtras = { avatar_path: string | null; cover_path: string | null; public_slug: string | null; public_enabled: boolean; avatarUrl: string | null; coverUrl: string | null };

/** Foto, capa e link público. As fotos ficam num arquivo privado: só a própria pessoa vê, por link temporário. */
export function useProfileExtras(userId: string) {
  return useQuery<ProfileExtras>({
    queryKey: ["profile-extras", userId],
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await sb.from("profiles").select("avatar_path, cover_path, public_slug, public_enabled").eq("id", userId).single();
      if (error) throw error;
      const sign = async (path: string | null) => (path ? (await sb.storage.from("profile-photos").createSignedUrl(path, 3600)).data?.signedUrl ?? null : null);
      const [avatarUrl, coverUrl] = await Promise.all([sign(data.avatar_path), sign(data.cover_path)]);
      return { ...data, avatarUrl, coverUrl };
    },
  });
}

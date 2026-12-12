import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export interface Profile {
  id: string;
  full_name: string | null;
  phone: string | null;
  birth_date?: string | null;
  city?: string | null;
  language: string;
  created_at: string;
  updated_at?: string;
  manychat_contact_id?: string | null;
}

// Decisão #33: os links do bot do ManyChat trazem ?mc=<id do contato>; o site guarda o código
// e grava no cadastro quando a pessoa entra (mesmo que entre depois de navegar).
const MANYCHAT_KEY = "atmos_manychat_contact";
function rememberManyChatContact() {
  try {
    const mc = new URLSearchParams(window.location.search).get("mc");
    if (mc && /^[A-Za-z0-9_-]{1,64}$/.test(mc)) localStorage.setItem(MANYCHAT_KEY, mc);
  } catch { /* sem localStorage */ }
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string, metadata: any) => Promise<{ error: string | null }>;
  signInWithGoogle: () => Promise<{ error: string | null }>;
  updateProfile: (updates: Partial<Profile>) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: string | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchProfile = useCallback(async (userId: string) => {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .single();
    
    if (!error && data) {
      setProfile(data as unknown as Profile);
      try {
        const mc = localStorage.getItem(MANYCHAT_KEY);
        if (mc && !(data as any).manychat_contact_id) {
          const { error: mcError } = await supabase.from("profiles").update({ manychat_contact_id: mc } as any).eq("id", userId);
          if (!mcError) { localStorage.removeItem(MANYCHAT_KEY); setProfile(prev => prev ? { ...prev, manychat_contact_id: mc } : prev); }
        }
      } catch { /* sem localStorage */ }
    }
  }, []);

  useEffect(() => { rememberManyChatContact(); }, []);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        fetchProfile(session.user.id);
      }
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [fetchProfile]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    return { error: null };
  }, []);

  const signUp = useCallback(async (email: string, password: string, metadata: any) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: metadata,
        // Decisão #33: depois de confirmar o e-mail, volta para a página onde a pessoa estava.
        emailRedirectTo: window.location.href.split("#")[0],
      },
    });
    if (error) return { error: error.message };
    return { error: null };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        // Decisão #33: o login com Google volta para a página pretendida (antes caía na home).
        redirectTo: window.location.href.split("#")[0],
      },
    });
    if (error) return { error: error.message };
    return { error: null };
  }, []);

  const updateProfile = useCallback(async (updates: Partial<Profile>) => {
    if (!user) return { error: "No user logged in" };
    const { error } = await supabase
      .from("profiles")
      .update(updates)
      .eq("id", user.id);
    
    if (!error) {
      setProfile(prev => prev ? { ...prev, ...updates } : null);
      return { error: null };
    }
    return { error: error.message };
  }, [user]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) return { error: error.message };
    return { error: null };
  }, []);

  return (
    <AuthContext.Provider value={{ user, session, profile, loading, signIn, signUp, signInWithGoogle, updateProfile, signOut, resetPassword }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
};

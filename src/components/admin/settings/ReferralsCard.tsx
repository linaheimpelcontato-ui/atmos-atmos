// Decisão #55: quem indicou cada nova conta ("Indique um amigo" do perfil).
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Referral = { referred_at: string; name: string | null; email: string | null; by_name: string | null; by_email: string | null };

export default function ReferralsCard() {
  const { data = [], isLoading } = useQuery({
    queryKey: ["admin-referrals"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("admin_referrals");
      if (error) throw error;
      return (data || []) as Referral[];
    },
  });
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Indicações</CardTitle></CardHeader>
      <CardContent>
        <p className="text-xs text-muted-foreground mb-3">Contas criadas pelo link "Indique um amigo" do perfil. O benefício de quem indica é definido pela ATMOS.</p>
        {isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma indicação ainda.</p>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Data</th><th>Nova conta</th><th>Indicada por</th></tr></thead>
            <tbody>
              {data.map((r, i) => (
                <tr key={i} className="border-t">
                  <td className="py-1">{new Date(r.referred_at).toLocaleDateString("pt-BR")}</td>
                  <td>{r.name || "—"}<br /><span className="text-xs text-muted-foreground">{r.email}</span></td>
                  <td>{r.by_name || "—"}<br /><span className="text-xs text-muted-foreground">{r.by_email}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

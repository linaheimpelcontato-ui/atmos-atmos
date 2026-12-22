// Decisão #66 (J4): perfil público — só nome, coleções públicas e o Passaporte. Nunca viagens, datas ou contato.
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import Layout from "@/components/layout/Layout";
import PageSEO from "@/components/seo/PageSEO";
import { Button } from "@/components/ui/button";
import FavoriteTile from "@/components/profile/FavoriteTile";
import { rpc, type Collection } from "@/components/profile/collections";

export default function PublicProfile() {
  const { slug = "" } = useParams();
  const { data, isLoading } = useQuery<{ name: string; collections: Collection[]; passport: string[]; passport_total: number } | null>({ queryKey: ["public-profile", slug], queryFn: () => rpc("public_profile", { p_slug: slug }) });
  return (
    <Layout>
      <PageSEO title={data ? `${data.name} — ATMOS` : "Perfil — ATMOS"} description="Viajante ATMOS na Chapada dos Veadeiros." path={`/u/${slug}`} />
      <div className="container max-w-4xl space-y-10 py-28">
        {isLoading ? <p className="text-muted-foreground">Carregando...</p> : !data ? (
          <div className="space-y-4 text-center"><h1 className="text-2xl font-bold">Este perfil não está disponível</h1><p className="text-muted-foreground">O link foi desligado ou não existe.</p><Button asChild><Link to="/">Ir para o início</Link></Button></div>
        ) : (
          <>
            <h1 className="text-4xl font-display">{data.name}</h1>
            <section className="space-y-3">
              <h2 className="text-lg font-bold">Passaporte da Chapada <span className="text-sm font-normal text-muted-foreground">{data.passport.length} de {data.passport_total} lugares</span></h2>
              {data.passport.length > 0 && <ul className="flex flex-wrap gap-2">{data.passport.map((n) => <li key={n} className="rounded-full border border-amber-400 bg-amber-50 px-3 py-1 text-xs font-semibold">{n}</li>)}</ul>}
            </section>
            {data.collections.map((c) => (
              <section key={c.slug} className="space-y-3">
                <h2 className="text-lg font-bold"><Link className="underline-offset-4 hover:underline" to={`/c/${c.slug}`}>{c.name}</Link></h2>
                <ul className="columns-2 gap-3 md:columns-3">{c.items.map((item, i) => <FavoriteTile key={item.id} item={item} index={i} />)}</ul>
              </section>
            ))}
          </>
        )}
      </div>
    </Layout>
  );
}

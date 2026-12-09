import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Brain,
  Compass,
  HeartHandshake,
  LineChart,
  MessageCircle,
  Repeat,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Eye,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteShell } from "@/components/site/SiteLayout";
import heroLogo from "@/assets/contaai-logo-com-nome-e-slogan.png";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Conta AI — Psicologia financeira para decisões inteligentes" },
      {
        name: "description",
        content:
          "Conta AI une psicologia e economia para ajudar pessoas e pequenas empresas a tomarem melhores decisões financeiras.",
      },
      {
        property: "og:title",
        content: "Conta AI — Psicologia financeira para decisões inteligentes",
      },
      {
        property: "og:description",
        content: "Atendimento com IA e acompanhamento humano para lidar melhor com o dinheiro.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Home,
});

const features = [
  {
    icon: Brain,
    title: "Psicologia financeira",
    text: "Entenda os gatilhos emocionais por trás das suas compras, dívidas e decisões.",
  },
  {
    icon: Sparkles,
    title: "Atendimento com IA",
    text: "Converse a qualquer hora com a assistente Conta AI, acolhedora e sem julgamentos.",
  },
  {
    icon: HeartHandshake,
    title: "Acompanhamento humano",
    text: "Quando necessário, uma especialista assume a conversa para te apoiar de perto.",
  },
  {
    icon: LineChart,
    title: "Metas possíveis",
    text: "Planos simples e realistas, que respeitam sua rotina e sua saúde emocional.",
  },
  {
    icon: Store,
    title: "Pequenas empresas",
    text: "Organize o caixa do negócio e separe finanças pessoais das da empresa.",
  },
  {
    icon: ShieldCheck,
    title: "Privacidade",
    text: "Seus dados são protegidos e tratados com sigilo, conforme a LGPD.",
  },
];

function Home() {
  return (
    <SiteShell>
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-20 md:grid-cols-2">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-success-soft px-4 py-1.5 text-sm font-medium text-success">
            <span className="h-2 w-2 rounded-full bg-success" /> Psicologia + Economia
          </span>
          <h1 className="mt-6 font-display text-5xl font-bold leading-[1.05] text-ink md:text-6xl">
            Decisões financeiras mais{" "}
            <span className="text-gradient-brand">leves e inteligentes</span>.
          </h1>
          <p className="mt-6 max-w-lg text-lg text-muted-foreground">
            O Conta AI ajuda pessoas comuns e pequenas empresas a entenderem a relação emocional com
            o dinheiro — e a transformar isso em escolhas melhores.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg" className="rounded-full px-8">
              <a href="https://wa.me/557598805240" target="_blank" rel="noopener noreferrer">
                <MessageCircle className="mr-2 h-5 w-5" /> Começar pelo WhatsApp
              </a>
            </Button>
            <Button asChild size="lg" variant="outline" className="rounded-full px-8">
              <Link to="/como-funciona">Como funciona</Link>
            </Button>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Sem cadastro para começar: converse com a Conta Aí no WhatsApp e veja seu Mapa inicial.
          </p>
        </div>
        <div className="card-panel flex items-center justify-center p-10">
          <img
            src={heroLogo}
            alt="Conta AI — Psicologia financeira para decisões inteligentes"
            className="w-full max-w-sm mix-blend-multiply"
          />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6">
        <div className="grid gap-5 md:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="card-panel p-7">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-primary">
                <f.icon className="h-5 w-5" />
              </div>
              <h3 className="mt-5 text-lg font-semibold text-ink">{f.title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-6">
        <div className="card-panel p-10 md:p-14">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">
            Uma casa, vários jeitos de cuidar do dinheiro
          </p>
          <h2 className="mt-3 font-display text-3xl font-bold text-ink md:text-4xl">
            Conta AI é um produto da <span className="text-gradient-brand">FinStress</span>
          </h2>
          <p className="mt-4 max-w-3xl text-muted-foreground">
            A FinStress nasceu para tratar a relação entre pessoas e dinheiro como uma questão de
            saúde emocional. O Conta AI é o primeiro produto da casa: psicologia financeira com
            atendimento por IA e acompanhamento humano. Novos produtos para diferentes momentos da
            vida financeira estão a caminho.
          </p>
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-6">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">Metodologia</p>
          <h2 className="mt-3 font-display text-3xl font-bold text-ink md:text-4xl">
            Método P.A.U.S.A.
          </h2>
          <p className="mt-4 text-muted-foreground">
            Antes de mexer nos números, entendemos o que está por trás das decisões. O P.A.U.S.A. é
            o caminho que a Conta Aí percorre com você:
          </p>
        </div>
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: Eye,
              t: "Auto-observação",
              d: "Perceber o que você sente antes, durante e depois de cada decisão financeira.",
            },
            {
              icon: Search,
              t: "Avaliação de alternativas",
              d: "Olhar para as opções que existiam e entender por que uma delas venceu.",
            },
            {
              icon: Compass,
              t: "Escolhas conscientes",
              d: "Decidir com intenção, mesmo quando a resposta não é a mais fácil.",
            },
            {
              icon: Repeat,
              t: "Aprendizado contínuo",
              d: "Revisar o que funcionou e o que não funcionou, sem culpa e sem pressa.",
            },
          ].map((s) => (
            <div key={s.t} className="card-panel p-6">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-secondary text-primary">
                <s.icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 font-semibold text-ink">{s.t}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{s.d}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-6">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-primary">
              Primeira entrega
            </p>
            <h2 className="mt-3 font-display text-3xl font-bold text-ink md:text-4xl">
              Seu Mapa inicial
            </h2>
            <p className="mt-4 text-muted-foreground">
              Depois de uma conversa pelo WhatsApp, a Conta Aí monta um resumo do seu cenário
              financeiro: como entra seu dinheiro, quais são seus compromissos e qual padrão aparece
              nas decisões. É um retrato do momento — revisável e sem julgamento.
            </p>
            <Button asChild className="mt-6 rounded-full px-8">
              <a href="https://wa.me/557598805240" target="_blank" rel="noopener noreferrer">
                <MessageCircle className="mr-2 h-5 w-5" /> Gerar meu Mapa pelo WhatsApp
              </a>
            </Button>
          </div>
          <div className="card-panel p-6">
            <div className="rounded-xl border border-border bg-muted/50 p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Exemplo de Mapa inicial
              </p>
              <div className="mt-4 space-y-3 text-sm">
                <div>
                  <p className="font-medium text-ink">Renda</p>
                  <p className="text-muted-foreground">
                    Variável, com base de ~R$ 4–6 mil/mês. Pico em meses de maior demanda.
                  </p>
                </div>
                <div>
                  <p className="font-medium text-ink">Compromissos fixos</p>
                  <p className="text-muted-foreground">
                    Aluguel, duas assinaturas e uma parcela. Total estimado: ~R$ 3.200/mês.
                  </p>
                </div>
                <div>
                  <p className="font-medium text-ink">Padrão identificado</p>
                  <p className="text-muted-foreground">
                    Meses fracos tendem a gerar compras para compensar a ansiedade — o
                    arrependimento aparece depois do pagamento.
                  </p>
                </div>
                <div className="rounded-lg bg-success-soft p-3 text-success">
                  <p className="font-medium">Próximo passo sugerido</p>
                  <p>
                    Separar um valor fixo para meses fracos, combinado no dia em que o dinheiro
                    entra.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto mt-20 max-w-6xl px-6">
        <div className="card-panel grid gap-8 p-10 md:grid-cols-[1fr_auto] md:items-center">
          <div>
            <h2 className="font-display text-3xl font-bold text-ink">Criado por Viviane Pereira</h2>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              Psicóloga e economista, Viviane criou o Conta AI para unir esses dois mundos: o
              comportamento humano e as finanças. O resultado é um cuidado que olha para os números
              sem esquecer das pessoas.
            </p>
          </div>
          <Button asChild variant="secondary" className="rounded-full px-6">
            <Link to="/sobre">Conheça a história</Link>
          </Button>
        </div>
      </section>
    </SiteShell>
  );
}

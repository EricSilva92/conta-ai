import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { LayoutGrid, Users, Search, LogOut } from "@/components/chat/icons";
import { Link2, MessageCircle, QrCode, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  connectWhatsApp,
  getWhatsAppStatus,
  sendAdminWhatsAppMessage,
  sendLeadSignupLink,
} from "@/lib/whatsapp.functions";
import { Brand } from "@/components/site/Brand";
import { Timeline } from "@/components/chat/Timeline";
import { Composer } from "@/components/chat/Composer";
import { useMessages } from "@/components/chat/useMessages";
import { isAdmin, initials, timeAgo } from "@/lib/auth-helpers";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export const Route = createFileRoute("/_authenticated/painel_administrativo")({
  head: () => ({
    meta: [
      { title: "Painel administrativo — Conta AI" },
      { name: "description", content: "Painel administrativo do Conta AI." },
      { property: "og:title", content: "Painel administrativo — Conta AI" },
      { property: "og:description", content: "Acompanhe atendimentos e usuários do Conta AI." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Painel,
});

type Conversation = {
  key: string;
  id: string;
  kind: "profile" | "lead";
  full_name: string;
  email: string | null;
  whatsapp_phone: string | null;
  ai_enabled: boolean;
  last_seen_at: string;
  created_at: string;
};

type WhatsAppStatus = {
  configured: boolean;
  instanceName: string;
  state: string;
  latencyMs: number | null;
  webhookConfigured: boolean;
};

function isRecentlyActive(iso: string) {
  return Date.now() - new Date(iso).getTime() < 10 * 60 * 1000;
}

function formatDate(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(iso),
  );
}

function Painel() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [clients, setClients] = useState<Conversation[]>([]);
  const [leadMessageCounts, setLeadMessageCounts] = useState<Record<string, number>>({});
  const [convertedLeads, setConvertedLeads] = useState(0);
  const [sendingSignupLink, setSendingSignupLink] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [profileDetail, setProfileDetail] = useState<Conversation | null>(null);
  const [whatsAppStatus, setWhatsAppStatus] = useState<WhatsAppStatus | null>(null);
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [connectingWhatsApp, setConnectingWhatsApp] = useState(false);
  const [activeAdminTab, setActiveAdminTab] = useState("conversations");
  const current = clients.find((c) => c.key === selected);
  const messages = useMessages(
    current?.kind === "profile" ? current.id : null,
    current?.kind === "lead" ? current.id : null,
  );

  useEffect(() => {
    let active = true;
    isAdmin(user.id)
      .then((a) => {
        if (!active) return;
        if (!a) {
          navigate({ to: "/minha-conta" });
          return;
        }
        setAllowed(true);
      })
      .catch(() => {
        if (!active) return;
        toast.error("Não foi possível verificar seu acesso administrativo.");
        navigate({ to: "/auth" });
      });
    return () => {
      active = false;
    };
  }, [user.id, navigate]);

  async function loadClients() {
    const [profilesResult, leadsResult, convertedResult] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, full_name, email, whatsapp_phone, ai_enabled, last_seen_at, created_at")
        .neq("id", user.id)
        .order("last_seen_at", { ascending: false }),
      supabase
        .from("whatsapp_leads")
        .select("id, contact_name, phone_e164, ai_enabled, last_seen_at, created_at")
        .is("linked_profile_id", null)
        .order("last_seen_at", { ascending: false }),
      supabase
        .from("whatsapp_leads")
        .select("id", { count: "exact", head: true })
        .not("linked_profile_id", "is", null),
    ]);
    if (profilesResult.error || leadsResult.error) {
      toast.error("Não foi possível carregar os usuários.");
      return;
    }
    const profiles: Conversation[] = (profilesResult.data ?? []).map((p) => ({
      ...p,
      key: `profile:${p.id}`,
      kind: "profile",
    }));
    const leads: Conversation[] = (leadsResult.data ?? []).map((lead) => ({
      id: lead.id,
      key: `lead:${lead.id}`,
      kind: "lead",
      full_name: lead.contact_name || lead.phone_e164,
      email: null,
      whatsapp_phone: lead.phone_e164,
      ai_enabled: lead.ai_enabled,
      last_seen_at: lead.last_seen_at,
      created_at: lead.created_at,
    }));
    const contacts = [...profiles, ...leads].sort(
      (a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime(),
    );
    setClients(contacts);
    setSelected((s) => s ?? contacts[0]?.key ?? null);
    setConvertedLeads(convertedResult.count ?? 0);
    const leadIds = leads.map((l) => l.id);
    if (leadIds.length > 0) {
      const { data: msgRows } = await supabase
        .from("messages")
        .select("lead_id")
        .in("lead_id", leadIds)
        .eq("sender", "client");
      const counts: Record<string, number> = {};
      for (const row of msgRows ?? []) {
        counts[row.lead_id] = (counts[row.lead_id] ?? 0) + 1;
      }
      setLeadMessageCounts(counts);
    } else {
      setLeadMessageCounts({});
    }
  }

  useEffect(() => {
    if (!allowed) return undefined;
    loadClients();
    const ch = supabase
      .channel(`profiles-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () =>
        loadClients(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "whatsapp_leads" }, () =>
        loadClients(),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed]);

  useEffect(() => {
    if (!allowed) return undefined;
    let active = true;
    const refresh = () => {
      getWhatsAppStatus()
        .then((status) => {
          if (!active) return;
          setWhatsAppStatus(status);
          if (status.state === "open") setQrCode(null);
        })
        .catch(() => active && setWhatsAppStatus(null));
    };
    refresh();
    const timer = window.setInterval(refresh, 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [allowed]);

  const filtered = useMemo(
    () => clients.filter((c) => c.full_name.toLowerCase().includes(q.toLowerCase())),
    [clients, q],
  );
  async function toggleControl() {
    if (!current) return;
    const { error } =
      current.kind === "profile"
        ? await supabase
            .from("profiles")
            .update({ ai_enabled: !current.ai_enabled })
            .eq("id", current.id)
        : await supabase
            .from("whatsapp_leads")
            .update({ ai_enabled: !current.ai_enabled })
            .eq("id", current.id);
    if (error) {
      toast.error("Não foi possível alterar o modo de atendimento.");
      return;
    }
    setClients((cs) =>
      cs.map((c) => (c.key === current.key ? { ...c, ai_enabled: !current.ai_enabled } : c)),
    );
    toast.success(current.ai_enabled ? "Você assumiu o atendimento." : "A IA voltou a atender.");
  }

  async function sendSignupLink() {
    if (!current || current.kind !== "lead") return;
    setSendingSignupLink(true);
    try {
      await sendLeadSignupLink({ data: { leadId: current.id } });
      toast.success("Link de cadastro enviado pelo WhatsApp.");
      await loadClients();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar o link.");
    } finally {
      setSendingSignupLink(false);
    }
  }

  async function adminSend(t: string) {
    if (!current) return;
    try {
      await sendAdminWhatsAppMessage({
        data: { conversationType: current.kind, conversationId: current.id, content: t },
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível enviar a mensagem.");
    }
  }

  async function connectWhatsAppNow() {
    setConnectingWhatsApp(true);
    setQrCode(null);
    try {
      const result = await connectWhatsApp();
      if (result.qrCode) setQrCode(result.qrCode);
      if (result.state === "open") toast.success("WhatsApp já está conectado.");
      else if (!result.qrCode) toast.error("A Evolution não retornou um QR code.");
      setWhatsAppStatus(await getWhatsAppStatus());
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível conectar o WhatsApp.");
    } finally {
      setConnectingWhatsApp(false);
    }
  }

  async function logout() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  if (!allowed) return null;
  const recentlyActive = clients.filter((c) => isRecentlyActive(c.last_seen_at)).length;
  const aiEnabled = clients.filter((c) => c.ai_enabled).length;
  const humanHandling = clients.length - aiEnabled;
  const leadCount = clients.filter((c) => c.kind === "lead").length;
  const statusLabel =
    whatsAppStatus?.state === "open"
      ? "Conectado"
      : whatsAppStatus?.state === "connecting"
        ? "Conectando"
        : whatsAppStatus?.state === "not_created"
          ? "Instância ainda não criada"
          : whatsAppStatus?.state === "not_configured"
            ? "Configuração pendente"
            : whatsAppStatus
              ? "Desconectado"
              : "Verificando conexão";

  return (
    <div className="grid min-h-screen gap-4 p-4 xl:h-screen xl:grid-cols-[270px_minmax(0,1fr)] xl:gap-6 xl:p-6">
      <aside className="card-panel flex flex-col p-5">
        <div className="px-2 pb-6 pt-2">
          <Brand />
        </div>
        <nav className="space-y-1.5 text-[16px] text-ink">
          <NavItem href="#resumo" icon={LayoutGrid} label="Resumo" />
          <NavItem
            href="#clientes"
            icon={Users}
            label="Usuários"
            active={activeAdminTab === "conversations"}
            onClick={() => setActiveAdminTab("conversations")}
          />
          <NavItem
            href="#whatsapp"
            icon={MessageCircle}
            label="WhatsApp"
            active={activeAdminTab === "whatsapp"}
            onClick={() => setActiveAdminTab("whatsapp")}
          />
        </nav>
        <div className="mt-6 space-y-3 xl:mt-auto">
          <button
            onClick={toggleControl}
            disabled={!current}
            className="h-12 w-full rounded-full bg-primary text-base font-medium text-primary-foreground shadow-lg transition hover:opacity-90 disabled:opacity-50"
          >
            {current && !current.ai_enabled ? "Devolver à IA" : "Assumir Controle"}
          </button>
          <button
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <LogOut className="h-4 w-4" /> Sair
          </button>
        </div>
      </aside>

      <main className="grid gap-4 xl:min-h-0 xl:grid-rows-[auto_auto_minmax(0,1fr)] xl:gap-6">
        <header className="card-panel flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <label className="flex h-12 w-full max-w-md items-center gap-3 rounded-xl border border-input px-4 text-muted-foreground">
            <Search className="h-5 w-5" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar..."
              className="flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground"
            />
          </label>
          <div className="flex items-center gap-3">
            <span className="text-sm text-muted-foreground">Equipe administrativa</span>
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-brand text-sm font-bold text-primary-foreground">
              {initials((user.user_metadata?.["full_name"] as string) || user.email || "Admin")}
            </span>
          </div>
        </header>

        <section id="resumo" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          <MetricCard
            label="Usuários cadastrados"
            value={clients.length - leadCount}
            detail="Contas de usuários"
          />
          <MetricCard label="Leads WhatsApp" value={leadCount} detail="Ainda sem cadastro" />
          <MetricCard
            label="Cadastros via WhatsApp"
            value={convertedLeads}
            detail="Leads que criaram conta"
          />
          <MetricCard
            label="Atividade recente"
            value={recentlyActive}
            detail="Ativos nos últimos 10 minutos"
          />
          <MetricCard label="Atendimento por IA" value={aiEnabled} detail="IA habilitada" />
          <MetricCard label="Atendimento humano" value={humanHandling} detail="IA pausada" />
        </section>

        <Tabs
          value={activeAdminTab}
          onValueChange={setActiveAdminTab}
          className="flex min-h-0 flex-col"
        >
          <TabsList className="h-auto w-fit gap-1">
            <TabsTrigger value="conversations">Usuários e conversas</TabsTrigger>
            <TabsTrigger value="whatsapp">Conectar WhatsApp</TabsTrigger>
          </TabsList>
          <TabsContent
            value="conversations"
            className="mt-4 grid min-h-[680px] flex-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:mt-0 xl:min-h-0 xl:gap-6"
          >
            <section id="clientes" className="card-panel flex min-h-0 flex-col p-4">
              <h2 className="px-3 pt-3 text-2xl font-bold text-ink">Usuários</h2>
              <p className="px-3 pb-3 pt-2 text-sm text-muted-foreground">
                Selecione uma conversa ou abra o perfil.
              </p>
              <div className="space-y-1 overflow-y-auto">
                {filtered.length === 0 && (
                  <p className="px-3 text-sm text-muted-foreground">Nenhum usuário encontrado.</p>
                )}
                {filtered.map((c) => {
                  const active = isRecentlyActive(c.last_seen_at);
                  return (
                    <div
                      key={c.key}
                      className={cn(
                        "flex items-center gap-3 rounded-2xl border-2 border-transparent p-3 transition",
                        c.key === selected ? "border-primary/60 bg-secondary" : "hover:bg-muted",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelected(c.key)}
                        aria-label={`Abrir conversa com ${c.full_name}`}
                        className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent text-base font-bold text-primary"
                      >
                        {initials(c.full_name)}
                        {active && (
                          <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-card bg-success" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => setProfileDetail(c)}
                          className="block max-w-full truncate text-left font-semibold text-ink hover:text-primary"
                        >
                          {c.full_name}
                        </button>
                        {c.kind === "lead" && (
                          <span className="text-xs font-medium text-primary">Lead WhatsApp</span>
                        )}
                        {(c.kind === "lead" || !c.ai_enabled) && (
                          <span className="mt-0.5 flex flex-wrap gap-1">
                            {c.kind === "lead" && (leadMessageCounts[c.id] ?? 0) >= 3 && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                lead quente
                              </span>
                            )}
                            {!c.ai_enabled && (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                                atendimento humano
                              </span>
                            )}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelected(c.key)}
                          className="block text-left text-xs text-muted-foreground"
                        >
                          <span className={active ? "text-success" : ""}>
                            {active ? "Atividade recente" : "Última atividade"}
                          </span>
                          {" · "}
                          {timeAgo(c.last_seen_at)}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="card-panel flex min-h-0 flex-col">
              {current ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 px-6 pb-4 pt-6">
                    <div>
                      <h2 className="text-2xl font-bold text-ink">
                        Atendimento: {current.full_name}
                      </h2>
                      {current.kind === "lead" && (
                        <p className="mt-1 text-sm text-muted-foreground">
                          Lead · {current.whatsapp_phone}
                        </p>
                      )}
                      <span className="mt-2 inline-flex items-center gap-2 rounded-lg bg-muted px-3 py-1 text-ink">
                        <span
                          className={cn(
                            "h-2.5 w-2.5 rounded-full",
                            current.ai_enabled ? "bg-success" : "bg-brand-orange",
                          )}
                        />
                        {current.ai_enabled ? "Atendimento por IA" : "Atendimento humano"}
                      </span>
                      {current.kind === "lead" && (
                        <button
                          type="button"
                          onClick={sendSignupLink}
                          disabled={sendingSignupLink || current.ai_enabled}
                          title={
                            current.ai_enabled
                              ? "Assuma o atendimento para enviar o link"
                              : "Gera um link de cadastro e envia pelo WhatsApp"
                          }
                          className="ml-2 inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1 text-xs font-medium text-ink transition hover:bg-muted disabled:opacity-50"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          {sendingSignupLink ? "Enviando..." : "Link de cadastro"}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col border-t border-border">
                    <Timeline messages={messages} clientName={current.full_name} />
                  </div>
                  <Composer
                    onSend={adminSend}
                    disabled={current.ai_enabled}
                    placeholder={
                      current.ai_enabled
                        ? "Assuma o atendimento para responder"
                        : "Digite uma mensagem..."
                    }
                  />
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center text-muted-foreground">
                  Selecione um cliente
                </div>
              )}
            </section>
          </TabsContent>
          <TabsContent
            value="whatsapp"
            className="mt-4 flex min-h-0 flex-1 items-start justify-center xl:mt-0"
          >
            <section id="whatsapp" className="card-panel w-full max-w-3xl p-6 sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-5">
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 rounded-full",
                        whatsAppStatus?.state === "open" ? "bg-success" : "bg-brand-orange",
                      )}
                    />
                    <h2 className="text-xl font-bold text-ink">WhatsApp · {statusLabel}</h2>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Instância: {whatsAppStatus?.instanceName || "conta-ai"}
                    {whatsAppStatus?.latencyMs !== null && whatsAppStatus?.latencyMs !== undefined
                      ? ` · API ${whatsAppStatus.latencyMs} ms`
                      : ""}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    A latência mede o tempo de resposta da API, não a qualidade do sinal móvel.
                    {!whatsAppStatus?.webhookConfigured &&
                      " O webhook do n8n ainda não foi configurado."}
                  </p>
                  {whatsAppStatus && !whatsAppStatus.configured && (
                    <p className="mt-3 text-sm text-destructive">
                      A conexão ainda não está configurada. A equipe técnica precisa cadastrar
                      EVOLUTION_API_URL e EVOLUTION_API_KEY nas variáveis privadas da Netlify.
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={connectWhatsAppNow}
                  disabled={
                    connectingWhatsApp ||
                    !whatsAppStatus?.configured ||
                    whatsAppStatus.state === "open"
                  }
                  className="flex h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground shadow transition hover:opacity-90 disabled:opacity-50"
                >
                  {connectingWhatsApp ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <QrCode className="h-4 w-4" />
                  )}
                  {connectingWhatsApp
                    ? "Gerando QR code..."
                    : whatsAppStatus?.state === "open"
                      ? "WhatsApp conectado"
                      : qrCode
                        ? "Atualizar QR code"
                        : "Gerar QR code"}
                </button>
              </div>
              {whatsAppStatus?.state === "open" ? (
                <p className="mt-8 rounded-xl bg-secondary p-4 text-sm font-medium text-ink">
                  O WhatsApp da Conta AI está conectado. Se a conexão cair, esta aba permitirá gerar
                  um novo QR code.
                </p>
              ) : qrCode ? (
                <div className="mt-8 grid gap-6 border-t border-border pt-6 sm:grid-cols-[auto_1fr] sm:items-center">
                  <img
                    src={qrCode.startsWith("data:") ? qrCode : `data:image/png;base64,${qrCode}`}
                    alt="QR code temporário para conectar o WhatsApp da Conta AI"
                    className="mx-auto h-64 w-64 rounded-xl border border-border bg-white p-2"
                  />
                  <div>
                    <h3 className="font-semibold text-ink">Conecte o WhatsApp da Viviane</h3>
                    <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
                      <li>Abra o WhatsApp no celular que será usado pela Conta AI.</li>
                      <li>Toque em Menu ou Configurações e depois em Aparelhos conectados.</li>
                      <li>Toque em Conectar aparelho e escaneie este QR code.</li>
                    </ol>
                    <p className="mt-4 text-xs text-muted-foreground">
                      O código é temporário. Se expirar, clique em “Atualizar QR code”.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-8 rounded-xl bg-secondary p-5 text-sm text-muted-foreground">
                  <p className="font-medium text-ink">
                    Gere um QR code para conectar o WhatsApp usado pela Conta AI.
                  </p>
                  <p className="mt-2">
                    O número será conectado à instância{" "}
                    <span className="font-medium text-ink">
                      {whatsAppStatus?.instanceName || "conta-ai"}
                    </span>
                    . A conexão é feita pelo celular da Viviane e pode ser removida pelo próprio
                    WhatsApp em “Aparelhos conectados”.
                  </p>
                </div>
              )}
            </section>
          </TabsContent>
        </Tabs>
      </main>
      <Dialog
        open={profileDetail !== null}
        onOpenChange={(open) => !open && setProfileDetail(null)}
      >
        <DialogContent>
          {profileDetail && (
            <>
              <DialogHeader>
                <DialogTitle>Informações do usuário</DialogTitle>
                <DialogDescription>
                  Dados cadastrais e situação atual do atendimento.
                </DialogDescription>
              </DialogHeader>
              <h3 className="text-xl font-semibold text-ink">{profileDetail.full_name}</h3>
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">E-mail</dt>
                  <dd className="mt-1 break-all font-medium text-ink">
                    {profileDetail.email || "Não informado"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">WhatsApp</dt>
                  <dd className="mt-1 font-medium text-ink">
                    {profileDetail.whatsapp_phone || "Não vinculado"}
                  </dd>
                </div>
                {profileDetail.kind === "lead" && (
                  <div>
                    <dt className="text-muted-foreground">Situação</dt>
                    <dd className="mt-1 font-medium text-ink">Lead aguardando cadastro</dd>
                  </div>
                )}
                <div>
                  <dt className="text-muted-foreground">
                    {profileDetail.kind === "lead" ? "Início da conversa" : "Cadastro"}
                  </dt>
                  <dd className="mt-1 font-medium text-ink">
                    {formatDate(profileDetail.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Última atividade</dt>
                  <dd className="mt-1 font-medium text-ink">
                    {formatDate(profileDetail.last_seen_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Atendimento</dt>
                  <dd className="mt-1 font-medium text-ink">
                    {profileDetail.ai_enabled ? "IA" : "Humano"}
                  </dd>
                </div>
              </dl>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MetricCard({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="card-panel p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-bold text-ink">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function NavItem({
  href,
  icon: Icon,
  label,
  active,
  onClick,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  active?: boolean;
  onClick?: () => void;
}) {
  return (
    <a
      href={href}
      onClick={onClick}
      className={cn(
        "flex items-center gap-4 rounded-xl px-4 py-3.5",
        active ? "bg-secondary" : "hover:bg-muted",
      )}
    >
      <Icon className="h-5 w-5" /> {label}
    </a>
  );
}

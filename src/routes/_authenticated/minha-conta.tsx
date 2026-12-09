import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Copy, Download, LogOut, Map as MapIcon } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Brand } from "@/components/site/Brand";
import { Button } from "@/components/ui/button";
import { Timeline } from "@/components/chat/Timeline";
import { Composer } from "@/components/chat/Composer";
import { useMessages } from "@/components/chat/useMessages";
import { sendClientMessage } from "@/lib/chat.functions";
import { isAdmin } from "@/lib/auth-helpers";

export const Route = createFileRoute("/_authenticated/minha-conta")({
  head: () => ({
    meta: [
      { title: "Meu atendimento — Conta AI" },
      { name: "description", content: "Converse com a assistente Conta AI." },
      { property: "og:title", content: "Meu atendimento — Conta AI" },
      { property: "og:description", content: "Converse com a assistente Conta AI." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MinhaConta,
});

function MinhaConta() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const send = useServerFn(sendClientMessage);
  const messages = useMessages(user.id);
  const [name, setName] = useState("");
  const [typing, setTyping] = useState(false);

  const mapaMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m && m.sender !== "client" && /mapa/i.test(m.content)) return m;
    }
    return null;
  }, [messages]);

  function exportConversation() {
    const lines = messages.map((m) => {
      const who =
        m.sender === "client"
          ? name || "Você"
          : m.sender === "admin"
            ? "Equipe Conta AI"
            : "Conta Aí";
      return `[${new Date(m.created_at).toLocaleString("pt-BR")}] ${who}: ${m.content}`;
    });
    const blob = new Blob([`Conversa Conta AI — ${name}\n\n${lines.join("\n\n")}`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "conversa-conta-ai.txt";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyMapa() {
    if (!mapaMessage) return;
    try {
      await navigator.clipboard.writeText(mapaMessage.content);
      toast.success("Mapa copiado para a área de transferência.");
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto manualmente.");
    }
  }

  useEffect(() => {
    isAdmin(user.id).then((a) => {
      if (a) navigate({ to: "/painel_administrativo" });
    });
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .single()
      .then(({ data }) => setName(data?.full_name ?? ""));
  }, [user.id, navigate]);

  async function logout() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="mx-auto flex h-screen max-w-4xl flex-col gap-5 p-5">
      <header className="card-panel flex items-center justify-between px-6 py-4">
        <Brand size="sm" />
        <div className="flex items-center gap-2">
          {messages.length > 0 && (
            <Button variant="ghost" size="sm" onClick={exportConversation}>
              <Download className="mr-2 h-4 w-4" /> Exportar conversa
            </Button>
          )}
          <Button variant="ghost" onClick={logout}>
            <LogOut className="mr-2 h-4 w-4" /> Sair
          </Button>
        </div>
      </header>
      <section className="card-panel flex min-h-0 flex-1 flex-col">
        <div className="border-b border-border px-7 py-5">
          <h1 className="text-2xl font-bold text-ink">
            Olá{name ? `, ${name.split(" ")[0]}` : ""}!
          </h1>
          <p className="text-sm text-muted-foreground">
            {messages.length > 0
              ? "Sua conversa continua de onde você parou — inclusive o que foi falado no WhatsApp."
              : "Conte como está sua relação com o dinheiro hoje."}
          </p>
        </div>
        {mapaMessage && (
          <div className="mx-7 mt-4 rounded-xl border border-primary/30 bg-secondary/60 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                <MapIcon className="h-4 w-4 text-primary" /> Seu Mapa inicial
              </p>
              <Button variant="outline" size="sm" onClick={copyMapa} className="rounded-full">
                <Copy className="mr-1.5 h-3.5 w-3.5" /> Copiar
              </Button>
            </div>
            <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-sm text-muted-foreground">
              {mapaMessage.content}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Um retrato do momento, revisável — não é um diagnóstico.
            </p>
          </div>
        )}
        <Timeline messages={messages} clientName={name || "Você"} typing={typing} />
        <Composer
          disabled={typing}
          onSend={async (t) => {
            setTyping(true);
            try {
              await send({ data: { content: t } });
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Erro ao enviar.");
            } finally {
              setTyping(false);
            }
          }}
        />
      </section>
    </div>
  );
}

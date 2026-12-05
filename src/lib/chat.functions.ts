import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getAgentInstructions } from "@/lib/agent-prompt";

async function generateN8nReply(
  userId: string,
  history: { role: "user" | "assistant"; content: string }[],
) {
  const url = process.env["N8N_CHAT_WEBHOOK_URL"];
  const secret = process.env["N8N_WEBHOOK_SECRET"];
  if (!url || !secret) throw new Error("Integração com o agente n8n incompleta.");

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-conta-ai-secret": secret,
    },
    body: JSON.stringify({
      userId,
      channel: "web",
      instructions: getAgentInstructions("web"),
      history,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    console.error(`n8n chat webhook failed [${response.status}]`);
    throw new Error("A assistente não conseguiu responder agora.");
  }
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("reply" in body) || typeof body.reply !== "string") {
    throw new Error("O agente n8n retornou uma resposta inválida.");
  }
  return body.reply.trim();
}

export const sendClientMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { content: string }) => {
    const content = String(input?.content ?? "").trim();
    if (!content || content.length > 2000) throw new Error("Mensagem inválida.");
    return { content };
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error: activityError } = await supabase
      .from("profiles")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", userId);
    if (activityError) throw new Error("Não foi possível atualizar sua atividade.");

    const { error } = await supabase
      .from("messages")
      .insert({ client_id: userId, sender: "client", content: data.content });
    if (error) throw new Error(error.message);

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("ai_enabled")
      .eq("id", userId)
      .single();
    if (profileError) throw new Error("Não foi possível verificar o atendimento.");
    if (!profile?.ai_enabled) return { replied: false };

    const { data: msgs, error: messagesError } = await supabase
      .from("messages")
      .select("sender, content")
      .eq("client_id", userId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (messagesError) throw new Error("Não foi possível carregar o histórico da conversa.");
    const history = (msgs ?? []).reverse().map((m) => ({
      role: (m.sender === "client" ? "user" : "assistant") as "user" | "assistant",
      content: m.content,
    }));
    const reply = await generateN8nReply(userId, history);
    if (!reply) return { replied: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: savedMessage, error: saveError } = await supabaseAdmin
      .from("messages")
      .insert({ client_id: userId, sender: "ai", content: reply })
      .select("id")
      .maybeSingle();
    if (saveError) throw new Error("Não foi possível salvar a resposta da assistente.");
    return { replied: savedMessage !== null };
  });

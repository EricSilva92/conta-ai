import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

type EvolutionConfig = {
  baseUrl: string;
  apiKey: string;
  instanceName: string;
  webhookUrl: string | null;
};

function getEvolutionConfig(): EvolutionConfig | null {
  const baseUrl = process.env["EVOLUTION_API_URL"]?.replace(/\/+$/, "");
  const apiKey = process.env["EVOLUTION_API_KEY"];
  if (!baseUrl || !apiKey) return null;

  return {
    baseUrl,
    apiKey,
    instanceName: process.env["EVOLUTION_INSTANCE_NAME"] || "conta-ai",
    webhookUrl: process.env["EVOLUTION_WEBHOOK_URL"] || null,
  };
}

async function assertAdmin(context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { data, error } = await context.supabase.rpc("has_role", {
    _user_id: context.userId,
    _role: "admin",
  });
  if (error || data !== true) throw new Error("Acesso restrito à equipe administrativa.");
}

async function evolutionRequest(
  config: EvolutionConfig,
  path: string,
  init?: RequestInit,
): Promise<{ response: Response; data: Record<string, unknown> }> {
  const response = await fetch(`${config.baseUrl}${path}`, {
    ...init,
    headers: {
      apikey: config.apiKey,
      "Content-Type": "application/json",
      ...init?.headers,
    },
    signal: AbortSignal.timeout(12_000),
  });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = {};
    }
  }
  return { response, data };
}

function stateFrom(data: Record<string, unknown>) {
  const instance = data["instance"];
  if (instance && typeof instance === "object") {
    const state = (instance as Record<string, unknown>)["state"];
    if (typeof state === "string") return state.toLowerCase();
    const status = (instance as Record<string, unknown>)["status"];
    if (typeof status === "string") return status.toLowerCase();
  }
  const state = data["state"] ?? data["status"];
  return typeof state === "string" ? state.toLowerCase() : "unknown";
}

function providerErrorMessage(data: Record<string, unknown>) {
  const message = data["message"] ?? data["error"];
  const value = Array.isArray(message)
    ? message.filter((part): part is string => typeof part === "string").join("; ")
    : message;
  if (typeof value !== "string" || !value.trim()) return null;
  return value
    .replace(/[\r\n\t]+/g, " ")
    .replace(/(bearer\s+)[^\s,;]+/gi, "$1[redacted]")
    .replace(/((?:api[-_ ]?key|token|password)\s*[:=]\s*)["']?[^"',\s}]+/gi, "$1[redacted]")
    .slice(0, 240);
}

export const getWhatsAppStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const config = getEvolutionConfig();
    if (!config) {
      return {
        configured: false,
        instanceName: process.env["EVOLUTION_INSTANCE_NAME"] || "conta-ai",
        state: "not_configured",
        latencyMs: null,
        webhookConfigured: Boolean(process.env["EVOLUTION_WEBHOOK_URL"]),
      };
    }

    const start = Date.now();
    const { response, data } = await evolutionRequest(
      config,
      `/instance/connectionState/${encodeURIComponent(config.instanceName)}`,
    );
    const latencyMs = Date.now() - start;
    if (response.status === 404) {
      return {
        configured: true,
        instanceName: config.instanceName,
        state: "not_created",
        latencyMs,
        webhookConfigured: Boolean(config.webhookUrl),
      };
    }
    if (!response.ok) {
      console.error(`Evolution status request failed [${response.status}]`);
      throw new Error("Não foi possível consultar a conexão do WhatsApp.");
    }

    return {
      configured: true,
      instanceName: config.instanceName,
      state: stateFrom(data),
      latencyMs,
      webhookConfigured: Boolean(config.webhookUrl),
    };
  });

export const connectWhatsApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context);
    const config = getEvolutionConfig();
    if (!config) {
      throw new Error("Configure EVOLUTION_API_URL e EVOLUTION_API_KEY no ambiente do servidor.");
    }

    const instancePath = `/instance/connectionState/${encodeURIComponent(config.instanceName)}`;
    const current = await evolutionRequest(config, instancePath);
    if (current.response.status === 404) {
      const webhook = config.webhookUrl
        ? {
            url: config.webhookUrl,
            byEvents: false,
            base64: false,
            events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
          }
        : undefined;
      const createBody = {
        instanceName: config.instanceName,
        integration: "WHATSAPP-BAILEYS",
        qrcode: true,
        ...(webhook ? { webhook } : {}),
      };
      const created = await evolutionRequest(config, "/instance/create", {
        method: "POST",
        body: JSON.stringify(createBody),
      });
      if (!created.response.ok) {
        const detail = providerErrorMessage(created.data);
        console.error(
          `Evolution instance creation failed [${created.response.status}]${detail ? `: ${detail}` : ""}`,
        );
        throw new Error(
          `A Evolution recusou a criação da instância (HTTP ${created.response.status}).${
            detail ? ` ${detail}` : " Verifique a chave de API e os logs da Evolution."
          }`,
        );
      }
    } else if (!current.response.ok) {
      console.error(`Evolution status request failed [${current.response.status}]`);
      throw new Error("Não foi possível consultar a instância do WhatsApp.");
    } else if (stateFrom(current.data) === "open") {
      return { state: "open", qrCode: null, instanceName: config.instanceName };
    }

    const { response, data } = await evolutionRequest(
      config,
      `/instance/connect/${encodeURIComponent(config.instanceName)}`,
    );
    if (!response.ok) {
      console.error(`Evolution QR request failed [${response.status}]`);
      throw new Error("Não foi possível gerar o QR code do WhatsApp.");
    }

    const qr = data["qrcode"];
    const qrObject = qr && typeof qr === "object" ? (qr as Record<string, unknown>) : null;
    const rawQr = data["base64"] ?? qrObject?.["base64"] ?? data["qr"];
    const qrCode = typeof rawQr === "string" ? rawQr : null;
    return {
      state: stateFrom(data),
      qrCode,
      instanceName: config.instanceName,
    };
  });

export const sendLeadSignupLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { leadId: string }) => {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input?.leadId ?? "")
    ) {
      throw new Error("Lead inválido.");
    }
    return { leadId: input.leadId };
  })
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: lead, error: leadError } = await supabaseAdmin
      .from("whatsapp_leads")
      .select("id, phone_e164, contact_name, linked_profile_id")
      .eq("id", data.leadId)
      .maybeSingle();
    if (leadError || !lead) throw new Error("Não foi possível localizar o lead.");
    if (lead.linked_profile_id) throw new Error("Este lead já possui conta vinculada.");

    const { data: token, error: tokenError } = await supabaseAdmin.rpc(
      "create_whatsapp_signup_token",
      { _phone_e164: lead.phone_e164, _contact_name: lead.contact_name },
    );
    if (tokenError || !token) throw new Error("Não foi possível gerar o link de cadastro.");

    const appUrl = process.env["APP_PUBLIC_URL"] || "https://usecontaai.tec.br";
    const signupUrl = new URL("/auth", appUrl);
    signupUrl.searchParams.set("token", token);
    const firstName = lead.contact_name?.trim().split(/\s+/)[0];
    const text = `Oi${firstName ? `, ${firstName}` : ""}! Aqui é a Conta Aí. Para continuar seu acompanhamento e guardar todo o nosso histórico, crie sua conta gratuita por aqui: ${signupUrl.toString()}`;

    const webhookUrl = process.env["N8N_SEND_MESSAGE_WEBHOOK_URL"];
    const webhookSecret = process.env["N8N_WEBHOOK_SECRET"];
    if (webhookUrl && webhookSecret) {
      const sendResponse = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-conta-ai-secret": webhookSecret },
        body: JSON.stringify({ phone: lead.phone_e164, text }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!sendResponse.ok) {
        console.error(`n8n WhatsApp send failed [${sendResponse.status}]`);
        throw new Error("Não foi possível enviar o link pelo WhatsApp.");
      }
    }

    const { error: saveError } = await supabaseAdmin.from("messages").insert({
      lead_id: lead.id,
      sender: "admin",
      content: text,
    });
    if (saveError) {
      console.error("Could not save signup link message", saveError);
      throw new Error("O link foi gerado, mas não foi possível salvar no histórico.");
    }
    return { sent: true };
  });

export const sendAdminWhatsAppMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { conversationType: "profile" | "lead"; conversationId: string; content: string }) => {
      const content = String(input?.content ?? "").trim();
      if (
        !["profile", "lead"].includes(input?.conversationType) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          input?.conversationId ?? "",
        ) ||
        !content ||
        content.length > 2000
      ) {
        throw new Error("Mensagem inválida.");
      }
      return {
        conversationType: input.conversationType,
        conversationId: input.conversationId,
        content,
      };
    },
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: contact, error: contactError } =
      data.conversationType === "profile"
        ? await supabaseAdmin
            .from("profiles")
            .select("whatsapp_phone")
            .eq("id", data.conversationId)
            .maybeSingle()
        : await supabaseAdmin
            .from("whatsapp_leads")
            .select("phone_e164")
            .eq("id", data.conversationId)
            .maybeSingle();

    if (contactError || !contact) throw new Error("Não foi possível localizar o contato.");
    const phone = "phone_e164" in contact ? contact.phone_e164 : contact.whatsapp_phone;
    const owner =
      data.conversationType === "profile"
        ? { client_id: data.conversationId, lead_id: null }
        : { client_id: null, lead_id: data.conversationId };

    if (phone) {
      const webhookUrl = process.env["N8N_SEND_MESSAGE_WEBHOOK_URL"];
      const webhookSecret = process.env["N8N_WEBHOOK_SECRET"];
      if (!webhookUrl || !webhookSecret) {
        throw new Error("O envio pelo WhatsApp ainda não está configurado.");
      }
      const sendResponse = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-conta-ai-secret": webhookSecret,
        },
        body: JSON.stringify({ phone, text: data.content }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!sendResponse.ok) {
        console.error(`n8n WhatsApp send failed [${sendResponse.status}]`);
        throw new Error("O n8n não conseguiu enviar a mensagem pelo WhatsApp.");
      }
    }

    const { error } = await supabaseAdmin.from("messages").insert({
      ...owner,
      sender: "admin",
      content: data.content,
    });
    if (error) {
      console.error("Could not save admin message after WhatsApp send", error);
      throw new Error("A mensagem foi enviada, mas não foi possível salvar o histórico.");
    }
  });

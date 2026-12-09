import { Buffer } from "node:buffer";
import { timingSafeEqual } from "node:crypto";
import { getAgentInstructions } from "../../src/lib/agent-prompt";
import { supabaseAdmin } from "../../src/integrations/supabase/client.server";

type BridgeAction =
  | {
      action: "ingest";
      phone: string;
      content: string;
      providerMessageId?: string;
      contactName?: string;
    }
  | { action: "context"; clientId?: string; leadId?: string }
  | { action: "tail"; clientId?: string; leadId?: string }
  | { action: "create_signup_link"; phone: string; contactName?: string }
  | { action: "save_reply"; clientId?: string; leadId?: string; content: string };

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function matchesSecret(received: string | null, expected: string | undefined) {
  if (!received || !expected) return false;
  const receivedBytes = Buffer.from(received);
  const expectedBytes = Buffer.from(expected);
  return (
    receivedBytes.length === expectedBytes.length && timingSafeEqual(receivedBytes, expectedBytes)
  );
}

function isPhone(value: unknown): value is string {
  return typeof value === "string" && /^\+[1-9][0-9]{7,14}$/.test(value);
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function isBridgeAction(value: unknown): value is BridgeAction {
  if (!value || typeof value !== "object" || !("action" in value)) return false;
  const body = value as Record<string, unknown>;
  switch (body["action"]) {
    case "ingest":
      return (
        isPhone(body["phone"]) &&
        typeof body["content"] === "string" &&
        body["content"].trim().length > 0 &&
        body["content"].length <= 4000 &&
        (body["providerMessageId"] === undefined ||
          (typeof body["providerMessageId"] === "string" &&
            body["providerMessageId"].length <= 200)) &&
        (body["contactName"] === undefined || typeof body["contactName"] === "string")
      );
    case "context":
    case "tail":
      return (
        (body["clientId"] === undefined || isUuid(body["clientId"])) &&
        (body["leadId"] === undefined || isUuid(body["leadId"])) &&
        Boolean(body["clientId"]) !== Boolean(body["leadId"])
      );
    case "create_signup_link":
      return (
        isPhone(body["phone"]) &&
        (body["contactName"] === undefined || typeof body["contactName"] === "string")
      );
    case "save_reply":
      return (
        (body["clientId"] === undefined || isUuid(body["clientId"])) &&
        (body["leadId"] === undefined || isUuid(body["leadId"])) &&
        Boolean(body["clientId"]) !== Boolean(body["leadId"]) &&
        typeof body["content"] === "string" &&
        body["content"].trim().length > 0 &&
        body["content"].length <= 4000
      );
    default:
      return false;
  }
}

export default async function handler(request: Request) {
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
  if (!matchesSecret(request.headers.get("x-conta-ai-secret"), process.env["N8N_WEBHOOK_SECRET"])) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const rawBody = await request.text();
  if (rawBody.length > 16_000) return jsonResponse({ error: "Payload too large" }, 413);

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "Invalid JSON" }, 400);
  }
  if (!isBridgeAction(payload)) return jsonResponse({ error: "Invalid request" }, 400);

  try {
    switch (payload.action) {
      case "ingest": {
        const { data, error } = await supabaseAdmin.rpc("ingest_whatsapp_message", {
          _phone_e164: payload.phone,
          _content: payload.content,
          _provider_message_id: payload.providerMessageId ?? null,
          _contact_name: payload.contactName ?? null,
        });
        if (error) throw error;
        return jsonResponse({ conversation: data?.[0] ?? null });
      }
      case "context":
      case "tail": {
        const { data, error } = await supabaseAdmin.rpc("get_whatsapp_context", {
          _client_id: payload.clientId ?? null,
          _lead_id: payload.leadId ?? null,
        });
        if (error) throw error;
        if (payload.action === "context") {
          return jsonResponse({
            context: data,
            instructions: getAgentInstructions("whatsapp"),
          });
        }
        const ownerColumn = payload.clientId ? "client_id" : "lead_id";
        const ownerId = payload.clientId ?? payload.leadId;
        const { data: lastMessage, error: tailError } = await supabaseAdmin
          .from("messages")
          .select("sender, provider_message_id, created_at")
          .eq(ownerColumn, ownerId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (tailError) throw tailError;
        return jsonResponse({
          context: data,
          instructions: getAgentInstructions("whatsapp"),
          lastMessage: lastMessage
            ? {
                sender: lastMessage.sender,
                providerMessageId: lastMessage.provider_message_id,
                createdAt: lastMessage.created_at,
              }
            : null,
        });
      }
      case "create_signup_link": {
        const { data: token, error } = await supabaseAdmin.rpc("create_whatsapp_signup_token", {
          _phone_e164: payload.phone,
          _contact_name: payload.contactName ?? null,
        });
        if (error) throw error;
        const appUrl = process.env["APP_PUBLIC_URL"] || "https://finstress.netlify.app";
        const signupUrl = new URL("/auth", appUrl);
        signupUrl.searchParams.set("token", token);
        return jsonResponse({ signupUrl: signupUrl.toString() });
      }
      case "save_reply": {
        const { data, error } = await supabaseAdmin
          .from("messages")
          .insert({
            client_id: payload.clientId ?? null,
            lead_id: payload.leadId ?? null,
            sender: "ai",
            content: payload.content,
          })
          .select("id")
          .maybeSingle();
        if (error) throw error;
        return jsonResponse({ saved: data !== null, messageId: data?.id ?? null });
      }
    }
  } catch (error) {
    console.error(
      "n8n bridge operation failed",
      error instanceof Error ? error.message : "unknown",
    );
    return jsonResponse({ error: "The requested operation could not be completed" }, 502);
  }
}

import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type Msg = {
  id: string;
  client_id: string | null;
  lead_id: string | null;
  sender: string;
  content: string;
  created_at: string;
};

export function useMessages(clientId: string | null, leadId: string | null = null) {
  const [messages, setMessages] = useState<Msg[]>([]);
  useEffect(() => {
    const conversationId = clientId ?? leadId;
    const ownerColumn = clientId ? "client_id" : "lead_id";
    if (!conversationId) {
      setMessages([]);
      return;
    }
    let active = true;
    supabase
      .from("messages")
      .select("*")
      .eq(ownerColumn, conversationId)
      .order("created_at")
      .then(({ data }) => active && setMessages(data ?? []));
    const ch = supabase
      .channel(`msgs-${conversationId}-${Math.random().toString(36).slice(2)}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `${ownerColumn}=eq.${conversationId}`,
        },
        (p) => {
          const m = p.new as Msg;
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
        },
      )
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(ch);
    };
  }, [clientId, leadId]);
  return messages;
}

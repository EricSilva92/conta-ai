create extension if not exists pgcrypto with schema extensions;
--> statement-breakpoint
alter table public.profiles add column whatsapp_phone text;
--> statement-breakpoint
create unique index profiles_whatsapp_phone_key
  on public.profiles (whatsapp_phone)
  where whatsapp_phone is not null;
--> statement-breakpoint
create table public.whatsapp_leads (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null unique check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  contact_name text,
  ai_enabled boolean not null default true,
  linked_profile_id uuid unique references public.profiles(id) on delete set null,
  signup_token_hash text,
  signup_token_expires_at timestamptz,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
--> statement-breakpoint
alter table public.whatsapp_leads enable row level security;
--> statement-breakpoint
grant select, update on public.whatsapp_leads to authenticated;
--> statement-breakpoint
grant all on public.whatsapp_leads to service_role;
--> statement-breakpoint
create policy "admins manage WhatsApp leads"
  on public.whatsapp_leads for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));
--> statement-breakpoint
alter publication supabase_realtime add table public.whatsapp_leads;
--> statement-breakpoint
alter table public.messages alter column client_id drop not null;
--> statement-breakpoint
alter table public.messages add column lead_id uuid references public.whatsapp_leads(id) on delete cascade;
--> statement-breakpoint
alter table public.messages add column provider_message_id text;
--> statement-breakpoint
alter table public.messages add constraint messages_exactly_one_owner
  check ((client_id is not null and lead_id is null) or (client_id is null and lead_id is not null));
--> statement-breakpoint
create unique index messages_provider_message_id_key
  on public.messages (provider_message_id)
  where provider_message_id is not null;
--> statement-breakpoint
create index messages_lead_id_created_at_idx on public.messages (lead_id, created_at);
--> statement-breakpoint
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null
    and not public.has_role(auth.uid(), 'admin')
    and (
      new.id is distinct from old.id
      or new.full_name is distinct from old.full_name
      or new.email is distinct from old.email
      or new.ai_enabled is distinct from old.ai_enabled
      or new.stress_level is distinct from old.stress_level
      or new.whatsapp_phone is distinct from old.whatsapp_phone
      or new.created_at is distinct from old.created_at
    )
  then
    raise exception 'Users may only update their own activity timestamp'
      using errcode = '42501';
  end if;

  return new;
end;
$$;
--> statement-breakpoint
create or replace function public.allow_ai_reply_if_enabled()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  enabled boolean;
begin
  if new.sender <> 'ai' then
    return new;
  end if;

  if new.client_id is not null then
    select ai_enabled into enabled
    from public.profiles
    where id = new.client_id
    for update;
  else
    select ai_enabled into enabled
    from public.whatsapp_leads
    where id = new.lead_id
    for update;
  end if;

  if not coalesce(enabled, false) then
    return null;
  end if;

  return new;
end;
$$;
--> statement-breakpoint
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, extensions
as $$
declare
  link_token text;
  linked_lead_id uuid;
  linked_phone text;
  linked_ai_enabled boolean;
begin
  link_token := new.raw_user_meta_data->>'whatsapp_signup_token';

  if link_token is not null and length(link_token) > 0 then
    select id, phone_e164, ai_enabled into linked_lead_id, linked_phone, linked_ai_enabled
    from public.whatsapp_leads
    where signup_token_hash = encode(extensions.digest(link_token, 'sha256'), 'hex')
      and signup_token_expires_at > now()
      and linked_profile_id is null
    for update;

    if linked_lead_id is null then
      raise exception 'Invalid or expired WhatsApp signup link';
    end if;
  end if;

  insert into public.profiles (id, full_name, email, whatsapp_phone, ai_enabled)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.email,
    linked_phone,
    coalesce(linked_ai_enabled, true)
  );
  insert into public.user_roles (user_id, role) values (new.id, 'user');

  if linked_lead_id is not null then
    update public.whatsapp_leads
    set linked_profile_id = new.id,
        signup_token_hash = null,
        signup_token_expires_at = null
    where id = linked_lead_id and linked_profile_id is null;

    if not found then
      raise exception 'WhatsApp conversation has already been linked';
    end if;

    update public.messages
    set client_id = new.id, lead_id = null
    where lead_id = linked_lead_id;
  end if;

  return new;
end;
$$;
--> statement-breakpoint
create or replace function public.create_whatsapp_signup_token(
  _phone_e164 text,
  _contact_name text default null
)
returns text language plpgsql security definer set search_path = public, extensions
as $$
declare
  raw_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if _phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Phone number must use E.164 format';
  end if;

  if exists (select 1 from public.profiles where whatsapp_phone = _phone_e164) then
    raise exception 'Phone number is already linked to an account';
  end if;

  insert into public.whatsapp_leads (
    phone_e164, contact_name, signup_token_hash, signup_token_expires_at, last_seen_at
  )
  values (
    _phone_e164,
    nullif(trim(_contact_name), ''),
    encode(extensions.digest(raw_token, 'sha256'), 'hex'),
    now() + interval '24 hours',
    now()
  )
  on conflict (phone_e164) do update
  set contact_name = coalesce(excluded.contact_name, public.whatsapp_leads.contact_name),
      signup_token_hash = excluded.signup_token_hash,
      signup_token_expires_at = excluded.signup_token_expires_at,
      last_seen_at = now()
  where public.whatsapp_leads.linked_profile_id is null;

  if not found then
    raise exception 'WhatsApp conversation is already linked to an account';
  end if;

  return raw_token;
end;
$$;
--> statement-breakpoint
revoke all on function public.create_whatsapp_signup_token(text, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.create_whatsapp_signup_token(text, text) to service_role;
--> statement-breakpoint
create or replace function public.ingest_whatsapp_message(
  _phone_e164 text,
  _content text,
  _provider_message_id text default null,
  _contact_name text default null
)
returns table (client_id uuid, lead_id uuid, ai_enabled boolean, inserted boolean)
language plpgsql security definer set search_path = public
as $$
declare
  matched_profile public.profiles%rowtype;
  matched_lead public.whatsapp_leads%rowtype;
  inserted_message_id uuid;
begin
  if _phone_e164 !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Phone number must use E.164 format';
  end if;
  if length(trim(_content)) = 0 or length(_content) > 4000 then
    raise exception 'Message content is invalid';
  end if;

  select * into matched_profile
  from public.profiles
  where whatsapp_phone = _phone_e164;

  if found then
    update public.profiles set last_seen_at = now() where id = matched_profile.id;
    insert into public.messages (client_id, sender, content, provider_message_id)
    values (matched_profile.id, 'client', _content, nullif(_provider_message_id, ''))
    on conflict (provider_message_id) where provider_message_id is not null do nothing
    returning id into inserted_message_id;
    return query select matched_profile.id, null::uuid, matched_profile.ai_enabled, inserted_message_id is not null;
    return;
  end if;

  insert into public.whatsapp_leads (phone_e164, contact_name, last_seen_at)
  values (_phone_e164, nullif(trim(_contact_name), ''), now())
  on conflict (phone_e164) do update
    set contact_name = coalesce(excluded.contact_name, public.whatsapp_leads.contact_name),
        last_seen_at = now()
  returning * into matched_lead;

  insert into public.messages (lead_id, sender, content, provider_message_id)
  values (matched_lead.id, 'client', _content, nullif(_provider_message_id, ''))
  on conflict (provider_message_id) where provider_message_id is not null do nothing
  returning id into inserted_message_id;
  return query select null::uuid, matched_lead.id, matched_lead.ai_enabled, inserted_message_id is not null;
end;
$$;
--> statement-breakpoint
revoke all on function public.ingest_whatsapp_message(text, text, text, text) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.ingest_whatsapp_message(text, text, text, text) to service_role;
--> statement-breakpoint
create or replace function public.get_whatsapp_context(
  _client_id uuid default null,
  _lead_id uuid default null
)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  conversation jsonb;
begin
  if (_client_id is null) = (_lead_id is null) then
    raise exception 'Exactly one conversation owner is required';
  end if;

  if _client_id is not null then
    select jsonb_build_object(
      'client_id', p.id,
      'lead_id', null,
      'phone', p.whatsapp_phone,
      'contact_name', p.full_name,
      'ai_enabled', p.ai_enabled,
      'messages', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'role', case when recent.sender = 'client' then 'user' else 'assistant' end,
            'content', recent.content
          ) order by recent.created_at
        )
        from (
          select sender, content, created_at
          from public.messages
          where client_id = p.id
          order by created_at desc
          limit 20
        ) recent
      ), '[]'::jsonb)
    )
    into conversation
    from public.profiles p
    where p.id = _client_id;
  else
    select jsonb_build_object(
      'client_id', null,
      'lead_id', l.id,
      'phone', l.phone_e164,
      'contact_name', l.contact_name,
      'ai_enabled', l.ai_enabled,
      'messages', coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'role', case when recent.sender = 'client' then 'user' else 'assistant' end,
            'content', recent.content
          ) order by recent.created_at
        )
        from (
          select sender, content, created_at
          from public.messages
          where lead_id = l.id
          order by created_at desc
          limit 20
        ) recent
      ), '[]'::jsonb)
    )
    into conversation
    from public.whatsapp_leads l
    where l.id = _lead_id;
  end if;

  if conversation is null then
    raise exception 'WhatsApp conversation not found';
  end if;
  return conversation;
end;
$$;
--> statement-breakpoint
revoke all on function public.get_whatsapp_context(uuid, uuid) from public, anon, authenticated;
--> statement-breakpoint
grant execute on function public.get_whatsapp_context(uuid, uuid) to service_role;

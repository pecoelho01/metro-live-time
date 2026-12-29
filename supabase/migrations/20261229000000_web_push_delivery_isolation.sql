-- A reserva, a espera e a ordem dos alertas passam a ser por destinatário.
-- Uma entrega está pendente enquanto delivered_at, invalidated_at e failed_at forem null.
alter table public.web_push_deliveries
  add column next_attempt_at timestamptz not null default now(),
  add column claim_token uuid;

alter table public.web_push_subscriptions
  add column last_failure_at timestamptz;

-- Uma execução em curso tem de conseguir registar os resultados sem que o envio se repita.
update public.web_push_deliveries deliveries
  set claim_token = outbox.claim_token,
      next_attempt_at = outbox.claimed_at + interval '300 seconds'
  from public.web_push_outbox outbox
  where outbox.id = deliveries.notification_id
    and outbox.processed_at is null
    and outbox.claim_token is not null
    and outbox.claimed_at is not null
    and deliveries.delivered_at is null
    and deliveries.invalidated_at is null
    and deliveries.failed_at is null;

-- Prioridade pelo resultado mais recente do destinatário: 0 com sucesso, 1 sem histórico, 2 nos restantes casos.
create function public.web_push_delivery_level(last_success_at timestamptz, last_failure_at timestamptz)
returns integer
language sql
immutable
as $$
  select case
    when last_success_at is not null and (last_failure_at is null or last_success_at > last_failure_at) then 0
    when last_success_at is null and last_failure_at is null then 1
    else 2
  end;
$$;

revoke all on function public.web_push_delivery_level(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.web_push_delivery_level(timestamptz, timestamptz) to service_role;

-- Uma entrega está pronta quando a espera terminou e não há um alerta anterior da linha por entregar ao mesmo destinatário.
-- A ordem é calculada numa só leitura das entregas pendentes, para o custo não crescer com o quadrado dos destinatários.
create function public.web_push_ready_deliveries()
returns table (notification_id bigint, installation_id text, attempts integer, level integer)
language sql
stable
set search_path = public
as $$
  select pending.notification_id,
    pending.installation_id,
    pending.attempts,
    public.web_push_delivery_level(subscriptions.last_success_at, subscriptions.last_failure_at)
  from (
    select deliveries.*,
      min(outbox.id) over (partition by deliveries.installation_id, outbox.network, outbox.line) as first_notification_id
    from public.web_push_outbox outbox
    inner join public.web_push_deliveries deliveries on deliveries.notification_id = outbox.id
    where outbox.processed_at is null
      and deliveries.delivered_at is null
      and deliveries.invalidated_at is null
      and deliveries.failed_at is null
  ) pending
  inner join public.web_push_subscriptions subscriptions on subscriptions.installation_id = pending.installation_id
  where pending.notification_id = pending.first_notification_id
    and pending.next_attempt_at <= now();
$$;

revoke all on function public.web_push_ready_deliveries() from public, anon, authenticated;
grant execute on function public.web_push_ready_deliveries() to service_role;

create or replace function public.claim_web_push_notification_event(
  notification_claim_token uuid,
  notification_lease_seconds integer default 300
)
returns table (
  id bigint,
  network text,
  line text,
  event text,
  status_text text,
  observed_at timestamptz,
  recipients jsonb
)
language plpgsql
security definer
set search_path = public
as $$
declare
  claimed_event public.web_push_outbox%rowtype;
  reserved_recipients jsonb;
  locked_ids bigint[];
begin
  if notification_claim_token is null
    or notification_lease_seconds is null
    or notification_lease_seconds < 30
    or notification_lease_seconds > 900 then
    raise exception 'Invalid web push notification claim';
  end if;

  update public.web_push_outbox outbox
    set processed_at = now(),
        last_error = 'Notification expired before web push dispatch'
    where outbox.processed_at is null
      and outbox.observed_at < now() - interval '1 hour';

  update public.web_push_subscriptions subscriptions
    set enabled = false,
        invalidated_at = now(),
        updated_at = now()
    where subscriptions.enabled
      and subscriptions.invalidated_at is null
      and subscriptions.expiration_time is not null
      and subscriptions.expiration_time <= now();

  -- O evento é bloqueado antes das entregas, pela mesma ordem que no registo dos resultados.
  select coalesce(array_agg(locked.id), '{}') into locked_ids
    from (
      select outbox.id
      from public.web_push_outbox outbox
      where outbox.processed_at is null
      order by outbox.id
      for update skip locked
    ) locked;

  -- Todos os eventos recebem os destinatários antes da escolha, que depende do nível deles.
  insert into public.web_push_deliveries (notification_id, installation_id)
    select outbox.id, subscriptions.installation_id
    from public.web_push_outbox outbox
    inner join public.web_push_subscriptions subscriptions
      on subscriptions.network = outbox.network
      and outbox.line = any(subscriptions.selected_lines)
    where outbox.id = any(locked_ids)
      and not outbox.recipients_initialized
      and subscriptions.enabled
      and subscriptions.invalidated_at is null
      and (subscriptions.expiration_time is null or subscriptions.expiration_time > now())
  on conflict do nothing;

  update public.web_push_outbox outbox
    set recipients_initialized = true
    where outbox.id = any(locked_ids)
      and not outbox.recipients_initialized;

  update public.web_push_deliveries deliveries
    set invalidated_at = now(),
        claim_token = null,
        last_error = 'Push subscription is no longer eligible',
        updated_at = now()
    from public.web_push_outbox outbox, public.web_push_subscriptions subscriptions
    where outbox.id = deliveries.notification_id
      and subscriptions.installation_id = deliveries.installation_id
      and outbox.id = any(locked_ids)
      and outbox.processed_at is null
      and deliveries.delivered_at is null
      and deliveries.invalidated_at is null
      and deliveries.failed_at is null
      and not (
        subscriptions.enabled
        and subscriptions.invalidated_at is null
        and (subscriptions.expiration_time is null or subscriptions.expiration_time > now())
        and subscriptions.network = outbox.network
        and outbox.line = any(subscriptions.selected_lines)
      );

  update public.web_push_outbox outbox
    set processed_at = now(),
        claimed_at = null,
        claim_token = null
    where outbox.id = any(locked_ids)
      and outbox.processed_at is null
      and not exists (
        select 1
        from public.web_push_deliveries deliveries
        where deliveries.notification_id = outbox.id
          and deliveries.delivered_at is null
          and deliveries.invalidated_at is null
          and deliveries.failed_at is null
      );

  with ready_events as (
    select distinct on (ready.notification_id) ready.notification_id, ready.level, ready.attempts
    from public.web_push_ready_deliveries() ready
    order by ready.notification_id, ready.level, ready.attempts
  )
  select outbox.* into claimed_event
    from public.web_push_outbox outbox
    inner join ready_events on ready_events.notification_id = outbox.id
    where outbox.id = any(locked_ids)
      and outbox.processed_at is null
      and outbox.attempts < 10000
      and not exists (
        select 1
        from public.web_push_outbox earlier_outbox
        where earlier_outbox.network = outbox.network
          and earlier_outbox.line = outbox.line
          and earlier_outbox.id < outbox.id
          and earlier_outbox.processed_at is null
          and not earlier_outbox.recipients_initialized
      )
    order by ready_events.level, ready_events.attempts, outbox.id
    limit 1;

  if not found then
    return;
  end if;

  with ready as (
    select subscriptions.*, ready_deliveries.attempts, ready_deliveries.level
    from public.web_push_ready_deliveries() ready_deliveries
    inner join public.web_push_subscriptions subscriptions
      on subscriptions.installation_id = ready_deliveries.installation_id
    where ready_deliveries.notification_id = claimed_event.id
  ),
  -- Cada reserva junta apenas destinatários do mesmo nível, para uns não atrasarem os outros.
  selected as (
    select ready.*, row_number() over (order by ready.attempts, ready.created_at, ready.installation_id) as position
    from ready
    where ready.level = (select min(level) from ready)
    order by position
    limit 100
  ),
  -- A condição é repetida no update para que outra execução simultânea não reserve as mesmas entregas.
  reserved as (
    update public.web_push_deliveries deliveries
      set claim_token = notification_claim_token,
          next_attempt_at = now() + make_interval(secs => notification_lease_seconds),
          updated_at = now()
      from selected
      where deliveries.notification_id = claimed_event.id
        and deliveries.installation_id = selected.installation_id
        and deliveries.delivered_at is null
        and deliveries.invalidated_at is null
        and deliveries.failed_at is null
        and deliveries.next_attempt_at <= now()
      returning deliveries.installation_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'installation_id', selected.installation_id,
      'endpoint', selected.endpoint,
      'p256dh', selected.p256dh,
      'auth', selected.auth,
      'expiration_time', selected.expiration_time
    ) order by selected.position), '[]'::jsonb) into reserved_recipients
    from selected
    inner join reserved on reserved.installation_id = selected.installation_id;

  update public.web_push_outbox outbox
    set claimed_at = now(),
        claim_token = notification_claim_token,
        attempts = outbox.attempts + 1
    where outbox.id = claimed_event.id;

  return query
    select claimed_event.id,
      claimed_event.network,
      claimed_event.line,
      claimed_event.event,
      claimed_event.status_text,
      claimed_event.observed_at,
      reserved_recipients;
end;
$$;

drop function public.record_web_push_notification_delivery_result(bigint, uuid, text[], text[], text[], text);

create function public.record_web_push_notification_delivery_result(
  notification_id bigint,
  notification_claim_token uuid,
  notification_successful_installation_ids text[],
  notification_invalid_installation_ids text[],
  notification_temporary_installation_ids text[],
  notification_error text default null,
  notification_rejected_installation_ids text[] default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  supplied_installation_ids text[];
begin
  supplied_installation_ids := notification_successful_installation_ids
    || notification_invalid_installation_ids
    || notification_temporary_installation_ids
    || coalesce(notification_rejected_installation_ids, '{}'::text[]);

  if notification_claim_token is null
    or notification_successful_installation_ids is null
    or notification_invalid_installation_ids is null
    or notification_temporary_installation_ids is null
    or cardinality(supplied_installation_ids) <> (
      select count(distinct installation_id) from unnest(supplied_installation_ids) installation_id
    ) then
    raise exception 'Invalid web push notification delivery result';
  end if;

  perform 1
    from public.web_push_outbox outbox
    where outbox.id = notification_id
    for update;

  if not found then
    return;
  end if;

  -- A ordem fixa evita bloqueios cruzados entre registos simultâneos de eventos diferentes.
  perform 1
    from public.web_push_subscriptions subscriptions
    where subscriptions.installation_id = any(supplied_installation_ids)
    order by subscriptions.installation_id
    for no key update;

  -- Só contam as entregas ainda reservadas por esta execução; as restantes são ignoradas.
  with delivered as (
    update public.web_push_deliveries deliveries
      set delivered_at = now(),
          attempts = deliveries.attempts + 1,
          claim_token = null,
          last_error = null,
          updated_at = now()
      where deliveries.notification_id = record_web_push_notification_delivery_result.notification_id
        and deliveries.installation_id = any(notification_successful_installation_ids)
        and deliveries.claim_token = notification_claim_token
        and deliveries.delivered_at is null
        and deliveries.invalidated_at is null
        and deliveries.failed_at is null
      returning deliveries.installation_id
  )
  update public.web_push_subscriptions subscriptions
    set last_success_at = now(), updated_at = now()
    from delivered
    where subscriptions.installation_id = delivered.installation_id;

  with expired as (
    update public.web_push_deliveries deliveries
      set invalidated_at = now(),
          attempts = deliveries.attempts + 1,
          claim_token = null,
          last_error = 'Push subscription expired',
          updated_at = now()
      where deliveries.notification_id = record_web_push_notification_delivery_result.notification_id
        and deliveries.installation_id = any(notification_invalid_installation_ids)
        and deliveries.claim_token = notification_claim_token
        and deliveries.delivered_at is null
        and deliveries.invalidated_at is null
        and deliveries.failed_at is null
      returning deliveries.installation_id
  )
  update public.web_push_subscriptions subscriptions
    set enabled = false, invalidated_at = now(), updated_at = now()
    from expired
    where subscriptions.installation_id = expired.installation_id;

  with rejected as (
    update public.web_push_deliveries deliveries
      set failed_at = now(),
          attempts = deliveries.attempts + 1,
          claim_token = null,
          last_error = left(coalesce(notification_error, 'Rejected web push request'), 500),
          updated_at = now()
      where deliveries.notification_id = record_web_push_notification_delivery_result.notification_id
        and deliveries.installation_id = any(notification_rejected_installation_ids)
        and deliveries.claim_token = notification_claim_token
        and deliveries.delivered_at is null
        and deliveries.invalidated_at is null
        and deliveries.failed_at is null
      returning deliveries.installation_id
  )
  update public.web_push_subscriptions subscriptions
    set last_failure_at = now(), updated_at = now()
    from rejected
    where subscriptions.installation_id = rejected.installation_id;

  -- Esperas de 1, 2, 4, 8 e depois 10 minutos; a oitava falha é definitiva.
  with postponed as (
    update public.web_push_deliveries deliveries
      set attempts = deliveries.attempts + 1,
          failed_at = case when deliveries.attempts + 1 >= 8 then now() else null end,
          next_attempt_at = case
            when deliveries.attempts + 1 >= 8 then deliveries.next_attempt_at
            else now() + make_interval(mins => least(power(2, deliveries.attempts), 10)::integer)
          end,
          claim_token = null,
          last_error = left(coalesce(notification_error, 'Temporary web push failure'), 500),
          updated_at = now()
      where deliveries.notification_id = record_web_push_notification_delivery_result.notification_id
        and deliveries.installation_id = any(notification_temporary_installation_ids)
        and deliveries.claim_token = notification_claim_token
        and deliveries.delivered_at is null
        and deliveries.invalidated_at is null
        and deliveries.failed_at is null
      returning deliveries.installation_id
  )
  update public.web_push_subscriptions subscriptions
    set last_failure_at = now(), updated_at = now()
    from postponed
    where subscriptions.installation_id = postponed.installation_id;

  update public.web_push_outbox outbox
    set last_error = left(notification_error, 500)
    where outbox.id = record_web_push_notification_delivery_result.notification_id;

  update public.web_push_outbox outbox
    set processed_at = coalesce(outbox.processed_at, now()),
        claimed_at = null,
        claim_token = null
    where outbox.id = record_web_push_notification_delivery_result.notification_id
      and not exists (
        select 1
        from public.web_push_deliveries deliveries
        where deliveries.notification_id = outbox.id
          and deliveries.delivered_at is null
          and deliveries.invalidated_at is null
          and deliveries.failed_at is null
      );
end;
$$;

revoke all on function public.record_web_push_notification_delivery_result(bigint, uuid, text[], text[], text[], text, text[]) from public, anon, authenticated;

grant execute on function public.record_web_push_notification_delivery_result(bigint, uuid, text[], text[], text[], text, text[]) to service_role;

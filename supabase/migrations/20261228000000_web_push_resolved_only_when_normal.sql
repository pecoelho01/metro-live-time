-- A normalização só é anunciada quando o estado volta a "ok", e não quando a linha deixa apenas de estar interrompida.
-- O último evento da linha na outbox indica se ainda falta anunciá-la.
create or replace function public.enqueue_web_push_notification_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  notification_event text;
  last_event text;
begin
  if tg_op = 'INSERT' and new.interrupted then
    notification_event := 'problem_started';
  elsif tg_op = 'UPDATE' and not old.interrupted and new.interrupted then
    notification_event := 'problem_started';
  elsif tg_op = 'UPDATE' and not new.interrupted and lower(trim(new.status_text)) = 'ok' then
    select outbox.event into last_event
      from public.web_push_outbox outbox
      where outbox.network = 'lisboa' and outbox.line = new.line
      order by outbox.id desc
      limit 1;

    if last_event = 'problem_started' then
      notification_event := 'problem_resolved';
    end if;
  end if;

  if notification_event is not null then
    insert into public.web_push_outbox (
      network,
      line,
      event,
      status_text,
      observed_at
    ) values (
      'lisboa',
      new.line,
      notification_event,
      new.status_text,
      new.last_observed_at
    )
    on conflict (network, line, event, observed_at) do nothing;
  end if;

  return new;
end;
$$;

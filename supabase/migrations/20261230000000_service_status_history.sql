-- Cada fonte tem no máximo uma medição por intervalo de 5 minutos; a hora é sempre a da base de dados.
create table public.service_status_checks (
  service_id text not null check (service_id in ('waiting-times', 'line-status', 'elevators')),
  slot_at timestamptz not null
    check (slot_at = date_bin('5 minutes', slot_at, timestamptz '2000-01-01 00:00:00+00')),
  checked_at timestamptz not null,
  status text not null check (status in ('operational', 'degraded', 'outage')),
  latency_ms integer not null check (latency_ms between 0 and 120000),
  error_type text check (error_type in (
    'timeout', 'network_error', 'http_error', 'invalid_response', 'empty_response', 'partial_data', 'stale_data'
  )),
  primary key (service_id, slot_at),
  check (checked_at >= slot_at and checked_at < slot_at + interval '5 minutes'),
  check ((status = 'operational') = (error_type is null))
);

alter table public.service_status_checks enable row level security;
-- O acesso é feito só pelas funções abaixo.
revoke all on table public.service_status_checks from public, anon, authenticated, service_role;

create function public.record_service_status_checks(measurements jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  recorded_count integer;
begin
  if jsonb_typeof(measurements) is distinct from 'array' then
    raise exception 'Measurements must be an array';
  end if;

  insert into public.service_status_checks (service_id, slot_at, checked_at, status, latency_ms, error_type)
  select measurement.service_id,
    date_bin('5 minutes', now(), timestamptz '2000-01-01 00:00:00+00'),
    now(),
    measurement.status,
    measurement.latency_ms,
    measurement.error_type
  from jsonb_to_recordset(measurements)
    as measurement(service_id text, status text, latency_ms integer, error_type text)
  on conflict (service_id, slot_at) do nothing;

  get diagnostics recorded_count = row_count;
  return recorded_count;
end;
$$;

-- Duas falhas seguidas abrem um incidente; mais de 15 minutos sem medições quebram a sequência.
create function public.get_service_status_summary()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with settings as (
    select local_day.today,
      (local_day.today - 89)::timestamp at time zone 'Europe/Lisbon' as window_start,
      interval '15 minutes' as maximum_gap,
      -- A medição só é gravada depois de feita, por isso a comparação com now() tem esta folga.
      interval '1 minute' as measurement_allowance
    from (select (now() at time zone 'Europe/Lisbon')::date as today) local_day
  ),
  sequenced as (
    select checks.*,
      lag(status) over service_checks as previous_status,
      lag(slot_at) over service_checks as previous_slot_at,
      lead(slot_at) over service_checks as next_slot_at,
      lead(checked_at) over service_checks as next_checked_at
    from public.service_status_checks checks
    window service_checks as (partition by service_id order by slot_at)
  ),
  numbered as (
    select sequenced.*,
      count(*) filter (
        where status = 'operational'
          or previous_status is null
          or previous_status = 'operational'
          or slot_at - previous_slot_at > settings.maximum_gap
      ) over (partition by service_id order by slot_at) as run_number
    from sequenced cross join settings
  ),
  incidents as (
    select service_id,
      run_number,
      min(slot_at) as first_slot_at,
      min(checked_at) as started_at,
      max(slot_at) as last_slot_at,
      max(checked_at) as last_failure_at,
      bool_or(status = 'outage') as has_outage,
      (array_agg(next_slot_at order by slot_at desc))[1] as next_slot_at,
      (array_agg(next_checked_at order by slot_at desc))[1] as next_checked_at
    from numbered
    where status <> 'operational'
    group by service_id, run_number
    having count(*) >= 2
  ),
  dated_incidents as (
    select service_id, first_slot_at, started_at, has_outage,
      case
        when next_slot_at - last_slot_at > settings.maximum_gap then last_failure_at
        when next_slot_at is null and now() - last_slot_at > settings.maximum_gap + settings.measurement_allowance
          then last_failure_at
        else next_checked_at
      end as ended_at
    from incidents cross join settings
  ),
  recent_incidents as (
    select dated_incidents.*
    from dated_incidents cross join settings
    where ended_at is null or ended_at >= settings.window_start
    order by (ended_at is null) desc, started_at desc, service_id
    limit 50
  ),
  days as (
    select numbered.service_id,
      (numbered.slot_at at time zone 'Europe/Lisbon')::date as day,
      count(*) as total,
      count(*) filter (where numbered.status = 'outage') as outages,
      bool_or(incidents.run_number is not null and numbered.status = 'outage') as has_confirmed_outage,
      bool_or(incidents.run_number is not null and numbered.status = 'degraded') as has_confirmed_degradation
    from numbered
    cross join settings
    left join incidents using (service_id, run_number)
    where numbered.slot_at >= settings.window_start
    group by numbered.service_id, day
  ),
  latest as (
    select distinct on (service_id) service_id, status, checked_at,
      now() - slot_at <= settings.maximum_gap + settings.measurement_allowance as is_recent
    from public.service_status_checks cross join settings
    order by service_id, slot_at desc
  )
  select jsonb_build_object(
    'today', (select today from settings),
    'latest', coalesce((select jsonb_agg(to_jsonb(latest)) from latest), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(to_jsonb(days)) from days), '[]'::jsonb),
    'incidents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', service_id || '-' || extract(epoch from first_slot_at)::bigint,
        'service_id', service_id,
        'status', case when has_outage then 'outage' else 'degraded' end,
        'started_at', started_at,
        'ended_at', ended_at
      ) order by started_at desc, service_id)
      from recent_incidents
    ), '[]'::jsonb)
  );
$$;

-- Guarda mais um dia do que o resumo, para não cortar incidentes no limite da janela.
create function public.delete_expired_service_status_checks()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.service_status_checks
  where slot_at < ((now() at time zone 'Europe/Lisbon')::date - 90)::timestamp at time zone 'Europe/Lisbon';
$$;

revoke all on function public.record_service_status_checks(jsonb) from public, anon, authenticated;
revoke all on function public.get_service_status_summary() from public, anon, authenticated;
revoke all on function public.delete_expired_service_status_checks() from public, anon, authenticated, service_role;
grant execute on function public.record_service_status_checks(jsonb) to service_role;
grant execute on function public.get_service_status_summary() to service_role;

-- Sem o segredo no Vault, a consulta não devolve linhas e nenhum pedido é enviado.
-- O timeout fica acima do maxDuration da rota (30 s), para registar a resposta mesmo no pior caso.
select cron.schedule(
  'check-service-status',
  '*/5 * * * *',
  $job$
    select net.http_post(
      url := 'https://metro-live-time.vercel.app/api/service-status/check',
      headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', decrypted_secret),
      body := jsonb_build_object('scheduled_at', now()),
      timeout_milliseconds := 35000
    ) as request_id
    from vault.decrypted_secrets
    where name = 'service_status_cron_secret'
  $job$
);

select cron.schedule(
  'cleanup-service-status-checks',
  '27 4 * * *',
  $job$ select public.delete_expired_service_status_checks() $job$
);

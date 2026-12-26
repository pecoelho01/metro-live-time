-- O pg_cron não limpa cron.job_run_details e o monitor acrescenta uma linha por minuto.
-- A RLS dessa tabela só deixa cada role apagar as próprias linhas, por isso este job tem
-- de pertencer ao mesmo role que o job monitor-metro-interruptions.
select cron.schedule(
  'cleanup-cron-job-run-details',
  '17 4 * * *',
  $job$
    delete from cron.job_run_details
    where coalesce(end_time, start_time) < now() - interval '7 days'
  $job$
);

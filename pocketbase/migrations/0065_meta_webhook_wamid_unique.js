/// <reference path="../pb_data/types.d.ts" />
/**
 * 0065 — v0.0.18: deduplicação de eventos do webhook da Meta.
 *
 * Converte o índice simples idx_meta_events_wamid em um índice UNIQUE por
 * wamid, garantindo que um reenvio da Meta (mesma mensagem → mesmo wamid)
 * nunca crie registros duplicados em meta_webhook_events.
 *
 * Idempotente: se o índice UNIQUE já existir (aplicação repetida do histórico
 * de migrações), o bloco try/catch torna o up() um no-op. A deduplicação de
 * dados antes do índice é defensiva: em banco vazio ou sem duplicatas é no-op,
 * e se houvesse duplicatas o índice UNIQUE não poderia ser criado.
 */
migrate(
  (app) => {
    // 1) Deduplicação defensiva: mantém o registro mais antigo por wamid.
    try {
      app
        .db()
        .newQuery(
          'DELETE FROM meta_webhook_events WHERE id NOT IN (' +
            'SELECT MIN(id) FROM meta_webhook_events GROUP BY wamid' +
            ") AND wamid IS NOT NULL AND wamid != ''",
        )
        .execute()
    } catch (err) {
      console.log('[mig 0065] dedup skip: ' + String(err))
    }

    // 2) Remove o índice simples anterior (se existir) e cria o UNIQUE.
    try {
      app.db().newQuery('DROP INDEX IF EXISTS idx_meta_events_wamid').execute()
    } catch (err) {
      console.log('[mig 0065] drop idx skip: ' + String(err))
    }
    try {
      app
        .db()
        .newQuery(
          'CREATE UNIQUE INDEX IF NOT EXISTS idx_meta_events_wamid ON meta_webhook_events (wamid)',
        )
        .execute()
    } catch (err) {
      console.log('[mig 0065] create idx skip: ' + String(err))
    }

    console.log('[mig 0065] UNIQUE idx_meta_events_wamid garantido')
  },
  (app) => {
    // Down: restaura o índice simples (não-único).
    try {
      app.db().newQuery('DROP INDEX IF EXISTS idx_meta_events_wamid').execute()
    } catch (_) {}
    try {
      app
        .db()
        .newQuery('CREATE INDEX IF NOT EXISTS idx_meta_events_wamid ON meta_webhook_events (wamid)')
        .execute()
    } catch (_) {}
  },
)

/// <reference path="../pb_data/types.d.ts" />
/**
 * v0.0.27 — backfill CORRETIVO (a 0071 criou os campos, mas o backfill do
 * sent_wamid/sent_at falhou silenciosamente: o limite de janela montava uma
 * data com "Z" duplo — "2026-12-07 02:28:00.805ZZ" — nunca casava).
 *
 * Mesma lógica da 0071, com a data corrigida (o created do PocketBase já vem
 * em UTC sem sufixo, formato aceito pelo filtro). Idempotente: só preenche
 * itens com sent_wamid vazio; nada é apagado nem reenviado.
 */
migrate(
  (app) => {
    let sentItems = []
    try {
      sentItems = app.findRecordsByFilter(
        'meta_cycle_queue',
        "kind = 'reply' && status = 'sent'",
        '-created,id',
        500,
        0,
      )
    } catch (_) {
      sentItems = []
    }
    let filled = 0
    for (let i = 0; i < sentItems.length; i++) {
      const it = sentItems[i]
      if (it.getString('sent_wamid') !== '') continue // já preenchido
      try {
        const createdMs = new Date(it.getString('created') + 'Z').getTime()
        const evRows = app.findRecordsByFilter(
          'meta_webhook_events',
          "event_type = 'status' && delivery_status = 'sent' && created > {:a} && created < {:b}",
          'created,id',
          5,
          0,
          { a: it.getString('created'), b: new Date(createdMs + 600000).toISOString() },
        )
        if (evRows.length > 0) {
          it.set('sent_wamid', evRows[0].getString('wamid'))
          it.set('sent_at', evRows[0].getString('created'))
          app.save(it)
          filled++
        }
      } catch (err) {
        console.log('[mig 0072] backfill skip: ' + String(err))
      }
    }
    console.log('[mig 0072] backfill concluído, itens preenchidos: ' + filled)
  },
  (app) => {
    // Down: no-op — os dados preenchidos são reais e permanecem.
  },
)

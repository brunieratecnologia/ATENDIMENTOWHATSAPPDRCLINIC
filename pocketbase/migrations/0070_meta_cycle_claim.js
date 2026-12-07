/// <reference path="../pb_data/types.d.ts" />
/**
 * v0.0.25a — migração mínima de CLAIM da fila meta_cycle_queue.
 *
 * A migração "0070_meta_cycle_metrics" da rodada anterior (autodate com
 * onCreate:false/onUpdate:false e claimed_at/claim_expires) NUNCA foi aplicada
 * (nenhum registro em _migrations; a v0.0.24 publicada não a inclui) — foi
 * descartada. O processamento imediato (v0.0.25a) não a exige: os instantes
 * recebido/enfileirado/encaminhado/callback/enviado ficam em created/updated
 * (autodate do sistema, sempre preenchidos) e nos campos do payload; as
 * durações de cada etapa são logadas SEM dados sensíveis (só milissegundos).
 *
 * O que a v0.0.25a precisa é de UM campo: claim_ticket, texto aleatório que
 * identifica quem fez o claim atômico (webhook, callback ou cron). Ele é a
 * ÚNICA garantia de idempotência contra processamento/envio duplicado quando
 * o disparo imediato e o cron correm juntos:
 *
 *   UPDATE meta_cycle_queue SET status='processing', claim_ticket={:t}
 *   WHERE id={:id} AND status='queued' AND (claim_ticket IS NULL OR claim_ticket='')
 *
 * SQLite garante atomicidade: exatamente um corredor vê changes=1 e executa
 * o processamento. O ticket anterior só é sobrescrito por quem obteve
 * changes=1. Cron e disparo imediato usam a MESMA primitiva.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('meta_cycle_queue')
    if (col.fields.getByName('claim_ticket')) return // idempotente
    col.fields.add(new TextField({ name: 'claim_ticket', max: 64 }))
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('meta_cycle_queue')
      if (col.fields.getByName('claim_ticket')) col.fields.removeByName('claim_ticket')
      app.save(col)
    } catch (_) {}
  },
)

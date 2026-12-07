/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0067 (v0.0.19) — coleção da fila persistente do ciclo automático
 * (Meta Cloud API + Maestro).
 *
 * meta_cycle_queue guarda cada item transitório do ciclo:
 *   kind = 'inbound' → mensagem de texto recebida do remetente autorizado
 *                      (payload = {text, received_at, wa_to})
 *   kind = 'reply'   → resposta do Maestro a ser enviada pela Graph API
 *                      (payload = {to: 'HASH:<sha256>', text, wamid, request_id})
 *
 * O texto transitório vive SOMENTE aqui e é apagado 24h após created pelo cron
 * do processador (TTL). Nenhum texto de mensagem é gravado em log ou em outra
 * coleção. O número real (wa_to) também só vive aqui.
 */
migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('meta_cycle_queue')
    } catch (_) {
      col = null
    }
    if (col !== null) return // idempotente

    col = new Collection({
      name: 'meta_cycle_queue',
      type: 'base',
      // Nenhuma regra para clientes: a fila é manipulada apenas por hooks/cron.
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'kind', type: 'text', max: 20 }, // inbound | reply
        { name: 'wamid', type: 'text', max: 128 },
        { name: 'sender_phone_hash', type: 'text', max: 64 },
        { name: 'payload', type: 'json', maxSize: 2000000 },
        { name: 'status', type: 'text', max: 20 }, // queued | forwarded | sent | error
        { name: 'attempts', type: 'number', onlyInt: true },
        { name: 'last_error', type: 'text', max: 1000 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_cycle_queue_kind_status ON meta_cycle_queue (kind, status)',
        'CREATE INDEX idx_cycle_queue_created ON meta_cycle_queue (created)',
        'CREATE INDEX idx_cycle_queue_hash ON meta_cycle_queue (sender_phone_hash)',
      ],
    })
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('meta_cycle_queue')
      app.delete(col)
    } catch (_) {}
  },
)

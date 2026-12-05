/// <reference path="../pb_data/types.d.ts" />
/**
 * 0055: coleção meta_webhook_events — registro de RECEBIMENTO de eventos da
 * Cloud API oficial da Meta (etapa 1). Armazena SOMENTE metadados:
 * wamid, tipo de evento, status, hash do remetente e contagens.
 * Nunca armazena conteúdo de mensagem (text.body) nem telefone em claro.
 */
migrate(
  (app) => {
    if (app.hasTable('meta_webhook_events')) {
      // Idempotente: nada a fazer se já existe.
      return
    }

    const collection = new Collection({
      name: 'meta_webhook_events',
      type: 'base',
      // Acesso apenas para superusuários (null) — é um registro interno do receptor.
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'object', type: 'text', max: 64 }, // ex.: whatsapp_business_account
        { name: 'field', type: 'text', max: 128 }, // ex.: messages
        { name: 'event_type', type: 'text', max: 32 }, // message | status | other
        { name: 'wamid', type: 'text', max: 128 }, // id da mensagem na Cloud API
        { name: 'message_type', type: 'text', max: 32 }, // text | image | ...
        { name: 'delivery_status', type: 'text', max: 32 }, // sent | delivered | read | failed
        { name: 'sender_phone_hash', type: 'text', max: 128 }, // sha256 do from (nunca o número)
        { name: 'sender_display', type: 'text', max: 32 }, // sempre "***" (máscara)
        { name: 'messages_count', type: 'number', onlyInt: true },
        { name: 'statuses_count', type: 'number', onlyInt: true },
        { name: 'accepted', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_meta_events_wamid ON meta_webhook_events (wamid)',
        'CREATE INDEX idx_meta_events_created ON meta_webhook_events (created DESC)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('meta_webhook_events')
      app.delete(col)
    } catch (_) {
      // nada a reverter
    }
  },
)

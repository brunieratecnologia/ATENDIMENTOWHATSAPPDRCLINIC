/// <reference path="../pb_data/types.d.ts" />
/**
 * v0.0.19 — Metadados de ciclo do atendimento automático (Meta Cloud API + Maestro).
 *
 * Campos adicionados a meta_webhook_events (nenhum conteúdo de mensagem é
 * gravado — o texto transitório vai em um novo registro de fila, nunca aqui):
 *   integration_status  — pipeline: queued | forwarded | sent | error | ignored
 *   waba_id             — WABA de origem do evento (ID público da Meta)
 *   phone_number_id     — ID público do número de envio (não é segredo)
 *   participant_kind    — 'authorized_test' | 'unauthorized' | ''
 *   has_reply           — true quando o Maestro devolveu resposta para o evento
 *   send_attempts       — tentativas de POST à Graph API (fila persistente)
 *   last_error          — último erro do ciclo (sem conteúdo de mensagem)
 *   last_sent_at        — data/hora do último POST bem-sucedido à Graph API
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('meta_webhook_events')

    const addText = (name, max) => {
      if (!col.fields.getByName(name)) {
        col.fields.add(new TextField({ name: name, max: max }))
      }
    }
    const addNumber = (name) => {
      if (!col.fields.getByName(name)) {
        col.fields.add(new NumberField({ name: name, onlyInt: true }))
      }
    }
    const addBool = (name) => {
      if (!col.fields.getByName(name)) {
        col.fields.add(new BoolField({ name: name }))
      }
    }
    const addDate = (name) => {
      if (!col.fields.getByName(name)) {
        col.fields.add(new DateField({ name: name }))
      }
    }

    addText('integration_status', 40)
    addText('waba_id', 64)
    addText('phone_number_id', 64)
    addText('participant_kind', 40)
    addNumber('send_attempts')
    addText('last_error', 1000)
    addDate('last_sent_at')
    addBool('has_reply')

    // Painel da homologação: status da integração (última mensagem recebida,
    // última resposta enviada, contadores e erros) — sem conteúdo de mensagem.
    let statusCol = null
    try {
      statusCol = app.findCollectionByNameOrId('meta_integration_status')
    } catch (_) {
      statusCol = null
    }
    if (statusCol === null) {
      statusCol = new Collection({
        name: 'meta_integration_status',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          { name: 'singleton', type: 'text', max: 10 },
          { name: 'provider', type: 'text', max: 40 },
          { name: 'webhook_ok', type: 'bool' },
          { name: 'auth_send_ok', type: 'bool' },
          { name: 'config_ok', type: 'bool' },
          { name: 'last_inbound_at', type: 'date' },
          { name: 'last_outbound_at', type: 'date' },
          { name: 'last_error', type: 'text', max: 1000 },
          { name: 'total_received', type: 'number', onlyInt: true },
          { name: 'total_answered', type: 'number', onlyInt: true },
          { name: 'total_ignored', type: 'number', onlyInt: true },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_meta_status_singleton ON meta_integration_status (singleton)',
        ],
      })
      app.save(statusCol)

      const rec = new Record(statusCol)
      rec.set('singleton', 'meta')
      rec.set('provider', 'meta_cloud_api')
      rec.set('webhook_ok', false)
      rec.set('auth_send_ok', false)
      rec.set('config_ok', false)
      rec.set('total_received', 0)
      rec.set('total_answered', 0)
      rec.set('total_ignored', 0)
      app.save(rec)
    }
  },
  (app) => {
    // down: remove somente os campos que esta migração adicionou (a collection de
    // status permanece — o painel continua funcionando em rollback parcial).
    const col = app.findCollectionByNameOrId('meta_webhook_events')
    for (const name of [
      'integration_status',
      'waba_id',
      'phone_number_id',
      'participant_kind',
      'send_attempts',
      'last_error',
      'last_sent_at',
      'has_reply',
    ]) {
      const f = col.fields.getByName(name)
      if (f) col.fields.removeByName(name)
    }
    app.save(col)
  },
)

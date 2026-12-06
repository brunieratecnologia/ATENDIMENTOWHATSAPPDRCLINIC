/// <reference path="../pb_data/types.d.ts" />
/**
 * 0058: coleção maestro_events — homologação da comunicação com o "Maestro"
 * (sistema externo de agendamentos). Registra cada envio de teste e a resposta
 * assíncrona recebida no callback.
 *
 * - Índice ÚNICO em request_id (impede respostas duplicadas).
 * - conversation_id é gravado no envio e validado no callback.
 * - Nenhum segredo é armazenado aqui (nem header, nem valor de X-Webhook-Secret).
 */
migrate(
  (app) => {
    if (app.hasTable('maestro_events')) {
      // Idempotente: nada a fazer se já existe.
      return
    }

    const collection = new Collection({
      name: 'maestro_events',
      type: 'base',
      // Escrita apenas pelo backend (regras null); leitura autenticada da conta
      // para a tela de homologação.
      listRule: 'user_id = @request.auth.id',
      viewRule: 'user_id = @request.auth.id',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'user_id', type: 'relation', collectionId: '_pb_users_auth_', maxSelect: 1 },
        { name: 'account_id', type: 'text', max: 64 },
        { name: 'request_id', type: 'text', max: 128 },
        { name: 'conversation_id', type: 'text', max: 128 },
        { name: 'message', type: 'text', max: 2000 }, // mensagem fictícia enviada
        { name: 'status', type: 'text', max: 32 }, // pending | processing | completed | error
        { name: 'response_status', type: 'number', onlyInt: true }, // HTTP do webhook do Maestro
        { name: 'response_body', type: 'text', max: 4000 }, // resposta recebida (do callback)
        { name: 'error', type: 'text', max: 1000 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_maestro_request_id ON maestro_events (request_id)',
        'CREATE INDEX idx_maestro_user_created ON maestro_events (user_id, created DESC)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('maestro_events')
      app.delete(col)
    } catch (_) {
      // nada a reverter
    }
  },
)

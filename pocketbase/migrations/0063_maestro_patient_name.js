/// <reference path="../pb_data/types.d.ts" />
/**
 * 0063 — Nome do paciente no contexto da conversa (v0.0.14).
 *
 * Coluna patient_name: nome que o paciente informou na conversa (ex.: lido da
 * mensagem "Meu nome é João da Silva"), persistido por evento e reutilizado nas
 * mensagens seguintes — substitui o nome fixo no hook send. Idempotente: só
 * adiciona a coluna se ela ainda não existir.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('maestro_events')
    if (!col.fields.getByName('patient_name')) {
      col.fields.add(new TextField({ name: 'patient_name', max: 200 }))
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('maestro_events')
    const f = col.fields.getByName('patient_name')
    if (f) {
      col.fields.removeByName('patient_name')
      app.save(col)
    }
  },
)

/// <reference path="../pb_data/types.d.ts" />
/**
 * 0062 — Continuidade de conversa na homologação Maestro (v0.0.13).
 *
 * - patient_key: identificador do paciente fictício (A ou B), para isolar
 *   conversas de pacientes diferentes.
 * - conversation_state: último estado da conversa devolvido pelo Maestro
 *   (JSON serializado), recuperado a cada novo envio.
 * - Índice (conversation_id, created) para recuperar o último evento da
 *   conversa (estado mais recente) com ordenação determinística.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('maestro_events')

    if (!col.fields.getByName('patient_key')) {
      col.fields.add(new TextField({ name: 'patient_key', max: 50 }))
    }
    if (!col.fields.getByName('conversation_state')) {
      col.fields.add(new TextField({ name: 'conversation_state', max: 4000 }))
    }

    col.addIndex('idx_maestro_conv_created', false, 'conversation_id, created', '')
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('maestro_events')
    col.removeIndex('idx_maestro_conv_created')
    for (const name of ['patient_key', 'conversation_state']) {
      const f = col.fields.getByName(name)
      if (f) col.fields.removeByName(name)
    }
    app.save(col)
  },
)

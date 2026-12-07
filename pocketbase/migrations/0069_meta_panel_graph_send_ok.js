/// <reference path="../pb_data/types.d.ts" />
/**
 * v0.0.24 — Evidência de envio REAL pela Graph API.
 *
 * Campo `has_graph_send_ok` (bool) em meta_integration_status: true apenas
 * quando um POST à Graph API respondeu 2xx (item sent na meta_cycle_queue) —
 * é a única evidência válida de "autenticação de envio validada" no painel.
 * A existência do token META_ACCESS_TOKEN NÃO valida autenticação (regra do
 * usuário: sem essa evidência o painel mostra "presença de token apenas" ou
 * "não validada").
 *
 * O backfill lê a fila: se existe item com status='sent', o flag fica true —
 * a fila é a fonte da verdade sobre o envio real. Nada é apagado.
 */
migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('meta_integration_status')
    } catch (_) {
      col = null
    }
    if (col === null) return // nada a fazer sem a collection (não deve ocorrer)

    if (!col.fields.getByName('has_graph_send_ok')) {
      col.fields.add(new BoolField({ name: 'has_graph_send_ok' }))
      app.save(col)
    }

    // Backfill idempotente: fila com qualquer item sent ⇒ envio real ocorreu.
    let sentCount = 0
    try {
      sentCount = app.findRecordsByFilter('meta_cycle_queue', "status = 'sent'", '', 0, 0).length
    } catch (_) {
      sentCount = 0
    }
    if (sentCount > 0) {
      let st = null
      try {
        st = app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
      } catch (_) {
        st = null
      }
      if (st && !st.getBool('has_graph_send_ok')) {
        st.set('has_graph_send_ok', true)
        app.save(st)
      }
    }
  },
  (app) => {
    // down: remove apenas o campo adicionado (a fila e o histórico permanecem).
    try {
      const col = app.findCollectionByNameOrId('meta_integration_status')
      if (col.fields.getByName('has_graph_send_ok')) {
        col.fields.removeByName('has_graph_send_ok')
        app.save(col)
      }
    } catch (_) {}
  },
)

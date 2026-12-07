/// <reference path="../pb_data/types.d.ts" />
/**
 * v0.0.25 — Colunas de MÉTRICAS de duração na meta_cycle_queue.
 *
 * Etapas medidas (nenhum dado sensível — apenas instantes no tempo):
 *   received_at   — instante do recebimento pelo webhook (inbound)
 *   forwarded_at  — instante do 2xx do Maestro (encaminhamento concluído)
 *   responded_at  — instante da gravação do callback do Maestro (reply)
 *   sent_at       — instante do 2xx da Graph API (resposta enviada)
 *   claimed_at    — instante do claim atômico (lock do processador)
 *   claimed_by    — 'instant' (disparo imediato) | 'cron' (recuperação)
 *   claim_expires — instante em que um claim travado pode ser retomado
 *
 * As durações (encaminhado→callback, callback→enviado, espera na fila) são
 * DERIVADAS destas colunas — nada é inventado; sem amostra o painel mostra "—".
 * Idempotente: só adiciona o campo se ele ainda não existir. Nada é apagado.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('meta_cycle_queue')
    const fields = [
      ['received_at', 'autodate'],
      ['forwarded_at', 'autodate'],
      ['responded_at', 'autodate'],
      ['sent_at', 'autodate'],
      ['claimed_at', 'autodate'],
      ['claim_expires', 'autodate'],
      ['claimed_by', 'text'],
    ]
    for (let i = 0; i < fields.length; i++) {
      const name = fields[i][0]
      const type = fields[i][1]
      if (col.fields.getByName(name)) continue // idempotente
      let field = null
      if (type === 'text') {
        field = new TextField({ name: name, max: 20 })
      } else {
        field = new AutodateField({ name: name, onCreate: false, onUpdate: false })
      }
      col.fields.add(field)
    }
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('meta_cycle_queue')
      const names = [
        'received_at',
        'forwarded_at',
        'responded_at',
        'sent_at',
        'claimed_at',
        'claim_expires',
        'claimed_by',
      ]
      for (let i = 0; i < names.length; i++) {
        if (col.fields.getByName(names[i])) col.fields.removeByName(names[i])
      }
      app.save(col)
    } catch (_) {}
  },
)

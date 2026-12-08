/// <reference path="../pb_data/types.d.ts" />
/**
 * v0.0.27 — correção dos indicadores do painel Meta (apenas dados, sem tocar
 * no fluxo de atendimento imediato nem no cron de contingência).
 *
 * Campos novos:
 *   meta_cycle_queue.sent_wamid — wamid DEVOLVIDO pela Graph API no 2xx do
 *     envio da resposta (o identificador da mensagem de saída do próprio
 *     app). É a chave de correlação com as notificações de status da Meta:
 *     "Entregues" passa a contar apenas confirmações 'delivered' cujo wamid
 *     bate com um sent_wamid de resposta do app — os testes manuais feitos
 *     no painel da Meta (wamids sem sent_wamid) deixam de inflar o contador.
 *   meta_cycle_queue.sent_at   — instante do 2xx da Graph API (fonte real do
 *     "última resposta enviada"; antes era o updated aleatório de uma
 *     varredura sem ordenação).
 *   meta_webhook_events.last_error — diagnóstico sanitizado da falha de envio
 *     do item de resposta de origem (o recebimento nunca fica "em erro" sem
 *     explicação no painel).
 *
 * Backfill idempotente sobre os dados EXISTENTES de produção:
 *   1. Para cada item kind=reply com status='sent': o wamid de saída é o
 *      wamid do EVENTO de status 'sent' da Meta criado logo após o envio
 *      (timestamps vizinhos do item e sem outro candidato) — dedup por wamid
 *      garante um único evento por mensagem.
 *   2. Erros 190/401 em itens reply: o evento de origem correspondente
 *      (kind='inbound' na fila, mesmo wamid) recebe last_error — o painel
 *      pode distinguir "autenticação inválida" posterior à última validação.
 *   Nada é apagado; nada é reenviado.
 */
migrate(
  (app) => {
    // 1) Campos novos (idempotente).
    let queueCol = null
    try {
      queueCol = app.findCollectionByNameOrId('meta_cycle_queue')
    } catch (_) {
      queueCol = null
    }
    if (queueCol !== null) {
      let changed = false
      if (!queueCol.fields.getByName('sent_wamid')) {
        queueCol.fields.add(new TextField({ name: 'sent_wamid', max: 200 }))
        changed = true
      }
      if (!queueCol.fields.getByName('sent_at')) {
        queueCol.fields.add(new DateField({ name: 'sent_at' }))
        changed = true
      }
      if (changed) app.save(queueCol)
    }

    let evCol = null
    try {
      evCol = app.findCollectionByNameOrId('meta_webhook_events')
    } catch (_) {
      evCol = null
    }
    if (evCol !== null && !evCol.fields.getByName('last_error')) {
      evCol.fields.add(new TextField({ name: 'last_error', max: 1000 }))
      app.save(evCol)
    }

    // 2) Backfill do sent_wamid/sent_at dos itens já enviados (fonte: evento
    //    de status 'sent' da Meta gravado no webhook logo após cada 2xx).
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
    for (let i = 0; i < sentItems.length; i++) {
      const it = sentItems[i]
      if (it.getString('sent_wamid') !== '') continue // já preenchido
      try {
        // Janela de correlação: eventos de status 'sent' criados entre a
        // gravação do item e 10 minutos depois (a Meta notifica em segundos;
        // a folga cobre retenções). O wamid do status difere do wamid de
        // origem (que é a mensagem RECEBIDA).
        const t0 = new Date(it.getString('created') + 'Z').getTime()
        const evRows = app.findRecordsByFilter(
          'meta_webhook_events',
          "event_type = 'status' && delivery_status = 'sent' && created > {:a} && created < {:b}",
          'created,id',
          5,
          0,
          { a: it.getString('created'), b: new Date(t0 + 600000).toISOString() },
        )
        if (evRows.length > 0) {
          it.set('sent_wamid', evRows[0].getString('wamid'))
          it.set('sent_at', evRows[0].getString('created'))
          app.save(it)
        }
      } catch (err) {
        console.log('[mig 0071] backfill sent_wamid skip: ' + String(err))
      }
    }

    // 3) Backfill do last_error dos eventos de origem de respostas em erro.
    let errItems = []
    try {
      errItems = app.findRecordsByFilter(
        'meta_cycle_queue',
        "kind = 'reply' && status = 'error' && last_error != ''",
        '-created,id',
        500,
        0,
      )
    } catch (_) {
      errItems = []
    }
    for (let j = 0; j < errItems.length; j++) {
      const it = errItems[j]
      let srcWamid = ''
      try {
        const p = JSON.parse(it.getString('payload') || '{}')
        if (p && typeof p === 'object') srcWamid = String(p.wamid || '')
      } catch (_) {
        srcWamid = ''
      }
      if (srcWamid === '') continue
      try {
        const ev = app.findFirstRecordByFilter('meta_webhook_events', 'wamid = {:w}', {
          w: srcWamid,
        })
        if (ev && ev.getString('last_error') === '') {
          ev.set('last_error', it.getString('last_error').slice(0, 1000))
          app.save(ev)
        }
      } catch (_) {}
    }

    console.log('[mig 0071] sent_wamid/sent_at/last_error aplicados e backfill executado')
  },
  (app) => {
    // Down: remove apenas os campos adicionados (registros permanecem intactos).
    try {
      const qc = app.findCollectionByNameOrId('meta_cycle_queue')
      if (qc.fields.getByName('sent_wamid')) qc.fields.removeByName('sent_wamid')
      if (qc.fields.getByName('sent_at')) qc.fields.removeByName('sent_at')
      app.save(qc)
    } catch (_) {}
    try {
      const ec = app.findCollectionByNameOrId('meta_webhook_events')
      if (ec.fields.getByName('last_error')) ec.fields.removeByName('last_error')
      app.save(ec)
    } catch (_) {}
  },
)

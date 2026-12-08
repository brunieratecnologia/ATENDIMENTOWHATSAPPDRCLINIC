/// <reference path="../pb_data/types.d.ts" />
/**
 * v0.0.27 — Backfill de correção de sent_wamid e sent_at na fila e campo
 * last_auth_validated_at no status singleton.
 */
migrate(
  (app) => {
    // 1) Adiciona campo last_auth_validated_at ao singleton (idempotente)
    let stCol = null
    try {
      stCol = app.findCollectionByNameOrId('meta_integration_status')
    } catch (_) {
      stCol = null
    }
    if (stCol !== null && !stCol.fields.getByName('last_auth_validated_at')) {
      stCol.fields.add(new DateField({ name: 'last_auth_validated_at' }))
      app.save(stCol)
    }

    // 2) Backfill dos itens kind='reply' && status='sent' na meta_cycle_queue
    let sentItems = []
    try {
      sentItems = app.findRecordsByFilter(
        'meta_cycle_queue',
        "kind = 'reply' && status = 'sent'",
        '-created,id',
        100,
        0,
      )
    } catch (_) {
      sentItems = []
    }

    // Eventos de status da Meta disponíveis
    let statusEvents = []
    try {
      statusEvents = app.findRecordsByFilter(
        'meta_webhook_events',
        "event_type = 'status'",
        'created,id',
        100,
        0,
      )
    } catch (_) {
      statusEvents = []
    }

    let latestSentAt = ''
    for (let i = 0; i < sentItems.length; i++) {
      const it = sentItems[i]
      let changed = false
      const currentSentAt = it.getString('sent_at')
      const currentSentWamid = it.getString('sent_wamid')

      // Se sent_at estiver vazio, usa updated ou created
      if (currentSentAt === '') {
        const fallbackAt = it.getString('updated') || it.getString('created')
        it.set('sent_at', fallbackAt)
        changed = true
      }

      const itemAt = it.getString('sent_at') || it.getString('updated') || it.getString('created')
      if (itemAt > latestSentAt) {
        latestSentAt = itemAt
      }

      // Se sent_wamid estiver vazio, correlaciona com o evento de status mais próximo
      if (currentSentWamid === '' && statusEvents.length > 0) {
        const tItem = new Date(it.getString('created').replace(' ', 'T')).getTime()
        let bestWamid = ''
        let bestDiff = 600000 // até 10 minutos
        for (let j = 0; j < statusEvents.length; j++) {
          const ev = statusEvents[j]
          const tEv = new Date(ev.getString('created').replace(' ', 'T')).getTime()
          const diff = tEv - tItem
          if (diff >= -2000 && diff < bestDiff) {
            bestDiff = diff
            bestWamid = ev.getString('wamid')
          }
        }
        if (bestWamid !== '') {
          it.set('sent_wamid', bestWamid)
          changed = true
        }
      }

      if (changed) {
        try {
          app.save(it)
        } catch (err) {
          console.log('[mig 0073] falha ao salvar item ' + it.id + ': ' + String(err))
        }
      }
    }

    // 3) Atualiza o singleton com a data do envio real mais recente
    try {
      const st = app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
      if (st) {
        if (latestSentAt !== '') {
          st.set('last_outbound_at', latestSentAt)
          st.set('last_auth_validated_at', latestSentAt)
          st.set('has_graph_send_ok', true)
        }
        app.save(st)
      }
    } catch (_) {}

    console.log('[mig 0073] backfill executado com sucesso. latestSentAt=' + latestSentAt)
  },
  (app) => {
    try {
      const stCol = app.findCollectionByNameOrId('meta_integration_status')
      if (stCol && stCol.fields.getByName('last_auth_validated_at')) {
        stCol.fields.removeByName('last_auth_validated_at')
        app.save(stCol)
      }
    } catch (_) {}
  },
)

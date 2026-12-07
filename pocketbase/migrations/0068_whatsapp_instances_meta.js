/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0068 (v0.0.19) — painel de conexão WhatsApp na Meta Cloud API.
 *
 * whatsapp_instances ganha colunas de provisionamento da Meta (todas opcionais):
 *   meta_configured — provisionamento Meta concluído (token + phone number id)
 *   meta_test_number — número de teste (para exibição)
 *   provider_label  — rótulo do provedor exibido no painel
 * (O código da Evolution API permanece intacto; o painel só mostra a Meta
 * enquanto ela for o provedor da homologação.)
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('whatsapp_instances')

    const ensureText = (name) => {
      let f = null
      try {
        f = col.fields.getByName(name)
      } catch (_) {
        f = null
      }
      if (f) return
      col.fields.add(new Field({ type: 'text', name: name, max: 255 }))
    }
    const ensureBool = (name) => {
      let f = null
      try {
        f = col.fields.getByName(name)
      } catch (_) {
        f = null
      }
      if (f) return
      col.fields.add(new Field({ type: 'bool', name: name }))
    }

    ensureText('provider_label')
    ensureText('meta_test_number')
    ensureBool('meta_configured')

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('whatsapp_instances')
      for (const name of ['provider_label', 'meta_test_number', 'meta_configured']) {
        try {
          const f = col.fields.getByName(name)
          col.fields.removeByName(name)
        } catch (_) {}
      }
      app.save(col)
    } catch (_) {}
  },
)

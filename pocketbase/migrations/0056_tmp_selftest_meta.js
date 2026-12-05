/// <reference path="../pb_data/types.d.ts" />
/**
 * 0056: coleção TEMPORÁRIA _selftest_meta — grava o resultado da homologação
 * do webhook Meta (etapa 03.03) para leitura via API de dados. Armazena apenas
 * status HTTP e corpos de resposta — NUNCA valores de segredos.
 * A coleção e o hook que a alimenta serão removidos após a homologação.
 */
migrate(
  (app) => {
    if (app.hasTable('_selftest_meta')) {
      // Idempotente: nada a fazer se já existe.
      return
    }

    const collection = new Collection({
      name: '_selftest_meta',
      type: 'base',
      // Acesso apenas para superusuários (null) — registro interno de homologação.
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'secrets_verify', type: 'bool' },
        { name: 'secrets_secret', type: 'bool' },
        { name: 'status_a', type: 'number', onlyInt: true },
        { name: 'body_a', type: 'text', max: 400 },
        { name: 'err_a', type: 'text', max: 400 },
        { name: 'status_b', type: 'number', onlyInt: true },
        { name: 'body_b', type: 'text', max: 400 },
        { name: 'err_b', type: 'text', max: 400 },
        { name: 'status_c', type: 'number', onlyInt: true },
        { name: 'body_c', type: 'text', max: 400 },
        { name: 'err_c', type: 'text', max: 400 },
        { name: 'status_d', type: 'number', onlyInt: true },
        { name: 'body_d', type: 'text', max: 400 },
        { name: 'err_d', type: 'text', max: 400 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('_selftest_meta')
      app.delete(col)
    } catch (_) {
      // nada a reverter
    }
  },
)

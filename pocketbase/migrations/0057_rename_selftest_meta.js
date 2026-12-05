/// <reference path="../pb_data/types.d.ts" />
/**
 * 0057: renomeia a coleção TEMPORÁRIA de homologação _selftest_meta →
 * selftestmeta_tmp (nomes iniciados por "_" são reservados do sistema).
 * Nenhum dado ainda: a coleção é alimentada pelo cron de selftest.
 * Remover junto com o hook meta_selftest.pb.js após a homologação.
 */
migrate(
  (app) => {
    if (app.hasTable('_selftest_meta')) {
      const old = app.findCollectionByNameOrId('_selftest_meta')
      app.delete(old)
    }
    if (app.hasTable('selftestmeta_tmp')) {
      // Idempotente: nada a fazer se já existe.
      return
    }

    const collection = new Collection({
      name: 'selftestmeta_tmp',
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
      const col = app.findCollectionByNameOrId('selftestmeta_tmp')
      app.delete(col)
    } catch (_) {
      // nada a reverter
    }
  },
)

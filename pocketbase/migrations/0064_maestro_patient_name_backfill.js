/// <reference path="../pb_data/types.d.ts" />
/**
 * 0064 — Backfill de patient_name (v0.0.15).
 *
 * Na v0.0.14 o regex de extração do nome tinha apenas grupos NÃO capturadores,
 * então nenhum registro recebeu nome (todos com patient_name vazio). Esta
 * migração varre os registros existentes com patient_name vazio, extrai o nome
 * da própria coluna message (mesmos padrões do hook send, grupo capturador) e
 * preenche a coluna. Idempotente: em banco vazio, ou quando nada casa, é no-op.
 */
migrate(
  (app) => {
    // Grupo CAPTURADOR — grupo 1 = o nome (mesma expressão do hook maestro.pb.js).
    const NAME_WORD = "([A-Za-zÀ-ÖØ-öø-ÿ]{2,}(?:['’ ][A-Za-zÀ-ÖØ-öø-ÿ]{2,}){0,4})"
    const patterns = [
      new RegExp('meu nome (?:e|é|eh)\\s+' + NAME_WORD, 'i'),
      new RegExp('(?:^|\\s)(?:sou o|sou a|aqui (?:e|é) o|aqui (?:e|é) a)\\s+' + NAME_WORD, 'i'),
      new RegExp('(?:me|meu) chamo\\s+' + NAME_WORD, 'i'),
      new RegExp('chamo-me\\s+' + NAME_WORD, 'i'),
      new RegExp('pode me chamar de\\s+' + NAME_WORD, 'i'),
    ]
    function extractPatientName(text) {
      if (!text) return ''
      for (let p = 0; p < patterns.length; p++) {
        const m = text.match(patterns[p])
        if (m && m[1]) {
          const name = m[1]
            .trim()
            .replace(/[.,!?;:]+$/, '')
            .slice(0, 30)
            .trim()
          if (name.length >= 2 && name.length <= 30) return name
        }
      }
      return ''
    }

    let rows = []
    try {
      rows = app.findRecordsByFilter(
        'maestro_events',
        "patient_name = '' && message != ''",
        '-created',
        500,
        0,
      )
    } catch (_) {
      rows = []
    }

    let filled = 0
    for (let i = 0; i < rows.length; i++) {
      const name = extractPatientName(rows[i].getString('message'))
      if (name === '') continue
      rows[i].set('patient_name', name)
      try {
        app.save(rows[i])
        filled++
      } catch (err) {
        console.error('[mig 0064] falha ao gravar registro', String(err).slice(0, 200))
      }
    }
    console.log(
      '[mig 0064] backfill patient_name concluído: ' + filled + ' registro(s) preenchido(s)',
    )
  },
  (app) => {
    // down: nada a desfazer — o backfill apenas preenche dados derivados.
  },
)

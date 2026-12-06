// Redefine a senha de andrebruniera@gmail.com para uma senha temporária conhecida
// (o usuário esqueceu a senha e o fluxo de e-mail de reset não foi homologado).
// Idempotente: só aplica quando a autenticação com a senha temporária falha.
// Não altera nenhum outro campo do usuário (nome, verified, etc. permanecem como estão).
// O usuário DEVE trocar essa senha no primeiro acesso (menu do usuário → "Alterar senha").

migrate(
  (app) => {
    const email = 'andrebruniera@gmail.com'
    const tempPassword = 'DrcTemp#Andre2026'

    let record
    try {
      record = app.findAuthRecordByEmail('_pb_users_auth_', email)
    } catch (_) {
      // usuário não existe neste ambiente — nada a fazer (no-op seguro)
      return
    }

    // Se já consegue autenticar com a senha temporária, a migração já rodou.
    try {
      record.validatePassword(tempPassword)
      return
    } catch (_) {
      // senha temporária não confere — aplicar redefinição
    }

    record.setPassword(tempPassword)
    app.save(record)
  },
  (app) => {
    // Down: não remove a conta nem restaura a senha perdida (desconhecida).
  },
)

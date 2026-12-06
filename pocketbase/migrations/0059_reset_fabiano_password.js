// Redefine a senha de fabiano@adapta.org para uma senha temporária conhecida
// (o usuário esqueceu a senha e o fluxo de e-mail não está disponível).
// Idempotente: só aplica quando a autenticação com a senha temporária falha.
// O usuário DEVE trocar essa senha após o login (o app agora tem "Alterar senha").

migrate(
  (app) => {
    const email = 'fabiano@adapta.org'
    const tempPassword = 'DrcTemp#2026'

    let record
    try {
      record = app.findAuthRecordByEmail('_pb_users_auth_', email)
    } catch (_) {
      // usuário não existe neste ambiente — nada a fazer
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
    record.setVerified(true)
    app.save(record)
  },
  (app) => {
    // Down: não remove a conta nem restaura a senha perdida (desconhecida).
  },
)

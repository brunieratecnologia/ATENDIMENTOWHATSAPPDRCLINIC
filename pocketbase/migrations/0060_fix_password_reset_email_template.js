// Corrige o template de e-mail de redefinição de senha da collection "users".
//
// Bug 0.0.9: o link do e-mail apontava para o host do backend/da plataforma
// (rota nativa /_/#/auth/confirm-password-reset/...), que não existe no app —
// o usuário via 404 ou caía na home ("/") em critério de match, o usuário vi
// via 404 ou caía na home ("/") em vez da página de redefinição.
//
// Correção: {APP_URL} no template aponta para o host do POCKETBASE (não do
// app). O body agora carrega a URL absoluta do app com a rota existente
// /redefinir-senha?token={TOKEN}. Também seta {APP_URL} as fallback
// (settings.meta.appUrl) para os demais templates, sem tocar nos corpos.
//
// Idempotente: aplica somente quando o body atual ainda contém a URL errada
// (host do backend/_pb_users_auth_... nativo do PocketBase).
migrate(
  (app) => {
    const APP_URL = 'https://conectado-whatsapp-app-copy-clone-clone-28361.goskip.app'
    const ROUTE = '/redefinir-senha?token={TOKEN}'

    const collection = app.findCollectionByNameOrId('users')
    const resetTemplate = collection.resetPasswordTemplate
    const oldBody = String(resetTemplate.body || '')

    const isBroken =
      oldBody.indexOf(APP_URL) === -1 ||
      oldBody.indexOf('/redefinir-senha') === -1 ||
      oldBody.indexOf('/_/#/auth/confirm-password-reset/') !== -1 ||
      oldBody.indexOf('shrd01.internal.goskip.dev') !== -1

    if (isBroken) {
      resetTemplate.body =
        '<p>Olá,</p>\n<p>Clique no botão abaixo para redefinir sua senha.</p>\n<p>\n  <a class="btn" href="' +
        APP_URL +
        ROUTE +
        '" target="_blank" rel="noopener">Redefinir senha</a>\n</p>\n<p><i>Se você não solicitou a redefinição, ignore este e-mail.</i></p>\n<p>Obrigado,<br/>DRCLINIC CONNECT</p>'
      collection.resetPasswordTemplate = resetTemplate
      app.save(collection)

      const settings = app.settings()
      const currentAppUrl = String(settings.meta.appUrl || '')
      if (!currentAppUrl || currentAppUrl.indexOf('goskip') === -1) {
        settings.meta.appUrl = APP_URL
        app.save(settings)
      }
    }
  },
  (app) => {
    // Down: restaura o template default nativo do PocketBase (só para
    // reversão manual; não há razão para voltar ao comportamento com bug).
    const collection = app.findCollectionByNameOrId('users')
    const resetTemplate = collection.resetPasswordTemplate
    resetTemplate.body =
      '<p>Hello,</p>\n<p>Click on the button below to reset your password.</p>\n<p>\n  <a class="btn" href="{APP_URL}/_/#/auth/confirm-password-reset/{TOKEN}" target="_blank" rel="noopener">Reset password</a>\n</p>\n<p><i>If you didn\'t ask to reset your password, please ignore this email.</i></p>'
    collection.resetPasswordTemplate = resetTemplate
    app.save(collection)
  },
)

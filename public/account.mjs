// Sign in, create account, the account menu and sign out. The auth itself is in auth.mjs (prototype, browser-only).
// Routes: #signin/<consultant|homeowner> to sign in, #signin/<role>/new to create an account.
import { DEMO_ACCOUNTS, DEMO_PASSWORD, MIN_PASSWORD } from './auth.mjs'
import { t } from './i18n.mjs'

const roleOf = value => value === 'homeowner' ? 'homeowner' : 'consultant'

/** The sign-in screen for one role. `arg` is "consultant", "homeowner", optionally followed by "/new". */
export function signinPage(ctx, arg = '') {
  const { icon } = ctx
  const [roleArg, modeArg] = String(arg).split('/')
  const role = roleOf(roleArg)
  const creating = modeArg === 'new'
  const other = role === 'consultant' ? 'homeowner' : 'consultant'
  const field = (name, label, type, extra = '') => '<label class="field">' + label + '<input name="' + name + '" type="' + type + '" ' + extra + '></label>'
  const tab = (mode, label, active) => '<a href="#signin/' + role + (mode === 'new' ? '/new' : '') + '" class="' + (active ? 'selected' : '') + '"' + (active ? ' aria-current="page"' : '') + '>' + label + '</a>'
  return '<section class="auth"><a class="back" href="#home">' + icon('chevron-left') + t('auth.back') + '</a>' +
    '<div class="auth-card panel"><span class="auth-mark">' + icon(role === 'consultant' ? 'briefcase' : 'house') + '</span>' +
    '<h1>' + t('auth.title.' + role + (creating ? '.up' : '.in')) + '</h1><p class="muted">' + (ctx.pendingTarget() ? t('auth.continue') : t('auth.lead.' + role)) + '</p>' +
    '<nav class="segmented auth-tabs" aria-label="' + t('account.menu') + '">' + tab('in', t('auth.tabIn'), !creating) + tab('new', t('auth.tabUp'), creating) + '</nav>' +
    '<form id="auth-form" data-role="' + role + '" data-mode="' + (creating ? 'up' : 'in') + '" novalidate>' +
    (creating ? field('name', t('auth.name'), 'text', 'autocomplete="name" required') : '') +
    field('email', t('auth.email'), 'email', 'autocomplete="email" inputmode="email" required') +
    field('password', t('auth.password') + (creating ? ' <small class="muted">' + t('auth.passwordHint') + '</small>' : ''), 'password', 'autocomplete="' + (creating ? 'new-password' : 'current-password') + '" minlength="' + MIN_PASSWORD + '" required') +
    (creating && role === 'consultant' ? field('company', t('auth.company'), 'text', 'autocomplete="organization"') : '') +
    '<p class="auth-error" role="alert" hidden></p>' +
    '<button class="btn primary full" type="submit">' + (creating ? t('auth.submitUp') : t('auth.submitIn')) + '</button></form>' +
    '<p class="auth-or"><span>' + t('auth.or') + '</span></p>' +
    ctx.action('auth-demo', t('auth.demo'), 'zap', 'outline full', 'data-role="' + role + '"') +
    '<p class="auth-hint">' + t('auth.demoHint', { email: '<code>' + DEMO_ACCOUNTS[role].email + '</code>', password: '<code>' + DEMO_PASSWORD + '</code>' }) + '</p></div>' +
    '<p class="auth-proto">' + icon('info') + '<span>' + t('auth.prototype') + '</span></p>' +
    '<div class="home-foot"><a href="#signin/' + other + '">' + t('auth.otherRole.' + role) + '</a></div></section>'
}

/** Name, role and Sign out, for the account menu. */
export function accountPanel(ctx) {
  const user = ctx.user()
  if (!user) return ''
  const { escape } = ctx
  return '<div class="account-panel"><span class="avatar big">' + escape(initials(user.name)) + '</span><div><b>' + escape(user.name) + '</b><small>' + t('role.' + user.role) + (user.company ? ' · ' + escape(user.company) : '') + '</small><small>' + escape(user.email) + '</small></div></div>' +
    '<div class="dialog-actions">' + ctx.action('sign-out', t('account.signOut'), 'log-out', 'outline') + '</div>'
}

export const initials = name => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || '?'

function showError(form, error) {
  const line = form.querySelector('.auth-error')
  line.textContent = error?.code === 'wrongRole' ? t('auth.err.wrongRole.' + roleOf(error.role)) : error?.code ? t('auth.err.' + error.code) : String(error?.message || error)
  line.hidden = false
}

/** Buttons of the sign-in screen and the account menu. Returns true when the click was one of ours. */
export async function accountAction(kind, button, ctx) {
  if (kind === 'signin-role') { ctx.navigate('signin/' + roleOf(button.dataset.role)); return true }
  if (kind === 'auth-demo') {
    button.disabled = true
    try { await ctx.signedIn(await ctx.auth.useDemo(roleOf(button.dataset.role))) }
    catch (error) { const form = document.querySelector('#auth-form'); if (form) showError(form, error); else ctx.notify(error.message) }
    finally { if (button.isConnected) button.disabled = false }
    return true
  }
  if (kind === 'account-menu') { ctx.modal(t('account.signedInAs'), accountPanel(ctx)); return true }
  if (kind === 'sign-out') { await ctx.signOut(); return true }
  return false
}

/** The sign-in / create-account form. Returns true when the form was ours. */
export function accountSubmit(form, data, ctx) {
  if (form.id !== 'auth-form') return false
  const role = roleOf(form.dataset.role)
  const submit = form.querySelector('button[type=submit]')
  submit.disabled = true
  const credentials = { email: data.get('email'), password: data.get('password') }
  const work = form.dataset.mode === 'up'
    ? ctx.auth.signUp({ ...credentials, name: data.get('name'), company: data.get('company') || '', role })
    // The consultant page signs in consultants only, the homeowner page homeowners only.
    : ctx.auth.signIn({ ...credentials, role })
  work.then(user => ctx.signedIn(user)).catch(error => { showError(form, error); submit.disabled = false })
  return true
}

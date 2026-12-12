// If the app's modules cannot load (a file missing on the server, a broken deploy, an old cache), say so and
// offer a reload instead of "Loading visit…" forever. app.mjs sets window.reonicStarted once its imports ran.
// A classic script of its own (not inline) so the page's Content-Security-Policy (script-src 'self') allows it.
// It runs before any module, so it cannot use t(): it reads the saved language itself.
window.reonicLoadFailed = function () {
  if (window.reonicStarted || window.reonicFailedShown) return
  window.reonicFailedShown = true
  var de = false
  try { de = localStorage.getItem('lang') === 'de' } catch (error) {}
  var main = document.getElementById('main')
  main.setAttribute('aria-busy', 'false')
  main.innerHTML = '<div class="load-failed" role="alert"><h1>' + (de ? 'Die App konnte nicht geladen werden' : 'The app could not load') + '</h1><p>' +
    (de ? 'Ein Teil der App kam nicht an. Ihre Daten auf diesem Gerät bleiben erhalten. Bitte laden Sie die Seite neu.' : 'Part of the app did not arrive. Your data on this device is kept. Please reload the page.') +
    '</p><button type="button" class="btn primary" data-reload>' + (de ? 'Neu laden' : 'Reload') + '</button></div>'
  main.querySelector('[data-reload]').addEventListener('click', function () { location.reload() })
}
// The module script (or any module it imports) failing to load fires "error" on the script element; it does not
// bubble, so it is caught in the capture phase. A module that fails to parse reports to window instead.
document.addEventListener('error', function (event) {
  var target = event.target
  if (target && target.tagName === 'SCRIPT' && target.type === 'module' && !window.reonicStarted) window.reonicLoadFailed()
}, true)
window.addEventListener('error', function (event) { if (event.filename && /\.mjs/.test(event.filename) && !window.reonicStarted) window.reonicLoadFailed() })
// A slow network gets 20 seconds before the same message.
setTimeout(function () { if (!window.reonicStarted) window.reonicLoadFailed() }, 20000)

// Independent of the app bundle and METAR.
(() => {
  const intro = document.getElementById('guide-intro')
  if (!intro) return
  const root = document.getElementById('root')
  const story = intro.querySelector('.intro-story')
  const label = intro.querySelector('.intro-location')
  const more = intro.querySelector('.intro-more')
  const open = intro.querySelector('.intro-open')
  const status = intro.querySelector('.intro-status')
  // Sources: geopark-toratau.ru/putevoditel/unikalnye-prirodnye-obekty/shihan-toratau/
  // and npbashkiria.ru/vodnye-ob-ekty
  const stories = [
    ['Шиханы', 'Когда-то на месте Торатау, Куштау и Юрактау были рифы тёплого моря.'],
    ['Река Белая', 'В национальном парке «Башкирия» Белая прорезает горные хребты и образует глубокие каньоны.'],
    ['Шихан Торатау', 'На склонах Торатау и сегодня можно найти окаменелости древних морских обитателей.'],
    ['Река Белая', 'Около 110 километров своего пути Белая проходит по национальному парку «Башкирия».'],
    ['Шихан Торатау', 'Название Торатау в переводе с башкирского означает «крепость-гора».'],
    ['Река Нугуш', 'Нугуш берёт начало в Белорецком районе и через 235 километров впадает в Белую.'],
  ]
  let index = Math.floor(Math.random() * stories.length)
  let held = false
  function showStory() {
    intro.dataset.picture = index % 2 ? 'river' : 'mountain'
    label.textContent = stories[index][0]
    story.textContent = stories[index][1]
    index = (index + 1) % stories.length
    try { sessionStorage.setItem('guide-next-story', String(index)) } catch { /* Storage is optional. */ }
  }
  try {
    const saved = sessionStorage.getItem('guide-next-story')
    if (saved !== null && Number.isInteger(+saved) && stories[+saved]) index = +saved
  } catch { /* Private browsing. */ }
  showStory()
  const readUntil = performance.now() + 3000
  let autoDismiss

  function dismiss() {
    delete document.documentElement.dataset.intro
    root.inert = false
    intro.inert = true
    intro.classList.add('intro-out')
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) intro.remove()
    else setTimeout(() => intro.remove(), 420)
  }
  function ready() {
    clearTimeout(fallback)
    intro.removeEventListener('scene-ready', ready)
    status.textContent = 'Путеводитель готов'
    intro.classList.add('intro-ready')
    if (held) open.hidden = false
    else autoDismiss = setTimeout(dismiss, Math.max(0, readUntil - performance.now()))
  }
  more.addEventListener('click', () => {
    held = true
    clearTimeout(autoDismiss)
    showStory()
    if (intro.classList.contains('intro-ready')) open.hidden = false
  })
  open.addEventListener('click', dismiss)
  const fallback = setTimeout(ready, Math.max(0, 7500 - performance.now()))
  if (intro.dataset.sceneReady) ready()
  else intro.addEventListener('scene-ready', ready)
})()

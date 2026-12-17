// "Fly to cart": a small copy of the product image travels from the page to the
// header bag icon, then the bag bounces. Pure DOM + Web Animations API, so any
// storefront page can use it. Skipped when the user prefers reduced motion.
export function flyToCart(source: Element | null, imageUrl?: string | null) {
  const target = document.querySelector('.store-bag')
  if (!target) return
  const bounce = () => target.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.25)' }, { transform: 'scale(.92)' }, { transform: 'scale(1)' }],
    { duration: 420, easing: 'ease-out' },
  )
  if (!source || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { bounce(); return }

  const from = source.getBoundingClientRect()
  const to = target.getBoundingClientRect()
  const size = Math.min(from.width, from.height, 120)
  const startX = from.left + from.width / 2 - size / 2
  const startY = from.top + from.height / 2 - size / 2
  const endX = to.left + to.width / 2 - size / 2
  const endY = to.top + to.height / 2 - size / 2

  const ghost = document.createElement('div')
  Object.assign(ghost.style, {
    position: 'fixed', left: `${startX}px`, top: `${startY}px`, width: `${size}px`, height: `${size}px`,
    zIndex: '9999', pointerEvents: 'none', borderRadius: '14px', overflow: 'hidden',
    background: imageUrl ? `#fff center / contain no-repeat url("${imageUrl.replace(/"/g, '%22')}")` : 'linear-gradient(150deg, #ffe58a, #f5b400)',
    boxShadow: '0 10px 30px rgba(51, 38, 0, .28)', border: '2px solid #fff',
  })
  document.body.appendChild(ghost)

  const dx = endX - startX
  const dy = endY - startY
  // Arc upward first, then drop into the bag while shrinking.
  const animation = ghost.animate([
    { transform: 'translate(0, 0) scale(1)', opacity: 1, borderRadius: '14px' },
    { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 80}px) scale(.6)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(.12)`, opacity: .6, borderRadius: '50%' },
  ], { duration: 700, easing: 'cubic-bezier(.5, 0, .3, 1)', fill: 'forwards' })
  animation.onfinish = () => { ghost.remove(); bounce() }
  animation.oncancel = () => ghost.remove()
}

// scripts/quota-probe.mjs — what one API call costs at Open-Meteo, measured rather than assumed.
//
// The pricing page says one call is one HTTP request, with multipliers only for more than ten weather
// variables or more than two weeks per location. The rate-limit headers tell a different story for
// multi-location requests, and the difference decides whether the grid is cheap or expensive: the free
// tier allows 10,000 calls a day, and this grid is 2,107 locations. If a request with N locations
// costs N calls, the grid fits four builds a day; if it costs one, eight builds a day cost nothing.
//
// This asks for one location, reads X-RateLimit-Remaining, asks for a hundred, reads it again, and
// prints the difference. Run it once after the daily window resets (00:00 UTC), never in a loop.
//
//   node scripts/quota-probe.mjs
const BASE = 'https://api.open-meteo.com/v1/forecast'
const hdr = (r) => ({
  status: r.status,
  remaining: r.headers.get('x-ratelimit-remaining'),
  limit: r.headers.get('x-ratelimit-limit'),
  window: r.headers.get('x-ratelimit-window'),
})

async function ask(n) {
  const lat = Array.from({ length: n }, (_, i) => (22 + i * 0.1).toFixed(2)).join(',')
  const lon = Array.from({ length: n }, (_, i) => (25 + i * 0.1).toFixed(2)).join(',')
  const r = await fetch(`${BASE}?latitude=${lat}&longitude=${lon}&hourly=precipitation&forecast_days=1&timezone=UTC`, {
    headers: { 'User-Agent': 'seoul-midex-quota-probe/1.0 (github.com/ahmed-fox873/seoul-midex)' },
  })
  await r.text()
  return hdr(r)
}

const one = await ask(1)
console.log('1 location  ', JSON.stringify(one))
const many = await ask(100)
console.log('100 locations', JSON.stringify(many))

if (one.remaining === null || many.remaining === null) {
  console.log('no rate-limit headers: accounting not measurable here')
} else {
  const spent = Number(one.remaining) - Number(many.remaining)
  console.log(`spent on the 100-location request: ${spent} calls — ` +
    (spent >= 90 ? 'per location (the grid is 2,107 calls a build)'
      : spent <= 2 ? 'per request (the grid is 6 calls a build)' : 'something in between'))
}

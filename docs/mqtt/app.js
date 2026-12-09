const log = document.querySelector('#output')
const subscription = document.querySelector('#topic')
let messages = []

function reading(min, max) {
  const tenths = min + Math.floor(Math.random() * (max - min))
  return (tenths / 10).toFixed(2)
}

document.querySelector('#publish').addEventListener('click', () => {
  const readings = [
    ['casa/temperatura', reading(200, 350)],
    ['casa/humedad', reading(400, 700)],
  ]
  const received = readings.filter(([topic]) =>
    subscription.value === 'casa/#' || subscription.value === topic)
  const time = new Date().toLocaleTimeString('es-MX')
  messages = [...messages, ...received.map(([topic, value]) => time + '  ' + topic + '  ' + value)].slice(-20)
  log.textContent = messages.join('\n')
})

document.querySelector('#clear').addEventListener('click', () => {
  messages = []
  log.textContent = 'Esperando lecturas…'
})

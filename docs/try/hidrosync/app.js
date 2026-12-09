const scenarios = {
  normal: { temperature: 23.4, humidity: 61, water: 22, pumpOn: true },
  lowWater: { temperature: 26.8, humidity: 54, water: 7, pumpOn: false },
}

const waterMinimum = 10
const comfortableTemperature = { min: 18, max: 26 }
const number = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 })
const picker = document.querySelector('#scenario')
const messages = document.querySelector('#messages')
const input = document.querySelector('#question')

function currentReadings() {
  return scenarios[picker.value]
}

function updateReadings() {
  const { temperature, humidity, water, pumpOn } = currentReadings()
  document.querySelector('#temperature').textContent = number.format(temperature) + ' °C'
  document.querySelector('#humidity').textContent = number.format(humidity) + ' %'
  document.querySelector('#water').textContent = number.format(water) + ' cm'
  document.querySelector('#pump').textContent = pumpOn ? 'Encendida' : 'Apagada'
}

function waterStatus(water) {
  const reading = 'El tanque marca ' + number.format(water) + ' cm.'
  return water < waterMinimum
    ? reading + ' Está por debajo del mínimo de ' + waterMinimum + ' cm de este escenario. Revisa el nivel antes de encender la bomba.'
    : reading + ' El nivel está dentro del rango de este escenario.'
}

function temperatureStatus(temperature) {
  const reading = 'La lectura actual es de ' + number.format(temperature) + ' °C.'
  const { min, max } = comfortableTemperature
  return temperature >= min && temperature <= max
    ? reading + ' Está dentro del rango de ' + min + ' a ' + max + ' °C usado en la demo.'
    : reading + ' Está fuera del rango de ' + min + ' a ' + max + ' °C usado en la demo. Revisa la ventilación y la ubicación del huerto.'
}

function exampleReply(question, { temperature, humidity, water, pumpOn }) {
  const query = question.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
  if (/\bph\b/.test(query)) {
    return 'Mide el pH de la solución con un medidor y consulta el rango recomendado para tu cultivo. Estas lecturas de ejemplo incluyen temperatura, humedad y nivel de agua.'
  }
  if (/general|resumen|huerto/.test(query)) {
    return temperatureStatus(temperature) + ' Humedad: ' + humidity + ' %. ' + waterStatus(water)
  }
  if (/bomba|riego/.test(query)) {
    return 'La bomba aparece ' + (pumpOn ? 'encendida.' : 'apagada.') + ' ' + waterStatus(water)
  }
  if (/tanque|nivel|agua/.test(query)) return waterStatus(water)
  if (/temperatura|calor|frio/.test(query)) return temperatureStatus(temperature)
  if (/humedad/.test(query)) return 'La humedad del huerto es de ' + humidity + ' % en el escenario seleccionado.'
  return 'Puedes probar preguntas sobre el tanque, la temperatura, la humedad, la bomba o el pH. Elige otro escenario para ver cómo cambian las respuestas sobre las lecturas.'
}

function appendMessage(author, text, kind) {
  const message = document.createElement('div')
  message.className = 'message ' + kind
  const label = document.createElement('strong')
  label.textContent = author
  const content = document.createElement('p')
  content.textContent = text
  message.append(label, content)
  messages.append(message)
}

function ask(question) {
  const text = question.trim()
  if (!text) return false
  appendMessage('Tú', text, 'user')
  appendMessage('HydroBot', exampleReply(text, currentReadings()), 'bot')
  messages.scrollTop = messages.scrollHeight
  return true
}

picker.addEventListener('change', updateReadings)
document.querySelectorAll('.chips button').forEach(button => {
  button.addEventListener('click', () => ask(button.textContent))
})
document.querySelector('#composer').addEventListener('submit', event => {
  event.preventDefault()
  if (ask(input.value)) input.value = ''
  input.focus()
})

updateReadings()

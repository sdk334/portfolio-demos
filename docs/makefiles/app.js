const button = document.querySelector('#run')
const output = document.querySelector('#output')

button.addEventListener('click', async () => {
  button.disabled = true
  try {
    const response = await fetch('ejecucion.txt')
    if (!response.ok) throw new Error()
    const text = await response.text()
    output.textContent = text
  } catch {
    output.textContent = 'No se pudo cargar la salida de la ejecución.'
  } finally {
    button.disabled = false
  }
})

const canvas = document.querySelector('#ppm')
try {
  const response = await fetch('captura.ppm')
  if (!response.ok) throw new Error()
  const [format, width, height, max, ...samples] = (await response.text()).trim().split(/\s+/)
  if (format !== 'P3' || samples.length !== Number(width) * Number(height) * 3) throw new Error()
  canvas.width = Number(width)
  canvas.height = Number(height)
  const context = canvas.getContext('2d')
  const image = context.createImageData(canvas.width, canvas.height)
  for (let i = 0, pixel = 0; i < samples.length; i += 3, pixel += 4) {
    for (let channel = 0; channel < 3; channel++) {
      image.data[pixel + channel] = Number(samples[i + channel]) * 255 / Number(max)
    }
    image.data[pixel + 3] = 255
  }
  context.putImageData(image, 0, 0)
} catch {
  const message = document.createElement('p')
  message.textContent = 'No se pudo mostrar la imagen PPM.'
  canvas.replaceWith(message)
}

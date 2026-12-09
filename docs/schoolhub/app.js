const storageKey = 'schoolhub.demo.students.v1'
const examples = [
  { number: '910001', name: 'Álex Robles', group: '1-A' },
  { number: '910002', name: 'Dani Luna', group: '1-B' },
  { number: '910003', name: 'Paz Solís', group: '2-A' },
]
const form = document.querySelector('#student-form')
const list = document.querySelector('#students')
const search = document.querySelector('#search')
const status = document.querySelector('#status')
const cancel = document.querySelector('#cancel')
const fields = form.elements
let students = loadStudents()
let editing = null

function loadStudents() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey))
    return Array.isArray(saved) ? saved : examples
  } catch {
    return examples
  }
}

function saveStudents(updated, message) {
  students = updated
  try {
    localStorage.setItem(storageKey, JSON.stringify(students))
    status.textContent = message
  } catch {
    status.textContent = message + ' El cambio durará hasta recargar.'
  }
  render()
}

function stopEditing() {
  editing = null
  form.reset()
  fields.number.readOnly = false
  cancel.hidden = true
  document.querySelector('#form-title').textContent = 'Registrar alumno'
}

function edit(student) {
  editing = student.number
  for (const key of ['number', 'name', 'group']) fields[key].value = student[key]
  fields.number.readOnly = true
  cancel.hidden = false
  document.querySelector('#form-title').textContent = 'Editar alumno'
  fields.name.focus()
}

function action(label, student, handler) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'secondary'
  button.textContent = label
  button.setAttribute('aria-label', label + ' a ' + student.name)
  button.addEventListener('click', handler)
  return button
}

function render() {
  const query = search.value.trim().toLocaleLowerCase('es')
  const results = students.filter(({ name, number }) =>
    name.toLocaleLowerCase('es').includes(query) || number.includes(query))
  list.replaceChildren()
  for (const student of results) {
    const row = list.insertRow()
    for (const key of ['number', 'name', 'group']) row.insertCell().textContent = student[key]
    row.insertCell().append(
      action('Editar', student, () => edit(student)),
      ' ',
      action('Eliminar', student, () => {
        if (!confirm('¿Eliminar a ' + student.name + '?')) return
        if (editing === student.number) stopEditing()
        saveStudents(students.filter(item => item.number !== student.number), 'Alumno eliminado.')
      }),
    )
  }
  document.querySelector('#empty').hidden = results.length > 0
}

form.addEventListener('submit', event => {
  event.preventDefault()
  const updated = Object.fromEntries(new FormData(form))
  updated.name = updated.name.trim()
  if (!updated.name) {
    status.textContent = 'Introduce el nombre del alumno.'
    fields.name.focus()
    return
  }
  if (!editing && students.some(student => student.number === updated.number)) {
    status.textContent = 'Ya existe un alumno con esa boleta.'
    fields.number.focus()
    return
  }
  const next = editing
    ? students.map(student => student.number === editing ? updated : student)
    : [...students, updated]
  stopEditing()
  saveStudents(next, 'Alumno guardado.')
})

search.addEventListener('input', render)
cancel.addEventListener('click', stopEditing)
document.querySelector('#reset').addEventListener('click', () => {
  if (!confirm('¿Restablecer los alumnos de ejemplo?')) return
  stopEditing()
  search.value = ''
  saveStudents(examples, 'Datos de ejemplo restaurados.')
})
render()

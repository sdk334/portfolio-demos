const printerKey = 'park10_mobile_printer';
const printerDefaults = { address: '', paper: '58', title: 'PARK / 10', footer: 'Gracias por su visita', cut: false, automatic: false };
let printerSettings = { ...printerDefaults };
try {
  printerSettings = { ...printerDefaults, ...JSON.parse(localStorage.getItem(printerKey)) };
} catch {
  // Se usan los valores iniciales si los ajustes anteriores no se pueden leer.
}

const printerElement = id => document.getElementById(id);

window.showPrinterStatus = message => {
  printerElement('printer-status').textContent = message;
};

window.showPrinterDevices = devices => {
  const select = printerElement('printer-device');
  const address = select.value || printerSettings.address;
  select.replaceChildren(new Option('Selecciona una impresora', ''));
  for (const device of devices) select.add(new Option(device.name, device.address));
  if (address && !devices.some(device => device.address === address)) {
    select.add(new Option(address, address));
  }
  select.value = address;
};

window.renderParkingPrintJob = async (jobId, ticket) => {
  try {
    const receipt = await buildParkingTicketESC(ticket, printerSettings);
    window.AndroidPrinter.submitPrintData(jobId, receipt.toBase64());
  } catch {
    window.AndroidPrinter.submitPrintData(jobId, '');
  }
};

function readPrinterSettings() {
  return {
    address: printerElement('printer-device').value,
    paper: printerElement('printer-paper').value,
    title: printerElement('printer-title').value.trim() || printerDefaults.title,
    footer: printerElement('printer-footer').value.trim(),
    cut: printerElement('printer-cut').checked,
    automatic: printerElement('printer-auto').checked
  };
}

document.addEventListener('DOMContentLoaded', () => {
  const bridge = window.AndroidPrinter;
  const form = printerElement('printer-settings');
  if (!bridge) {
    for (const field of form.elements) field.disabled = true;
    window.showPrinterStatus('La impresión Bluetooth está disponible en la app Android.');
    return;
  }
  window.showPrinterDevices([]);
  for (const field of ['paper', 'title', 'footer']) {
    printerElement('printer-' + field).value = printerSettings[field];
  }
  printerElement('printer-cut').checked = printerSettings.cut;
  printerElement('printer-auto').checked = printerSettings.automatic;
  bridge.configure(printerSettings.address, printerSettings.automatic);
  printerElement('printer-refresh').onclick = () => bridge.listDevices();
  form.addEventListener('submit', event => {
    event.preventDefault();
    const settings = readPrinterSettings();
    if (settings.automatic && !settings.address) {
      window.showPrinterStatus('Selecciona una impresora para activar la impresión automática.');
      return;
    }
    printerSettings = settings;
    localStorage.setItem(printerKey, JSON.stringify(settings));
    bridge.configure(settings.address, settings.automatic);
    window.showPrinterStatus(settings.automatic
      ? 'Impresión automática activada. Mantén la app abierta con la cuenta de operador.'
      : 'Ajustes guardados.');
  });
  printerElement('printer-test').onclick = async () => {
    const settings = readPrinterSettings();
    if (!settings.address) {
      window.showPrinterStatus('Selecciona una impresora para imprimir la prueba.');
      return;
    }
    try {
      const ticket = { id: 'PRUEBA PARK / 10', spot: '01', entryTime: Date.now(), hourlyRate: 20 };
      const receipt = await buildParkingTicketESC(ticket, settings);
      bridge.printTest(settings.address, receipt.toBase64());
    } catch {
      window.showPrinterStatus('No se pudo preparar el ticket de prueba.');
    }
  };
});

/**
 * app.js — Controlador principal del Sistema POS para Rosticería.
 * Lógica de negocio, interfaz de usuario táctil, modales y comunicación nativa.
 */

let metodoPagoSeleccionado = 'EFECTIVO';
let temporizadorInactividad = null;
const TIEMPO_INACTIVIDAD_MS = 3 * 60 * 1000; // 3 minutos (RF-43)

document.addEventListener('DOMContentLoaded', async () => {
    inicializarTecladoPin();
    configurarEventosInactividad();
    inicializarSelectorCategorias();
    configurarInputsActivacion();
    const cachedLogo = localStorage.getItem('pasteleria_pos_logo') || localStorage.getItem('rosticeria_pos_logo');
    if (cachedLogo) {
        aplicarLogoLogin(cachedLogo);
    }
    await cargarConfiguracionGeneral();
    await verificarLicenciaInicial();
});

// ----------------------------------------------------
// 1. CONTROL DE ACCESO POR PIN (RF-34, RF-39, RNF-16, RNF-17)
// ----------------------------------------------------
function inicializarTecladoPin() {
    const botones = document.querySelectorAll('.teclado-pin .btn-num');
    botones.forEach(btn => {
        const accion = (e) => {
            if (e) {
                e.preventDefault();
                e.stopPropagation();
            }
            const digito = btn.getAttribute('data-digito');
            if (Estado.pinBuffer.length < 4) {
                Estado.pinBuffer += digito;
                actualizarIndicadorPin();
                if (Estado.pinBuffer.length === 4) {
                    procesarAutenticacionPin(Estado.pinBuffer);
                }
            }
        };

        btn.addEventListener('pointerdown', accion);
        btn.addEventListener('click', (e) => e.preventDefault());
    });

    const borrarAccion = (e) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        if (Estado.pinBuffer.length > 0) {
            Estado.pinBuffer = Estado.pinBuffer.slice(0, -1);
            actualizarIndicadorPin();
        }
    };

    const limpiarAccion = (e) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        Estado.pinBuffer = '';
        actualizarIndicadorPin();
    };

    const btnBorrar = document.getElementById('btn-borrar-pin');
    btnBorrar?.addEventListener('pointerdown', borrarAccion);
    btnBorrar?.addEventListener('click', (e) => e.preventDefault());

    const btnLimpiar = document.getElementById('btn-limpiar-pin');
    btnLimpiar?.addEventListener('pointerdown', limpiarAccion);
    btnLimpiar?.addEventListener('click', (e) => e.preventDefault());

    // Soporte para teclado físico o entrada rápida por tecla
    window.addEventListener('keydown', (e) => {
        const pantallaAcceso = document.getElementById('pantalla-acceso');
        if (pantallaAcceso && pantallaAcceso.classList.contains('activa')) {
            if (e.key >= '0' && e.key <= '9') {
                if (Estado.pinBuffer.length < 4) {
                    Estado.pinBuffer += e.key;
                    actualizarIndicadorPin();
                    if (Estado.pinBuffer.length === 4) {
                        procesarAutenticacionPin(Estado.pinBuffer);
                    }
                }
            } else if (e.key === 'Backspace') {
                borrarAccion();
            } else if (e.key === 'Escape' || e.key === 'Delete') {
                limpiarAccion();
            }
        }
    });
}

// Atajo para botones de demo
window.usarPinDemo = function(pin) {
    Estado.pinBuffer = pin;
    actualizarIndicadorPin();
    procesarAutenticacionPin(pin);
};

function actualizarIndicadorPin() {
    const puntos = document.querySelectorAll('#indicador-pin .punto-pin');
    puntos.forEach((p, idx) => {
        if (idx < Estado.pinBuffer.length) {
            p.classList.add('lleno');
        } else {
            p.classList.remove('lleno');
        }
    });
}

async function procesarAutenticacionPin(pin) {
    console.log('[Auth] Validando PIN:', pin);
    const errBox = document.getElementById('mensaje-error-pin');
    const lockBox = document.getElementById('contador-bloqueo');
    errBox.classList.add('oculto');

    try {
        const respuesta = await Puente.invocar('autenticarPin', pin);
        console.log('[Auth] Respuesta:', respuesta);
        if (respuesta && respuesta.exito) {
            Estado.usuario = respuesta.usuario;
            Estado.pinBuffer = '';
            actualizarIndicadorPin();
            await iniciarSesionUsuario();
        } else {
            Estado.pinBuffer = '';
            actualizarIndicadorPin();
            if (respuesta && respuesta.bloqueado) {
                iniciarConteoBloqueo(respuesta.tiempoBloqueo || 30);
            } else {
                errBox.textContent = (respuesta && respuesta.mensaje) || 'PIN incorrecto o no encontrado.';
                errBox.classList.remove('oculto');
                setTimeout(() => errBox.classList.add('oculto'), 3500);
            }
        }
    } catch (e) {
        console.error('[Auth] Error procesando PIN:', e);
        Estado.pinBuffer = '';
        actualizarIndicadorPin();
        errBox.textContent = 'Error de comunicación: ' + (e.message || e);
        errBox.classList.remove('oculto');
        setTimeout(() => errBox.classList.add('oculto'), 3500);
    }
}

function iniciarConteoBloqueo(segundos) {
    const lockBox = document.getElementById('contador-bloqueo');
    lockBox.classList.remove('oculto');
    let restante = segundos;

    const intervalo = setInterval(() => {
        lockBox.textContent = `Demasiados intentos fallidos. Espere ${restante}s...`;
        restante--;
        if (restante < 0) {
            clearInterval(intervalo);
            lockBox.classList.add('oculto');
        }
    }, 1000);
}

// ----------------------------------------------------
// 2. SESIÓN Y CONTROL DE TURNOS
// ----------------------------------------------------
async function verificarSesionInicial() {
    try {
        const res = await Puente.invocar('obtenerSesion');
        if (res && res.autenticado && res.usuario) {
            Estado.usuario = res.usuario;
            await iniciarSesionUsuario();
        }
    } catch (e) {
        console.error('Error al verificar sesión inicial:', e);
    }
}

async function iniciarSesionUsuario() {
    try {
        console.log('[Sesion] Iniciando sesión para:', Estado.usuario);
        document.getElementById('lbl-nombre-usuario').textContent = Estado.usuario.nombre;
        document.getElementById('lbl-rol-usuario').textContent = Estado.usuario.rol;

        // Aplicar permisos visuales según rol (RF-36)
        const esAdmin = Estado.usuario.rol === 'ADMINISTRADOR';
        document.querySelectorAll('.admin-only').forEach(el => {
            el.style.display = esAdmin ? '' : 'none';
        });

        // Cargar configuración de negocio
        await cargarConfiguracionGeneral();

        // Mostrar pantalla principal y ocultar pantalla de PIN
        mostrarPantallaPrincipal();

        // Comprobar turno activo (RF-16, RF-17, RF-42)
        const turnoRes = await Puente.invocar('obtenerTurnoActivo');
        console.log('[Sesion] Turno activo:', turnoRes);
        if (turnoRes && turnoRes.existe) {
            Estado.turno = turnoRes;
            actualizarInsigniaTurno(turnoRes);
        } else {
            Estado.turno = null;
            actualizarInsigniaTurno(null);
            if (Estado.usuario.rol === 'CAJERO') {
                mostrarModalAperturaTurno();
            }
        }

        // Cargar catálogo de productos
        await cargarCatalogo();
        reiniciarTemporizadorInactividad();
    } catch (err) {
        console.error('[Sesion] Error en iniciarSesionUsuario:', err);
        mostrarNotificacion('Error iniciando sesión: ' + (err.message || err), 'error');
    }
}

function obtenerTiempoTranscurridoTurno(fechaAperturaStr) {
    if (!fechaAperturaStr) return { horas: 0, minutos: 0, totalHoras: 0, texto: '--', excede24h: false };
    const str = fechaAperturaStr.includes('T') ? fechaAperturaStr : fechaAperturaStr.replace(' ', 'T');
    const aperturaMs = Date.parse(str);
    if (isNaN(aperturaMs)) return { horas: 0, minutos: 0, totalHoras: 0, texto: '--', excede24h: false };

    const diffMs = Math.max(0, Date.now() - aperturaMs);
    const totalMinutos = Math.floor(diffMs / (1000 * 60));
    const horas = Math.floor(totalMinutos / 60);
    const mins = totalMinutos % 60;
    const totalHoras = diffMs / (1000 * 60 * 60);
    const excede24h = totalHoras >= 24.0;

    let texto = '';
    if (horas >= 24) {
        const dias = Math.floor(horas / 24);
        const remHoras = horas % 24;
        texto = `${dias}d ${remHoras}h ${mins}m`;
    } else if (horas > 0) {
        texto = `${horas}h ${mins}m`;
    } else {
        texto = `${mins} min`;
    }

    return { horas, minutos: mins, totalHoras, texto, excede24h };
}

function formatearDuracionLegible(horas, mins) {
    if (horas >= 24) {
        const dias = Math.floor(horas / 24);
        const remHoras = horas % 24;
        return `${dias} día${dias > 1 ? 's' : ''} ${remHoras} hr${remHoras !== 1 ? 's' : ''} ${mins} min`;
    } else if (horas > 0) {
        return `${horas} hr${horas !== 1 ? 's' : ''} ${mins} min`;
    } else {
        return `${mins} min`;
    }
}

function calcularHorasTurno(fechaAperturaStr) {
    const info = obtenerTiempoTranscurridoTurno(fechaAperturaStr);
    return info.totalHoras;
}

function turnoExcede24Horas(turno) {
    if (!turno || (!turno.id && !turno.existe)) return false;
    if (turno.masDe24Horas === true) return true;
    const info = obtenerTiempoTranscurridoTurno(turno.fechaApertura);
    return info.excede24h;
}

function solicitarCierreTurno() {
    cerrarModales();
    if (Estado.usuario && Estado.usuario.rol === 'ADMINISTRADOR') {
        navegarA('corte');
        if (Estado.turno && (Estado.turno.id || Estado.turno.existe)) {
            abrirModalCierreAdministrativo();
        } else {
            mostrarModalAperturaTurno();
        }
    } else {
        if (Estado.turno && (Estado.turno.id || Estado.turno.existe)) {
            abrirModalCierreCiego();
        } else {
            mostrarNotificacion('No hay un turno activo en la caja para cerrar.', 'alerta');
        }
    }
}
window.solicitarCierreTurno = solicitarCierreTurno;
window.solicitarRealizarCorte = solicitarCierreTurno;

function mostrarModalTurnoExcedido24h() {
    const modalAdmin = document.getElementById('modal-cierre-administrativo');
    const modalCiego = document.getElementById('modal-cierre-ciego');
    if ((modalAdmin && !modalAdmin.classList.contains('oculto')) ||
        (modalCiego && !modalCiego.classList.contains('oculto'))) {
        return;
    }
    const fechaApertura = (Estado.turno && Estado.turno.fechaApertura) || '--';
    const info = obtenerTiempoTranscurridoTurno(fechaApertura);
    const lblFecha = document.getElementById('lbl-alerta-24h-fecha');
    if (lblFecha) {
        lblFecha.textContent = `${fechaApertura} (Lleva: ${formatearDuracionLegible(info.horas, info.minutos)} abierto)`;
    }
    document.getElementById('modal-alerta-turno-24h')?.classList.remove('oculto');
}

function actualizarInsigniaTurno(turno) {
    const insignia = document.getElementById('insignia-turno');
    const lblEstado = document.getElementById('lbl-estado-turno');
    const banner24h = document.getElementById('banner-alerta-turno-24h');
    const txtDetalle = document.getElementById('txt-detalle-alerta-24h');
    if (!insignia) return;

    if (turno && (turno.id || turno.existe)) {
        const esExcedido = turnoExcede24Horas(turno);
        const info = obtenerTiempoTranscurridoTurno(turno.fechaApertura);
        const duracionTexto = formatearDuracionLegible(info.horas, info.minutos);

        if (esExcedido) {
            insignia.className = 'insignia-turno turno-alerta-24h';
            const texto = '⚠️ TURNO > 24H (CERRAR)';
            if (lblEstado) lblEstado.textContent = texto;
            if (banner24h) {
                banner24h.classList.remove('oculto');
                if (txtDetalle) {
                    txtDetalle.textContent = `Turno abierto el ${turno.fechaApertura || '--'} (Lleva: ${duracionTexto} activo). Es obligatorio realizar el corte y cierre de caja para poder recibir y cobrar órdenes.`;
                }
            }
            mostrarModalTurnoExcedido24h();
        } else {
            insignia.className = 'insignia-turno turno-abierto';
            const texto = 'TURNO DE CAJA ACTIVO';
            if (lblEstado) lblEstado.textContent = texto;
            if (banner24h) banner24h.classList.add('oculto');
        }
    } else {
        insignia.className = 'insignia-turno turno-cerrado';
        const texto = 'TURNO CERRADO';
        if (lblEstado) lblEstado.textContent = texto;
        if (banner24h) banner24h.classList.add('oculto');
    }
}

function mostrarPantallaPrincipal() {
    document.getElementById('pantalla-acceso').classList.remove('activa');
    document.getElementById('pantalla-acceso').classList.add('oculto');
    document.getElementById('pantalla-principal').classList.remove('oculto');
    document.getElementById('pantalla-principal').classList.add('activa');
    navegarA('ventas');
}

function alPulsarInsigniaTurno() {
    if (!Estado.turno || !Estado.turno.existe) {
        mostrarModalAperturaTurno();
    } else if (turnoExcede24Horas(Estado.turno)) {
        if (Estado.usuario && Estado.usuario.rol === 'ADMINISTRADOR') {
            abrirModalCierreAdministrativo();
        } else {
            mostrarModalTurnoExcedido24h();
        }
    } else {
        navegarA('corte');
    }
}

function cancelarAperturaTurno() {
    document.getElementById('modal-apertura-turno').classList.add('oculto');
    // Solo si es cajero y no tiene turno debe bloquear sesión
    if (Estado.usuario && Estado.usuario.rol === 'CAJERO' && (!Estado.turno || !Estado.turno.existe)) {
        bloquearSesion();
    }
}

function solicitarSalirSesion() {
    bloquearSesion();
}
window.solicitarSalirSesion = solicitarSalirSesion;


function bloquearSesion() {
    document.querySelectorAll('.modal-fondo').forEach(m => m.classList.add('oculto'));
    document.getElementById('pantalla-principal').classList.remove('activa');
    document.getElementById('pantalla-principal').classList.add('oculto');
    document.getElementById('pantalla-acceso').classList.remove('oculto');
    document.getElementById('pantalla-acceso').classList.add('activa');
    Estado.pinBuffer = '';
    actualizarIndicadorPin();
}

function configurarEventosInactividad() {
    ['touchstart', 'pointerdown', 'click', 'keydown'].forEach(evt => {
        window.addEventListener(evt, () => reiniciarTemporizadorInactividad(), { passive: true });
    });
}

function reiniciarTemporizadorInactividad() {
    if (temporizadorInactividad) clearTimeout(temporizadorInactividad);
    temporizadorInactividad = setTimeout(() => {
        if (Estado.usuario) {
            bloquearSesion();
            mostrarNotificacion('Sesión bloqueada por inactividad.');
        }
    }, TIEMPO_INACTIVIDAD_MS);
}

// ----------------------------------------------------
// 3. APERTURA Y CIERRE DE TURNO (RF-16, RF-21)
// ----------------------------------------------------
function mostrarModalAperturaTurno() {
    document.getElementById('modal-apertura-turno').classList.remove('oculto');
}

async function confirmarAperturaTurno() {
    const input = document.getElementById('txt-monto-apertura');
    const monto = parseFloat(input.value) || 0;
    if (monto < 0) {
        mostrarNotificacion('Monto inicial inválido.', 'error');
        return;
    }

    try {
        const res = await Puente.invocar('abrirTurno', monto);
        if (res.exito) {
            document.getElementById('modal-apertura-turno').classList.add('oculto');
            const turnoRes = await Puente.invocar('obtenerTurnoActivo');
            Estado.turno = turnoRes;
            actualizarInsigniaTurno(turnoRes);
            if (Estado.vistaActual === 'corte') {
                actualizarInfoTurnoCorte();
                await cargarListaTurnosCorte();
                await cargarTablaTurnosCorte();
            } else {
                mostrarPantallaPrincipal();
            }
            mostrarNotificacion(res.mensaje || 'Turno iniciado con éxito', 'exito');
        } else {
            mostrarNotificacion(res.mensaje, 'error');
        }
    } catch (e) {
        mostrarNotificacion('Error al abrir turno', 'error');
    }
}

function abrirModalCierreCiego() {
    const input = document.getElementById('txt-efectivo-contado-cierre');
    if (input) {
        input.value = '';
        setTimeout(() => input.focus(), 150);
    }
    document.getElementById('modal-cierre-ciego').classList.remove('oculto');
}

function agregarMontoCierre(monto) {
    const input = document.getElementById('txt-efectivo-contado-cierre');
    if (!input) return;
    const actual = parseFloat(input.value) || 0;
    input.value = (actual + monto).toFixed(2);
}

async function confirmarCierreCiego() {
    const input = document.getElementById('txt-efectivo-contado-cierre');
    if (!input || input.value.trim() === '') {
        mostrarNotificacion('Debe capturar el efectivo en caja.', 'error');
        return;
    }

    const btnConfirmar = document.getElementById('btn-confirmar-cierre-ciego');
    if (btnConfirmar) {
        btnConfirmar.disabled = true;
        btnConfirmar.innerHTML = '⏳ Concluyendo...';
    }

    const contado = parseFloat(input.value) || 0;
    try {
        const res = await Puente.invocar('cerrarTurnoCiego', contado);
        if (res.exito) {
            cerrarModales();
            Estado.usuario = null;
            Estado.turno = null;
            actualizarInsigniaTurno(null);
            Estado.vaciarCarrito();
            actualizarInterfazCarrito();
            bloquearSesion();
            mostrarNotificacion(res.mensaje, 'exito');
        } else {
            mostrarNotificacion(res.mensaje, 'error');
        }
    } catch (e) {
        mostrarNotificacion('Error al cerrar turno', 'error');
    } finally {
        if (btnConfirmar) {
            btnConfirmar.disabled = false;
            btnConfirmar.innerHTML = '🔒 Confirmar Cierre de Turno';
        }
    }
}

// ----------------------------------------------------
// CIERRE DE TURNO ADMINISTRATIVO (RF-22 a RF-26)
// ----------------------------------------------------
let cierreAdminEsperadoActual = 0;

async function abrirModalCierreAdministrativo() {
    const modal = document.getElementById('modal-cierre-administrativo');
    if (!modal) return;

    const lblCajero = document.getElementById('lbl-cierre-admin-cajero');
    const lblApertura = document.getElementById('lbl-cierre-admin-apertura');
    const lblVentasEfvo = document.getElementById('lbl-cierre-admin-ventas-efvo');
    const lblGastos = document.getElementById('lbl-cierre-admin-gastos');
    const lblEsperado = document.getElementById('lbl-cierre-admin-esperado');
    const txtContado = document.getElementById('txt-efectivo-contado-admin');

    const cajeroNombre = (Estado.turno && (Estado.turno.cajeroNombre || Estado.turno.cajero)) || 'Cajero Principal';
    const apertura = (Estado.turno && Estado.turno.montoApertura) || 0;

    if (lblCajero) lblCajero.textContent = cajeroNombre;
    if (lblApertura) lblApertura.textContent = `$${apertura.toFixed(2)}`;

    try {
        let vEf = 0;
        let totGastos = 0;
        let esperado = apertura;

        // IMPORTANTE: Consultar el corte exclusivo del turno actual que se está cerrando,
        // garantizando que NO se acumulen ventas ni gastos de turnos anteriores de la jornada.
        if (Estado.turno && (Estado.turno.id || Estado.turno.existe)) {
            const turnoId = Estado.turno.id;
            const corteTurno = await Puente.invocar('obtenerCorteTurno', turnoId);
            if (corteTurno && corteTurno.exito) {
                vEf = corteTurno.ventasEfectivo || 0;
                totGastos = corteTurno.totalGastos || 0;
                esperado = corteTurno.efectivoEsperado !== undefined ? corteTurno.efectivoEsperado : (apertura + vEf - totGastos);
                if (corteTurno.montoApertura !== undefined) {
                    if (lblApertura) lblApertura.textContent = `$${corteTurno.montoApertura.toFixed(2)}`;
                }
            }
        }
        cierreAdminEsperadoActual = esperado;

        if (lblVentasEfvo) lblVentasEfvo.textContent = `+$${vEf.toFixed(2)}`;
        if (lblGastos) lblGastos.textContent = `-$${totGastos.toFixed(2)}`;
        if (lblEsperado) lblEsperado.textContent = `$${esperado.toFixed(2)}`;
    } catch (e) {
        console.error('Error calculando esperado para cierre administrativo:', e);
        cierreAdminEsperadoActual = apertura;
        if (lblEsperado) lblEsperado.textContent = `$${apertura.toFixed(2)}`;
    }

    if (txtContado) {
        txtContado.value = '';
        setTimeout(() => txtContado.focus(), 150);
    }
    alEscribirContadoAdmin('');
    modal.classList.remove('oculto');
}
window.abrirModalCierreAdministrativo = abrirModalCierreAdministrativo;

function alEscribirContadoAdmin(val) {
    const contado = parseFloat(val) || 0;
    const dif = contado - cierreAdminEsperadoActual;
    const badge = document.getElementById('lbl-cierre-admin-diferencia');
    if (!badge) return;

    if (!val || val.trim() === '') {
        badge.textContent = '-- (Capture efectivo físico)';
        badge.className = 'badge-diferencia';
    } else if (Math.abs(dif) < 0.01) {
        badge.textContent = '✅ $0.00 (CUADRADO)';
        badge.className = 'badge-diferencia positivo';
    } else if (dif > 0) {
        badge.textContent = `🟢 +$${dif.toFixed(2)} (SOBRANTE)`;
        badge.className = 'badge-diferencia positivo';
    } else {
        badge.textContent = `🔴 -$${Math.abs(dif).toFixed(2)} (FALTANTE)`;
        badge.className = 'badge-diferencia alerta';
    }
}
window.alEscribirContadoAdmin = alEscribirContadoAdmin;

function agregarMontoCierreAdmin(monto) {
    const input = document.getElementById('txt-efectivo-contado-admin');
    if (!input) return;
    const actual = parseFloat(input.value) || 0;
    input.value = (actual + monto).toFixed(2);
    alEscribirContadoAdmin(input.value);
}
window.agregarMontoCierreAdmin = agregarMontoCierreAdmin;

function copiarEsperadoAContadoAdmin() {
    const input = document.getElementById('txt-efectivo-contado-admin');
    if (!input) return;
    input.value = Math.max(0, cierreAdminEsperadoActual).toFixed(2);
    alEscribirContadoAdmin(input.value);
}
window.copiarEsperadoAContadoAdmin = copiarEsperadoAContadoAdmin;

function limpiarContadoAdmin() {
    const input = document.getElementById('txt-efectivo-contado-admin');
    if (!input) return;
    input.value = '';
    alEscribirContadoAdmin('');
}
window.limpiarContadoAdmin = limpiarContadoAdmin;

async function confirmarCierreAdministrativo() {
    const input = document.getElementById('txt-efectivo-contado-admin');
    if (!input || input.value.trim() === '') {
        mostrarNotificacion('Debe capturar el efectivo en caja para el arqueo.', 'error');
        return;
    }

    const btnConfirmar = document.getElementById('btn-confirmar-cierre-admin');
    if (btnConfirmar) {
        btnConfirmar.disabled = true;
        btnConfirmar.innerHTML = '⏳ Concluyendo turno...';
    }

    const contado = parseFloat(input.value) || 0;
    const imprimir = document.getElementById('chk-cierre-admin-imprimir')?.checked !== false;

    try {
        const res = await Puente.invocar('cerrarTurnoAdministrativo', contado, imprimir);
        if (res && res.exito) {
            cerrarModales();
            Estado.turno = null;
            actualizarInsigniaTurno(null);
            mostrarNotificacion(res.mensaje || 'Corte de caja guardado y turno concluido exitosamente.', 'exito');
            if (imprimir) {
                mostrarNotificacion('Ticket de corte enviado a la cola de impresión.', 'info');
            }
            // Recargar datos completos del corte sin acumulación
            turnoSeleccionadoCorteId = null;
            await cargarDetalleCorte();
            await actualizarInfoTurnoCorte();
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo guardar el corte de caja.', 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al procesar el corte de caja: ' + (e.message || e), 'error');
    } finally {
        if (btnConfirmar) {
            btnConfirmar.disabled = false;
            btnConfirmar.innerHTML = '<span class="btn-corte-icono">🧾</span> <span>Guardar Corte de Caja</span>';
        }
    }
}
window.confirmarCierreAdministrativo = confirmarCierreAdministrativo;

// ----------------------------------------------------
// 4. CATÁLOGO Y CARRITO (RF-01 a RF-09)
// ----------------------------------------------------
async function cargarCatalogo() {
    try {
        await cargarCategorias();
        const lista = await Puente.invocar('obtenerProductos');
        Estado.catalogo = Array.isArray(lista) ? lista : [];
        renderizarCatalogo();
    } catch (e) {
        console.error('Error cargando catálogo:', e);
    }
}

async function cargarCategorias() {
    try {
        const cats = await Puente.invocar('obtenerCategorias');
        Estado.categorias = Array.isArray(cats) ? cats : [];
        renderizarBarraCategorias();
        actualizarSelectCategoriasModal();
    } catch (e) {
        console.error('Error cargando categorías:', e);
    }
}

function renderizarBarraCategorias() {
    const barra = document.getElementById('barra-categorias');
    if (!barra) return;

    barra.innerHTML = '';

    const btnTodos = document.createElement('button');
    btnTodos.className = `cat-pill ${Estado.categoriaActiva === 'TODOS' ? 'activa' : ''}`;
    btnTodos.setAttribute('data-cat', 'TODOS');
    btnTodos.textContent = 'Todos';
    btnTodos.onclick = () => seleccionarCategoria('TODOS');
    barra.appendChild(btnTodos);

    (Estado.categorias || []).forEach(cat => {
        const btn = document.createElement('button');
        const activa = Estado.categoriaActiva.toLowerCase() === cat.nombre.toLowerCase();
        btn.className = `cat-pill ${activa ? 'activa' : ''}`;
        btn.setAttribute('data-cat', cat.nombre);
        btn.textContent = cat.nombre;
        btn.onclick = () => seleccionarCategoria(cat.nombre);
        barra.appendChild(btn);
    });
}

function seleccionarCategoria(nombreCat) {
    Estado.categoriaActiva = nombreCat;
    const barra = document.getElementById('barra-categorias');
    if (barra) {
        barra.querySelectorAll('.cat-pill').forEach(b => {
            const dataCat = b.getAttribute('data-cat');
            if (dataCat && dataCat.toLowerCase() === nombreCat.toLowerCase()) {
                b.classList.add('activa');
            } else {
                b.classList.remove('activa');
            }
        });
    }
    renderizarCatalogo();
}

function actualizarSelectCategoriasModal() {
    const sel = document.getElementById('prod-categoria');
    if (!sel) return;
    const valPrevio = sel.value;
    sel.innerHTML = '';
    (Estado.categorias || []).forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat.nombre;
        opt.textContent = cat.nombre;
        sel.appendChild(opt);
    });
    if (valPrevio && Array.from(sel.options).some(o => o.value.toLowerCase() === valPrevio.toLowerCase())) {
        sel.value = valPrevio;
    }
}

function inicializarSelectorCategorias() {
    renderizarBarraCategorias();
}

function renderizarCatalogo() {
    const contenedor = document.getElementById('cuadricula-productos');
    contenedor.innerHTML = '';

    const filtrados = Estado.categoriaActiva === 'TODOS'
        ? Estado.catalogo
        : Estado.catalogo.filter(p => p.categoria.toLowerCase() === Estado.categoriaActiva.toLowerCase());

    filtrados.forEach(prod => {
        const tarjeta = document.createElement('div');
        tarjeta.className = `tarjeta-producto ${prod.disponible ? '' : 'no-disponible'}`;
        tarjeta.innerHTML = `
            <div class="prod-cabecera">
                <span class="prod-nombre">${prod.nombre}</span>
            </div>
            <div class="prod-pie">
                <span class="prod-cat-badge">${prod.categoria}</span>
                <span class="prod-precio">$${prod.precio.toFixed(2)}</span>
            </div>
        `;
        if (prod.disponible) {
            tarjeta.addEventListener('click', () => {
                Estado.agregarAlCarrito(prod);
                actualizarInterfazCarrito();
            });
        }
        contenedor.appendChild(tarjeta);
    });
}

function actualizarInterfazCarrito() {
    const lista = document.getElementById('lista-carrito');
    lista.innerHTML = '';

    if (Estado.carrito.length === 0) {
        lista.innerHTML = '<div class="carrito-vacio">Toca un producto para agregarlo al carrito</div>';
        const elArt = document.getElementById('resumen-cant-articulos');
        if (elArt) elArt.textContent = '0';
        document.getElementById('resumen-total-carrito').textContent = '$0.00';
        document.getElementById('btn-cobrar-total').textContent = '$0.00';
        document.getElementById('btn-cobrar').disabled = true;
        return;
    }

    Estado.carrito.forEach(item => {
        const el = document.createElement('div');
        el.className = 'item-carrito';
        const tieneNotas = item.notas && item.notas.trim().length > 0;
        const htmlNotas = tieneNotas 
            ? `<span class="item-notas-badge" onclick="abrirModalNotasItem(${item.productoId})" title="Toca para editar opciones">📝 ${item.notas}</span>`
            : `<button type="button" class="btn-notas-item" onclick="abrirModalNotasItem(${item.productoId})">📝 Notas</button>`;

        el.innerHTML = `
            <div class="item-carrito-arriba">
                <span class="item-nombre">${item.nombre}</span>
                <span class="item-subtotal">$${item.subtotal.toFixed(2)}</span>
            </div>
            <div class="item-carrito-abajo">
                <span class="item-precio-unitario">$${item.precioUnitario.toFixed(2)} c/u</span>
                ${htmlNotas}
                <div class="controles-cantidad">
                    <button class="btn-cant" onclick="Estado.modificarCantidad(${item.productoId}, -1); actualizarInterfazCarrito();">-</button>
                    <span class="item-cant-numero">${item.cantidad}</span>
                    <button class="btn-cant" onclick="Estado.modificarCantidad(${item.productoId}, 1); actualizarInterfazCarrito();">+</button>
                    <button class="btn-eliminar-item" onclick="Estado.eliminarDelCarrito(${item.productoId}); actualizarInterfazCarrito();" title="Eliminar de la orden">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        </svg>
                    </button>
                </div>
            </div>
        `;
        lista.appendChild(el);
    });

    const total = Estado.obtenerTotalCarrito();
    const cant = Estado.obtenerCantidadArticulos();

    const elArt = document.getElementById('resumen-cant-articulos');
    if (elArt) elArt.textContent = cant.toString();
    document.getElementById('resumen-total-carrito').textContent = `$${total.toFixed(2)}`;
    document.getElementById('btn-cobrar-total').textContent = `$${total.toFixed(2)}`;
    document.getElementById('btn-cobrar').disabled = total <= 0;
}

function abrirModalNotasItem(productoId) {
    const item = Estado.carrito.find(i => i.productoId === productoId);
    if (!item) return;

    document.getElementById('modal-modificadores-prod-id').value = productoId;
    document.getElementById('modal-modificadores-subtitulo').textContent = `${item.nombre} ($${item.precioUnitario.toFixed(2)} c/u)`;
    const txtInput = document.getElementById('modal-modificadores-texto');
    txtInput.value = item.notas || '';

    // Sincronizar chips activos
    const notasActuales = (item.notas || '').toLowerCase();
    document.querySelectorAll('.chip-modificador').forEach(btn => {
        const textoChip = btn.textContent.replace(/^[^\wáéíóúÁÉÍÓÚñÑ]+/, '').trim().toLowerCase();
        if (notasActuales.includes(textoChip)) {
            btn.classList.add('activo');
        } else {
            btn.classList.remove('activo');
        }
    });

    document.getElementById('modal-modificadores-producto').classList.remove('oculto');
}

function alternarChipModificador(boton, texto) {
    boton.classList.toggle('activo');
    const txtInput = document.getElementById('modal-modificadores-texto');
    let notas = txtInput.value.split(',').map(s => s.trim()).filter(s => s.length > 0);

    if (boton.classList.contains('activo')) {
        if (!notas.some(n => n.toLowerCase() === texto.toLowerCase())) {
            notas.push(texto);
        }
    } else {
        notas = notas.filter(n => n.toLowerCase() !== texto.toLowerCase());
    }

    txtInput.value = notas.join(', ');
}

function guardarModificadoresCarrito() {
    const productoId = parseInt(document.getElementById('modal-modificadores-prod-id').value);
    const textoNotas = document.getElementById('modal-modificadores-texto').value.trim();
    const item = Estado.carrito.find(i => i.productoId === productoId);
    if (item) {
        item.notas = textoNotas;
    }
    cerrarModales();
    actualizarInterfazCarrito();
}

function vaciarCarrito() {
    Estado.vaciarCarrito();
    actualizarInterfazCarrito();
}

// ----------------------------------------------------
// 5. PROCESO DE COBRO Y VENTA (RF-10 a RF-15)
// ----------------------------------------------------
function abrirModalCobro() {
    const total = Estado.obtenerTotalCarrito();
    if (total <= 0) return;

    if (!Estado.turno || !Estado.turno.existe) {
        mostrarNotificacion('Debe abrir un turno de caja antes de realizar un cobro.', 'alerta');
        mostrarModalAperturaTurno();
        return;
    }

    if (turnoExcede24Horas(Estado.turno)) {
        mostrarModalTurnoExcedido24h();
        return;
    }

    document.getElementById('modal-total-cobro').textContent = `$${total.toFixed(2)}`;
    seleccionarMetodoPago('EFECTIVO');

    // Generar billetes sugeridos
    const contBilletes = document.getElementById('botones-billetes');
    contBilletes.innerHTML = '';

    const billetes = [total, 100, 200, 500, 1000].filter((val, i, arr) => arr.indexOf(val) === i && val >= total);
    billetes.sort((a, b) => a - b).slice(0, 3).forEach(monto => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn-billete-preset';
        btn.textContent = `$${monto.toFixed(0)}`;
        btn.onclick = () => {
            document.getElementById('txt-monto-recibido').value = monto;
            montoNuevoComenzado = false;
            calcularCambio();
        };
        contBilletes.appendChild(btn);
    });

    // Botón para digitar cantidad personalizada
    const btnDigitar = document.createElement('button');
    btnDigitar.type = 'button';
    btnDigitar.className = 'btn-billete-digitar';
    btnDigitar.innerHTML = '⌨️ Digitar Cantidad';
    btnDigitar.onclick = () => {
        alternarTecladoCobro();
    };
    contBilletes.appendChild(btnDigitar);

    cerrarTecladoCobro();
    montoNuevoComenzado = false;
    document.getElementById('txt-monto-recibido').value = total.toFixed(2);
    calcularCambio();

    // Inicializar campos de Apartado con Anticipo
    alternarTipoCobro('INMEDIATO');
    const inputFechaEntrega = document.getElementById('txt-apartado-fecha-entrega');
    if (inputFechaEntrega) {
        const entregaSugerida = new Date(Date.now() + 4 * 3600 * 1000);
        const yyyy = entregaSugerida.getFullYear();
        const mm = String(entregaSugerida.getMonth() + 1).padStart(2, '0');
        const dd = String(entregaSugerida.getDate()).padStart(2, '0');
        const hh = String(entregaSugerida.getHours()).padStart(2, '0');
        inputFechaEntrega.value = `${yyyy}-${mm}-${dd}T${hh}:00`;
    }

    const c50 = document.getElementById('txt-chip-50');
    const c30 = document.getElementById('txt-chip-30');
    if (c50) c50.textContent = Math.round(total * 0.5);
    if (c30) c30.textContent = Math.round(total * 0.3);

    const inputAnticipo = document.getElementById('txt-apartado-monto-anticipo');
    if (inputAnticipo) {
        inputAnticipo.value = (total * 0.5).toFixed(2);
    }
    calcularSaldoApartado();

    document.getElementById('modal-cobro').classList.remove('oculto');
}

function seleccionarMetodoPago(metodo) {
    metodoPagoSeleccionado = metodo;
    document.querySelectorAll('.btn-metodo-pago').forEach(btn => btn.classList.remove('activo'));

    if (metodo === 'EFECTIVO') document.getElementById('btn-pago-efectivo').classList.add('activo');
    if (metodo === 'TARJETA') document.getElementById('btn-pago-tarjeta').classList.add('activo');
    if (metodo === 'TRANSFERENCIA') document.getElementById('btn-pago-transf').classList.add('activo');

    const seccionEf = document.getElementById('seccion-efectivo');
    if (metodo === 'EFECTIVO') {
        seccionEf.style.display = 'block';
    } else {
        seccionEf.style.display = 'none';
    }
}

function calcularCambio() {
    const total = Estado.obtenerTotalCarrito();
    const recibido = parseFloat(document.getElementById('txt-monto-recibido').value) || 0;
    const cambio = Math.max(0, recibido - total);
    document.getElementById('lbl-cambio-cliente').textContent = `$${cambio.toFixed(2)}`;
}

let montoNuevoComenzado = false;

function alternarTecladoCobro() {
    const teclado = document.getElementById('teclado-efectivo-cobro');
    if (!teclado) return;
    if (teclado.classList.contains('oculto')) {
        abrirTecladoCobro();
    } else {
        cerrarTecladoCobro();
    }
}

function abrirTecladoCobro() {
    const teclado = document.getElementById('teclado-efectivo-cobro');
    if (teclado) {
        teclado.classList.remove('oculto');
    }
    montoNuevoComenzado = false;
}

function cerrarTecladoCobro() {
    const teclado = document.getElementById('teclado-efectivo-cobro');
    if (teclado) {
        teclado.classList.add('oculto');
    }
}

function teclearDigitoCobro(digito) {
    const input = document.getElementById('txt-monto-recibido');
    if (!input) return;

    let valorActual = input.value.trim();

    // Si aún no se ha comenzado a digitar monto nuevo, el primer toque reemplaza el valor inicial
    if (!montoNuevoComenzado) {
        if (digito === '.') {
            valorActual = '0.';
        } else if (digito === '00') {
            valorActual = '0';
        } else {
            valorActual = digito;
        }
        montoNuevoComenzado = true;
    } else {
        if (digito === '.') {
            if (valorActual.includes('.')) return;
            if (valorActual === '') valorActual = '0';
            valorActual += '.';
        } else if (digito === '00') {
            if (valorActual === '' || valorActual === '0') {
                valorActual = '0';
            } else {
                valorActual += '00';
            }
        } else {
            if (valorActual === '0') {
                valorActual = digito;
            } else {
                valorActual += digito;
            }
        }
    }

    input.value = valorActual;
    calcularCambio();
}

function borrarUltimoDigitoCobro() {
    const input = document.getElementById('txt-monto-recibido');
    if (!input) return;
    montoNuevoComenzado = true;
    let val = input.value.toString();
    if (val.length > 0) {
        val = val.slice(0, -1);
    }
    input.value = val;
    calcularCambio();
}

function limpiarMontoCobro() {
    const input = document.getElementById('txt-monto-recibido');
    if (!input) return;
    input.value = '';
    montoNuevoComenzado = true;
    calcularCambio();
}

function ponerMontoExactoCobro() {
    const total = Estado.obtenerTotalCarrito();
    const input = document.getElementById('txt-monto-recibido');
    if (input) {
        input.value = total.toFixed(2);
        montoNuevoComenzado = false;
        calcularCambio();
    }
}

async function procesarVentaConfirmada() {
    const total = Estado.obtenerTotalCarrito();
    let recibido = total;
    let cambio = 0.0;

    if (metodoPagoSeleccionado === 'EFECTIVO') {
        recibido = parseFloat(document.getElementById('txt-monto-recibido').value) || 0;
        if (recibido < total) {
            mostrarNotificacion('El monto recibido es menor al total.', 'error');
            return;
        }
        cambio = recibido - total;
    }

    const payload = {
        total: total,
        metodoPago: metodoPagoSeleccionado,
        montoRecibido: recibido,
        cambio: cambio,
        items: Estado.carrito
    };

    const btnConfirmar = document.getElementById('btn-confirmar-venta');
    const btnCancelar = document.querySelector('#modal-cobro .btn-cancelar');
    const textoOriginalBtn = btnConfirmar ? btnConfirmar.innerHTML : '✓ Confirmar e Imprimir';

    if (btnConfirmar) {
        btnConfirmar.disabled = true;
        btnConfirmar.innerHTML = '⏳ Cobrando e imprimiendo...';
    }
    if (btnCancelar) {
        btnCancelar.disabled = true;
    }

    try {
        const res = await Puente.invocar('registrarVenta', JSON.stringify(payload));
        if (res && res.exito) {
            cerrarModales();
            Estado.vaciarCarrito();
            actualizarInterfazCarrito();

            if (res.impreso) {
                mostrarNotificacion(`✅ Venta cobrada e impresa: Folio #${res.folio}`, 'exito');
            } else if (res.sinPapel) {
                mostrarNotificacion(`⚠️ Venta cobrada (Folio #${res.folio}), pero la impresora NO tiene papel.`, 'papel');
            } else {
                mostrarNotificacion(`⚠️ Venta cobrada (Folio #${res.folio}), pero no se pudo imprimir el ticket.`, 'error');
            }
        } else {
            if (res && res.turnoExcedido24h) {
                cerrarModales();
                mostrarModalTurnoExcedido24h();
            }
            mostrarNotificacion(res?.mensaje || 'Error al procesar venta', 'error');
        }
    } catch (e) {
        mostrarNotificacion('Error de comunicación al cobrar', 'error');
    } finally {
        if (btnConfirmar) {
            btnConfirmar.disabled = false;
            btnConfirmar.innerHTML = textoOriginalBtn;
        }
        if (btnCancelar) {
            btnCancelar.disabled = false;
        }
    }
}

// ----------------------------------------------------
// 6. GASTOS (RF-18)
// ----------------------------------------------------
function abrirModalGasto() {
    const inputMotivo = document.getElementById('txt-gasto-motivo');
    const inputMonto = document.getElementById('txt-gasto-monto');
    if (inputMotivo) inputMotivo.value = '';
    if (inputMonto) inputMonto.value = '';
    document.getElementById('modal-gasto').classList.remove('oculto');
    setTimeout(() => {
        if (inputMotivo) inputMotivo.focus();
    }, 150);
}

async function guardarGastoRapido() {
    const motivo = (document.getElementById('txt-gasto-motivo')?.value || '').trim();
    const monto = parseFloat(document.getElementById('txt-gasto-monto')?.value) || 0;

    if (!motivo) {
        mostrarNotificacion('Capture el motivo o concepto del gasto.', 'error');
        return;
    }
    if (monto <= 0) {
        mostrarNotificacion('Capture un monto válido mayor a $0.00.', 'error');
        return;
    }

    try {
        const res = await Puente.invocar('registrarGasto', motivo, monto);
        if (res && res.exito) {
            cerrarModales();
            mostrarNotificacion(res.mensaje || 'Gasto registrado con éxito', 'exito');

            // Limpiar inputs
            const inputMotivo = document.getElementById('txt-gasto-motivo');
            const inputMonto = document.getElementById('txt-gasto-monto');
            if (inputMotivo) inputMotivo.value = '';
            if (inputMonto) inputMonto.value = '';

            // 1. Refrescar métricas y tablas de corte de inmediato (actualiza ambos contadores)
            await cargarDetalleCorte(Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy());

            // 2. Si es cajero, actualizar su tabla de gastos
            if (Estado.turno && Estado.turno.id) {
                await cargarGastosTurnoCajero(Estado.turno.id);
            }

            // 3. Si la vista de corte está activa, mostrar la pestaña de gastos para ver el nuevo registro
            const secAdmin = document.getElementById('seccion-corte-admin');
            if (secAdmin && !secAdmin.classList.contains('oculto')) {
                cambiarTabCorte('gastos');
            }

            // 4. Actualizar la barra superior del turno
            await actualizarInfoTurnoCorte();
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo registrar el gasto', 'error');
        }
    } catch (e) {
        console.error('Error al guardar gasto:', e);
        mostrarNotificacion('Error al guardar gasto: ' + (e.message || e), 'error');
    }
}

// ----------------------------------------------------
// 7. PANELES DE ADMINISTRACIÓN Y CORTE (RF-22 a RF-26)
// ----------------------------------------------------
function navegarA(vistaId) {
    const esAdmin = Estado.usuario && Estado.usuario.rol === 'ADMINISTRADOR';
    const vistasAdmin = ['catalogo', 'usuarios', 'configuracion'];
    if (vistasAdmin.includes(vistaId) && !esAdmin) {
        mostrarNotificacion('Solo el Administrador tiene acceso a esta sección.', 'alerta');
        vistaId = 'ventas';
    }

    Estado.vistaActual = vistaId;
    document.querySelectorAll('.btn-nav').forEach(b => b.classList.remove('activo'));
    const btn = document.getElementById(`nav-btn-${vistaId}`);
    if (btn) btn.classList.add('activo');

    document.querySelectorAll('.seccion-vista').forEach(s => s.classList.remove('activa', 'oculto'));
    document.querySelectorAll('.seccion-vista').forEach(s => s.classList.add('oculto'));

    const seccion = document.getElementById(`vista-${vistaId}`);
    if (seccion) {
        seccion.classList.remove('oculto');
        seccion.classList.add('activa');
    }

    if (vistaId === 'pedidos') cargarPedidos();
    if (vistaId === 'corte') cargarListaTurnosCorte();
    if (vistaId === 'catalogo') cargarTablaCatalogoAdmin();
    if (vistaId === 'usuarios') cargarTablaUsuariosAdmin();
    if (vistaId === 'configuracion') cargarPantallaConfiguracion();
}

async function actualizarInfoTurnoCorte() {
    const bannerCorte = document.getElementById('corte-banner-turno-activo');
    const iconoReloj = document.getElementById('icono-corte-turno-reloj');
    const lblTitulo = document.getElementById('lbl-corte-turno-titulo');
    const badgeDuracion = document.getElementById('badge-corte-turno-duracion');
    const lblSubtexto = document.getElementById('lbl-corte-turno-subtexto');
    const btnBannerCierre = document.getElementById('btn-corte-banner-cierre');

    const lblCajeroEstado = document.getElementById('lbl-cajero-turno-estado');
    const lblCajeroTipo = document.getElementById('lbl-cajero-turno-tipo');
    const lblCajeroNombre = document.getElementById('lbl-cajero-turno-nombre');
    const lblCajeroHora = document.getElementById('lbl-cajero-turno-hora');

    if (Estado.turno && (Estado.turno.id || Estado.turno.existe)) {
        const infoTiempo = obtenerTiempoTranscurridoTurno(Estado.turno.fechaApertura);
        const esExcedido = infoTiempo.excede24h || turnoExcede24Horas(Estado.turno);
        const nombreResp = Estado.turno.cajeroNombre || (Estado.usuario ? Estado.usuario.nombre : 'Cajero');
        const duracionTexto = formatearDuracionLegible(infoTiempo.horas, infoTiempo.minutos);

        if (bannerCorte) {
            if (esExcedido) {
                bannerCorte.className = 'corte-banner-turno-activo alerta-24h';
                if (iconoReloj) iconoReloj.textContent = '⚠️';
                if (lblTitulo) lblTitulo.textContent = `¡ALERTA! Turno Activo #${Estado.turno.id || ''} Excede 24 Horas`;
                if (badgeDuracion) {
                    badgeDuracion.className = 'badge-duracion-turno badge-alerta-24h';
                    badgeDuracion.textContent = `⚠️ Abierto hace ${duracionTexto}`;
                }
                if (lblSubtexto) {
                    lblSubtexto.textContent = `Apertura: ${Estado.turno.fechaApertura || '--'} (${nombreResp}). Este turno superó las 24 horas continuas. Es necesario realizar el corte para cerrar la jornada.`;
                }
                if (btnBannerCierre) {
                    btnBannerCierre.innerHTML = '<span>⚠️</span> Realizar Corte Obligatorio';
                    btnBannerCierre.title = 'Realizar corte de caja para concluir este turno';
                }
            } else {
                bannerCorte.className = 'corte-banner-turno-activo turno-activo-normal';
                if (iconoReloj) iconoReloj.textContent = '⏱️';
                if (lblTitulo) lblTitulo.textContent = `Turno de Caja Activo #${Estado.turno.id || ''}`;
                if (badgeDuracion) {
                    badgeDuracion.className = 'badge-duracion-turno';
                    badgeDuracion.textContent = `⏱️ Lleva: ${duracionTexto} abierto`;
                }
                if (lblSubtexto) {
                    lblSubtexto.textContent = `Responsable: ${nombreResp} • Apertura: ${Estado.turno.fechaApertura || '--'} • Fondo Inicial: $${(Estado.turno.montoApertura || 0).toFixed(2)}`;
                }
                if (btnBannerCierre) {
                    btnBannerCierre.innerHTML = '<span>🧾</span> Realizar Corte';
                    btnBannerCierre.title = 'Realizar corte de caja de este turno';
                }
            }
        }

        if (lblCajeroEstado) {
            if (esExcedido) {
                lblCajeroEstado.textContent = '⚠️ EXCEDE 24H (CERRAR)';
                lblCajeroEstado.className = 'valor-det-cajero valor-rojo';
            } else {
                lblCajeroEstado.textContent = 'TURNO ACTIVO';
                lblCajeroEstado.className = 'valor-det-cajero valor-verde';
            }
        }
        if (lblCajeroTipo) lblCajeroTipo.textContent = 'Caja Compartida';
        if (lblCajeroNombre) lblCajeroNombre.textContent = nombreResp;
        if (lblCajeroHora) lblCajeroHora.textContent = `${Estado.turno.fechaApertura || '--'} (Lleva: ${duracionTexto})`;
    } else {
        if (bannerCorte) {
            bannerCorte.className = 'corte-banner-turno-activo';
            if (iconoReloj) iconoReloj.textContent = 'ℹ️';
            if (lblTitulo) lblTitulo.textContent = 'No hay turno activo actualmente';
            if (badgeDuracion) {
                badgeDuracion.className = 'badge-duracion-turno';
                badgeDuracion.textContent = 'Caja cerrada';
            }
            if (lblSubtexto) {
                lblSubtexto.textContent = 'No hay turno abierto en este momento. Puede abrir un nuevo turno o consultar cortes anteriores en el calendario.';
            }
            if (btnBannerCierre) {
                btnBannerCierre.innerHTML = '<span>🔓</span> Abrir Turno';
                btnBannerCierre.title = 'Abrir un nuevo turno de caja';
            }
        }

        if (lblCajeroEstado) {
            lblCajeroEstado.textContent = 'SIN TURNO ACTIVO';
            lblCajeroEstado.className = 'valor-det-cajero valor-rojo';
        }
        if (lblCajeroTipo) lblCajeroTipo.textContent = 'Caja Compartida';
        if (lblCajeroNombre) lblCajeroNombre.textContent = Estado.usuario ? Estado.usuario.nombre : '--';
        if (lblCajeroHora) lblCajeroHora.textContent = '--';
    }

    actualizarBotonCorteCierreAdmin();
}

function actualizarBotonCorteCierreAdmin() {
    const btnCierre = document.getElementById('btn-corte-cierre');
    const lblTexto = document.getElementById('lbl-btn-corte-cierre-texto');
    const icono = document.getElementById('icono-btn-corte-cierre');
    if (!btnCierre) return;

    const esAdmin = Estado.usuario && Estado.usuario.rol === 'ADMINISTRADOR';
    if (!esAdmin) return;

    if (Estado.turno && Estado.turno.existe) {
        const nombreCajero = Estado.turno.cajeroNombre || 'Cajero';
        if (lblTexto) lblTexto.textContent = 'Realizar Corte';
        if (icono) icono.textContent = '🧾';
        btnCierre.classList.remove('btn-accion-tab-apertura');
        btnCierre.style.opacity = '1';
        btnCierre.style.pointerEvents = 'auto';
        btnCierre.title = `Realizar arqueo y corte de caja del turno activo (${nombreCajero}). El turno se concluye automáticamente al guardar el corte.`;
    } else {
        if (lblTexto) lblTexto.textContent = 'Abrir Turno';
        if (icono) icono.textContent = '🔓';
        btnCierre.classList.add('btn-accion-tab-apertura');
        btnCierre.style.opacity = '1';
        btnCierre.style.pointerEvents = 'auto';
        btnCierre.title = 'Abrir un nuevo turno de caja';
    }
}

async function cargarListaTurnosCorte() {
    await actualizarInfoTurnoCorte();
    const esAdmin = Estado.usuario && Estado.usuario.rol === 'ADMINISTRADOR';

    const secAdmin = document.getElementById('seccion-corte-admin');
    const secCajero = document.getElementById('seccion-corte-cajero');

    if (esAdmin) {
        if (secAdmin) secAdmin.classList.remove('oculto');
        if (secCajero) secCajero.classList.add('oculto');

        // En la selección del corte siempre debe salir el del día de hoy
        Estado.fechaCorteSeleccionada = obtenerFechaLocalHoy();
        actualizarBarraNavegacionFecha();
        await cargarDetalleCorte(Estado.fechaCorteSeleccionada);
    } else {
        // Vista para Cajero: ver solo sus gastos capturados sin revelar totales ni diferencias (RF-18, RF-21)
        if (secAdmin) secAdmin.classList.add('oculto');
        if (secCajero) secCajero.classList.remove('oculto');
        if (Estado.turno && Estado.turno.id) {
            cargarGastosTurnoCajero(Estado.turno.id);
        }
    }
}

// ----------------------------------------------------
// NAVEGADOR DE CORTES POR DÍA (DÍA DE HOY + ANTERIORES)
// ----------------------------------------------------
function obtenerFechaLocalHoy() {
    const ahora = new Date();
    const y = ahora.getFullYear();
    const m = String(ahora.getMonth() + 1).padStart(2, '0');
    const d = String(ahora.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function sumarDiasAFecha(fechaStr, dias) {
    if (!fechaStr) return obtenerFechaLocalHoy();
    const partes = fechaStr.split('-');
    if (partes.length !== 3) return obtenerFechaLocalHoy();
    const y = parseInt(partes[0], 10);
    const m = parseInt(partes[1], 10);
    const d = parseInt(partes[2], 10);
    const fecha = new Date(y, m - 1, d);
    fecha.setDate(fecha.getDate() + dias);
    const anio = fecha.getFullYear();
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');
    return `${anio}-${mes}-${dia}`;
}

function formatearFechaEspanolLarga(fechaStr) {
    if (!fechaStr) return '--';
    const hoy = obtenerFechaLocalHoy();
    const ayer = sumarDiasAFecha(hoy, -1);

    const partes = fechaStr.split('-');
    if (partes.length !== 3) return fechaStr;
    const y = partes[0];
    const m = parseInt(partes[1], 10);
    const d = parseInt(partes[2], 10);
    const nombresMeses = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const diaPad = String(d).padStart(2, '0');
    const mesNombre = nombresMeses[m - 1] || '';

    if (fechaStr === hoy) {
        return `Hoy (${diaPad} ${mesNombre} ${y})`;
    } else if (fechaStr === ayer) {
        return `Ayer (${diaPad} ${mesNombre} ${y})`;
    } else {
        return `${diaPad} ${mesNombre} ${y}`;
    }
}

function actualizarBarraNavegacionFecha() {
    if (!Estado.fechaCorteSeleccionada) {
        Estado.fechaCorteSeleccionada = obtenerFechaLocalHoy();
    }
    const hoy = obtenerFechaLocalHoy();
    const lblTexto = document.getElementById('lbl-fecha-corte-texto');
    const inputOculto = document.getElementById('input-corte-fecha-oculta');
    const btnSig = document.getElementById('btn-corte-dia-sig');
    const btnHoy = document.getElementById('btn-corte-ir-hoy');

    if (lblTexto) {
        lblTexto.textContent = formatearFechaEspanolLarga(Estado.fechaCorteSeleccionada);
    }
    if (inputOculto) {
        inputOculto.value = Estado.fechaCorteSeleccionada;
        inputOculto.max = hoy;
    }
    const esHoyOPosterior = Estado.fechaCorteSeleccionada >= hoy;
    if (btnSig) {
        btnSig.disabled = esHoyOPosterior;
    }
    if (btnHoy) {
        btnHoy.disabled = esHoyOPosterior;
    }
}

function navegarDiaCorte(deltaDias) {
    const hoy = obtenerFechaLocalHoy();
    const actual = Estado.fechaCorteSeleccionada || hoy;
    const nueva = sumarDiasAFecha(actual, deltaDias);
    if (nueva > hoy) return; // No permitir días futuros
    Estado.fechaCorteSeleccionada = nueva;
    actualizarBarraNavegacionFecha();
    cargarDetalleCorte(Estado.fechaCorteSeleccionada);
}

function irAHoyCorte() {
    Estado.fechaCorteSeleccionada = obtenerFechaLocalHoy();
    actualizarBarraNavegacionFecha();
    cargarDetalleCorte(Estado.fechaCorteSeleccionada);
}

function alSeleccionarFechaCorteManual(nuevaFecha) {
    if (!nuevaFecha) return;
    const hoy = obtenerFechaLocalHoy();
    if (nuevaFecha > hoy) {
        mostrarNotificacion('No se pueden consultar cortes de fechas futuras', 'alerta');
        actualizarBarraNavegacionFecha();
        return;
    }
    Estado.fechaCorteSeleccionada = nuevaFecha;
    actualizarBarraNavegacionFecha();
    cargarDetalleCorte(Estado.fechaCorteSeleccionada);
}

function abrirCalendarioCorte() {
    const input = document.getElementById('input-corte-fecha-oculta');
    if (!input) return;
    if (typeof input.showPicker === 'function') {
        try {
            input.showPicker();
            return;
        } catch (e) {}
    }
    input.focus();
    input.click();
}

window.navegarDiaCorte = navegarDiaCorte;
window.irAHoyCorte = irAHoyCorte;
window.alSeleccionarFechaCorteManual = alSeleccionarFechaCorteManual;
window.abrirCalendarioCorte = abrirCalendarioCorte;

async function cargarGastosTurnoCajero(turnoId) {
    const tbody = document.querySelector('#tabla-gastos-cajero tbody');
    if (!tbody) return;
    const gastos = await Puente.invocar('obtenerGastosTurno', parseInt(turnoId));
    if (!gastos || gastos.length === 0) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="4" style="text-align:center; color:#94a3b8; padding:20px; font-style:italic;">No hay gastos registrados en el turno activo.</td>';
        tbody.appendChild(tr);
        return;
    }
    gastos.forEach(g => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${g.id}</td>
            <td>${g.motivo}</td>
            <td style="color:var(--color-dorado); font-weight:700;">$${g.monto.toFixed(2)}</td>
            <td>${g.fecha}</td>
        `;
        tbody.appendChild(tr);
    });
}

function cambiarTabCorte(tab) {
    const btnVentas = document.getElementById('tab-btn-ventas-corte');
    const btnGastos = document.getElementById('tab-btn-gastos-corte');
    const btnTurnos = document.getElementById('tab-btn-turnos-corte');
    const panelVentas = document.getElementById('contenedor-tabla-ventas-corte');
    const panelGastos = document.getElementById('contenedor-tabla-gastos-corte');
    const panelTurnos = document.getElementById('contenedor-tabla-turnos-corte');

    const fecha = Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();

    [btnVentas, btnGastos, btnTurnos].forEach(b => b?.classList.remove('activa'));
    [panelVentas, panelGastos, panelTurnos].forEach(p => p?.classList.add('oculto'));

    if (tab === 'ventas') {
        btnVentas?.classList.add('activa');
        panelVentas?.classList.remove('oculto');
        cargarVentasDiaConsolidado(fecha);
    } else if (tab === 'gastos') {
        btnGastos?.classList.add('activa');
        panelGastos?.classList.remove('oculto');
        cargarGastosDiaConsolidado(fecha);
    } else if (tab === 'turnos') {
        btnTurnos?.classList.add('activa');
        panelTurnos?.classList.remove('oculto');
        cargarTablaTurnosCorte(fecha);
    }
}
window.cambiarTabCorte = cambiarTabCorte;

let turnoSeleccionadoCorteId = null;

function seleccionarTurnoCorte(turnoId) {
    turnoSeleccionadoCorteId = turnoId;
    cargarDetalleCorte(Estado.fechaCorteSeleccionada, turnoId);
}
window.seleccionarTurnoCorte = seleccionarTurnoCorte;

function renderizarSelectorTurnosCorte(listaTurnos, modoActual, fecha) {
    const contenedor = document.getElementById('corte-selector-turnos');
    if (!contenedor) return;

    if (!listaTurnos || listaTurnos.length === 0) {
        contenedor.innerHTML = '';
        contenedor.style.display = 'none';
        return;
    }

    contenedor.style.display = 'flex';
    contenedor.innerHTML = '';

    // Si hay turnos en el día, permitir alternar entre cada turno individual y el consolidado
    const turnosOrdenados = [...listaTurnos].sort((a, b) => a.id - b.id);

    turnosOrdenados.forEach(t => {
        const esActivo = (modoActual === t.id);
        const esAbierto = (t.estado === 'ABIERTO');
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `chip-selector-turno ${esActivo ? 'activo' : ''}`;
        const dotClase = esAbierto ? 'dot-abierto' : 'dot-cerrado';
        const estadoEtiqueta = esAbierto ? '🟢 En curso' : '📁 Concluido';
        chip.innerHTML = `
            <span class="dot-estado-turno ${dotClase}"></span>
            <span>Turno #${t.id} (${t.cajero}) • ${estadoEtiqueta}</span>
        `;
        chip.onclick = () => seleccionarTurnoCorte(t.id);
        contenedor.appendChild(chip);
    });

    // Chip de Consolidado del Día completo
    const chipConsolidado = document.createElement('button');
    chipConsolidado.type = 'button';
    chipConsolidado.className = `chip-selector-turno ${modoActual === 'consolidado' ? 'activo' : ''}`;
    chipConsolidado.innerHTML = `
        <span class="dot-estado-turno dot-consolidado"></span>
        <span>📊 Consolidado del Día (${listaTurnos.length} ${listaTurnos.length === 1 ? 'jornada' : 'jornadas'})</span>
    `;
    chipConsolidado.onclick = () => seleccionarTurnoCorte('consolidado');
    contenedor.appendChild(chipConsolidado);
}

async function cargarDetalleCorte(fechaParam, turnoIdParam) {
    const fecha = fechaParam || Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();
    Estado.fechaCorteSeleccionada = fecha;
    actualizarBarraNavegacionFecha();

    const hoy = obtenerFechaLocalHoy();
    const esHoy = (fecha === hoy);

    if (turnoIdParam !== undefined) {
        turnoSeleccionadoCorteId = turnoIdParam;
    }

    let listaTurnos = [];
    try {
        listaTurnos = await Puente.invocar('obtenerListaTurnosDia', fecha) || [];
    } catch (e) {
        console.error('Error al obtener lista de turnos:', e);
    }

    const turnoActivoDia = listaTurnos.find(t => t.estado === 'ABIERTO');

    // Regla de negocio para no acumular:
    // Si hay un turno activo hoy y no se ha seleccionado explícitamente otro modo,
    // SE MUESTRA EL TURNO ACTIVO (sus números exactos de caja, sin mezclar turnos previos).
    if (turnoSeleccionadoCorteId === undefined || turnoSeleccionadoCorteId === null) {
        if (turnoActivoDia) {
            turnoSeleccionadoCorteId = turnoActivoDia.id;
        } else if (listaTurnos.length === 1) {
            turnoSeleccionadoCorteId = listaTurnos[0].id;
        } else {
            turnoSeleccionadoCorteId = 'consolidado';
        }
    }

    renderizarSelectorTurnosCorte(listaTurnos, turnoSeleccionadoCorteId, fecha);

    try {
        let corte = null;
        const esCorteTurno = (turnoSeleccionadoCorteId !== 'consolidado' && turnoSeleccionadoCorteId);

        if (esCorteTurno) {
            corte = await Puente.invocar('obtenerCorteTurno', turnoSeleccionadoCorteId);
        } else {
            corte = await Puente.invocar('obtenerCorteConsolidadoDia', fecha);
        }

        if (corte && corte.exito) {
            const totalVentas = (corte.ventasEfectivo || 0) + (corte.ventasTarjeta || 0) + (corte.ventasTransferencia || 0);

            const elApertura = document.getElementById('corte-apertura');
            const elEfvo = document.getElementById('corte-ventas-efectivo');
            const elDesgEfvo = document.getElementById('corte-desglose-efectivo');
            const elTarj = document.getElementById('corte-ventas-tarjeta');
            const elTransf = document.getElementById('corte-ventas-transf');
            const elGastos = document.getElementById('corte-gastos');
            const elEsperado = document.getElementById('corte-esperado');
            const elContado = document.getElementById('corte-contado');
            const elTotVentas = document.getElementById('corte-ventas-totales');

            if (elApertura) elApertura.textContent = `$${(corte.montoApertura || 0).toFixed(2)}`;
            if (elEfvo) elEfvo.textContent = `+$${(corte.ventasEfectivo || 0).toFixed(2)}`;
            if (elDesgEfvo) elDesgEfvo.textContent = `$${(corte.ventasEfectivo || 0).toFixed(2)}`;
            if (elTarj) elTarj.textContent = `$${(corte.ventasTarjeta || 0).toFixed(2)}`;
            if (elTransf) elTransf.textContent = `$${(corte.ventasTransferencia || 0).toFixed(2)}`;
            if (elGastos) elGastos.textContent = `-$${(corte.totalGastos || 0).toFixed(2)}`;
            if (elEsperado) elEsperado.textContent = `$${(corte.efectivoEsperado || 0).toFixed(2)}`;
            if (elTotVentas) elTotVentas.textContent = `$${totalVentas.toFixed(2)}`;

            // Subtítulos informativos
            const subArqueo = document.querySelector('.tarjeta-corte-efectivo .corte-panel-cabecera p');
            const titVentas = document.querySelector('.tarjeta-corte-ventas .corte-panel-cabecera h3');
            const subVentas = document.querySelector('.tarjeta-corte-ventas .corte-panel-cabecera p');

            if (esCorteTurno) {
                if (subArqueo) subArqueo.textContent = `Arqueo y balance — Turno #${corte.turnoId} (${corte.cajero || ''})`;
                if (titVentas) titVentas.textContent = `Ventas del Turno #${corte.turnoId}`;
                if (subVentas) subVentas.textContent = `Ingresos por método de pago — Turno #${corte.turnoId}`;
            } else {
                if (subArqueo) subArqueo.textContent = `Arqueo consolidado del día (${corte.totalTurnos || 0} jornadas)`;
                if (titVentas) titVentas.textContent = `Ventas Totales del Día`;
                if (subVentas) subVentas.textContent = `Ingresos consolidados por método de pago`;
            }

            const difEl = document.getElementById('corte-diferencia');

            if (corte.estado === 'ABIERTO' || (!esCorteTurno && corte.hayTurnosAbiertos)) {
                if (elContado) elContado.textContent = 'En curso';
                if (difEl) {
                    difEl.textContent = '⏳ En curso';
                    difEl.className = 'metrica-valor badge-diferencia';
                }
            } else {
                if (elContado) elContado.textContent = `$${(corte.efectivoContado || 0).toFixed(2)}`;
                if (difEl) {
                    if (Math.abs(corte.diferencia) < 0.01) {
                        difEl.textContent = '✅ Cuadrado ($0.00)';
                        difEl.className = 'metrica-valor badge-diferencia positivo';
                    } else if (corte.diferencia > 0) {
                        difEl.textContent = `🟢 Sobrante (+$${corte.diferencia.toFixed(2)})`;
                        difEl.className = 'metrica-valor badge-diferencia positivo';
                    } else {
                        difEl.textContent = `🔴 Faltante (-$${Math.abs(corte.diferencia).toFixed(2)})`;
                        difEl.className = 'metrica-valor badge-diferencia alerta';
                    }
                }
            }

            const badgeGastos = document.getElementById('badge-conteo-gastos');
            if (badgeGastos && corte.cantidadGastos !== undefined) {
                badgeGastos.textContent = corte.cantidadGastos;
            }
            const badgeVentas = document.getElementById('badge-conteo-ventas');
            if (badgeVentas && corte.cantidadVentas !== undefined) {
                badgeVentas.textContent = corte.cantidadVentas;
            }
            const badgeTurnos = document.getElementById('badge-conteo-turnos');
            if (badgeTurnos) {
                badgeTurnos.textContent = listaTurnos.length;
            }

            const btnAjustar = document.getElementById('btn-ajustar-corte');
            const esAdmin = Estado.usuario && Estado.usuario.rol === 'ADMINISTRADOR';
            if (btnAjustar) {
                if (esAdmin) {
                    btnAjustar.classList.remove('oculto');
                    if (esCorteTurno && corte && corte.turnoId) {
                        btnAjustar.dataset.turnoId = corte.turnoId;
                        btnAjustar.dataset.apertura = corte.montoApertura || 0;
                        btnAjustar.dataset.contado = (corte.efectivoContado !== undefined && corte.efectivoContado !== null) ? corte.efectivoContado : 0;
                    } else if (listaTurnos && listaTurnos.length > 0) {
                        const tSel = listaTurnos.find(t => t.estado === 'ABIERTO') || listaTurnos[listaTurnos.length - 1];
                        btnAjustar.dataset.turnoId = tSel.id;
                        btnAjustar.dataset.apertura = tSel.montoApertura || 0;
                        btnAjustar.dataset.contado = (tSel.efectivoContado !== undefined && tSel.efectivoContado !== null) ? tSel.efectivoContado : 0;
                    } else if (Estado.turno && Estado.turno.existe) {
                        btnAjustar.dataset.turnoId = Estado.turno.id;
                        btnAjustar.dataset.apertura = Estado.turno.montoApertura || 0;
                        btnAjustar.dataset.contado = 0;
                    }
                } else {
                    btnAjustar.classList.add('oculto');
                }
            }

            // Sincronizar SIEMPRE ventas, gastos y turnos para que todas las pestañas y sus contadores estén al día
            await Promise.all([
                cargarVentasDiaConsolidado(fecha, esCorteTurno ? corte.turnoId : null),
                cargarGastosDiaConsolidado(fecha, esCorteTurno ? corte.turnoId : null),
                cargarTablaTurnosCorte(fecha)
            ]);
        } else {
            mostrarNotificacion((corte && corte.mensaje) || 'No se pudo cargar la información del corte', 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error cargando detalles del corte', 'error');
    }
}

async function cargarTablaTurnosCorte(fechaParam) {
    const fecha = fechaParam || Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();
    const tbody = document.querySelector('#tabla-turnos-corte tbody');
    if (!tbody) return;

    try {
        const lista = await Puente.invocar('obtenerListaTurnosDia', fecha);

        const badgeTurnos = document.getElementById('badge-conteo-turnos');
        if (badgeTurnos) {
            badgeTurnos.textContent = (lista && lista.length) || 0;
        }

        if (!lista || lista.length === 0) {
            tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:25px; color:#94a3b8; font-style:italic;">No hay jornadas de caja registradas en esta fecha (${formatearFechaEspanolLarga(fecha)}).</td></tr>`;
            return;
        }

        tbody.innerHTML = '';
        const esAdmin = Estado.usuario && Estado.usuario.rol === 'ADMINISTRADOR';

        lista.forEach(t => {
            const tr = document.createElement('tr');
            const estadoColor = t.estado === 'ABIERTO' ? '#16a34a' : '#64748b';
            const estadoBadge = t.estado === 'ABIERTO' ? '🟢 En curso' : '📁 Concluido';
            const contadoTexto = (t.efectivoContado !== null && t.efectivoContado !== undefined) ? `$${parseFloat(t.efectivoContado).toFixed(2)}` : '--';

            let accionHtml = '--';
            if (esAdmin && t.esVacio && t.estado === 'CERRADO') {
                accionHtml = `<button type="button" class="btn-descartar-turno" onclick="descartarTurnoVacio(${t.id})" title="Eliminar turno de prueba sin operaciones">🗑️ Descartar</button>`;
            } else if (esAdmin && t.estado === 'ABIERTO') {
                accionHtml = `
                    <div style="display: flex; gap: 6px; justify-content: center;">
                        <button type="button" class="btn-accion-dorado" style="padding:4px 8px; font-size:11px;" onclick="solicitarCierreTurno()">🧾 Hacer Corte</button>
                    </div>
                `;
            } else if (esAdmin) {
                accionHtml = `
                    <div style="display: flex; gap: 6px; justify-content: center;">
                        <button type="button" class="btn-accion-dorado" style="padding:4px 8px; font-size:11px;" onclick="abrirModalEditarCorte(${t.id}, ${t.montoApertura || 0}, ${t.efectivoContado || 0})" title="Ajustar fondo o conteo (RF-25)">✏️ Ajustar</button>
                    </div>
                `;
            }

            tr.innerHTML = `
                <td><strong>#${t.id}</strong></td>
                <td><strong>${t.cajero}</strong></td>
                <td>${t.fechaApertura}</td>
                <td>${t.fechaCierre}</td>
                <td style="font-weight:700;">$${t.montoApertura.toFixed(2)}</td>
                <td>${contadoTexto}</td>
                <td><span style="font-weight:700; color:${estadoColor};">${estadoBadge}</span></td>
                <td><small>${t.cantVentas || 0} vtas • ${t.cantGastos || 0} gtos</small></td>
                <td>${accionHtml}</td>
            `;
            tbody.appendChild(tr);
        });
    } catch (e) {
        console.error('Error cargando tabla de turnos:', e);
        tbody.innerHTML = '<tr><td colspan="9" style="text-align:center; padding:16px; color:#ef4444;">Error al cargar jornadas.</td></tr>';
    }
}
window.cargarTablaTurnosCorte = cargarTablaTurnosCorte;

async function descartarTurnoVacio(turnoId) {
    if (!confirm(`¿Desea eliminar el turno de prueba #${turnoId}?\n\nEste turno no tiene ventas ni gastos registrados. Al eliminarlo se limpiará del consolidado y del registro de jornadas.`)) {
        return;
    }
    try {
        const res = await Puente.invocar('eliminarTurnoVacio', turnoId);
        if (res && res.exito) {
            mostrarNotificacion(res.mensaje || 'Turno eliminado correctamente.', 'exito');
            turnoSeleccionadoCorteId = null;
            await cargarDetalleCorte(Estado.fechaCorteSeleccionada);
            await cargarTablaTurnosCorte(Estado.fechaCorteSeleccionada);
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo eliminar el turno.', 'error');
        }
    } catch (e) {
        mostrarNotificacion('Error de comunicación al eliminar turno: ' + (e.message || e), 'error');
    }
}
window.descartarTurnoVacio = descartarTurnoVacio;

async function cargarVentasDiaConsolidado(fechaParam, turnoIdFiltro) {
    const fecha = fechaParam || Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();
    const tbody = document.querySelector('#tabla-ventas-corte tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    let ventas = [];
    if (turnoIdFiltro) {
        ventas = await Puente.invocar('obtenerHistorialVentas', turnoIdFiltro) || [];
    } else {
        ventas = await Puente.invocar('obtenerHistorialVentasDia', fecha) || [];
    }

    const badgeVentas = document.getElementById('badge-conteo-ventas');
    if (badgeVentas) badgeVentas.textContent = (ventas || []).length;
    const resMovs = document.getElementById('corte-resumen-movimientos');
    if (resMovs) {
        const contexto = turnoIdFiltro ? `Turno #${turnoIdFiltro}` : (fecha === obtenerFechaLocalHoy() ? 'hoy' : fecha);
        resMovs.textContent = `${(ventas || []).length} ventas registradas (${contexto})`;
    }

    if (!ventas || ventas.length === 0) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="6" style="text-align:center; color:#94a3b8; padding:25px; font-style:italic;">No hay ventas registradas en esta vista.</td>';
        tbody.appendChild(tr);
        return;
    }

    ventas.forEach(v => {
        const tr = document.createElement('tr');
        const badgeMetodo = v.metodoPago === 'EFECTIVO' ? '💵 Efectivo' : (v.metodoPago === 'TARJETA' ? '💳 Tarjeta' : '📱 Transf.');

        // Requerimiento: Si no se pudo imprimir el ticket físico (ticketImpreso = false), mostrar botón 🖨️ Ticket.
        // Si ya se pudo imprimir (ticketImpreso = true), SOLO deberá aparecer en PDF el ticket y no se podrá volver a imprimir físicamente.
        const botonTicket = v.ticketImpreso
            ? `<button type="button" class="btn-cant btn-ticket-pdf" style="width:auto; padding:3px 10px; font-size:12px; color:var(--color-dorado); border-color:var(--color-dorado); font-weight:700;" onclick="verPdfTicketVenta(${v.id})" title="Ver comprobante en PDF (ticket ya emitido)">📄 Ver PDF</button>`
            : `<button type="button" class="btn-cant btn-ticket-imprimir" style="width:auto; padding:3px 10px; font-size:12px;" onclick="reimprimirTicket(${v.id})" title="Imprimir ticket físico en impresora térmica">🖨️ Ticket</button>`;

        tr.innerHTML = `
            <td><strong>#${v.folio}</strong></td>
            <td>${v.fecha}</td>
            <td>${badgeMetodo}</td>
            <td style="font-weight:700;">$${v.total.toFixed(2)}</td>
            <td>${v.anulada ? '<span style="color:#ef4444; font-weight:700;">ANULADA</span>' : '<span style="color:#10b981; font-weight:700;">PAGADA</span>'}</td>
            <td>
                ${botonTicket}
                ${!v.anulada ? `<button type="button" class="btn-cant" style="width:auto; padding:3px 10px; font-size:12px; color:#ef4444;" onclick="anularVentaAdmin(${v.id}, ${v.folio}, ${v.total})">Anular</button>` : ''}
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function cargarGastosDiaConsolidado(fechaParam, turnoIdFiltro) {
    const fecha = fechaParam || Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();
    const tbody = document.querySelector('#tabla-gastos-corte tbody');
    if (!tbody) return;
    tbody.innerHTML = '';
    let gastos = [];
    if (turnoIdFiltro) {
        gastos = await Puente.invocar('obtenerGastosTurno', turnoIdFiltro) || [];
    } else {
        gastos = await Puente.invocar('obtenerGastosDia', fecha) || [];
    }

    const badgeGastos = document.getElementById('badge-conteo-gastos');
    if (badgeGastos) badgeGastos.textContent = (gastos || []).length;

    if (!gastos || gastos.length === 0) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="6" style="text-align:center; color:#94a3b8; padding:25px; font-style:italic;">No hay gastos registrados en esta vista.</td>';
        tbody.appendChild(tr);
        return;
    }

    gastos.forEach(g => {
        const tr = document.createElement('tr');
        const badgeMod = g.modificadoPorAdmin ? ' <small style="color:var(--color-dorado); font-weight:700;">(Editado por Admin)</small>' : '';
        tr.innerHTML = `
            <td>#${g.id}</td>
            <td>${g.motivo}${badgeMod}</td>
            <td style="font-weight:700; color:#ef4444;">$${g.monto.toFixed(2)}</td>
            <td>${g.fecha}</td>
            <td>${g.cajero}</td>
            <td>
                <button type="button" class="btn-accion-pequeno" onclick="abrirModalEditarGasto(${g.id}, '${g.motivo.replace(/'/g, "\\'")}', ${g.monto})">✏️ Editar</button>
                <button type="button" class="btn-accion-pequeno-rojo" onclick="eliminarGastoAdmin(${g.id})">🗑️ Eliminar</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function imprimirCorteActual() {
    const fecha = Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();
    const modo = turnoSeleccionadoCorteId;
    if (modo && modo !== 'consolidado') {
        mostrarNotificacion(`Imprimiendo ticket del Turno #${modo}...`);
        const res = await Puente.invocar('imprimirCorteCaja', modo);
        if (res.sinPapel) {
            mostrarAlertaSinPapel(res.mensaje);
        } else {
            mostrarNotificacion(res.mensaje, res.exito ? 'exito' : 'error');
        }
    } else {
        mostrarNotificacion(`Enviando corte consolidado del ${fecha} a la impresora...`);
        const res = await Puente.invocar('imprimirCorteConsolidadoDia', fecha);
        if (res.sinPapel) {
            mostrarAlertaSinPapel(res.mensaje);
        } else {
            mostrarNotificacion(res.mensaje, res.exito ? 'exito' : 'error');
        }
    }
}

async function reimprimirTicket(ventaId) {
    mostrarNotificacion('Conectando con impresora y enviando ticket...');
    const res = await Puente.invocar('reimprimirTicketVenta', ventaId);
    if (res && res.exito) {
        mostrarNotificacion(res.mensaje || '✅ Ticket impreso correctamente', 'exito');
        const fecha = Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();
        const turnoFiltro = (turnoSeleccionadoCorteId && turnoSeleccionadoCorteId !== 'consolidado') ? turnoSeleccionadoCorteId : null;
        cargarVentasDiaConsolidado(fecha, turnoFiltro);
    } else if (res && res.yaImpreso) {
        mostrarNotificacion(res.mensaje || '⚠️ Este ticket ya fue emitido físicamente. Solo se permite consultar en PDF.', 'alerta', {
            texto: '📄 Ver PDF',
            onClick: () => verPdfTicketVenta(ventaId)
        });
        const fecha = Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();
        const turnoFiltro = (turnoSeleccionadoCorteId && turnoSeleccionadoCorteId !== 'consolidado') ? turnoSeleccionadoCorteId : null;
        cargarVentasDiaConsolidado(fecha, turnoFiltro);
    } else if (res && res.sinPapel) {
        mostrarAlertaSinPapel(res.mensaje);
    } else {
        mostrarNotificacion(res?.mensaje || '⚠️ No se pudo imprimir el ticket. Verifica que la impresora esté encendida.', 'error');
    }
}

async function verPdfTicketVenta(ventaId) {
    mostrarNotificacion('Generando comprobante digital en PDF...', 'info');
    try {
        const res = await Puente.invocar('obtenerDetalleVenta', ventaId);
        if (!res || !res.exito) {
            mostrarNotificacion(res?.mensaje || 'Error al obtener datos de la venta', 'error');
            return;
        }

        const v = res.venta;
        const neg = res.negocio || {};
        const nombreNegocio = neg.negocio_nombre || 'ROSTICERÍA';
        const dirNegocio = neg.negocio_direccion || '';
        const telNegocio = neg.negocio_telefono || '';
        const rfcNegocio = neg.negocio_rfc || '';
        const pieNegocio = neg.negocio_mensaje || '¡Gracias por su compra!';
        const pieAdicional = neg.negocio_mensaje_adicional || '';
        const logoNegocio = (Estado.configuracion && Estado.configuracion.negocio_logo) || neg.negocio_logo || '';

        const badgeMetodo = v.metodoPago === 'EFECTIVO' ? 'Efectivo' : (v.metodoPago === 'TARJETA' ? 'Tarjeta Bancaria' : 'Transferencia');
        const estadoVenta = v.anulada ? '<span style="color:#dc2626; font-weight:800;">VENTA ANULADA</span>' : '<span style="color:#16a34a; font-weight:800;">VENTA PAGADA</span>';

        const cuerpoTicket = `
            <div class="pdf-ticket-recibo" style="max-width: 480px; margin: 0 auto; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0f172a; padding: 10px 0;">
                <!-- Encabezado Negocio -->
                <div style="text-align: center; border-bottom: 2px dashed #cbd5e1; padding-bottom: 14px; margin-bottom: 14px;">
                    ${logoNegocio ? `<img src="${logoNegocio}" style="max-height: 65px; max-width: 150px; object-fit: contain; margin-bottom: 6px;" alt="Logo">` : ''}
                    <h2 style="font-size: 20px; font-weight: 900; margin: 0 0 4px 0; text-transform: uppercase; color: #0f172a;">${nombreNegocio}</h2>
                    ${dirNegocio ? `<p style="font-size: 11px; color: #475569; margin: 2px 0;">${dirNegocio}</p>` : ''}
                    ${telNegocio ? `<p style="font-size: 11px; color: #475569; margin: 2px 0;">Tel: ${telNegocio}</p>` : ''}
                    ${rfcNegocio ? `<p style="font-size: 11px; color: #475569; margin: 2px 0;">RFC: ${rfcNegocio}</p>` : ''}
                    <div style="margin-top: 10px; display: inline-block; background: #0f172a; color: #ffffff; font-size: 10px; font-weight: 800; padding: 4px 12px; border-radius: 12px; letter-spacing: 0.5px;">
                        📄 COMPROBANTE DIGITAL (TICKET EMITIDO FÍSICAMENTE)
                    </div>
                </div>

                <!-- Metadatos de la Venta -->
                <div style="font-size: 12px; line-height: 1.6; border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 12px;">
                    <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
                        <span><strong>Folio:</strong> <span style="background: #e0f2fe; color: #0369a1; padding: 2px 6px; border-radius: 4px; font-weight: 800;">#${v.folio}</span></span>
                        <span><strong>Fecha:</strong> ${v.fecha}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between; margin-bottom: 3px;">
                        <span><strong>Cajero:</strong> ${v.cajero || 'Caja'}</span>
                        <span><strong>Turno:</strong> #${v.turnoId || '--'}</span>
                    </div>
                    <div style="display: flex; justify-content: space-between;">
                        <span><strong>Estado:</strong> ${estadoVenta}</span>
                        <span><strong>Método:</strong> ${badgeMetodo}</span>
                    </div>
                </div>

                <!-- Tabla de Productos -->
                <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 14px;">
                    <thead>
                        <tr style="border-bottom: 1.5px solid #0f172a; background: #f8fafc;">
                            <th style="text-align: left; padding: 8px 6px; text-transform: uppercase; font-size: 10px; color: #475569;">Cant / Producto</th>
                            <th style="text-align: right; padding: 8px 6px; text-transform: uppercase; font-size: 10px; color: #475569;">P.Unit</th>
                            <th style="text-align: right; padding: 8px 6px; text-transform: uppercase; font-size: 10px; color: #475569;">Importe</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${(v.items || []).map(it => `
                            <tr style="border-bottom: 1px solid #f1f5f9;">
                                <td style="padding: 8px 6px;">
                                    <strong>${it.cantidad}x</strong> ${it.nombre}
                                    ${it.notas ? `<br><small style="color: #64748b; font-style: italic;">* ${it.notas}</small>` : ''}
                                </td>
                                <td style="text-align: right; padding: 8px 6px;">$${it.precioUnitario.toFixed(2)}</td>
                                <td style="text-align: right; font-weight: 700; padding: 8px 6px;">$${it.subtotal.toFixed(2)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>

                <!-- Totales y Pago -->
                <div style="border-top: 1.5px solid #0f172a; padding-top: 10px; font-size: 13px; line-height: 1.8;">
                    <div style="display: flex; justify-content: space-between; font-size: 18px; font-weight: 900; color: #0f172a; margin-bottom: 4px;">
                        <span>TOTAL:</span>
                        <span style="${v.anulada ? 'text-decoration: line-through; color: #dc2626;' : 'color: #16a34a;'}">$${v.total.toFixed(2)}</span>
                    </div>
                    ${v.metodoPago === 'EFECTIVO' ? `
                        <div style="display: flex; justify-content: space-between; color: #475569; font-size: 12px;">
                            <span>Monto Recibido:</span>
                            <span>$${(v.montoRecibido || v.total).toFixed(2)}</span>
                        </div>
                        <div style="display: flex; justify-content: space-between; color: #475569; font-size: 12px;">
                            <span>Cambio Entregado:</span>
                            <span style="font-weight: 700; color: #0f172a;">$${(v.cambio || 0).toFixed(2)}</span>
                        </div>
                    ` : ''}
                </div>

                <!-- Pie y Mensaje -->
                <div style="text-align: center; border-top: 2px dashed #cbd5e1; margin-top: 18px; padding-top: 14px; font-size: 11px; color: #64748b; line-height: 1.5;">
                    <p style="font-weight: 700; margin: 2px 0; color: #1e293b; font-size: 12px;">${pieNegocio}</p>
                    ${pieAdicional ? `<p style="margin: 2px 0;">${pieAdicional}</p>` : ''}
                    <div style="margin-top: 12px; font-size: 10px; color: #94a3b8; background: #f8fafc; padding: 8px 10px; border-radius: 6px; border: 1px solid #e2e8f0;">
                        🔒 Ticket físico emitido previamente. No se permite reimpresión en impresora térmica por control de auditoría.
                    </div>
                </div>
            </div>
        `;

        Estado.ultimoReportePdfHtml = cuerpoTicket;
        Estado.ultimoReportePdfNombre = `Ticket_Venta_Folio_${v.folio}`;

        const lblTitulo = document.getElementById('lbl-visor-pdf-titulo');
        if (lblTitulo) lblTitulo.textContent = `Ticket de Venta #${v.folio}`;
        const lblSubtitulo = document.getElementById('lbl-visor-pdf-subtitulo');
        if (lblSubtitulo) lblSubtitulo.textContent = `Comprobante digital • Folio #${v.folio} • ${v.fecha}`;

        const contenedor = document.getElementById('hoja-documento-pdf');
        if (contenedor) contenedor.innerHTML = cuerpoTicket;

        document.getElementById('modal-visor-pdf')?.classList.remove('oculto');
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al generar vista de ticket PDF: ' + e.message, 'error');
    }
}

function anularVentaAdmin(ventaId, folio, total) {
    document.getElementById('modal-anular-venta-id').value = ventaId;
    document.getElementById('modal-anular-venta-info').textContent = `Folio #${folio || ventaId} | Total: $${(total || 0).toFixed(2)}`;
    document.getElementById('modal-anular-venta-motivo').value = '';
    document.getElementById('modal-anular-venta').classList.remove('oculto');
}

async function confirmarAnulacionVentaAdmin() {
    const ventaId = parseInt(document.getElementById('modal-anular-venta-id').value);
    let motivo = document.getElementById('modal-anular-venta-motivo').value.trim();
    if (!motivo) motivo = 'Cancelada por Administrador';

    const res = await Puente.invocar('anularVenta', ventaId, motivo);
    mostrarNotificacion(res.mensaje, res.exito ? 'exito' : 'error');
    cerrarModales();
    cargarDetalleCorte(Estado.fechaCorteSeleccionada);
}

function abrirModalEditarGasto(id, motivo, monto) {
    document.getElementById('modal-editar-gasto-id').value = id;
    document.getElementById('modal-editar-gasto-motivo').value = motivo;
    document.getElementById('modal-editar-gasto-monto').value = monto;
    document.getElementById('modal-editar-gasto').classList.remove('oculto');
}

async function guardarEdicionGastoAdmin() {
    const id = parseInt(document.getElementById('modal-editar-gasto-id').value);
    const motivo = document.getElementById('modal-editar-gasto-motivo').value.trim();
    const monto = parseFloat(document.getElementById('modal-editar-gasto-monto').value);

    if (!motivo) {
        mostrarNotificacion('Ingrese el motivo del gasto', 'error');
        return;
    }
    if (isNaN(monto) || monto < 0) {
        mostrarNotificacion('Ingrese un monto válido', 'error');
        return;
    }

    const res = await Puente.invocar('modificarGasto', id, motivo, monto);
    mostrarNotificacion(res.mensaje, res.exito ? 'exito' : 'error');
    cerrarModales();
    cargarDetalleCorte(Estado.fechaCorteSeleccionada);
}

async function eliminarGastoAdmin(id) {
    if (!confirm('¿Seguro que desea eliminar este gasto? El Administrador es el único con este permiso (RF-18).')) return;
    const res = await Puente.invocar('eliminarGasto', id);
    mostrarNotificacion(res.mensaje, res.exito ? 'exito' : 'error');
    cargarDetalleCorte(Estado.fechaCorteSeleccionada);
}

function abrirModalEditarCorteActual() {
    const btn = document.getElementById('btn-ajustar-corte');
    let turnoId = btn ? parseInt(btn.dataset.turnoId) : null;
    let apertura = btn ? (parseFloat(btn.dataset.apertura) || 0) : 0;
    let contado = btn ? (parseFloat(btn.dataset.contado) || 0) : 0;

    if ((isNaN(turnoId) || !turnoId) && Estado.turno && Estado.turno.existe) {
        turnoId = Estado.turno.id;
        apertura = Estado.turno.montoApertura || 0;
    }

    if (turnoId) {
        abrirModalEditarCorte(turnoId, apertura, contado);
    } else {
        mostrarNotificacion('Seleccione un turno para ajustar sus valores.', 'alerta');
    }
}
window.abrirModalEditarCorteActual = abrirModalEditarCorteActual;

function abrirModalEditarCorte(turnoId, apertura, contado) {
    const modal = document.getElementById('modal-editar-corte');
    if (!modal) return;
    document.getElementById('modal-editar-corte-turno-id').value = turnoId;
    document.getElementById('modal-editar-corte-apertura').value = (apertura !== undefined && apertura !== null) ? apertura : 0;
    document.getElementById('modal-editar-corte-contado').value = (contado !== undefined && contado !== null) ? contado : 0;
    modal.classList.remove('oculto');
}
window.abrirModalEditarCorte = abrirModalEditarCorte;

async function guardarValoresCorteAdmin() {
    const turnoId = parseInt(document.getElementById('modal-editar-corte-turno-id').value);
    const apertura = parseFloat(document.getElementById('modal-editar-corte-apertura').value);
    const contado = parseFloat(document.getElementById('modal-editar-corte-contado').value);

    if (isNaN(turnoId)) {
        mostrarNotificacion('Error: Turno no seleccionado.', 'error');
        return;
    }
    if (isNaN(apertura) || apertura < 0) {
        mostrarNotificacion('Ingrese un monto de apertura válido (>= 0).', 'error');
        return;
    }
    if (isNaN(contado) || contado < 0) {
        mostrarNotificacion('Ingrese un monto de efectivo contado válido (>= 0).', 'error');
        return;
    }

    try {
        const res = await Puente.invocar('modificarValoresCorte', turnoId, apertura, contado);
        if (res && res.exito) {
            mostrarNotificacion(res.mensaje || 'Corte actualizado correctamente.', 'exito');
            cerrarModales();
            await cargarDetalleCorte(Estado.fechaCorteSeleccionada);
            await cargarTablaTurnosCorte(Estado.fechaCorteSeleccionada);
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo actualizar el corte.', 'error');
        }
    } catch (e) {
        console.error('Error modificando corte:', e);
        mostrarNotificacion('Error al conectar con la base de datos.', 'error');
    }
}
window.guardarValoresCorteAdmin = guardarValoresCorteAdmin;

// ----------------------------------------------------
// 8. GESTIÓN DE CATÁLOGO ADMIN
// ----------------------------------------------------
async function cargarTablaCatalogoAdmin() {
    const tbody = document.querySelector('#tabla-catalogo tbody');
    tbody.innerHTML = '';
    const prods = await Puente.invocar('obtenerProductos');

    prods.forEach(p => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${p.id}</td>
            <td><strong>${p.nombre}</strong></td>
            <td>${p.categoria}</td>
            <td>$${p.precio.toFixed(2)}</td>
            <td>
                <input type="checkbox" ${p.disponible ? 'checked' : ''} onchange="toggleDisponibilidad(${p.id}, this.checked)">
            </td>
            <td>
                <div style="display:inline-flex; gap:6px; align-items:center;">
                    <button type="button" class="btn-cant" style="width:auto; padding:3px 10px; font-size:12px;" onclick="editarProductoModal(${JSON.stringify(p).replace(/"/g, '&quot;')})">✏️ Editar</button>
                    <button type="button" class="btn-descartar-turno" style="width:auto; padding:3px 10px; font-size:12px;" onclick="solicitarEliminarProducto(${p.id}, '${p.nombre.replace(/'/g, "\\'")}')">🗑️ Eliminar</button>
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

async function toggleDisponibilidad(id, disponible) {
    await Puente.invocar('cambiarDisponibilidadProducto', id, disponible);
    await cargarCatalogo();
    mostrarNotificacion(`Producto ${disponible ? 'habilitado' : 'deshabilitado'}`);
}

function abrirModalProducto() {
    actualizarSelectCategoriasModal();
    document.getElementById('titulo-modal-producto').textContent = 'Nuevo Producto';
    document.getElementById('prod-id').value = '';
    document.getElementById('prod-nombre').value = '';
    const sel = document.getElementById('prod-categoria');
    if (sel && sel.options.length > 0) {
        sel.selectedIndex = 0;
    }
    document.getElementById('prod-precio').value = '';
    document.getElementById('prod-disponible').checked = true;
    document.getElementById('modal-producto').classList.remove('oculto');
}

function editarProductoModal(p) {
    actualizarSelectCategoriasModal();
    document.getElementById('titulo-modal-producto').textContent = 'Editar Producto';
    document.getElementById('prod-id').value = p.id;
    document.getElementById('prod-nombre').value = p.nombre;
    const sel = document.getElementById('prod-categoria');
    if (sel) sel.value = p.categoria;
    document.getElementById('prod-precio').value = p.precio;
    document.getElementById('prod-disponible').checked = p.disponible;
    document.getElementById('modal-producto').classList.remove('oculto');
}

let productoIdAEliminar = null;

function solicitarEliminarProducto(id, nombre) {
    productoIdAEliminar = id;
    const lbl = document.getElementById('lbl-eliminar-producto-nombre');
    if (lbl) lbl.textContent = nombre || `Producto #${id}`;
    document.getElementById('modal-confirmar-eliminar-producto')?.classList.remove('oculto');
}
window.solicitarEliminarProducto = solicitarEliminarProducto;

async function confirmarEliminarProducto() {
    if (!productoIdAEliminar) return;
    const btn = document.getElementById('btn-confirmar-eliminar-prod');
    if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Eliminando...';
    }

    try {
        const res = await Puente.invocar('eliminarProducto', productoIdAEliminar);
        if (res && res.exito) {
            cerrarModales();
            mostrarNotificacion(res.mensaje || 'Producto retirado del catálogo.', 'exito');
            await cargarTablaCatalogoAdmin();
            await cargarCatalogo();
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo eliminar el producto.', 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al eliminar producto', 'error');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = '🗑️ Sí, Eliminar Producto';
        }
        productoIdAEliminar = null;
    }
}
window.confirmarEliminarProducto = confirmarEliminarProducto;

async function guardarProductoAdmin() {
    const id = document.getElementById('prod-id').value;
    const nombre = document.getElementById('prod-nombre').value.trim();
    const categoria = document.getElementById('prod-categoria').value;
    const precio = parseFloat(document.getElementById('prod-precio').value) || 0;
    const disponible = document.getElementById('prod-disponible').checked;

    if (!nombre || precio <= 0) {
        mostrarNotificacion('Nombre y precio requeridos', 'error');
        return;
    }

    const payload = {
        id: id ? parseInt(id) : null,
        nombre,
        categoria,
        precio,
        disponible
    };

    const res = await Puente.invocar('guardarProducto', JSON.stringify(payload));
    if (res.exito) {
        cerrarModales();
        cargarTablaCatalogoAdmin();
        await cargarCatalogo();
        mostrarNotificacion('Producto guardado', 'exito');
    } else {
        mostrarNotificacion(res.mensaje, 'error');
    }
}

// ----------------------------------------------------
// 9. GESTIÓN DE USUARIOS ADMIN
// ----------------------------------------------------
async function cargarTablaUsuariosAdmin() {
    const tbody = document.querySelector('#tabla-usuarios tbody');
    tbody.innerHTML = '';
    const usrs = await Puente.invocar('obtenerUsuarios');

    usrs.forEach(u => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>#${u.id}</td>
            <td><strong>${u.nombre}</strong></td>
            <td>${u.rol}</td>
            <td>${u.activo ? '<span style="color:#10b981">ACTIVO</span>' : 'INACTIVO'}</td>
            <td>
                <button class="btn-cant" style="width:auto; padding:2px 10px; font-size:13px;" onclick="editarUsuarioModal(${JSON.stringify(u).replace(/"/g, '&quot;')})">Editar</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

function abrirModalUsuario() {
    document.getElementById('titulo-modal-usuario').textContent = 'Nuevo Usuario';
    document.getElementById('usr-id').value = '';
    document.getElementById('usr-nombre').value = '';
    document.getElementById('usr-rol').value = 'CAJERO';
    document.getElementById('usr-pin').value = '';
    document.getElementById('modal-usuario').classList.remove('oculto');
}

function editarUsuarioModal(u) {
    document.getElementById('titulo-modal-usuario').textContent = 'Editar Usuario';
    document.getElementById('usr-id').value = u.id;
    document.getElementById('usr-nombre').value = u.nombre;
    document.getElementById('usr-rol').value = u.rol;
    document.getElementById('usr-pin').value = '';
    document.getElementById('modal-usuario').classList.remove('oculto');
}

async function guardarUsuarioAdmin() {
    const id = document.getElementById('usr-id').value;
    const nombre = document.getElementById('usr-nombre').value.trim();
    const rol = document.getElementById('usr-rol').value;
    const pin = document.getElementById('usr-pin').value.trim();

    if (!nombre) {
        mostrarNotificacion('El nombre es obligatorio', 'error');
        return;
    }

    const payload = {
        id: id ? parseInt(id) : null,
        nombre,
        rol,
        pin
    };

    const res = await Puente.invocar('guardarUsuario', JSON.stringify(payload));
    if (res.exito) {
        cerrarModales();
        cargarTablaUsuariosAdmin();
        mostrarNotificacion('Usuario guardado con éxito', 'exito');
    } else {
        mostrarNotificacion(res.mensaje, 'error');
    }
}

// ----------------------------------------------------
// 10. AJUSTES Y CONFIGURACIÓN (RF-27 a RF-32, RF-44, RF-46)
// ----------------------------------------------------
let logoPendienteGuardar = null;

function aplicarLogoLogin(logoDataUrl) {
    const elImg = document.getElementById('img-logo-login');
    const elIcono = document.getElementById('icono-pollo-login') || document.getElementById('icono-pasteleria-login');
    if (!elImg || !elIcono) return;

    if (logoDataUrl && typeof logoDataUrl === 'string' && logoDataUrl.trim().length > 0) {
        elImg.src = logoDataUrl;
        elImg.classList.remove('oculto');
        elIcono.classList.add('oculto');
        try { 
            localStorage.setItem('pasteleria_pos_logo', logoDataUrl); 
            localStorage.setItem('rosticeria_pos_logo', logoDataUrl);
        } catch (e) {}
    } else {
        elImg.src = '';
        elImg.classList.add('oculto');
        elIcono.classList.remove('oculto');
        try { 
            localStorage.removeItem('pasteleria_pos_logo'); 
            localStorage.removeItem('rosticeria_pos_logo'); 
        } catch (e) {}
    }
}

function actualizarPreviewLogoConfig(logoDataUrl) {
    const elImgPreview = document.getElementById('img-preview-logo');
    const elIconoDefecto = document.getElementById('icono-preview-defecto');
    const btnQuitar = document.getElementById('btn-quitar-logo');
    if (!elImgPreview || !elIconoDefecto) return;

    if (logoDataUrl && typeof logoDataUrl === 'string' && logoDataUrl.trim().length > 0) {
        elImgPreview.src = logoDataUrl;
        elImgPreview.classList.remove('oculto');
        elIconoDefecto.classList.add('oculto');
        if (btnQuitar) btnQuitar.classList.remove('oculto');
    } else {
        elImgPreview.src = '';
        elImgPreview.classList.add('oculto');
        elIconoDefecto.classList.remove('oculto');
        if (btnQuitar) btnQuitar.classList.add('oculto');
    }
}

function alSeleccionarArchivoLogo(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
        mostrarNotificacion('Seleccione un archivo de imagen válido (PNG o JPG)', 'error');
        return;
    }

    const reader = new FileReader();
    reader.onload = function(evt) {
        const base64 = evt.target.result;
        redimensionarImagen(base64, 360, 360, (resizedDataUrl) => {
            logoPendienteGuardar = resizedDataUrl;
            actualizarPreviewLogoConfig(resizedDataUrl);
            mostrarNotificacion('Logo cargado en vista previa. Presione "Guardar Configuración" para aplicar.', 'info');
        });
    };
    reader.readAsDataURL(file);
}

function redimensionarImagen(dataUrl, maxW, maxH, callback) {
    const img = new Image();
    img.onload = function() {
        let w = img.width;
        let h = img.height;
        if (w > maxW || h > maxH) {
            if (w / h > maxW / maxH) {
                h = Math.round(h * (maxW / w));
                w = maxW;
            } else {
                w = Math.round(w * (maxH / h));
                h = maxH;
            }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        callback(canvas.toDataURL('image/png', 0.92));
    };
    img.onerror = function() {
        callback(dataUrl);
    };
    img.src = dataUrl;
}

function iniciarSeleccionLogo() {
    if (window.PuenteAndroid && typeof window.PuenteAndroid.seleccionarImagenLogo === 'function') {
        window.PuenteAndroid.seleccionarImagenLogo();
    } else {
        const input = document.getElementById('input-archivo-logo');
        if (input) input.click();
    }
}

// Callback global invocado por Android MainActivity tras seleccionar imagen
window.alRecibirLogoNativo = function(dataUri) {
    if (!dataUri) return;
    logoPendienteGuardar = dataUri;
    actualizarPreviewLogoConfig(dataUri);
    aplicarLogoLogin(dataUri);
    mostrarNotificacion('Logo cargado y aplicado al PIN. Presione "Guardar Configuración" para confirmar.', 'info');
};

function quitarLogoPersonalizado() {
    logoPendienteGuardar = '';
    actualizarPreviewLogoConfig('');
    aplicarLogoLogin('');
    const input = document.getElementById('input-archivo-logo');
    if (input) input.value = '';
    mostrarNotificacion('Logo restablecido a 🍗 por defecto. Presione "Guardar Configuración" para confirmar.', 'info');
}

async function cargarConfiguracionGeneral() {
    try {
        const cfg = await Puente.invocar('obtenerConfiguracion');
        Estado.configuracion = cfg || {};
        if (cfg.negocio_nombre) {
            const elHeader = document.getElementById('header-nombre-negocio');
            if (elHeader) elHeader.textContent = cfg.negocio_nombre;
            const elLogin = document.getElementById('login-titulo-negocio');
            if (elLogin) elLogin.textContent = cfg.negocio_nombre;
        }
        aplicarLogoLogin(cfg.negocio_logo || '');
    } catch (e) {
        console.error(e);
    }
}

function cambiarTipoConexionImpresora() {
    const tipo = document.getElementById('cfg-impresora-tipo').value;
    const grupoBt = document.getElementById('grupo-config-bluetooth');
    const grupoRed = document.getElementById('grupo-config-red');

    if (tipo === 'BLUETOOTH') {
        if (grupoBt) grupoBt.classList.remove('oculto');
        if (grupoRed) grupoRed.classList.add('oculto');
    } else {
        if (grupoBt) grupoBt.classList.add('oculto');
        if (grupoRed) grupoRed.classList.remove('oculto');
    }
}

async function recargarImpresorasBluetooth(macSeleccionadaPrevia = null) {
    const select = document.getElementById('cfg-impresora-seleccion');
    const lblAyuda = document.getElementById('lbl-estado-impresoras-bt');
    const inputMac = document.getElementById('cfg-impresora-mac');
    if (!select) return;

    select.innerHTML = '<option value="">⏳ Buscando impresoras vinculadas...</option>';
    if (lblAyuda) {
        lblAyuda.textContent = 'Consultando dispositivos Bluetooth en la tablet...';
        lblAyuda.style.color = 'var(--texto-secundario)';
    }

    try {
        const res = await Puente.invocar('obtenerImpresorasBluetooth');
        console.log('[Impresora] Dispositivos obtenidos:', res);

        select.innerHTML = '';
        const macActual = (macSeleccionadaPrevia || (inputMac ? inputMac.value.trim() : '')).toUpperCase();

        if (!res || !res.exito || !res.dispositivos || res.dispositivos.length === 0) {
            select.innerHTML = '<option value="">-- No se encontraron impresoras vinculadas --</option>';
            if (lblAyuda) {
                lblAyuda.textContent = res?.mensaje || 'Vincula tu impresora en Ajustes -> Bluetooth de la tablet y presiona "Buscar".';
                lblAyuda.style.color = '#fca5a5';
            }
            return;
        }

        let seleccionada = false;
        select.appendChild(new Option('-- Selecciona tu impresora vinculada --', ''));

        res.dispositivos.forEach(dev => {
            const macDev = (dev.mac || '').toUpperCase();
            const nombreDev = dev.nombre || 'Impresora Bluetooth';
            const option = new Option(`🖨️ ${nombreDev} (${macDev})`, macDev);
            if (macActual && macDev === macActual) {
                option.selected = true;
                seleccionada = true;
                if (inputMac) inputMac.value = macDev;
            }
            select.appendChild(option);
        });

        // Auto-seleccionar automáticamente si solo hay 1 impresora vinculada en la tableta
        if (!seleccionada && res.dispositivos.length === 1 && !macActual) {
            const unicoDev = res.dispositivos[0];
            const unicaMac = (unicoDev.mac || '').toUpperCase();
            select.value = unicaMac;
            if (inputMac) inputMac.value = unicaMac;
            seleccionada = true;
            console.log(`[Impresora] Auto-seleccionado único dispositivo: ${unicoDev.nombre} (${unicaMac})`);
        }

        // Si había una MAC guardada que no está en la lista actual de dispositivos, mantenerla visible
        if (macActual && !seleccionada) {
            const optPrevia = new Option(`⚙️ Guardada anteriormente (${macActual})`, macActual);
            optPrevia.selected = true;
            select.appendChild(optPrevia);
        }

        if (lblAyuda) {
            lblAyuda.textContent = `Se encontraron ${res.dispositivos.length} dispositivo(s) Bluetooth vinculado(s).`;
            lblAyuda.style.color = '#34d399';
        }
    } catch (err) {
        console.error('[Impresora] Error al listar Bluetooth:', err);
        select.innerHTML = '<option value="">-- Error al consultar Bluetooth --</option>';
        if (lblAyuda) {
            lblAyuda.textContent = 'Error consultando Bluetooth: ' + (err.message || err);
            lblAyuda.style.color = '#fca5a5';
        }
    }
}

function alSeleccionarImpresoraBluetooth() {
    const select = document.getElementById('cfg-impresora-seleccion');
    const inputMac = document.getElementById('cfg-impresora-mac');
    if (select && inputMac) {
        inputMac.value = select.value || '';
        if (select.value) {
            mostrarNotificacion(`Impresora seleccionada: ${select.options[select.selectedIndex].text}`);
        }
    }
}

function toggleEditarMacManual() {
    const inputMac = document.getElementById('cfg-impresora-mac');
    const btn = document.getElementById('btn-toggle-mac');
    if (!inputMac) return;

    if (inputMac.hasAttribute('readonly')) {
        inputMac.removeAttribute('readonly');
        inputMac.focus();
        if (btn) btn.textContent = '🔒 Bloquear';
        mostrarNotificacion('Ahora puedes ingresar la MAC manualmente.');
    } else {
        inputMac.setAttribute('readonly', 'true');
        if (btn) btn.textContent = '✏️ Editar MAC manual';
    }
}

function cargarPantallaConfiguracion() {
    const cfg = Estado.configuracion || {};
    logoPendienteGuardar = null;
    actualizarPreviewLogoConfig(cfg.negocio_logo || '');
    const inputLogo = document.getElementById('input-archivo-logo');
    if (inputLogo) inputLogo.value = '';

    document.getElementById('cfg-nombre').value = cfg.negocio_nombre || '';
    document.getElementById('cfg-direccion').value = cfg.negocio_direccion || '';
    document.getElementById('cfg-telefono').value = cfg.negocio_telefono || '';
    const inputMsgAdicional = document.getElementById('cfg-mensaje-adicional');
    if (inputMsgAdicional) inputMsgAdicional.value = cfg.negocio_mensaje_adicional || '';
    document.getElementById('cfg-mensaje').value = cfg.negocio_mensaje || '';
    document.getElementById('cfg-impresora-tipo').value = cfg.impresora_tipo || 'BLUETOOTH';
    document.getElementById('cfg-impresora-mac').value = cfg.impresora_mac || '';
    document.getElementById('cfg-impresora-ip').value = cfg.impresora_ip || '';
    document.getElementById('cfg-impresora-puerto').value = cfg.impresora_puerto || '9100';
    document.getElementById('cfg-impresora-ancho').value = cfg.impresora_ancho || '58';

    const selAncho = document.getElementById('cfg-impresora-ancho');
    if (selAncho && !selAncho.dataset.listenerAdjunto) {
        selAncho.dataset.listenerAdjunto = 'true';
        selAncho.addEventListener('change', async (e) => {
            const nuevoAncho = e.target.value;
            if (Estado.configuracion) {
                Estado.configuracion.impresora_ancho = nuevoAncho;
            }
            await Puente.invocar('guardarPreferenciaAncho', nuevoAncho);
        });
    }

    cambiarTipoConexionImpresora();
    recargarImpresorasBluetooth(cfg.impresora_mac || '');

    const hoy = obtenerFechaLocalHoy();
    document.getElementById('export-desde').value = hoy;
    document.getElementById('export-hasta').value = hoy;

    cargarInfoLicenciaConfig();
}

async function guardarConfiguracion() {
    const logoAGuardar = (logoPendienteGuardar !== null)
        ? logoPendienteGuardar
        : ((Estado.configuracion && Estado.configuracion.negocio_logo) || '');

    const inputMsgAdicional = document.getElementById('cfg-mensaje-adicional');
    const msgAdicional = inputMsgAdicional ? inputMsgAdicional.value.trim() : '';

    const payload = {
        negocio_nombre: document.getElementById('cfg-nombre').value.trim(),
        negocio_direccion: document.getElementById('cfg-direccion').value.trim(),
        negocio_telefono: document.getElementById('cfg-telefono').value.trim(),
        negocio_mensaje_adicional: msgAdicional,
        negocio_mensaje: document.getElementById('cfg-mensaje').value.trim(),
        negocio_logo: logoAGuardar,
        impresora_tipo: document.getElementById('cfg-impresora-tipo').value,
        impresora_mac: document.getElementById('cfg-impresora-mac').value.trim(),
        impresora_ip: document.getElementById('cfg-impresora-ip').value.trim(),
        impresora_puerto: document.getElementById('cfg-impresora-puerto').value.trim(),
        impresora_ancho: document.getElementById('cfg-impresora-ancho').value
    };

    const res = await Puente.invocar('guardarConfiguracion', JSON.stringify(payload));
    if (res.exito) {
        logoPendienteGuardar = null;
        await cargarConfiguracionGeneral();
        aplicarLogoLogin(logoAGuardar);
        mostrarNotificacion('Configuración y logo actualizados correctamente', 'exito');
    } else {
        mostrarNotificacion(res.mensaje, 'error');
    }
}

async function probarImpresion() {
    const tipo = document.getElementById('cfg-impresora-tipo')?.value || 'BLUETOOTH';
    const select = document.getElementById('cfg-impresora-seleccion');
    const inputMac = document.getElementById('cfg-impresora-mac');
    const anchoSelect = document.getElementById('cfg-impresora-ancho');
    const ancho = parseInt(anchoSelect?.value) || 58;

    let mac = (inputMac ? inputMac.value.trim() : '') || (select ? select.value.trim() : '');
    if (inputMac && mac) inputMac.value = mac;

    if (tipo === 'BLUETOOTH' && !mac) {
        mostrarNotificacion('Por favor selecciona tu impresora de la lista antes de probar', 'error');
        return;
    }

    mostrarNotificacion(`Conectando con impresora (${ancho}mm) y enviando ticket...`);
    const res = await Puente.invocar('probarImpresora', JSON.stringify({ mac, ancho }));
    if (res.sinPapel) {
        mostrarAlertaSinPapel(res.mensaje);
    } else {
        mostrarNotificacion(res.mensaje, res.exito ? 'exito' : 'error');
    }

    if (res.exito && Estado.configuracion) {
        Estado.configuracion.impresora_mac = mac;
        Estado.configuracion.impresora_ancho = ancho.toString();
    }
}

async function exportarCsv() {
    const d = document.getElementById('export-desde').value;
    const h = document.getElementById('export-hasta').value;
    if (!d || !h) {
        mostrarNotificacion('Seleccione rango de fechas', 'error');
        return;
    }
    const res = await Puente.invocar('exportarCsv', d, h);
    mostrarNotificacion(res.mensaje, res.exito ? 'exito' : 'error');
}

// ----------------------------------------------------
// 10.1 REPORTE Y CORTE COMPLETO EN PDF (RF-44)
// ----------------------------------------------------
async function visualizarReportePdfRango() {
    const d = document.getElementById('export-desde')?.value || '';
    const h = document.getElementById('export-hasta')?.value || '';
    const hoy = obtenerFechaLocalHoy();
    const fechaIni = d || hoy;
    const fechaFin = h || fechaIni;

    mostrarNotificacion('Cargando datos y generando corte con folios...', 'info');
    try {
        const res = await Puente.invocar('obtenerDatosCorteCompleto', fechaIni, fechaFin, 0);
        if (res && res.exito) {
            renderizarHojaReportePdf(res);
            document.getElementById('modal-visor-pdf')?.classList.remove('oculto');
        } else {
            mostrarNotificacion('Error cargando datos del reporte: ' + (res?.mensaje || 'Sin respuesta'), 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al generar vista de corte PDF', 'error');
    }
}

async function visualizarReportePdfCorteActual() {
    const fecha = Estado.fechaCorteSeleccionada || obtenerFechaLocalHoy();
    const modo = turnoSeleccionadoCorteId;
    const turnoFiltro = (modo && modo !== 'consolidado') ? modo : 0;
    const subtitulo = turnoFiltro > 0 ? `Turno #${turnoFiltro}` : fecha;

    mostrarNotificacion(`Cargando corte completo con folios (${subtitulo})...`, 'info');
    try {
        const res = await Puente.invocar('obtenerDatosCorteCompleto', fecha, fecha, turnoFiltro);
        if (res && res.exito) {
            renderizarHojaReportePdf(res);
            document.getElementById('modal-visor-pdf')?.classList.remove('oculto');
        } else {
            mostrarNotificacion('Error cargando datos del corte: ' + (res?.mensaje || 'Sin respuesta'), 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al abrir reporte PDF', 'error');
    }
}

function renderizarHojaReportePdf(datos) {
    const contenedor = document.getElementById('hoja-documento-pdf');
    if (!contenedor) return;

    const neg = datos.negocio || {};
    const res = datos.resumen || {};
    const per = datos.periodo || {};
    const turnos = datos.turnos || [];
    const ventas = datos.ventas || [];
    const gastos = datos.gastos || [];

    const nombreNegocio = neg.negocio_nombre || 'ROSTICERÍA POS';
    const telNegocio = neg.negocio_telefono || '--';
    const dirNegocio = neg.negocio_direccion || '--';
    const rfcNegocio = neg.negocio_rfc || '';
    const logoNegocio = (Estado.configuracion && Estado.configuracion.negocio_logo) || '';

    const esTurnoUnico = per.turnoId && per.turnoId > 0;
    const subtituloPeriodo = esTurnoUnico
        ? `Turno de Caja Compartido • Fecha: ${per.fechaInicio}`
        : (per.fechaInicio === per.fechaFin ? `Fecha: ${per.fechaInicio}` : `Del ${per.fechaInicio} al ${per.fechaFin}`);

    let foliosTexto = 'Sin ventas';
    const folios = ventas.filter(v => !v.anulada).map(v => v.folio);
    if (folios.length > 0) {
        const minF = Math.min(...folios);
        const maxF = Math.max(...folios);
        foliosTexto = minF === maxF ? `Folio #${minF}` : `Folios #${minF} al #${maxF} (${ventas.length} transacciones)`;
    }

    const hayAbiertos = Boolean(datos.hayTurnosAbiertos || turnos.some(t => t.estado === 'ABIERTO'));
    const dif = res.diferencia || 0;
    let difClase = '';
    let difTexto = '$0.00 (CUADRADO)';
    if (hayAbiertos) {
        difClase = '';
        difTexto = '⏳ EN CURSO (Caja Abierta)';
    } else if (dif > 0.01) {
        difClase = 'verde';
        difTexto = `+$${dif.toFixed(2)} (SOBRANTE)`;
    } else if (dif < -0.01) {
        difClase = 'rojo';
        difTexto = `-$${Math.abs(dif).toFixed(2)} (FALTANTE)`;
    }

    let html = `
        <div class="pdf-cabecera-negocio">
            <div style="max-width: 58%;">
                ${logoNegocio ? `<img src="${logoNegocio}" class="pdf-logo-negocio" alt="Logo">` : ''}
                <h1 class="pdf-nombre-negocio">${nombreNegocio}</h1>
                <p class="pdf-datos-negocio">
                    ${dirNegocio !== '--' ? `📍 ${dirNegocio}<br>` : ''}
                    ${telNegocio !== '--' ? `📞 Tel: ${telNegocio} ` : ''}
                    ${rfcNegocio ? `• RFC: ${rfcNegocio}` : ''}
                </p>
            </div>
            <div class="pdf-meta-reporte">
                <span class="pdf-badge-reporte">REPORTE OFICIAL DE CORTE</span>
                <p class="pdf-meta-linea"><strong>${subtituloPeriodo}</strong></p>
                <p class="pdf-meta-linea">Rango: <strong>${foliosTexto}</strong></p>
                <p class="pdf-meta-linea"><small>Emisión: ${per.fechaEmision || new Date().toLocaleString()}</small></p>
            </div>
        </div>

        <!-- 1. BALANCE FINANCIERO Y ARQUEO -->
        <div class="pdf-seccion-bloque">
            <div class="pdf-seccion-titulo">💵 Balance Financiero y Arqueo de Caja</div>
            <div class="pdf-grid-metricas">
                <div class="pdf-metrica-card">
                    <span class="pdf-metrica-etiqueta">Fondo Apertura</span>
                    <span class="pdf-metrica-valor">$${(res.montoAperturaTotal || 0).toFixed(2)}</span>
                </div>
                <div class="pdf-metrica-card">
                    <span class="pdf-metrica-etiqueta">Ventas Efectivo</span>
                    <span class="pdf-metrica-valor">$${(res.totalVentasEfectivo || 0).toFixed(2)}</span>
                </div>
                <div class="pdf-metrica-card">
                    <span class="pdf-metrica-etiqueta">Tarjeta / Transf.</span>
                    <span class="pdf-metrica-valor">$${((res.totalVentasTarjeta || 0) + (res.totalVentasTransferencia || 0)).toFixed(2)}</span>
                </div>
                <div class="pdf-metrica-card destacada">
                    <span class="pdf-metrica-etiqueta">Total Ventas Netas</span>
                    <span class="pdf-metrica-valor verde">$${(res.totalVentas || 0).toFixed(2)}</span>
                </div>
                <div class="pdf-metrica-card">
                    <span class="pdf-metrica-etiqueta">Gastos del Día</span>
                    <span class="pdf-metrica-valor" style="color:#d97706;">$${(res.totalGastos || 0).toFixed(2)}</span>
                </div>
                <div class="pdf-metrica-card">
                    <span class="pdf-metrica-etiqueta">Efectivo Esperado</span>
                    <span class="pdf-metrica-valor">$${(res.efectivoEsperado || 0).toFixed(2)}</span>
                </div>
                <div class="pdf-metrica-card">
                    <span class="pdf-metrica-etiqueta">Efectivo Contado</span>
                    <span class="pdf-metrica-valor">${hayAbiertos ? 'En curso' : `$${(res.efectivoContado || 0).toFixed(2)}`}</span>
                </div>
                <div class="pdf-metrica-card ${dif < -0.01 && !hayAbiertos ? 'alerta' : (dif > 0.01 && !hayAbiertos ? 'destacada' : '')}">
                    <span class="pdf-metrica-etiqueta">Diferencia</span>
                    <span class="pdf-metrica-valor ${difClase}">${difTexto}</span>
                </div>
            </div>
        </div>

        <!-- 2. RESUMEN DE JORNADAS DE CAJA -->
        ${turnos.length > 0 ? `
        <div class="pdf-seccion-bloque">
            <div class="pdf-seccion-titulo">⏱️ Registro de Jornadas / Caja (${turnos.length})</div>
            <table class="pdf-tabla">
                <thead>
                    <tr>
                        <th style="width: 110px;">Jornada</th>
                        <th>Cajero / Responsable</th>
                        <th>Apertura</th>
                        <th>Cierre</th>
                        <th style="text-align: right;">Fondo</th>
                        <th style="text-align: right;">Contado</th>
                        <th style="text-align: center;">Estado</th>
                    </tr>
                </thead>
                <tbody>
                    ${turnos.map(t => `
                        <tr>
                            <td><strong>${t.estado === 'ABIERTO' ? '🟢 En curso' : '📁 Concluido'}</strong></td>
                            <td>${t.cajero}</td>
                            <td>${t.fechaApertura}</td>
                            <td>${t.fechaCierre}</td>
                            <td style="text-align: right;">$${t.montoApertura.toFixed(2)}</td>
                            <td style="text-align: right;">${t.efectivoContado !== null ? `$${t.efectivoContado.toFixed(2)}` : '--'}</td>
                            <td style="text-align: center;">
                                <span style="font-weight:700; color:${t.estado === 'ABIERTO' ? '#16a34a' : '#64748b'};">${t.estado}</span>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
        ` : ''}

        <!-- 3. DETALLE COMPLETO DE VENTAS CON FOLIOS -->
        <div class="pdf-seccion-bloque">
            <div class="pdf-seccion-titulo">📋 Detalle Completo de Ventas y Folios (${ventas.length} registros)</div>
            ${ventas.length === 0 ? `
                <p style="font-size:13px; color:#1e293b; font-weight:600; padding:12px; background:#f8fafc; border-radius:6px; border:1px solid #e2e8f0; margin:8px 0;">No hay ventas registradas en el período seleccionado.</p>
            ` : `
            <table class="pdf-tabla">
                <thead>
                    <tr>
                        <th style="width: 65px;">Folio</th>
                        <th style="width: 70px;">Hora</th>
                        <th style="width: 110px;">Cajero</th>
                        <th style="width: 80px;">Método</th>
                        <th>Artículos y Productos</th>
                        <th style="width: 85px; text-align: right;">Total</th>
                    </tr>
                </thead>
                <tbody>
                    ${ventas.map(v => {
                        const metodoClase = v.metodoPago === 'EFECTIVO' ? 'pdf-metodo-efectivo' : (v.metodoPago === 'TARJETA' ? 'pdf-metodo-tarjeta' : 'pdf-metodo-transf');
                        const filaClase = v.anulada ? 'pdf-fila-anulada' : '';
                        const itemsStr = (v.items && v.items.length > 0)
                            ? v.items.map(it => `<span>${it.cantidad}x ${it.nombre} ($${it.subtotal.toFixed(2)})</span>`).join(' • ')
                            : 'Venta directa';
                        const horaStr = v.fecha ? v.fecha.substring(11, 16) : '--';
                        return `
                            <tr class="${filaClase}">
                                <td>
                                    <span class="pdf-folio-badge">#${v.folio}</span>
                                    ${v.anulada ? '<br><span class="pdf-badge-anulada">ANULADA</span>' : ''}
                                </td>
                                <td>${horaStr}</td>
                                <td>${v.cajero}</td>
                                <td><span class="pdf-metodo-badge ${metodoClase}">${v.metodoPago}</span></td>
                                <td class="pdf-articulos-lista">${itemsStr}</td>
                                <td style="text-align: right; font-weight:800; ${v.anulada ? 'text-decoration:line-through;' : ''}">
                                    $${v.total.toFixed(2)}
                                </td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
            `}
        </div>

        <!-- 4. DETALLE DE GASTOS -->
        <div class="pdf-seccion-bloque">
            <div class="pdf-seccion-titulo">💸 Detalle de Gastos y Salidas de Caja (${gastos.length} registros)</div>
            ${gastos.length === 0 ? `
                <p style="font-size:13px; color:#1e293b; font-weight:600; padding:12px; background:#f8fafc; border-radius:6px; border:1px solid #e2e8f0; margin:8px 0;">No se registraron gastos en el período.</p>
            ` : `
            <table class="pdf-tabla">
                <thead>
                    <tr>
                        <th style="width: 50px;">ID</th>
                        <th style="width: 75px;">Hora</th>
                        <th style="width: 110px;">Cajero</th>
                        <th>Motivo / Concepto del Gasto</th>
                        <th style="width: 90px; text-align: right;">Importe</th>
                    </tr>
                </thead>
                <tbody>
                    ${gastos.map(g => `
                        <tr>
                            <td>#${g.id}</td>
                            <td>${g.fecha ? g.fecha.substring(11, 16) : '--'}</td>
                            <td>${g.cajero}</td>
                            <td>${g.motivo}</td>
                            <td style="text-align: right; font-weight:700; color:#d97706;">$${g.monto.toFixed(2)}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
            `}
        </div>

        <div class="pdf-pie-documento">
            Documento emitido por Rosticería POS • Terminal ID: Tableta Punto de Venta • Folios auditados consecutivamente
        </div>
    `;

    contenedor.innerHTML = html;
    Estado.ultimoReportePdfHtml = html;
    const slugFecha = per.fechaInicio === per.fechaFin ? per.fechaInicio : `${per.fechaInicio}_al_${per.fechaFin}`;
    Estado.ultimoReportePdfNombre = `Corte_Completo_${slugFecha}`;

    const lblTitulo = document.getElementById('lbl-visor-pdf-titulo');
    if (lblTitulo) lblTitulo.textContent = `Reporte de Corte - ${subtituloPeriodo}`;
}

function obtenerHtmlCompletoImpresion(cuerpoHtml) {
    return `<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>Corte de Caja Completo</title>
    <style>
        @page { size: A4; margin: 10mm 10mm; }
        body { margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; background: #ffffff; color: #0f172a; }
        .hoja-documento-pdf { width: 100%; box-sizing: border-box; padding: 0; }
        .pdf-cabecera-negocio { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 20px; }
        .pdf-logo-negocio { max-height: 60px; max-width: 140px; object-fit: contain; }
        .pdf-nombre-negocio { font-size: 22px; font-weight: 900; margin: 0 0 4px 0; }
        .pdf-datos-negocio { font-size: 11px; color: #64748b; margin: 0; }
        .pdf-meta-reporte { text-align: right; }
        .pdf-badge-reporte { display: inline-block; background: #0f172a; color: #ffffff; font-size: 10px; font-weight: 800; padding: 3px 10px; border-radius: 12px; }
        .pdf-meta-linea { font-size: 11px; color: #475569; margin: 2px 0; }
        .pdf-seccion-bloque { margin-bottom: 22px; }
        .pdf-seccion-titulo { font-size: 13px; font-weight: 800; color: #0f172a; text-transform: uppercase; border-bottom: 1.5px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 10px; }
        .pdf-grid-metricas { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 14px; }
        .pdf-metrica-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 12px; }
        .pdf-metrica-card.destacada { background: #f0fdf4; border-color: #bbf7d0; }
        .pdf-metrica-card.alerta { background: #fef2f2; border-color: #fecaca; }
        .pdf-metrica-etiqueta { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; display: block; margin-bottom: 2px; }
        .pdf-metrica-valor { font-size: 16px; font-weight: 900; color: #0f172a; }
        .pdf-metrica-valor.verde { color: #16a34a; }
        .pdf-metrica-valor.rojo { color: #dc2626; }
        .pdf-tabla { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 12px; }
        .pdf-tabla th { background: #f1f5f9; color: #334155; font-weight: 700; text-transform: uppercase; font-size: 10px; padding: 6px 8px; border: 1px solid #e2e8f0; }
        .pdf-tabla td { padding: 6px 8px; border: 1px solid #e2e8f0; color: #1e293b; }
        .pdf-tabla tr:nth-child(even) td { background: #fafafa; }
        .pdf-folio-badge { background: #e0f2fe; color: #0369a1; font-weight: 800; font-size: 10px; padding: 2px 6px; border-radius: 4px; display: inline-block; }
        .pdf-metodo-badge { font-size: 9px; font-weight: 800; padding: 2px 5px; border-radius: 3px; display: inline-block; }
        .pdf-metodo-efectivo { background: #dcfce7; color: #15803d; }
        .pdf-metodo-tarjeta { background: #dbeafe; color: #1d4ed8; }
        .pdf-metodo-transf { background: #fef3c7; color: #b45309; }
        .pdf-articulos-lista { font-size: 10px; color: #475569; }
        .pdf-badge-anulada { background: #fee2e2; color: #b91c1c; font-weight: 800; font-size: 9px; padding: 1px 4px; border-radius: 2px; }
        .pdf-pie-documento { text-align: center; font-size: 9px; color: #94a3b8; margin-top: 20px; padding-top: 10px; border-top: 1px dashed #e2e8f0; }
    </style>
</head>
<body>
    <div class="hoja-documento-pdf">${cuerpoHtml}</div>
</body>
</html>`;
}

async function descargarPdfDesdeVisor() {
    if (!Estado.ultimoReportePdfHtml) {
        mostrarNotificacion('No hay reporte generado para exportar.', 'error');
        return;
    }
    const htmlCompleto = obtenerHtmlCompletoImpresion(Estado.ultimoReportePdfHtml);
    const nombre = Estado.ultimoReportePdfNombre || `Corte_${obtenerFechaLocalHoy()}`;
    mostrarNotificacion('Generando archivo PDF en memoria de la tablet...', 'info');
    try {
        const res = await Puente.invocar('exportarPdfCorte', htmlCompleto, nombre);
        if (res && res.exito) {
            mostrarNotificacion(res.mensaje, 'exito');
        } else {
            mostrarNotificacion('Error exportando PDF: ' + (res?.mensaje || ''), 'error');
        }
    } catch (e) {
        mostrarNotificacion('Error al exportar PDF: ' + e.message, 'error');
    }
}

async function imprimirPdfDesdeVisor() {
    if (!Estado.ultimoReportePdfHtml) {
        mostrarNotificacion('No hay reporte generado para imprimir.', 'error');
        return;
    }
    const htmlCompleto = obtenerHtmlCompletoImpresion(Estado.ultimoReportePdfHtml);
    const nombre = Estado.ultimoReportePdfNombre || 'Corte_Completo';
    try {
        const res = await Puente.invocar('imprimirPdfCorte', htmlCompleto, nombre);
        if (res && res.exito) {
            mostrarNotificacion('Abriendo vista de impresión y guardado PDF...', 'info');
        } else {
            mostrarNotificacion('Error: ' + (res?.mensaje || ''), 'error');
        }
    } catch (e) {
        mostrarNotificacion('Error abriendo visor de impresión: ' + e.message, 'error');
    }
}

// ----------------------------------------------------
// 11. UTILIDADES Y NOTIFICACIONES
// ----------------------------------------------------
function cerrarModales() {
    document.querySelectorAll('.modal-fondo').forEach(m => m.classList.add('oculto'));
}

function mostrarNotificacion(mensaje, tipo = 'info', accion = null) {
    const cont = document.getElementById('contenedor-notificaciones');
    if (!cont) return;
    const toast = document.createElement('div');
    toast.className = `toast ${tipo}`;

    const textoSpan = document.createElement('span');
    textoSpan.innerHTML = mensaje;
    toast.appendChild(textoSpan);

    if (accion && typeof accion.onClick === 'function') {
        const btnAccion = document.createElement('button');
        btnAccion.type = 'button';
        btnAccion.className = 'btn-toast-accion';
        btnAccion.textContent = accion.texto || 'Reintentar';
        btnAccion.onclick = (e) => {
            e.stopPropagation();
            toast.remove();
            accion.onClick();
        };
        toast.appendChild(btnAccion);
    }

    cont.appendChild(toast);
    const duracion = (tipo === 'papel' || tipo === 'error' || accion) ? 8000 : 3200;
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, duracion);
}

window.mostrarAlertaSinPapel = function(mensaje) {
    const texto = mensaje || '⚠️ ¡La impresora se quedó sin papel! Coloque un nuevo rollo térmico.';
    mostrarNotificacion(texto, 'papel');
};

window.mostrarAlertaImpresion = function(mensaje) {
    const texto = mensaje || '⚠️ Ocurrió un problema con la impresora al emitir el ticket.';
    mostrarNotificacion(texto, 'error');
};

// Función expuesta para el botón físico "Atrás" de Android
window.manejarBotonAtras = function() {
    // Si hay un modal abierto, cerrarlo en vez de salir
    const modalAbierto = document.querySelector('.modal-fondo:not(.oculto)');
    if (modalAbierto) {
        cerrarModales();
        return;
    }
    // Si estamos en un subpanel de admin, volver al mostrador
    const seccionActiva = document.querySelector('.seccion-vista.activa');
    if (seccionActiva && seccionActiva.id !== 'vista-ventas') {
        navegarA('ventas');
    }
};

// ----------------------------------------------------
// 12. SISTEMA DE ACTIVACIÓN POR HARDWARE FINGERPRINT
// ----------------------------------------------------
async function verificarLicenciaInicial() {
    try {
        const estado = await Puente.invocar('obtenerEstadoLicencia');
        console.log('[Licencia] Estado inicial recibido:', estado);

        const pantallaActivacion = document.getElementById('pantalla-activacion');
        const pantallaAcceso = document.getElementById('pantalla-acceso');
        const lblHwid = document.getElementById('lbl-app-hwid');
        const linkSoporte = document.getElementById('link-whatsapp-soporte');

        const hwid = (estado && estado.hardwareId) ? estado.hardwareId : await Puente.invocar('obtenerHardwareId');
        if (lblHwid && hwid) {
            lblHwid.textContent = hwid;
            if (linkSoporte) {
                const mensaje = encodeURIComponent(
                    `Hola, solicito código de activación para el sistema Rosticería POS.\n` +
                    `Mi ID de Hardware es: ${hwid}`
                );
                linkSoporte.href = `https://wa.me/?text=${mensaje}`;
            }
        }

        if (!estado || !estado.activada) {
            console.warn('[Licencia] Sistema NO activado o expirado. Bloqueando pantalla...');
            if (pantallaAcceso) pantallaAcceso.classList.add('oculto');
            const pantallaPrincipal = document.getElementById('pantalla-principal');
            if (pantallaPrincipal) pantallaPrincipal.classList.add('oculto');

            if (pantallaActivacion) {
                pantallaActivacion.classList.remove('oculto');
                pantallaActivacion.classList.add('activa');
                configurarInputsActivacion();
            }

            const msgError = document.getElementById('mensaje-error-activacion');
            if (msgError && estado && estado.mensaje && estado.tipo !== 'SIN_ACTIVAR') {
                msgError.textContent = estado.mensaje;
                msgError.classList.remove('oculto');
            }
            return false;
        } else {
            console.log('[Licencia] Licencia verificada y válida:', estado.tipo);
            if (pantallaActivacion) {
                pantallaActivacion.classList.remove('activa');
                pantallaActivacion.classList.add('oculto');
            }
            if (pantallaAcceso) {
                pantallaAcceso.classList.remove('oculto');
                pantallaAcceso.classList.add('activa');
            }
            verificarSesionInicial();
            return true;
        }
    } catch (err) {
        console.error('[Licencia] Error durante chequeo:', err);
        verificarSesionInicial();
        return true;
    }
}

async function copiarHwidApp() {
    try {
        let hwid = document.getElementById('lbl-app-hwid')?.textContent;
        if (!hwid || hwid.includes('0000-0000')) {
            hwid = await Puente.invocar('obtenerHardwareId');
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(hwid);
            mostrarNotificacion('¡ID de Hardware copiado al portapapeles!', 'exito');
        } else {
            mostrarNotificacion(`ID copiado: ${hwid}`, 'info');
        }
    } catch (e) {
        const hwid = document.getElementById('lbl-app-hwid')?.textContent || '';
        mostrarNotificacion(`ID: ${hwid}`, 'info');
    }
}

// ----------------------------------------------------
// FORMATEO AUTOMÁTICO DE CÓDIGO DE ACTIVACIÓN (GUIONES AUTOMÁTICOS)
// ----------------------------------------------------
function formatearCodigoActivacion(valor, isDeleting = false) {
    if (!valor) return '';
    let raw = valor.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!raw) return '';

    // Si el usuario comienza directamente con PERM o fecha (ej: 2026...) sin RPOS, agregarlo
    if (raw.startsWith('PERM') || (raw.length >= 4 && (raw.startsWith('20') || raw.startsWith('19')) && /^\d+$/.test(raw.slice(0, 4)))) {
        raw = 'RPOS' + raw;
    }

    let seg0 = '';
    let rest = '';

    if (raw.startsWith('RPOS')) {
        seg0 = 'RPOS';
        rest = raw.slice(4);
    } else {
        if (raw.length <= 4) {
            return raw;
        }
        seg0 = raw.slice(0, 4);
        rest = raw.slice(4);
    }

    const partes = [seg0];

    if (rest) {
        // Tag tipo: si empieza con dígito asumimos fecha YYYYMMDD (hasta 8 dígitos), si no tag alfabético (como PERM, hasta 4 caracteres)
        const tagLen = /^\d/.test(rest) ? 8 : 4;
        const tag = rest.slice(0, tagLen);
        const firma = rest.slice(tagLen, tagLen + 16); // Firma máx 16 caracteres

        partes.push(tag);

        for (let i = 0; i < firma.length; i += 4) {
            partes.push(firma.slice(i, i + 4));
        }

        let res = partes.join('-');

        if (!isDeleting) {
            if (firma.length === 0 && tag.length === tagLen) {
                res += '-';
            } else if (firma.length > 0 && firma.length < 16 && firma.length % 4 === 0) {
                res += '-';
            }
        }
        return res;
    } else {
        if (!isDeleting && seg0.length === 4) {
            return seg0 + '-';
        }
        return seg0;
    }
}

function configurarFormateoCodigoActivacion(input, onEnterCallback = null) {
    if (!input || input._formateoActivado) return;
    input._formateoActivado = true;

    let isDeleting = false;

    input.addEventListener('keydown', (e) => {
        isDeleting = (e.key === 'Backspace' || e.key === 'Delete');

        if (e.key === 'Enter' && typeof onEnterCallback === 'function') {
            e.preventDefault();
            onEnterCallback();
            return;
        }

        // Si presiona Backspace y el cursor está justo después de un guion, borrar el guion y el carácter anterior
        if (e.key === 'Backspace') {
            const start = input.selectionStart;
            const end = input.selectionEnd;
            if (start === end && start > 0 && input.value[start - 1] === '-') {
                e.preventDefault();
                const anterior = input.value;
                const nuevo = anterior.slice(0, start - 2) + anterior.slice(start);
                input.value = formatearCodigoActivacion(nuevo, true);
                const nuevoCursor = Math.max(0, start - 2);
                input.setSelectionRange(nuevoCursor, nuevoCursor);
            }
        }
    });

    input.addEventListener('input', (e) => {
        const cursorOriginal = input.selectionStart;
        const valorOriginal = input.value;
        const fueBorrado = isDeleting || (e.inputType && e.inputType.includes('delete'));

        const valorFormateado = formatearCodigoActivacion(valorOriginal, fueBorrado);

        if (input.value !== valorFormateado) {
            input.value = valorFormateado;

            // Calcular nueva posición del cursor inteligente
            const charsAlfanumericosAntes = valorOriginal.slice(0, cursorOriginal).replace(/[^A-Z0-9]/gi, '').length;
            let nuevoCursor = 0;
            let cuenta = 0;
            for (let i = 0; i < valorFormateado.length; i++) {
                if (/[A-Z0-9]/i.test(valorFormateado[i])) {
                    cuenta++;
                }
                if (cuenta >= charsAlfanumericosAntes) {
                    nuevoCursor = i + 1;
                    break;
                }
            }
            if (charsAlfanumericosAntes === 0) nuevoCursor = 0;
            if (!fueBorrado && nuevoCursor < valorFormateado.length && valorFormateado[nuevoCursor] === '-') {
                nuevoCursor++;
            }
            if (!fueBorrado && valorFormateado.endsWith('-') && nuevoCursor >= valorFormateado.length - 1) {
                nuevoCursor = valorFormateado.length;
            }

            input.setSelectionRange(nuevoCursor, nuevoCursor);
        }
    });

    input.addEventListener('paste', () => {
        setTimeout(() => {
            input.value = formatearCodigoActivacion(input.value, false);
        }, 0);
    });
}

function configurarInputsActivacion() {
    const inputApp = document.getElementById('txt-clave-activacion');
    if (inputApp) {
        configurarFormateoCodigoActivacion(inputApp, activarLicenciaDesdeApp);
    }
    const inputModal = document.getElementById('modal-txt-clave-licencia');
    if (inputModal) {
        configurarFormateoCodigoActivacion(inputModal, guardarNuevaLicenciaDesdeModal);
    }
}

async function pegarClaveActivacionApp() {
    try {
        if (navigator.clipboard && navigator.clipboard.readText) {
            const texto = await navigator.clipboard.readText();
            const input = document.getElementById('txt-clave-activacion');
            if (input) {
                input.value = formatearCodigoActivacion(texto.trim(), false);
                mostrarNotificacion('Código pegado desde el portapapeles', 'info');
            }
        } else {
            mostrarNotificacion('Pegue el código en el campo de texto', 'info');
        }
    } catch (e) {
        mostrarNotificacion('Pegue el código en el campo de texto', 'info');
    }
}

async function activarLicenciaDesdeApp() {
    const input = document.getElementById('txt-clave-activacion');
    const msgError = document.getElementById('mensaje-error-activacion');
    const btn = document.getElementById('btn-activar-app');
    const clave = (input ? input.value : '').trim().toUpperCase();

    if (!clave) {
        if (msgError) {
            msgError.textContent = 'Por favor ingrese el código de activación emitido.';
            msgError.classList.remove('oculto');
        }
        mostrarNotificacion('Ingrese el código de activación', 'error');
        return;
    }

    if (btn) btn.disabled = true;
    mostrarNotificacion('Validando código criptográfico...');

    try {
        const res = await Puente.invocar('activarLicencia', clave);
        if (btn) btn.disabled = false;

        if (res && res.exito) {
            mostrarNotificacion('¡Licencia activada con éxito!', 'exito');
            if (msgError) msgError.classList.add('oculto');

            const pantallaActivacion = document.getElementById('pantalla-activacion');
            const pantallaAcceso = document.getElementById('pantalla-acceso');
            if (pantallaActivacion) {
                pantallaActivacion.classList.remove('activa');
                pantallaActivacion.classList.add('oculto');
            }
            if (pantallaAcceso) {
                pantallaAcceso.classList.remove('oculto');
                pantallaAcceso.classList.add('activa');
            }
            verificarSesionInicial();
        } else {
            const errTxt = res?.mensaje || 'El código no es válido para este dispositivo o está alterado.';
            if (msgError) {
                msgError.textContent = errTxt;
                msgError.classList.remove('oculto');
            }
            mostrarNotificacion(errTxt, 'error');
        }
    } catch (err) {
        if (btn) btn.disabled = false;
        mostrarNotificacion('Error durante activación: ' + (err.message || err), 'error');
    }
}

async function cargarInfoLicenciaConfig() {
    try {
        const estado = await Puente.invocar('obtenerEstadoLicencia');
        const inputHwid = document.getElementById('cfg-licencia-hwid');
        const lblEstado = document.getElementById('cfg-licencia-estado');
        const lblExp = document.getElementById('cfg-licencia-expiracion');

        if (inputHwid) inputHwid.value = estado.hardwareId || '';
        if (lblEstado) {
            if (estado.activada) {
                lblEstado.textContent = 'ACTIVA (' + (estado.tipo === 'PERPETUA' ? 'PERMANENTE' : 'TEMPORAL') + ')';
                lblEstado.style.background = 'rgba(16, 185, 129, 0.15)';
                lblEstado.style.color = '#10b981';
                lblEstado.style.borderColor = 'rgba(16, 185, 129, 0.3)';
            } else {
                lblEstado.textContent = 'INACTIVA / EXPIRADA';
                lblEstado.style.background = 'rgba(239, 68, 68, 0.15)';
                lblEstado.style.color = '#ef4444';
                lblEstado.style.borderColor = 'rgba(239, 68, 68, 0.3)';
            }
        }
        if (lblExp) {
            if (estado.tipo === 'PERPETUA') {
                lblExp.textContent = 'De por vida (Sin vencimiento)';
            } else if (estado.fechaExpiracion) {
                lblExp.textContent = `Vence el: ${estado.fechaExpiracion} (${estado.diasRestantes != null ? estado.diasRestantes : '--'} días restantes)`;
            } else {
                lblExp.textContent = '--';
            }
        }
    } catch (e) {
        console.error('[Licencia] Error cargando en ajustes:', e);
    }
}

function abrirModalCambiarLicencia() {
    const hwid = document.getElementById('cfg-licencia-hwid')?.value || '';
    const modalHwid = document.getElementById('modal-licencia-hwid');
    if (modalHwid) modalHwid.textContent = hwid;
    const input = document.getElementById('modal-txt-clave-licencia');
    if (input) input.value = '';
    const err = document.getElementById('modal-error-licencia');
    if (err) err.classList.add('oculto');
    document.getElementById('modal-cambiar-licencia')?.classList.remove('oculto');
}

async function guardarNuevaLicenciaDesdeModal() {
    const input = document.getElementById('modal-txt-clave-licencia');
    const err = document.getElementById('modal-error-licencia');
    const clave = (input ? input.value : '').trim().toUpperCase();

    if (!clave) {
        if (err) {
            err.textContent = 'Ingrese el nuevo código de activación.';
            err.classList.remove('oculto');
        }
        return;
    }

    try {
        const res = await Puente.invocar('activarLicencia', clave);
        if (res && res.exito) {
            cerrarModales();
            mostrarNotificacion('¡Nueva clave de licencia registrada correctamente!', 'exito');
            await cargarInfoLicenciaConfig();
        } else {
            if (err) {
                err.textContent = res?.mensaje || 'El código no es válido para esta tableta.';
                err.classList.remove('oculto');
            }
            mostrarNotificacion('Código no válido', 'error');
        }
    } catch (e) {
        if (err) {
            err.textContent = 'Error: ' + (e.message || e);
            err.classList.remove('oculto');
        }
    }
}

// ====================================================
// GESTOR DE CATEGORÍAS (CREADOR Y ADMINISTRADOR)
// ====================================================
async function abrirModalGestionCategorias() {
    const inputNombre = document.getElementById('txt-nueva-cat-nombre');
    if (inputNombre) inputNombre.value = '';
    await cargarTablaGestionCategorias();
    document.getElementById('modal-gestion-categorias')?.classList.remove('oculto');
}
window.abrirModalGestionCategorias = abrirModalGestionCategorias;

async function cargarTablaGestionCategorias() {
    const tbody = document.getElementById('tbody-gestion-categorias');
    const lblConteo = document.getElementById('conteo-categorias-total');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; padding:16px;">Cargando categorías...</td></tr>';

    try {
        const cats = await Puente.invocar('obtenerCategorias');
        Estado.categorias = Array.isArray(cats) ? cats : [];
        if (lblConteo) lblConteo.textContent = Estado.categorias.length;

        tbody.innerHTML = '';
        if (Estado.categorias.length === 0) {
            tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; padding:16px; color:var(--texto-secundario);">No hay categorías registradas. Cree una nueva arriba.</td></tr>';
            return;
        }

        Estado.categorias.forEach(cat => {
            const tr = document.createElement('tr');
            const tieneProds = (cat.totalProductos || 0) > 0;
            tr.innerHTML = `
                <td style="font-weight:700; color:var(--texto-principal);">${cat.nombre}</td>
                <td style="text-align:center;">
                    <span class="badge-conteo-cat-prods">${cat.totalProductos || 0} producto(s)</span>
                </td>
                <td style="text-align:center;">
                    ${tieneProds 
                        ? `<button type="button" class="btn-cant" style="width:auto; padding:3px 8px; font-size:11px; opacity:0.6; cursor:not-allowed;" title="Tiene productos asignados. Primero elimine o reasigne sus productos.">🔒 En uso</button>`
                        : `<button type="button" class="btn-descartar-turno" style="width:auto; padding:3px 10px; font-size:12px;" onclick="eliminarCategoriaAdmin(${cat.id}, '${cat.nombre.replace(/'/g, "\\'")}')">🗑️ Eliminar</button>`
                    }
                </td>
            `;
            tbody.appendChild(tr);
        });

        renderizarBarraCategorias();
        actualizarSelectCategoriasModal();
    } catch (e) {
        console.error('Error cargando tabla de categorías:', e);
        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center; color:#ef4444; padding:16px;">Error al cargar categorías.</td></tr>';
    }
}

async function guardarNuevaCategoria() {
    const inputNombre = document.getElementById('txt-nueva-cat-nombre');
    const nombre = (inputNombre?.value || '').trim();

    if (!nombre) {
        mostrarNotificacion('Ingrese el nombre de la categoría.', 'alerta');
        inputNombre?.focus();
        return;
    }

    try {
        const res = await Puente.invocar('crearCategoria', nombre, '');
        if (res && res.exito) {
            mostrarNotificacion(res.mensaje || 'Categoría creada con éxito.', 'exito');
            if (inputNombre) inputNombre.value = '';
            await cargarTablaGestionCategorias();
            await cargarCatalogo();
            await cargarTablaCatalogoAdmin();
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo crear la categoría.', 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al guardar categoría: ' + (e.message || e), 'error');
    }
}
window.guardarNuevaCategoria = guardarNuevaCategoria;

async function eliminarCategoriaAdmin(id, nombre) {
    const seguro = confirm(`¿Está seguro de que desea eliminar la categoría "${nombre}"?`);
    if (!seguro) return;

    try {
        const res = await Puente.invocar('eliminarCategoria', id);
        if (res && res.exito) {
            mostrarNotificacion(res.mensaje || 'Categoría eliminada.', 'exito');
            if (Estado.categoriaActiva && Estado.categoriaActiva.toLowerCase() === nombre.toLowerCase()) {
                Estado.categoriaActiva = 'TODOS';
            }
            await cargarTablaGestionCategorias();
            await cargarCatalogo();
            await cargarTablaCatalogoAdmin();
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo eliminar la categoría.', 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al eliminar categoría: ' + (e.message || e), 'error');
    }
}
window.eliminarCategoriaAdmin = eliminarCategoriaAdmin;

// ====================================================
// MÓDULO DE PEDIDOS CON ANTICIPO Y APARTADOS (PASTELERÍA)
// ====================================================

let filtroPedidosActivo = 'HOY';
let tipoCobroModal = 'INMEDIATO'; // 'INMEDIATO' o 'APARTADO'
let metodoPagoApartadoSeleccionado = 'EFECTIVO';
let metodoPagoLiquidacionSeleccionado = 'EFECTIVO';
let pedidoParaLiquidarActual = null;

function alternarTipoCobro(tipo) {
    tipoCobroModal = tipo;
    const tabInm = document.getElementById('tab-cobro-inmediato');
    const tabApa = document.getElementById('tab-cobro-apartado');
    const secInm = document.getElementById('seccion-cobro-inmediato');
    const secApa = document.getElementById('seccion-cobro-apartado');

    if (tipo === 'APARTADO') {
        if (tabInm) tabInm.classList.remove('activo');
        if (tabApa) tabApa.classList.add('activo');
        if (secInm) secInm.classList.add('oculto');
        if (secApa) secApa.classList.remove('oculto');

        // Inicializar cálculos de apartado
        const total = Estado.obtenerTotalCarrito();
        const inputAnticipo = document.getElementById('txt-apartado-monto-anticipo');
        if (inputAnticipo && (!inputAnticipo.value || parseFloat(inputAnticipo.value) <= 0)) {
            inputAnticipo.value = (total * 0.5).toFixed(2);
        }
        calcularSaldoApartado();
        seleccionarMetodoPagoApartado('EFECTIVO');
    } else {
        if (tabInm) tabInm.classList.add('activo');
        if (tabApa) tabApa.classList.remove('activo');
        if (secInm) secInm.classList.remove('oculto');
        if (secApa) secApa.classList.add('oculto');
    }
}
window.alternarTipoCobro = alternarTipoCobro;

function fijarPorcentajeAnticipo(pct) {
    const total = Estado.obtenerTotalCarrito();
    const monto = Math.round(total * pct);
    const inputAnticipo = document.getElementById('txt-apartado-monto-anticipo');
    if (inputAnticipo) {
        inputAnticipo.value = monto.toFixed(2);
        calcularSaldoApartado();
    }
}
window.fijarPorcentajeAnticipo = fijarPorcentajeAnticipo;

function calcularSaldoApartado() {
    const total = Estado.obtenerTotalCarrito();
    const inputAnticipo = document.getElementById('txt-apartado-monto-anticipo');
    const anticipo = Math.max(0, parseFloat(inputAnticipo?.value) || 0);
    const saldo = Math.max(0, total - anticipo);

    const lblTotal = document.getElementById('lbl-apartado-total');
    const lblAnticipo = document.getElementById('lbl-apartado-anticipo');
    const lblSaldo = document.getElementById('lbl-apartado-saldo');

    if (lblTotal) lblTotal.textContent = `$${total.toFixed(2)}`;
    if (lblAnticipo) lblAnticipo.textContent = `$${anticipo.toFixed(2)}`;
    if (lblSaldo) lblSaldo.textContent = `$${saldo.toFixed(2)}`;

    calcularCambioApartado();
}
window.calcularSaldoApartado = calcularSaldoApartado;

function seleccionarMetodoPagoApartado(metodo) {
    metodoPagoApartadoSeleccionado = metodo;
    ['efectivo', 'tarjeta', 'transf'].forEach(m => {
        const btn = document.getElementById(`btn-apartado-${m}`);
        if (btn) btn.classList.remove('activo');
    });

    const mapping = { 'EFECTIVO': 'efectivo', 'TARJETA': 'tarjeta', 'TRANSFERENCIA': 'transf' };
    const btnAct = document.getElementById(`btn-apartado-${mapping[metodo]}`);
    if (btnAct) btnAct.classList.add('activo');

    const secEf = document.getElementById('seccion-efectivo-apartado');
    if (secEf) {
        if (metodo === 'EFECTIVO') {
            secEf.classList.remove('oculto');
            const anticipo = parseFloat(document.getElementById('txt-apartado-monto-anticipo')?.value) || 0;
            const inputRecibido = document.getElementById('txt-apartado-recibido');
            if (inputRecibido) inputRecibido.value = anticipo.toFixed(2);
            calcularCambioApartado();
        } else {
            secEf.classList.add('oculto');
        }
    }
}
window.seleccionarMetodoPagoApartado = seleccionarMetodoPagoApartado;

function calcularCambioApartado() {
    const anticipo = parseFloat(document.getElementById('txt-apartado-monto-anticipo')?.value) || 0;
    const recibido = parseFloat(document.getElementById('txt-apartado-recibido')?.value) || anticipo;
    const cambio = Math.max(0, recibido - anticipo);
    const lblCambio = document.getElementById('lbl-apartado-cambio');
    if (lblCambio) lblCambio.textContent = `$${cambio.toFixed(2)}`;
}
window.calcularCambioApartado = calcularCambioApartado;

async function guardarApartadoConAnticipo() {
    const total = Estado.obtenerTotalCarrito();
    if (total <= 0 || Estado.carrito.length === 0) {
        mostrarNotificacion('El carrito está vacío.', 'alerta');
        return;
    }

    const clienteNombre = (document.getElementById('txt-apartado-cliente')?.value || '').trim();
    const clienteTelefono = (document.getElementById('txt-apartado-telefono')?.value || '').trim();
    const fechaEntrega = (document.getElementById('txt-apartado-fecha-entrega')?.value || '').trim();
    const notas = (document.getElementById('txt-apartado-notas')?.value || '').trim();
    const anticipo = parseFloat(document.getElementById('txt-apartado-monto-anticipo')?.value) || 0;

    if (!clienteNombre) {
        mostrarNotificacion('Por favor ingrese el nombre del cliente.', 'alerta');
        document.getElementById('txt-apartado-cliente')?.focus();
        return;
    }
    if (!clienteTelefono) {
        mostrarNotificacion('Por favor ingrese el teléfono o WhatsApp del cliente.', 'alerta');
        document.getElementById('txt-apartado-telefono')?.focus();
        return;
    }
    if (!fechaEntrega) {
        mostrarNotificacion('Por favor seleccione la fecha y hora de entrega prometida.', 'alerta');
        document.getElementById('txt-apartado-fecha-entrega')?.focus();
        return;
    }

    const fechaObj = new Date(fechaEntrega);
    const fechaEntregaFormateada = isNaN(fechaObj.getTime()) ? fechaEntrega : 
        `${fechaObj.getFullYear()}-${String(fechaObj.getMonth()+1).padStart(2,'0')}-${String(fechaObj.getDate()).padStart(2,'0')} ${String(fechaObj.getHours()).padStart(2,'0')}:${String(fechaObj.getMinutes()).padStart(2,'0')}`;

    const itemsPayload = Estado.carrito.map(item => ({
        productoId: item.id,
        nombre: item.nombre,
        cantidad: item.cantidad,
        precioUnitario: item.precio,
        subtotal: item.subtotal,
        notas: item.notas || ''
    }));

    const payload = {
        clienteNombre,
        clienteTelefono,
        fechaEntrega: fechaEntregaFormateada,
        notas,
        total,
        montoAnticipo: anticipo,
        metodoPagoAnticipo: metodoPagoApartadoSeleccionado,
        items: itemsPayload
    };

    const btn = document.getElementById('btn-confirmar-apartado');
    if (btn) btn.disabled = true;

    try {
        const res = await Puente.invocar('crearPedidoAnticipo', JSON.stringify(payload));
        if (res && res.exito) {
            mostrarNotificacion(res.mensaje || '¡Apartado registrado con éxito!', 'exito');
            cerrarModales();
            vaciarCarrito();
            if (Estado.vistaActual === 'pedidos') {
                cargarPedidos();
            }
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo guardar el apartado.', 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al registrar apartado: ' + (e.message || e), 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}
window.guardarApartadoConAnticipo = guardarApartadoConAnticipo;

// ----------------------------------------------------
// GESTIÓN Y CONSULTA DE PEDIDOS EN VISTA 'pedidos'
// ----------------------------------------------------
let pedidosCargados = [];

async function cargarPedidos(filtro = filtroPedidosActivo, busqueda = '') {
    filtroPedidosActivo = filtro;
    const txtBusq = busqueda || (document.getElementById('txt-buscar-pedidos')?.value || '').trim();

    try {
        const res = await Puente.invocar('obtenerPedidos', filtro, txtBusq);
        const lista = Array.isArray(res) ? res : (typeof res === 'string' ? JSON.parse(res) : []);
        pedidosCargados = lista;
        renderizarTarjetasPedidos(lista);
        actualizarContadoresFiltros();
    } catch (e) {
        console.error('Error al cargar pedidos:', e);
        mostrarNotificacion('Error al cargar lista de pedidos: ' + (e.message || e), 'error');
    }
}
window.cargarPedidos = cargarPedidos;

function cambiarFiltroPedidos(nuevoFiltro) {
    filtroPedidosActivo = nuevoFiltro;
    document.querySelectorAll('.filtro-pedido-pill').forEach(btn => {
        btn.classList.toggle('activa', btn.getAttribute('data-filtro') === nuevoFiltro);
    });
    cargarPedidos(nuevoFiltro);
}
window.cambiarFiltroPedidos = cambiarFiltroPedidos;

function filtrarPedidos() {
    const busq = (document.getElementById('txt-buscar-pedidos')?.value || '').trim();
    cargarPedidos(filtroPedidosActivo, busq);
}
window.filtrarPedidos = filtrarPedidos;

function limpiarBusquedaPedidos() {
    const input = document.getElementById('txt-buscar-pedidos');
    if (input) input.value = '';
    cargarPedidos(filtroPedidosActivo, '');
}
window.limpiarBusquedaPedidos = limpiarBusquedaPedidos;

function renderizarTarjetasPedidos(pedidos) {
    const grid = document.getElementById('grid-tarjetas-pedidos');
    if (!grid) return;

    grid.innerHTML = '';

    if (!pedidos || pedidos.length === 0) {
        grid.innerHTML = `
            <div style="grid-column: 1 / -1; text-align: center; padding: 48px 16px; color: var(--texto-secundario);">
                <div style="font-size: 48px; margin-bottom: 12px;">🎂</div>
                <h3 style="color: var(--texto-principal); font-size: 18px; margin-bottom: 6px;">No se encontraron pedidos</h3>
                <p style="font-size: 14px; max-width: 400px; margin: 0 auto;">No hay encargos registrados con el filtro actual ("${filtroPedidosActivo}").</p>
            </div>
        `;
        return;
    }

    const hoyStr = new Date().toISOString().slice(0, 10);

    pedidos.forEach(p => {
        const esHoy = (p.fechaEntrega || '').startsWith(hoyStr);
        const card = document.createElement('div');
        card.className = `tarjeta-pedido ${esHoy ? 'es-hoy' : ''}`;

        const estadoClase = `estado-${(p.estado || 'pendiente').toLowerCase()}`;

        card.innerHTML = `
            <div class="tarjeta-pedido-cabecera">
                <span class="badge-folio-pedido">#PED-${p.folio}</span>
                <span class="badge-estado-pedido ${estadoClase}">${p.estado}</span>
            </div>

            <div class="tarjeta-pedido-cliente">
                <span>👤 ${p.clienteNombre}</span>
                ${p.clienteTelefono ? `<span class="tarjeta-pedido-tel">📞 ${p.clienteTelefono}</span>` : ''}
            </div>

            <div class="tarjeta-pedido-entrega">
                <span>🗓️ Entrega: <strong>${p.fechaEntrega}</strong> ${esHoy ? '⭐ (HOY)' : ''}</span>
            </div>

            ${p.notas ? `<p class="tarjeta-pedido-dedicatoria">✍️ "${p.notas}"</p>` : ''}

            <div class="tarjeta-pedido-items-lista">
                <strong>🍰 Artículos (${p.cantItems || 1}):</strong> ${p.resumenItems || '--'}
            </div>

            <div class="tarjeta-pedido-totales-caja">
                <div class="totales-col-detalle">
                    <span>Total: $${Number(p.total).toFixed(2)}</span>
                    <span style="color: #34d399;">Anticipo: $${Number(p.anticipoAcumulado).toFixed(2)}</span>
                </div>
                <div class="totales-col-saldo">
                    <span class="etiqueta-saldo-card">Saldo Pendiente:</span>
                    <div class="monto-saldo-card ${Number(p.saldoPendiente) > 0 ? '' : 'texto-verde'}">
                        $${Number(p.saldoPendiente).toFixed(2)}
                    </div>
                </div>
            </div>

            <div class="tarjeta-pedido-acciones">
                ${Number(p.saldoPendiente) > 0.01 && p.estado !== 'CANCELADO' ? `
                    <button type="button" class="btn-accion-pedido btn-accion-liquidar" onclick="abrirModalLiquidarPedido(${p.id})">
                        💰 Cobrar Saldo
                    </button>
                ` : ''}
                ${p.estado === 'PENDIENTE' || p.estado === 'LIQUIDADO' ? `
                    <button type="button" class="btn-accion-pedido btn-accion-secundaria" onclick="marcarEstadoRapido(${p.id}, 'LISTO')">
                        ✨ En Vitrina
                    </button>
                ` : ''}
                ${p.estado === 'LISTO' || (p.estado === 'LIQUIDADO' && Number(p.saldoPendiente) <= 0.01) ? `
                    <button type="button" class="btn-accion-pedido btn-accion-secundaria" onclick="marcarEstadoRapido(${p.id}, 'ENTREGADO')">
                        📦 Entregado
                    </button>
                ` : ''}
                <button type="button" class="btn-accion-pedido btn-accion-secundaria" onclick="abrirModalDetallePedido(${p.id})" title="Ver detalle completo y pagos">
                    🔍 Detalle
                </button>
                <button type="button" class="btn-accion-pedido btn-accion-secundaria" onclick="reimprimirTicketPedidoActual(${p.id})" title="Reimprimir ticket de pedido">
                    🖨️ Ticket
                </button>
            </div>
        `;
        grid.appendChild(card);
    });
}

function actualizarContadoresFiltros() {
    const hoyStr = new Date().toISOString().slice(0, 10);
    const cantHoy = pedidosCargados.filter(p => (p.fechaEntrega || '').startsWith(hoyStr)).length;
    const cantPendientes = pedidosCargados.filter(p => Number(p.saldoPendiente) > 0.01 && p.estado !== 'CANCELADO').length;

    const bHoy = document.getElementById('badge-cant-hoy');
    const bPend = document.getElementById('badge-cant-pendientes');
    if (bHoy) bHoy.textContent = cantHoy;
    if (bPend) bPend.textContent = cantPendientes;
}

// ----------------------------------------------------
// MODAL LIQUIDAR SALDO DE PEDIDO
// ----------------------------------------------------
async function abrirModalLiquidarPedido(pedidoId) {
    if (!Estado.turno || !Estado.turno.existe) {
        mostrarNotificacion('Debe abrir un turno de caja para cobrar el saldo del pedido.', 'alerta');
        mostrarModalAperturaTurno();
        return;
    }

    try {
        const raw = await Puente.invocar('obtenerDetallePedido', pedidoId);
        const res = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!res || !res.exito || !res.pedido) {
            mostrarNotificacion('No se pudo cargar la información del pedido.', 'error');
            return;
        }

        const ped = res.pedido;
        pedidoParaLiquidarActual = ped;

        document.getElementById('titulo-liquidar-pedido').textContent = `Cobrar Saldo #PED-${ped.folio}`;
        document.getElementById('subtitulo-liquidar-cliente').textContent = `Cliente: ${ped.clienteNombre} · Tel: ${ped.clienteTelefono || '--'}`;

        document.getElementById('lbl-liq-total').textContent = `$${Number(ped.total).toFixed(2)}`;
        document.getElementById('lbl-liq-anticipo').textContent = `$${Number(ped.anticipoAcumulado).toFixed(2)}`;
        document.getElementById('lbl-liq-saldo').textContent = `$${Number(ped.saldoPendiente).toFixed(2)}`;

        const inputCobrar = document.getElementById('txt-liq-monto-cobrar');
        if (inputCobrar) inputCobrar.value = Number(ped.saldoPendiente).toFixed(2);

        seleccionarMetodoPagoLiquidacion('EFECTIVO');
        calcularCambioLiquidacion();

        document.getElementById('modal-liquidar-pedido').classList.remove('oculto');
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al abrir cobro de pedido: ' + (e.message || e), 'error');
    }
}
window.abrirModalLiquidarPedido = abrirModalLiquidarPedido;

function seleccionarMetodoPagoLiquidacion(metodo) {
    metodoPagoLiquidacionSeleccionado = metodo;
    ['efectivo', 'tarjeta', 'transf'].forEach(m => {
        const btn = document.getElementById(`btn-liq-pago-${m}`);
        if (btn) btn.classList.remove('activo');
    });

    const mapping = { 'EFECTIVO': 'efectivo', 'TARJETA': 'tarjeta', 'TRANSFERENCIA': 'transf' };
    const btnAct = document.getElementById(`btn-liq-pago-${mapping[metodo]}`);
    if (btnAct) btnAct.classList.add('activo');

    const secEf = document.getElementById('seccion-liq-efectivo');
    if (secEf) {
        if (metodo === 'EFECTIVO') {
            secEf.classList.remove('oculto');
            const cobrar = parseFloat(document.getElementById('txt-liq-monto-cobrar')?.value) || 0;
            const inputRecibido = document.getElementById('txt-liq-recibido');
            if (inputRecibido) inputRecibido.value = cobrar.toFixed(2);
            calcularCambioLiquidacion();
        } else {
            secEf.classList.add('oculto');
        }
    }
}
window.seleccionarMetodoPagoLiquidacion = seleccionarMetodoPagoLiquidacion;

function calcularCambioLiquidacion() {
    const cobrar = parseFloat(document.getElementById('txt-liq-monto-cobrar')?.value) || 0;
    const recibido = parseFloat(document.getElementById('txt-liq-recibido')?.value) || cobrar;
    const cambio = Math.max(0, recibido - cobrar);
    const lblCambio = document.getElementById('lbl-liq-cambio');
    if (lblCambio) lblCambio.textContent = `$${cambio.toFixed(2)}`;
}
window.calcularCambioLiquidacion = calcularCambioLiquidacion;

async function confirmarLiquidacionPedido() {
    if (!pedidoParaLiquidarActual) return;

    const monto = parseFloat(document.getElementById('txt-liq-monto-cobrar')?.value) || 0;
    if (monto <= 0) {
        mostrarNotificacion('El monto a cobrar debe ser mayor a 0.', 'alerta');
        return;
    }

    const marcarEntregado = document.getElementById('chk-liq-marcar-entregado')?.checked ?? true;

    const payload = {
        pedidoId: pedidoParaLiquidarActual.id,
        monto: monto,
        metodoPago: metodoPagoLiquidacionSeleccionado,
        marcarEntregado: marcarEntregado,
        notas: 'Cobro de saldo / entrega'
    };

    const btn = document.getElementById('btn-confirmar-liquidacion');
    if (btn) btn.disabled = true;

    try {
        const res = await Puente.invocar('liquidarPedido', JSON.stringify(payload));
        if (res && res.exito) {
            mostrarNotificacion(res.mensaje || 'Pago registrado exitosamente.', 'exito');
            cerrarModales();
            cargarPedidos();
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo registrar el pago.', 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al liquidar pedido: ' + (e.message || e), 'error');
    } finally {
        if (btn) btn.disabled = false;
    }
}
window.confirmarLiquidacionPedido = confirmarLiquidacionPedido;

// ----------------------------------------------------
// DETALLE COMPLETO Y ACCIONES RÁPIDAS
// ----------------------------------------------------
async function abrirModalDetallePedido(pedidoId) {
    try {
        const raw = await Puente.invocar('obtenerDetallePedido', pedidoId);
        const res = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!res || !res.exito || !res.pedido) {
            mostrarNotificacion('No se pudo cargar el detalle del pedido.', 'error');
            return;
        }

        const ped = res.pedido;
        document.getElementById('det-pedido-folio').textContent = `Pedido #PED-${ped.folio}`;
        const badge = document.getElementById('det-pedido-badge-estado');
        if (badge) {
            badge.textContent = ped.estado;
            badge.className = `badge-estado-pedido estado-${(ped.estado || 'pendiente').toLowerCase()}`;
        }

        document.getElementById('det-cliente-nombre').textContent = ped.clienteNombre;
        document.getElementById('det-cliente-telefono').textContent = ped.clienteTelefono || '--';
        document.getElementById('det-fecha-entrega').textContent = ped.fechaEntrega;
        document.getElementById('det-cajero-nombre').textContent = ped.cajero || '--';
        document.getElementById('det-fecha-creacion').textContent = ped.fechaCreacion;

        const contenedorNotas = document.getElementById('det-contenedor-notas');
        const txtNotas = document.getElementById('det-texto-notas');
        if (ped.notas) {
            if (contenedorNotas) contenedorNotas.style.display = 'block';
            if (txtNotas) txtNotas.textContent = ped.notas;
        } else {
            if (contenedorNotas) contenedorNotas.style.display = 'none';
        }

        // Tabla items
        const bodyItems = document.getElementById('det-tabla-items-body');
        if (bodyItems) {
            bodyItems.innerHTML = (ped.items || []).map(i => `
                <tr>
                    <td>${i.cantidad}</td>
                    <td><strong>${i.nombre}</strong> ${i.notas ? `<br><small style="color: var(--texto-secundario);">* ${i.notas}</small>` : ''}</td>
                    <td>$${Number(i.precioUnitario).toFixed(2)}</td>
                    <td>$${Number(i.subtotal).toFixed(2)}</td>
                </tr>
            `).join('') || '<tr><td colspan="4" style="text-align:center;">Sin artículos</td></tr>';
        }

        // Tabla pagos
        const bodyPagos = document.getElementById('det-tabla-pagos-body');
        if (bodyPagos) {
            bodyPagos.innerHTML = (ped.pagos || []).map(pg => `
                <tr>
                    <td>${pg.fecha}</td>
                    <td><span class="badge-estado-pedido ${pg.tipoPago === 'ANTICIPO' ? 'estado-pendiente' : 'estado-liquidado'}">${pg.tipoPago}</span></td>
                    <td>${pg.metodoPago}</td>
                    <td>${pg.cajero || '--'}</td>
                    <td><strong>$${Number(pg.monto).toFixed(2)}</strong></td>
                </tr>
            `).join('') || '<tr><td colspan="5" style="text-align:center;">Sin pagos registrados</td></tr>';
        }

        document.getElementById('det-total-monto').textContent = `$${Number(ped.total).toFixed(2)}`;
        document.getElementById('det-anticipo-monto').textContent = `$${Number(ped.anticipoAcumulado).toFixed(2)}`;
        document.getElementById('det-saldo-monto').textContent = `$${Number(ped.saldoPendiente).toFixed(2)}`;

        const contAcciones = document.getElementById('det-acciones-pedido');
        if (contAcciones) {
            contAcciones.innerHTML = `
                <button type="button" class="btn-cancelar" onclick="cerrarModales()">Cerrar</button>
                <button type="button" class="btn-accion-pedido btn-accion-secundaria" onclick="reimprimirTicketPedidoActual(${ped.id})">
                    🖨️ Reimprimir Ticket
                </button>
                ${Number(ped.saldoPendiente) > 0.01 && ped.estado !== 'CANCELADO' ? `
                    <button type="button" class="btn-accion-pedido btn-accion-liquidar" onclick="cerrarModales(); abrirModalLiquidarPedido(${ped.id});">
                        💰 Cobrar Saldo
                    </button>
                ` : ''}
            `;
        }

        document.getElementById('modal-detalle-pedido').classList.remove('oculto');
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al cargar detalle: ' + (e.message || e), 'error');
    }
}
window.abrirModalDetallePedido = abrirModalDetallePedido;

async function marcarEstadoRapido(pedidoId, nuevoEstado) {
    try {
        const res = await Puente.invocar('cambiarEstadoPedido', pedidoId, nuevoEstado);
        if (res && res.exito) {
            mostrarNotificacion(res.mensaje || `Estado cambiado a ${nuevoEstado}.`, 'exito');
            cargarPedidos();
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo cambiar el estado.', 'error');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al actualizar estado: ' + (e.message || e), 'error');
    }
}
window.marcarEstadoRapido = marcarEstadoRapido;

async function reimprimirTicketPedidoActual(pedidoId) {
    try {
        mostrarNotificacion('Enviando ticket de pedido a impresión...', 'info');
        const res = await Puente.invocar('reimprimirTicketPedido', pedidoId);
        if (res && res.exito) {
            mostrarNotificacion('Ticket de pedido impreso con éxito.', 'exito');
        } else {
            mostrarNotificacion((res && res.mensaje) || 'No se pudo imprimir el ticket.', 'alerta');
        }
    } catch (e) {
        console.error(e);
        mostrarNotificacion('Error al imprimir ticket: ' + (e.message || e), 'error');
    }
}
window.reimprimirTicketPedidoActual = reimprimirTicketPedidoActual;




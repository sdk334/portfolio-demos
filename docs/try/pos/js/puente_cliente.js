/**
 * puente_cliente.js — Wrapper con Promises para invocar los métodos nativos de Kotlin
 * expuestos en window.PuenteAndroid con fallback para pruebas locales.
 */
const Puente = {
    estaDisponible() {
        return typeof window.PuenteAndroid !== 'undefined';
    },

    invocar(metodo, ...args) {
        return new Promise((resolve, reject) => {
            try {
                if (this.estaDisponible() && typeof window.PuenteAndroid[metodo] === 'function') {
                    const resultadoStr = window.PuenteAndroid[metodo](...args);
                    try {
                        const json = JSON.parse(resultadoStr);
                        resolve(json);
                    } catch (e) {
                        resolve(resultadoStr);
                    }
                } else {
                    console.warn(`[Puente Mock] ${metodo} invocado sin entorno nativo Android. Disponible: ${this.estaDisponible()}`);
                    resolve(this.mockRespuesta(metodo, args));
                }
            } catch (err) {
                console.error(`[Puente] Error en llamada a ${metodo}:`, err);
                reject(err);
            }
        });
    },

    mockRespuesta(metodo, args) {
        if (metodo === 'autenticarPin') {
            const pin = args[0];
            if (pin === '1234') return { exito: true, usuario: { id: 1, nombre: 'Administrador', rol: 'ADMINISTRADOR' } };
            if (pin === '0000') return { exito: true, usuario: { id: 2, nombre: 'Cajero Demo', rol: 'CAJERO' } };
            return { exito: false, mensaje: 'PIN no válido' };
        }
        if (metodo === 'obtenerCategorias') {
            return [
                { id: 1, nombre: 'Pasteles', activo: 1 },
                { id: 2, nombre: 'Rebanadas', activo: 1 },
                { id: 3, nombre: 'Tartas y Pays', activo: 1 },
                { id: 4, nombre: 'Postres', activo: 1 },
                { id: 5, nombre: 'Panadería', activo: 1 },
                { id: 6, nombre: 'Cafetería', activo: 1 }
            ];
        }
        if (metodo === 'obtenerProductos') {
            return [
                { id: 1, nombre: 'Pastel Tres Leches Frutos Rojos', categoria: 'Pasteles', precio: 340.0, disponible: 1, modificadores: '["Con velita de cumpleaños", "Para regalo / Caja especial"]' },
                { id: 2, nombre: 'Pastel Chocolate Trufado Supremo', categoria: 'Pasteles', precio: 380.0, disponible: 1, modificadores: '["Con dedicatoria", "Para regalo / Caja especial"]' },
                { id: 3, nombre: 'Pastel Zanahoria & Nuez con Betún', categoria: 'Pasteles', precio: 320.0, disponible: 1, modificadores: '[]' },
                { id: 4, nombre: 'Rebanada Cheesecake Fresa', categoria: 'Rebanadas', precio: 68.0, disponible: 1, modificadores: '["Para llevar", "Incluir cubiertos"]' },
                { id: 5, nombre: 'Rebanada Red Velvet Clásica', categoria: 'Rebanadas', precio: 65.0, disponible: 1, modificadores: '[]' },
                { id: 6, nombre: 'Rebanada Ópera Francesa', categoria: 'Rebanadas', precio: 72.0, disponible: 1, modificadores: '[]' },
                { id: 7, nombre: 'Tarta Artesanal Frutas Frescas', categoria: 'Tartas y Pays', precio: 290.0, disponible: 1, modificadores: '[]' },
                { id: 8, nombre: 'Pay de Limón Merengado', categoria: 'Tartas y Pays', precio: 260.0, disponible: 1, modificadores: '[]' },
                { id: 9, nombre: 'Pay de Queso con Zarzamora', categoria: 'Tartas y Pays', precio: 270.0, disponible: 1, modificadores: '[]' },
                { id: 10, nombre: 'Cupcake Gourmet Vainilla y Fresa', categoria: 'Postres', precio: 38.0, disponible: 1, modificadores: '[]' },
                { id: 11, nombre: 'Caja de Macarons Surtidos (6 pzas)', categoria: 'Postres', precio: 145.0, disponible: 1, modificadores: '["Para regalo / Caja especial"]' },
                { id: 12, nombre: 'Flan Napolitano Casero', categoria: 'Postres', precio: 45.0, disponible: 1, modificadores: '[]' },
                { id: 13, nombre: 'Croissant Mantequilla Almendrado', categoria: 'Panadería', precio: 42.0, disponible: 1, modificadores: '[]' },
                { id: 14, nombre: 'Rol de Canela con Glaseado Crema', categoria: 'Panadería', precio: 45.0, disponible: 1, modificadores: '["Bien caliente"]' },
                { id: 15, nombre: 'Concha Artesanal Vainilla / Chocolate', categoria: 'Panadería', precio: 22.0, disponible: 1, modificadores: '[]' },
                { id: 16, nombre: 'Café Capuchino Vainilla (12 oz)', categoria: 'Cafetería', precio: 55.0, disponible: 1, modificadores: '["Leche deslactosada"]' },
                { id: 17, nombre: 'Café Americano Gourmet (12 oz)', categoria: 'Cafetería', precio: 36.0, disponible: 1, modificadores: '[]' },
                { id: 18, nombre: 'Frappé Moka & Chantilly', categoria: 'Cafetería', precio: 68.0, disponible: 1, modificadores: '["Chocolate extra"]' }
            ];
        }
        const turnoKey = 'pasteleria_turno_mock';
        if (metodo === 'obtenerTurnoActivo') {
            return JSON.parse(localStorage.getItem(turnoKey)) || { existe: false };
        }
        if (metodo === 'abrirTurno') {
            const monto = Number(args[0]);
            if (!Number.isFinite(monto) || monto < 0) {
                return { exito: false, mensaje: 'Monto inicial inválido.' };
            }
            if (localStorage.getItem(turnoKey)) {
                return { exito: false, mensaje: 'Ya existe un turno abierto.' };
            }
            const fechaApertura = new Date().toISOString();
            const turno = { existe: true, id: Date.now(), fechaApertura, montoApertura: monto };
            localStorage.setItem(turnoKey, JSON.stringify(turno));
            return { exito: true, mensaje: 'Turno de demostración abierto.' };
        }
        if (metodo === 'cerrarTurnoCiego' || metodo === 'cerrarTurnoAdministrativo') {
            localStorage.removeItem(turnoKey);
            return { exito: true, mensaje: 'Turno de demostración cerrado.' };
        }
        if (metodo === 'registrarVenta') {
            if (!localStorage.getItem(turnoKey)) {
                return { exito: false, mensaje: 'Abre un turno antes de cobrar.' };
            }
            const folioKey = 'pasteleria_folio_venta_mock';
            const folio = (Number(localStorage.getItem(folioKey)) || 0) + 1;
            localStorage.setItem(folioKey, String(folio));
            return { exito: true, impreso: true, folio };
        }
        if (metodo === 'obtenerListaTurnos' || metodo === 'obtenerListaTurnosDia') return [];
        if (metodo === 'obtenerCorteTurno' || metodo === 'obtenerCorteConsolidadoDia') {
            return {
                exito: true,
                esConsolidado: metodo === 'obtenerCorteConsolidadoDia',
                cajero: 'Cajero Mock',
                apertura: '2026-09-21 08:00:00',
                cierre: 'En curso',
                estado: 'ABIERTO',
                montoApertura: 500,
                ventasEfectivo: 350,
                ventasTarjeta: 120,
                ventasTransferencia: 0,
                totalVentas: 470,
                totalGastos: 50,
                cantidadGastos: 1,
                cantidadVentas: 2,
                efectivoEsperado: 800,
                efectivoContado: 800,
                diferencia: 0,
                flujoNetoEfectivo: 300
            };
        }
        if (metodo === 'modificarValoresCorte') {
            return { exito: true, mensaje: 'Valores actualizados (Mock)' };
        }
        if (metodo === 'obtenerConfiguracion') return {
            negocio_nombre: 'Pastelería Dulce Arte',
            negocio_direccion: 'Av. Las Rosas #204, Col. Del Valle',
            negocio_telefono: 'Tel: 555-987-6543',
            negocio_mensaje: '¡Gracias por endulzar su día con nosotros!',
            impresora_tipo: 'BLUETOOTH',
            impresora_ancho: '58'
        };
        if (metodo === 'obtenerHardwareId') return 'PPOS-MOCK-1234-ABCD-5678';
        if (metodo === 'obtenerEstadoLicencia') {
            const guardada = localStorage.getItem('pos_licencia_mock');
            if (guardada) return JSON.parse(guardada);
            return {
                activada: true,
                hardwareId: 'PPOS-MOCK-1234-ABCD-5678',
                tipo: 'PERPETUA',
                fechaExpiracion: null,
                mensaje: 'Licencia activa (Modo Mock)'
            };
        }
        if (metodo === 'activarLicencia') {
            const clave = args[0];
            if (clave && (clave.startsWith('PPOS-') || clave.startsWith('RPOS-'))) {
                const estado = {
                    activada: true,
                    hardwareId: 'PPOS-MOCK-1234-ABCD-5678',
                    tipo: clave.includes('PERM') ? 'PERPETUA' : 'TEMPORAL',
                    fechaExpiracion: clave.includes('PERM') ? null : '2026-12-31',
                    mensaje: '¡Activación mock exitosa!'
                };
                localStorage.setItem('pos_licencia_mock', JSON.stringify(estado));
                return { exito: true, mensaje: '¡Activación exitosa!', tipo: estado.tipo };
            }
            return { exito: false, mensaje: 'Código mock inválido (debe iniciar con PPOS- o RPOS-)' };
        }
        if (metodo === 'desactivarLicencia') {
            localStorage.removeItem('pos_licencia_mock');
            return { exito: true, mensaje: 'Licencia mock desactivada' };
        }

        // --- MOCK MÓDULO PEDIDOS Y APARTADOS (PASTELERÍA) ---
        if (metodo === 'obtenerPedidos') {
            const filtro = (args[0] || 'TODOS').toUpperCase();
            const busqueda = (args[1] || '').toLowerCase().trim();

            let pedidos = [];
            const guardados = localStorage.getItem('pasteleria_pedidos_mock');
            if (guardados) {
                pedidos = JSON.parse(guardados);
            } else {
                const hoy = new Date().toISOString().slice(0, 10);
                pedidos = [
                    {
                        id: 1,
                        folio: 101,
                        clienteNombre: 'Sra. Carmen Salazar',
                        clienteTelefono: '55 4321 9876',
                        fechaCreacion: `${hoy} 09:15`,
                        fechaEntrega: `${hoy} 16:30`,
                        notas: 'Dedicatoria: ¡Feliz 40 Aniversario Papás! Betún vainilla suave',
                        total: 340.0,
                        anticipoAcumulado: 150.0,
                        saldoPendiente: 190.0,
                        estado: 'PENDIENTE',
                        cajero: 'Cajero Mock',
                        cantItems: 1,
                        resumenItems: '1x Pastel Tres Leches Frutos Rojos',
                        items: [{ nombre: 'Pastel Tres Leches Frutos Rojos', cantidad: 1, precioUnitario: 340.0, subtotal: 340.0, notas: 'Con velita de regalo' }],
                        pagos: [{ id: 1, fecha: `${hoy} 09:15`, monto: 150.0, metodoPago: 'EFECTIVO', tipoPago: 'ANTICIPO', cajero: 'Cajero Mock', notas: 'Anticipo inicial' }]
                    },
                    {
                        id: 2,
                        folio: 102,
                        clienteNombre: 'Roberto Méndez',
                        clienteTelefono: '55 8899 7711',
                        fechaCreacion: `${hoy} 10:20`,
                        fechaEntrega: `${hoy} 18:00`,
                        notas: 'Dedicatoria: ¡Felicidades Licenciado! Betún de chocolate oscuro',
                        total: 380.0,
                        anticipoAcumulado: 200.0,
                        saldoPendiente: 180.0,
                        estado: 'LISTO',
                        cajero: 'Cajero Mock',
                        cantItems: 1,
                        resumenItems: '1x Pastel Chocolate Trufado Supremo',
                        items: [{ nombre: 'Pastel Chocolate Trufado Supremo', cantidad: 1, precioUnitario: 380.0, subtotal: 380.0, notas: 'En vitrina refrigerada' }],
                        pagos: [{ id: 2, fecha: `${hoy} 10:20`, monto: 200.0, metodoPago: 'TARJETA', tipoPago: 'ANTICIPO', cajero: 'Cajero Mock', notas: 'Anticipo inicial' }]
                    },
                    {
                        id: 3,
                        folio: 103,
                        clienteNombre: 'Mariana Ruiz',
                        clienteTelefono: '55 1122 3344',
                        fechaCreacion: `${hoy} 11:00`,
                        fechaEntrega: `${hoy} 19:30`,
                        notas: 'Para la mejor abuela del mundo · Fresas bien frescas',
                        total: 290.0,
                        anticipoAcumulado: 290.0,
                        saldoPendiente: 0.0,
                        estado: 'LIQUIDADO',
                        cajero: 'Cajero Mock',
                        cantItems: 1,
                        resumenItems: '1x Tarta Artesanal Frutas Frescas',
                        items: [{ nombre: 'Tarta Artesanal Frutas Frescas', cantidad: 1, precioUnitario: 290.0, subtotal: 290.0, notas: 'Lista en caja' }],
                        pagos: [{ id: 3, fecha: `${hoy} 11:00`, monto: 290.0, metodoPago: 'TRANSFERENCIA', tipoPago: 'ANTICIPO', cajero: 'Cajero Mock', notas: 'Pago total por anticipado' }]
                    }
                ];
                localStorage.setItem('pasteleria_pedidos_mock', JSON.stringify(pedidos));
            }

            const hoyStr = new Date().toISOString().slice(0, 10);

            let filtrados = pedidos.filter(p => {
                if (filtro === 'HOY') return (p.fechaEntrega || '').startsWith(hoyStr);
                if (filtro === 'PENDIENTES') return Number(p.saldoPendiente) > 0.01 && p.estado !== 'CANCELADO';
                if (filtro === 'LISTOS') return p.estado === 'LISTO';
                if (filtro === 'ENTREGADOS') return p.estado === 'ENTREGADO';
                if (filtro === 'LIQUIDADOS') return p.estado === 'LIQUIDADO';
                if (filtro === 'CANCELADOS') return p.estado === 'CANCELADO';
                return true;
            });

            if (busqueda) {
                filtrados = filtrados.filter(p => 
                    p.clienteNombre.toLowerCase().includes(busqueda) ||
                    (p.clienteTelefono && p.clienteTelefono.includes(busqueda)) ||
                    String(p.folio).includes(busqueda) ||
                    (p.notas && p.notas.toLowerCase().includes(busqueda))
                );
            }

            return filtrados;
        }

        if (metodo === 'crearPedidoAnticipo') {
            const datos = typeof args[0] === 'string' ? JSON.parse(args[0]) : args[0];
            const guardados = localStorage.getItem('pasteleria_pedidos_mock');
            const pedidos = guardados ? JSON.parse(guardados) : [];

            const nuevoId = pedidos.length ? Math.max(...pedidos.map(p => p.id)) + 1 : 1;
            const nuevoFolio = pedidos.length ? Math.max(...pedidos.map(p => p.folio)) + 1 : 101;
            const hoy = new Date();
            const fechaCreacion = `${hoy.getFullYear()}-${String(hoy.getMonth()+1).padStart(2,'0')}-${String(hoy.getDate()).padStart(2,'0')} ${String(hoy.getHours()).padStart(2,'0')}:${String(hoy.getMinutes()).padStart(2,'0')}`;

            const saldo = Math.max(0, datos.total - datos.montoAnticipo);
            const nuevo = {
                id: nuevoId,
                folio: nuevoFolio,
                clienteNombre: datos.clienteNombre,
                clienteTelefono: datos.clienteTelefono,
                fechaCreacion: fechaCreacion,
                fechaEntrega: datos.fechaEntrega,
                notas: datos.notas || '',
                total: datos.total,
                anticipoAcumulado: datos.montoAnticipo,
                saldoPendiente: saldo,
                estado: saldo <= 0.01 ? 'LIQUIDADO' : 'PENDIENTE',
                cajero: 'Cajero Mock',
                cantItems: datos.items ? datos.items.length : 1,
                resumenItems: datos.items ? datos.items.map(i => `${i.cantidad}x ${i.nombre}`).join(', ') : '',
                items: datos.items || [],
                pagos: datos.montoAnticipo > 0 ? [{
                    id: 1,
                    fecha: fechaCreacion,
                    monto: datos.montoAnticipo,
                    metodoPago: datos.metodoPagoAnticipo || 'EFECTIVO',
                    tipoPago: 'ANTICIPO',
                    cajero: 'Cajero Mock',
                    notas: 'Anticipo inicial'
                }] : []
            };

            pedidos.unshift(nuevo);
            localStorage.setItem('pasteleria_pedidos_mock', JSON.stringify(pedidos));

            return {
                exito: true,
                pedidoId: nuevoId,
                folio: nuevoFolio,
                saldoPendiente: saldo,
                impreso: true,
                mensaje: `Apartado registrado con éxito (Folio #PED-${nuevoFolio}). Saldo pendiente: $${saldo.toFixed(2)}`
            };
        }

        if (metodo === 'obtenerDetallePedido') {
            const id = Number(args[0]);
            const guardados = localStorage.getItem('pasteleria_pedidos_mock');
            const pedidos = guardados ? JSON.parse(guardados) : [];
            const encontrado = pedidos.find(p => p.id === id);
            if (encontrado) {
                return { exito: true, pedido: encontrado };
            }
            return { exito: false, mensaje: 'Pedido no encontrado' };
        }

        if (metodo === 'liquidarPedido') {
            const datos = typeof args[0] === 'string' ? JSON.parse(args[0]) : args[0];
            const guardados = localStorage.getItem('pasteleria_pedidos_mock');
            const pedidos = guardados ? JSON.parse(guardados) : [];
            const idx = pedidos.findIndex(p => p.id === Number(datos.pedidoId));

            if (idx === -1) {
                return { exito: false, mensaje: 'Pedido no encontrado' };
            }

            const p = pedidos[idx];
            const nuevoAnticipo = p.anticipoAcumulado + datos.monto;
            const nuevoSaldo = Math.max(0, p.total - nuevoAnticipo);
            const hoy = new Date();
            const fechaPago = `${hoy.getFullYear()}-${String(hoy.getMonth()+1).padStart(2,'0')}-${String(hoy.getDate()).padStart(2,'0')} ${String(hoy.getHours()).padStart(2,'0')}:${String(hoy.getMinutes()).padStart(2,'0')}`;

            p.anticipoAcumulado = nuevoAnticipo;
            p.saldoPendiente = nuevoSaldo;
            if (nuevoSaldo <= 0.01) {
                p.estado = datos.marcarEntregado ? 'ENTREGADO' : 'LIQUIDADO';
            }

            if (!p.pagos) p.pagos = [];
            p.pagos.push({
                id: p.pagos.length + 1,
                fecha: fechaPago,
                monto: datos.monto,
                metodoPago: datos.metodoPago,
                tipoPago: nuevoSaldo <= 0.01 ? 'LIQUIDACION' : 'ABONO',
                cajero: 'Cajero Mock',
                notas: datos.notas || 'Liquidación de saldo'
            });

            pedidos[idx] = p;
            localStorage.setItem('pasteleria_pedidos_mock', JSON.stringify(pedidos));

            return {
                exito: true,
                pedidoId: p.id,
                saldoPendiente: nuevoSaldo,
                estado: p.estado,
                impreso: true,
                mensaje: nuevoSaldo <= 0.01 ? `Pedido #PED-${p.folio} totalmente liquidado.` : `Abono de $${datos.monto.toFixed(2)} registrado. Saldo restante: $${nuevoSaldo.toFixed(2)}`
            };
        }

        if (metodo === 'cambiarEstadoPedido') {
            const id = Number(args[0]);
            const nuevoEstado = args[1];
            const guardados = localStorage.getItem('pasteleria_pedidos_mock');
            const pedidos = guardados ? JSON.parse(guardados) : [];
            const idx = pedidos.findIndex(p => p.id === id);
            if (idx !== -1) {
                pedidos[idx].estado = nuevoEstado;
                localStorage.setItem('pasteleria_pedidos_mock', JSON.stringify(pedidos));
                return { exito: true, mensaje: `Estado actualizado a ${nuevoEstado}` };
            }
            return { exito: false, mensaje: 'Pedido no encontrado' };
        }

        if (metodo === 'reimprimirTicketPedido') {
            return { exito: true, mensaje: 'Ticket reimpreso correctamente (Mock)', sinPapel: false };
        }

        return { exito: true, mensaje: 'OK (Modo Prueba)' };
    }
};

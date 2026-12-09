/**
 * estado.js — Almacén reactivo de datos en memoria para el frontend Vanilla POS.
 */
const Estado = {
    usuario: null,        // { id, nombre, rol }
    turno: null,          // { id, usuarioId, fechaApertura, montoApertura, estado }
    catalogo: [],         // Lista de productos vigentes
    categoriaActiva: 'TODOS',
    carrito: [],          // [{ productoId, nombre, precioUnitario, cantidad, subtotal, notas }]
    configuracion: {},
    pinBuffer: '',
    fechaCorteSeleccionada: null,
    vistaActual: 'ventas',

    agregarAlCarrito(producto) {
        const itemExistente = this.carrito.find(item => item.productoId === producto.id);
        if (itemExistente) {
            itemExistente.cantidad++;
            itemExistente.subtotal = itemExistente.cantidad * itemExistente.precioUnitario;
        } else {
            this.carrito.push({
                productoId: producto.id,
                nombre: producto.nombre,
                precioUnitario: producto.precio,
                cantidad: 1,
                subtotal: producto.precio,
                notas: ''
            });
        }
    },

    modificarCantidad(productoId, delta) {
        const item = this.carrito.find(i => i.productoId === productoId);
        if (!item) return;

        item.cantidad += delta;
        if (item.cantidad <= 0) {
            this.eliminarDelCarrito(productoId);
        } else {
            item.subtotal = item.cantidad * item.precioUnitario;
        }
    },

    eliminarDelCarrito(productoId) {
        this.carrito = this.carrito.filter(i => i.productoId !== productoId);
    },

    vaciarCarrito() {
        this.carrito = [];
    },

    obtenerTotalCarrito() {
        return this.carrito.reduce((acc, item) => acc + item.subtotal, 0);
    },

    obtenerCantidadArticulos() {
        return this.carrito.reduce((acc, item) => acc + item.cantidad, 0);
    }
};

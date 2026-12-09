# Demos de proyectos

[Ver demos en GitHub Pages](https://sdk334.github.io/portfolio-demos/)

Demos de proyectos de Jonathan Uriel Paredes Martínez. Cada ficha enlaza al código fuente y describe qué se puede probar en el navegador.

- CNC Basic, Pastelería POS y PARK / 10 incluyen la interfaz web de sus repositorios.
- Hidroponía incluye el panel React con lecturas simuladas y una demo web de HidroSync con el chat de HydroBot.
- SchoolHub muestra el registro de alumnos con datos ficticios guardados en el navegador.
- MQTT simula la publicación por tópicos. GNU Make reproduce una ejecución capturada. Docker muestra las salidas de sus dos programas.

GitHub Pages publica la carpeta `docs/` desde `main`. Para regenerar los archivos a partir de los proyectos, clona los repositorios originales como carpetas hermanas, ejecuta `npm ci` y `npm run build:demo` dentro de `Proyecto_IoT/dashboard` y, desde la raíz del espacio de trabajo, ejecuta:

```powershell
./portfolio-demos/scripts/stage-apps.ps1
```

En Linux o WSL, usa `bash portfolio-demos/scripts/capture.sh` desde la misma raíz para actualizar las salidas de C y Python. Requiere GCC, GNU Make y las dependencias de `Docker/contenedor-python-plot/requirements.txt`.

#!/usr/bin/env bash
# Run from the workspace containing the original repositories.
set -euo pipefail

root=$(pwd)
scratch=$(mktemp -d)
trap 'rm -f "$scratch"/*.o "$scratch"/Makefile "$scratch"/*.c "$scratch"/*.h "$scratch"/monitor_iot "$scratch"/gradiente "$scratch"/captura.ppm "$scratch"/grafica.png; rmdir "$scratch"' EXIT
site="$root/portfolio-demos/docs"

cp Makefiles/Proyecto_IoT/{Makefile,*.c,*.h} "$scratch"
make -C "$scratch" CFLAGS="-std=c17 -Wall -Wextra -Werror -g"
{
  printf '$ make\nCompilación con GCC completada.\n\n$ ./monitor_iot\n'
  "$scratch/monitor_iot"
} > "$site/makefiles/ejecucion.txt"

gcc -std=c17 -Wall -Wextra -Werror Docker/contenedor-c-jpg/main.c -o "$scratch/gradiente"
cd "$scratch"
./gradiente
cp captura.ppm "$site/docker/"
MPLBACKEND=Agg python3 "$root/Docker/contenedor-python-plot/app.py"
cp grafica.png "$site/docker/"

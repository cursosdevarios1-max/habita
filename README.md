# Habita

Diseña tu espacio en 3D desde el navegador: sube un plano, da las medidas o dibújalo, y acomoda los muebles mientras la app califica el diseño.

**[Abrir Habita](https://cursosdevarios1-max.github.io/habita/)**

![Exterior con cielo](capturas/v3-exterior-con-cielo.jpg)

| Sala y cocina                          | Recámara y baño                       |
| -------------------------------------- | ------------------------------------- |
| ![Sala](capturas/v3-interior-sala.jpg) | ![Recámara](capturas/v3-recamara.jpg) |
| ![Cocina](capturas/v3-cocina.jpg)      | ![Baño](capturas/v3-bano.jpg)         |

## Qué hace

- Cuartos y terrenos irregulares, con puertas, ventanas, focos y contactos.
- Propuestas de acomodo y de casas de una planta a partir de medidas y usos.
- Detección de muros desde la imagen de un plano, sin IA.
- Vista de plano, 3D, interior, exterior y recorrido.
- Render final por trazado de rayos (necesita WebGPU).

Los proyectos se guardan solo en tu navegador: no se envían a ningún servidor.

## Desarrollo

Hace falta [Bun](https://bun.com) 1.5 o posterior.

```bash
bun install
bun run dev
```

| Comando          | Qué hace                                             |
| ---------------- | ---------------------------------------------------- |
| `bun check`      | Revisa los tipos                                     |
| `bun lint`       | Busca errores comunes                                |
| `bun fmt`        | Da formato al código                                 |
| `bun test`       | Corre las pruebas de la web                          |
| `bun run verify` | Todo lo anterior más las pruebas del motor, a la vez |

El motor (geometría, acomodo, calificación y luz) está en Rust, en `engine/`, y ya viene compilado en `src/engine/pkg`. Para recompilarlo hacen falta Rust y wasm-pack: `bun run engine`.

`bun run deploy` verifica, compila y publica en GitHub Pages.

## Recursos

Texturas, cielos y modelos: [Poly Haven](https://polyhaven.com), CC0. Lista en `public/ph/LICENCIA.txt`.

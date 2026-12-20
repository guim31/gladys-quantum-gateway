# Verizon Fios Quantum Gateway

Siga su gateway **Verizon Fios** en Gladys Assistant: quién está en casa y cuántos dispositivos
están conectados. Todo se queda en su red local: la integración lee la interfaz web del gateway,
como lo hace su navegador, y nunca modifica nada en él. Habla con el gateway como la integración de
Home Assistant `quantum_gateway`.

Desarrollada sin el hardware: sus comentarios son bienvenidos, en
[las issues del proyecto](https://github.com/guim31/gladys-quantum-gateway/issues). Esta
integración no está afiliada a Verizon.

## Resumen

- **Presencia**: cada dispositivo que elija (un teléfono, un portátil, una consola por cable) se
  convierte en un sensor de presencia, presente mientras el gateway lo ve conectado, por Wi-Fi o por
  cable.
- **Gateway**: el número de dispositivos conectados ahora.
- **Escenas**: ha llegado o se ha ido un dispositivo seguido, un nuevo dispositivo en la red; una
  acción que lee el gateway y pasa sus valores a los pasos siguientes.
- **Widgets**: el gateway Fios y los dispositivos en casa.
- **Solo lectura**: ningún comando, nunca se escribe nada en el gateway.

## Requisitos

- Un Verizon Fios **Quantum Gateway G1100** o **Fios Router G3100**, las dos interfaces web que
  conoce la integración de Home Assistant. La integración detecta cuál responde. Otros modelos Fios
  con la misma interfaz web que uno de ellos también pueden funcionar.
- La **contraseña de administrador** de la interfaz web (impresa en la etiqueta del gateway si no la
  ha cambiado).
- Gladys Assistant **5.3.0** o posterior.

## Configuración

- **Dirección del gateway**: la dirección IP de la interfaz web, `192.168.1.1` salvo que la haya
  cambiado. Añada `:puerto` si hace falta. También puede pegar la dirección de su navegador
  (`https://…`): su protocolo prevalece entonces sobre el ajuste HTTPS.
- **Contraseña de administrador**: la contraseña de la interfaz web.
- **Usar HTTPS**: activado por defecto. Desactívelo para un G1100 cuya interfaz web solo responde en
  HTTP. El G3100 siempre usa HTTPS. Se acepta el certificado autofirmado del gateway.
- **Intervalo de actualización**: de 30 segundos a 5 minutos (1 minuto por defecto).
- **Retardo de salida (minutos)**: un dispositivo que ya no se ve solo cuenta como ausente tras este
  retardo (5 minutos por defecto): un teléfono en reposo deja el Wi-Fi unos minutos sin salir de
  casa.
- **Dispositivos a seguir (opcional)**: direcciones MAC separadas por comas. Si se indica, solo estos
  dispositivos aparecen en la pestaña Descubrir; vacío, aparecen todos los que conoce el gateway.
- **Idioma de los nombres**: idioma de los nombres de dispositivos y funciones, fijados cuando se
  añade un dispositivo (francés por defecto).

Haga clic en **Probar la conexión** después de guardar: el informe da el modelo encontrado (G1100 o
G3100), HTTP o HTTPS, los dispositivos conectados y conocidos, y cuántos de los dispositivos a
seguir conoce el gateway.

## Dispositivos

Abra la pestaña **Descubrir** de la integración y añada el gateway y los dispositivos que quiera
seguir.

### El gateway

| Función                 | Valor                                                |
| ----------------------- | ---------------------------------------------------- |
| Dispositivos conectados | dispositivos que el gateway da como conectados ahora |

### Dispositivos de la red (presencia)

Los dispositivos que conoce el gateway aparecen en la pestaña Descubrir, con su nombre en el
gateway (primero los conectados, 250 como máximo), o solo los **Dispositivos a seguir** si los ha
indicado. Cada uno que añada se convierte en un dispositivo con una función, **Presencia**: 1
mientras el gateway lo ve conectado, 0 cuando no se ha visto durante el retardo de salida. Un corte
del gateway nunca marca a nadie como ausente: el retardo vuelve a empezar cuando el gateway
responde de nuevo.

## Widgets

- **Gateway Fios**: los dispositivos conectados ahora, los dispositivos que conoce el gateway, y el
  estado del gateway (con el nombre que le ha dado en Gladys). Ajuste: _Mostrar los dispositivos
  conocidos_.
- **Dispositivos en casa**: los dispositivos seguidos, primero los presentes, con los nombres que
  les ha dado en Gladys y desde cuándo están ausentes. Ajuste: _Mostrar_ todos o solo los presentes.

## Disparadores de escena

- **Ha llegado un dispositivo seguido** y **Se ha ido un dispositivo seguido**: las variables son el
  dispositivo, su nombre, su dirección MAC y su dirección IP.
- **Nuevo dispositivo en la red**: el gateway muestra un dispositivo que no mostraba desde el inicio
  de la integración (nunca en la primera lectura), con su nombre, su dirección MAC y su dirección
  IP: para saber cuándo alguien se une a su Wi-Fi.

## Acciones de escena

- **Leer el gateway Fios**: lee el gateway de inmediato y da a los pasos siguientes el número de
  dispositivos conectados y el número de dispositivos conocidos. Un gateway que no se puede leer
  detiene la escena con un error, en lugar de pasar valores antiguos.

## Acciones de configuración

- **Probar la conexión**: inicia sesión, lee el gateway y muestra lo que ha encontrado, o por qué ha
  fallado.

## Ejemplos de escenas

- Cuando _Se ha ido un dispositivo seguido_ y era el último teléfono de la casa, apagar las luces.
- Cuando _Nuevo dispositivo en la red_, enviarse su nombre y su dirección MAC.
- Cada noche, _Leer el gateway Fios_ y enviarse el número de dispositivos conectados.

## Uso de la red

Cada lectura carga una página de la interfaz web, la lista de dispositivos, en una sesión que se
mantiene de una lectura a otra. La contraseña nunca se envía tal cual: el G1100 la recibe con hash y
sal (SHA-512), el G3100 con hash MD5 y SHA-512, salada con un token de un solo uso en su firmware
reciente. El G3100 limita las sesiones abiertas: la integración mantiene una y la cierra al
detenerse. Una contraseña rechazada solo se vuelve a probar 30 minutos después, para que el gateway
no bloquee su inicio de sesión; guardar la configuración o **Probar la conexión** lo intenta en el
acto. Nada sale a Internet.

## Solución de problemas

- _El gateway no responde en esta dirección_: compruebe la dirección en un navegador, desde la red
  de Gladys, y el ajuste **Usar HTTPS** (un G1100 puede responder solo en HTTP).
- _No hay interfaz web de gateway Fios en esta dirección_: la dirección responde, pero ni como un
  G1100 ni como un G3100.
- _Contraseña rechazada por el gateway_: compruébela en la interfaz web. La integración espera 30
  minutos antes de volver a intentarlo, salvo que guarde la configuración.
- _Demasiadas sesiones abiertas en el gateway_: un G3100 solo acepta unas pocas sesiones; cierre la
  sesión de su interfaz web en su navegador, o espere a que caduquen.

## Límites

- Desarrollada sin el hardware, a partir de los formatos que lee y prueba la biblioteca Python
  `quantum-gateway` (usada por Home Assistant): un firmware que haya cambiado sus páginas puede no
  leerse. Abra una issue con el modelo y la versión del firmware.
- La lista del G1100 dice conectado o no; la del G3100 dice «activity». Ninguna da la banda Wi-Fi ni
  las velocidades.
- Un gateway por integración. Los repetidores se ven a través del gateway.
- Los ajustes Wi-Fi, el control parental y el reinicio no están cubiertos: la integración es de solo
  lectura a propósito.

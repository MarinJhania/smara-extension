/// <reference types="chrome" />
import type { PlasmoCSConfig } from "plasmo"

export const config: PlasmoCSConfig = {
  matches: ["*://*.moodle.org/*", "*://*.tecnm.mx/*"]
}

const DOMINIOS_VALIDOS = [
  "virtual.minatitlan.tecnm.mx",
  "moodle.org"
]

if (DOMINIOS_VALIDOS.some((dom) => window.location.hostname.includes(dom))) {

  const obtenerProgresoCurso = (): number | null => {
    // Buscar específicamente en bloques pequeños de progreso (strong de Moodle)
    const strongElements = document.querySelectorAll("span small strong, strong, .progress-bar")
    for (const el of strongElements) {
      const texto = el.textContent || ""
      if (texto.includes("%")) {
        const porcentaje = parseInt(texto.replace(/\D/g, ""), 10)
        if (!isNaN(porcentaje)) return porcentaje
      }
    }
    return null
  }

  const obtenerNombreMateria = (): string => {
    // Selectores jerárquicos para evitar textos genéricos
    const elementos = document.querySelectorAll(".breadcrumb-item a, h1, .page-header-headings h1, .multiline")
    for (const elemento of elementos) {
      const texto = (elemento as HTMLElement).innerText?.trim()
      if (
        texto &&
        texto.length > 5 &&
        !texto.toLowerCase().includes("home") &&
        !texto.toLowerCase().includes("inicio") &&
        !texto.toLowerCase().includes("mis cursos") &&
        !texto.toLowerCase().includes("tablero") &&
        !texto.toLowerCase().includes("page")
      ) {
        return texto
      }
    }
    return document.title.split("-")[0]?.trim() || "Sin definir"
  }

  const obtenerModulo = (): string => {
    const path = window.location.pathname
    if (path.includes("/mod/assign")) return "Tarea"
    if (path.includes("/mod/quiz")) return "Examen"
    if (path.includes("/mod/forum")) return "Foro"
    if (path.includes("/course/view.php")) return "Vista Curso"
    return "Navegación"
  }

  const enviarEvento = (tipoEvento: string, detalle: string = "") => {
    const payload = {
      nombre_usuario: "Fijo", 
      nombre_asignatura: obtenerNombreMateria(),
      modulo: obtenerModulo(),
      tipoEvento,
      porcentaje: obtenerProgresoCurso(),
      detalle: detalle.substring(0, 100),
      url: window.location.href,
      fecha: new Date().toISOString()
    }

    chrome.runtime.sendMessage({
      tipo: "ENVIAR_DATOS",
      payload
    })
  }

  // Notificar inicio de conexión al instanciar la vista
  chrome.runtime.sendMessage({ tipo: "INICIO_CONEXION" })

  // Retraso preventivo para asentar registros síncronos
  setTimeout(() => {
    enviarEvento("ACCESO_PAGINA", document.title)
  }, 1000)

  // Capturar interacciones de Clics
  document.addEventListener("click", (e) => {
    const target = e.target as HTMLElement
    if (!target) return
    const textoClick = target.innerText?.trim() || target.tagName
    enviarEvento("CLIC", textoClick)
  })

  // Enviar cierre formal de la sesión al cambiar o cerrar la pestaña
  window.addEventListener("beforeunload", () => {
    chrome.runtime.sendMessage({ tipo: "FIN_CONEXION" })
  })
}
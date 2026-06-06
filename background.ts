/// <reference types="chrome" />

const SUPABASE_URL = "https://zahoptfetmbgvszaomcu.supabase.co"
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InphaG9wdGZldG1iZ3ZzemFvbWN1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODAyODIzNjIsImV4cCI6MjA5NTg1ODM2Mn0.lRBLrAmwh9x4R2jBdFaNFkgqdOvJn8FovmrUboRMLZw" 
const SUPABASE_TABLE = "actividad"
const QUEUE_STORAGE_KEY = "smaraEventQueue"

// CONSTANTE: ID de usuario por defecto si falla la detección en el DOM
const ID_USUARIO_FIJO = 1 

const getStorage = async <T>(keys: any): Promise<T> =>
  new Promise((resolve) => chrome.storage.local.get(keys, (result) => resolve(result as T)))

const setStorage = (items: object): Promise<void> =>
  new Promise((resolve) => chrome.storage.local.set(items, () => resolve()))

// Algoritmo para calcular similitud de cadenas de texto (> 50%)
const calcularSimilitud = (str1: string, str2: string): number => {
  const s1 = str1.toLowerCase().replace(/[^a-z0-9]/g, "")
  const s2 = str2.toLowerCase().replace(/[^a-z0-9]/g, "")
  
  if (s1 === s2) return 1.0
  if (s1.length < 2 || s2.length < 2) return 0.0

  const bigrams1 = new Map()
  for (let i = 0; i < s1.length - 1; i++) {
    const bigram = s1.substring(i, i + 2)
    bigrams1.set(bigram, (bigrams1.get(bigram) || 0) + 1)
  }

  let intersection = 0
  for (let i = 0; i < s2.length - 1; i++) {
    const bigram = s2.substring(i, i + 2)
    if (bigrams1.has(bigram) && bigrams1.get(bigram) > 0) {
      intersection++
      bigrams1.set(bigram, bigrams1.get(bigram) - 1)
    }
  }

  return (2.0 * intersection) / (s1.length + s2.length - 2)
}

// Buscar ID de Usuario con Fallback al ID Fijo
const fetchIdByName = async (table: string, nameField: string, nameValue: string | number | undefined, idField: string): Promise<number | null> => {
  if (table === "usuario") return ID_USUARIO_FIJO
  if (!nameValue || nameValue === "Anónimo") return null
  if (typeof nameValue === "number") return nameValue

  try {
    const q = `${SUPABASE_URL}/rest/v1/${table}?${nameField}=eq.${encodeURIComponent(String(nameValue))}&select=${idField}`
    const res = await fetch(q, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } })
    if (!res.ok) return null
    const json = await res.json()
    if (Array.isArray(json) && json.length) {
      return parseInt(json[0][idField], 10)
    }
  } catch (e) {
    console.error("Error buscando ID en " + table, e)
  }
  return null
}

// Obtener Asignatura con escaneo inteligente superior al 50% de similitud
const getAsignaturaInteligente = async (nombreMoodle: string): Promise<number | null> => {
  if (!nombreMoodle || ["sin definir", "tablero", "navegación general"].includes(nombreMoodle.toLowerCase())) return null
  
  try {
    const url = `${SUPABASE_URL}/rest/v1/asignatura?select=id_asignatura,nombre`
    const res = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } })
    
    if (!res.ok) return null
    const asignaturas = await res.json()
    
    let mejorMatchId: number | null = null
    let maxSimilitud = 0

    if (Array.isArray(asignaturas)) {
      for (const asig of asignaturas) {
        const similitud = calcularSimilitud(nombreMoodle, asig.nombre)
        if (similitud > maxSimilitud) {
          maxSimilitud = similitud
          mejorMatchId = asig.id_asignatura
        }
      }
    }

    // Retorna el ID solo si la coincidencia supera el 50%
    if (maxSimilitud >= 0.5) {
      console.log(`🎯 Match Inteligente: "${nombreMoodle}" coincide con la BD en un ${(maxSimilitud * 100).toFixed(1)}% (ID: ${mejorMatchId})`)
      return mejorMatchId
    }
  } catch (e) {
    console.error("Error en el emparejamiento de asignatura:", e)
  }
  return null
}

const getGrupoIdByAsignatura = async (idAsignatura: number): Promise<number | null> => {
  try {
    const url = `${SUPABASE_URL}/rest/v1/grupo_doc?id_asignatura=eq.${idAsignatura}&select=id_grupo`
    const res = await fetch(url, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } })
    if (res.ok) {
      const json = await res.json()
      if (Array.isArray(json) && json.length > 0) return json[0].id_grupo
    }
  } catch (e) {
    console.error("Error buscando grupo:", e)
  }
  return null
}

// Enviar datos consolidados a Supabase
const sendToSupabase = async (payload: any) => {
  const sessionCtx = await getStorage<{ activeConnectionId?: number, currentUserId?: number }>([
    "activeConnectionId", 
    "currentUserId"
  ])

  const connectionId = sessionCtx.activeConnectionId ?? null
  const userId = sessionCtx.currentUserId ?? ID_USUARIO_FIJO

  const id_tipo_evento = typeof payload.id_tipo_evento === "number" 
    ? payload.id_tipo_evento 
    : await fetchIdByName("tipo_evento", "nombre", payload.tipoEvento || payload.tipo, "id_tipo_evento")

  const id_modulo = typeof payload.id_modulo === "number" 
    ? payload.id_modulo 
    : await fetchIdByName("modulo", "nombre", payload.modulo, "id_modulo")

  let id_asignatura = null
  let id_grupo = null

  if (payload.nombre_asignatura) {
    id_asignatura = await getAsignaturaInteligente(payload.nombre_asignatura)
    if (id_asignatura) {
      id_grupo = await getGrupoIdByAsignatura(id_asignatura)
    }
  }

  const event = {
    id_conexion: connectionId,
    id_tipo_evento: id_tipo_evento ?? null,
    id_modulo: id_modulo ?? null,
    id_grupo: id_grupo ?? null,
    id_asignatura: id_asignatura ?? null,
    fecha_hora: new Date().toISOString(),
    detalle: payload.detalle || null
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`
    },
    body: JSON.stringify([event])
  })

  if (!response.ok) throw new Error(`Supabase Error: ${response.statusText}`)

  // Guardado automático del progreso del estudiante
  if (payload.porcentaje !== undefined && payload.porcentaje !== null && id_asignatura) {
    try {
      await saveProgressToSupabase(userId, id_asignatura, payload.porcentaje)
    } catch (e) {
      console.warn("⚠️ No se insertó el registro en progreso_curso:", e)
    }
  }
}

const saveProgressToSupabase = async (idUsuario: number, idAsignatura: number, porcentaje: number) => {
  const record = {
    id_usuario: idUsuario,
    id_asignatura: idAsignatura,
    porcentaje: porcentaje,
    fecha_registro: new Date().toISOString()
  }
  await fetch(`${SUPABASE_URL}/rest/v1/progreso_curso`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`
    },
    body: JSON.stringify([record])
  })
}

// Receptores de Eventos de la Extensión
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {

  if (message.tipo === "INICIO_CONEXION") {
    (async () => {
      try {
        await setStorage({ currentUserId: ID_USUARIO_FIJO })

        const res = await fetch(`${SUPABASE_URL}/rest/v1/conexion`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`,
            Prefer: "return=representation"
          },
          body: JSON.stringify([{
            id_usuario: ID_USUARIO_FIJO,
            fecha_inicio: new Date().toISOString()
          }])
        })

        if (res.ok) {
          const data = await res.json()
          if (data.length > 0) {
            await setStorage({ activeConnectionId: data[0].id_conexion })
          }
        }
      } catch (err) {
        console.error("Error abriendo conexión:", err)
      }
    })()
  }

  if (message.tipo === "FIN_CONEXION") {
    (async () => {
      const { activeConnectionId } = await getStorage<{ activeConnectionId?: number }>(["activeConnectionId"])
      if (!activeConnectionId) return
      try {
        await fetch(`${SUPABASE_URL}/rest/v1/conexion?id_conexion=eq.${activeConnectionId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            apikey: SUPABASE_KEY,
            Authorization: `Bearer ${SUPABASE_KEY}`
          },
          body: JSON.stringify({ fecha_fin: new Date().toISOString() })
        })
        await setStorage({ activeConnectionId: null })
      } catch (e) {
        console.error("Error cerrando conexión:", e)
      }
    })()
  }

  if (message.tipo === "ENVIAR_DATOS") {
    sendToSupabase(message.payload).catch((err) => console.error("Error procesando envío:", err))
  }

  return true
})
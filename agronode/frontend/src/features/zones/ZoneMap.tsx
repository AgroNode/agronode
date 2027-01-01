import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../../i18n'
import type { Corner } from '../../types/map'
import type { MapDevice, MapZone } from './map'

const STREET_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const tileUrl = import.meta.env.VITE_MAP_TILE_URL || STREET_TILES
const attribution = import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>'

/** Shown while nothing has a place yet. */
const START: { center: Corner; zoom: number } = { center: [44.2, 17.8], zoom: 7 }
const MARKER_SIZE = 26

type Props = {
  zones: MapZone[]
  devices: MapDevice[]
  /** Corners being drawn. While set, a click adds a corner instead of selecting. */
  draft: Corner[] | null
  onAddCorner: (corner: Corner) => void
  onSelectDevice: (deviceId: string) => void
  onSelectZone: (zoneId: number) => void
}

/** Loaded on demand, because Leaflet needs a browser and is not used on other pages. */
export default function ZoneMap({ zones, devices, draft, onAddCorner, onSelectDevice, onSelectZone }: Props) {
  const { t } = useI18n()
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<{ map: L.Map; items: L.FeatureGroup; draft: L.LayerGroup; isFitted: boolean } | null>(null)
  const latest = useRef({ zones, devices, isDrawing: false, onAddCorner, onSelectDevice, onSelectZone })
  const [tilesFailed, setTilesFailed] = useState(false)
  const isDrawing = draft !== null

  useEffect(() => {
    latest.current = { zones, devices, isDrawing, onAddCorner, onSelectDevice, onSelectZone }
  })

  useEffect(() => {
    const container = containerRef.current!
    const map = L.map(container, { ...START, worldCopyJump: true, zoomControl: false })
    map.attributionControl.setPrefix(false)
    // OpenStreetMap refuses requests that do not say which site they come from.
    L.tileLayer(tileUrl, { maxZoom: 19, attribution, referrerPolicy: 'strict-origin-when-cross-origin' })
      .on('tileerror', () => setTilesFailed(true))
      .on('tileload', () => setTilesFailed(false))
      .addTo(map)
    map.on('click', ({ latlng }: L.LeafletMouseEvent) => {
      const { lat, lng } = latlng.wrap()
      if (latest.current.isDrawing) latest.current.onAddCorner([Number(lat.toFixed(6)), Number(lng.toFixed(6))])
    })
    viewRef.current = { map, items: L.featureGroup().addTo(map), draft: L.layerGroup().addTo(map), isFitted: false }
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(container)
    return () => {
      observer.disconnect()
      map.remove()
      viewRef.current = null
    }
  }, [])

  const zoomIn = t('zones.zoomIn')
  const zoomOut = t('zones.zoomOut')
  useEffect(() => {
    const control = L.control.zoom({ zoomInTitle: zoomIn, zoomOutTitle: zoomOut }).addTo(viewRef.current!.map)
    return () => { control.remove() }
  }, [zoomIn, zoomOut])

  // New readings arrive every few seconds; only a visible change draws the items again.
  const signature = JSON.stringify([
    zones.map(({ id, name, boundary }) => [id, name, boundary]),
    devices.map(({ device, position, index, count }) => [device.deviceId, position, index, count, markerState(device)]),
  ])
  useEffect(() => {
    const view = viewRef.current!
    const { zones, devices } = latest.current
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.deviceId : undefined
    view.items.clearLayers()

    for (const zone of zones) {
      if (!zone.boundary) continue
      const hasAlarm = devices.some(({ device }) => device.zoneId === zone.id && device.alarmCount > 0)
      L.polygon(zone.boundary, { className: hasAlarm ? 'map-zone map-zone-alarm' : 'map-zone', weight: 2 })
        .bindTooltip(textElement(zone.name), { permanent: true, direction: 'center', offset: [0, MARKER_SIZE], className: 'map-zone-name' })
        .on('click', () => latest.current.onSelectZone(zone.id))
        .addTo(view.items)
    }
    for (const { device, position, index, count } of devices) {
      const shift = (index - (count - 1) / 2) * (MARKER_SIZE + 4)
      const icon = L.divIcon({ className: `map-device map-device-${markerState(device)}`, iconSize: [MARKER_SIZE, MARKER_SIZE], iconAnchor: [MARKER_SIZE / 2 - shift, MARKER_SIZE / 2] })
      const marker = L.marker([position.lat, position.lon], { icon })
        .bindTooltip(textElement(device.deviceId), { direction: 'top', offset: [shift, -MARKER_SIZE / 2] })
        .on('click', () => latest.current.onSelectDevice(device.deviceId))
        .addTo(view.items)
      const element = marker.getElement()!
      element.dataset.deviceId = device.deviceId
      element.setAttribute('aria-label', device.deviceId)
      if (focused === device.deviceId) element.focus({ preventScroll: true })
    }

    if (!view.isFitted) view.isFitted = fit(view.map, view.items)
  }, [signature])

  useEffect(() => {
    const layer = viewRef.current!.draft
    layer.clearLayers()
    if (!draft) return
    L.polygon(draft, { className: 'map-draft', weight: 3 }).addTo(layer)
    for (const corner of draft) L.circleMarker(corner, { className: 'map-draft-corner', radius: 5 }).addTo(layer)
  }, [draft])

  // The second click of a quick pair is a corner too, not a zoom.
  useEffect(() => {
    if (!isDrawing) return
    const { doubleClickZoom } = viewRef.current!.map
    doubleClickZoom.disable()
    return () => { doubleClickZoom.enable() }
  }, [isDrawing])

  return (
    <>
      {/* The state is on the outer element: Leaflet keeps its own classes on the inner one. */}
      <div className={[tileUrl === STREET_TILES && 'map-street', isDrawing && 'map-drawing'].filter(Boolean).join(' ')}>
        <div ref={containerRef} role="region" aria-label={t('zones.map')} className="map" />
      </div>
      <button type="button" className="button map-show-all" onClick={() => { const view = viewRef.current; if (view) fit(view.map, view.items) }}>{t('zones.showAll')}</button>
      {tilesFailed && <p role="status" className="map-notice">{t('zones.mapFailed')}</p>}
    </>
  )
}

function markerState(device: MapDevice['device']): 'alarm' | 'online' | 'offline' {
  if (!device.isOnline) return 'offline'
  return device.alarmCount > 0 ? 'alarm' : 'online'
}

function fit(map: L.Map, items: L.FeatureGroup): boolean {
  const bounds = items.getBounds()
  if (!bounds.isValid()) return false
  map.fitBounds(bounds, { padding: [48, 48], maxZoom: 17 })
  return true
}

/** Leaflet reads a plain string as HTML, and names are typed by users. */
function textElement(text: string): HTMLElement {
  const element = document.createElement('span')
  element.textContent = text
  return element
}

import { useCallback, useEffect, useState } from 'react'
import Header from '../components/Header'
import { statusApi } from '../api/endpoints'
import './Status.css'

// Maps a station's status from the Backend to its card style and icon
const STATUS_STYLE = {
  NORMAL: { className: 'status-good', mark: '✓' },
  ACTIVE: { className: 'status-active', mark: '✓' },
  HOLD: { className: 'status-hold', mark: '!' },
  REJECT: { className: 'status-reject', mark: '✕' },
  OFFLINE: { className: 'status-offline', mark: '–' },
}

// The top row is a real traffic light: 3 fixed lights always shown
// (green/yellow/red), and only the one matching the line's current worst
// status is "lit" — same as a physical signal never shows 2 colors at once.
const LIGHTS = [
  { status: 'NORMAL', label: 'NORMAL', ...STATUS_STYLE.NORMAL },
  { status: 'HOLD', label: 'HOLD', ...STATUS_STYLE.HOLD },
  { status: 'REJECT', label: 'REJECT', ...STATUS_STYLE.REJECT },
]
// Worst-first: any REJECT station means the whole line reads REJECT, etc.
const SEVERITY_ORDER = ['REJECT', 'HOLD', 'ACTIVE', 'NORMAL']

function Status() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      setData(await statusApi.get())
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }, [])

  useEffect(() => {
    load()
    // Keep the line's status close to real-time
    const timer = setInterval(load, 30000)
    return () => clearInterval(timer)
  }, [load])

  const stations = data?.stations || []

  // The line's current light = the worst status any real station is in.
  // ACTIVE counts as "running fine" for this purpose, same as NORMAL.
  const worstStatus = SEVERITY_ORDER.find(s => stations.some(st => st.status === s))
  const activeLight = worstStatus === 'ACTIVE' ? 'NORMAL' : worstStatus || 'NORMAL'
  // The specific station driving that light, shown as context under it
  const causeStation = stations.find(st =>
    activeLight === 'NORMAL' ? st.status === 'NORMAL' || st.status === 'ACTIVE' : st.status === activeLight
  )

  const diagnostics = data?.diagnostics
  const summary = data?.summary
  const recommendation = data?.recommendation
  const rootCauses = data?.rootCauses || []

  return (
    <>
      <Header />
      <main className="status-shell">
        {error && (
          <div className="status-banner" role="alert">
            Failed to load data: {error}
          </div>
        )}

        <section className="status-top-row">
          {stations.length > 0 ? (
            LIGHTS.map(light => {
              const isLit = light.status === activeLight
              const station = isLit ? causeStation : null
              return (
                <div
                  className={`status-card ${light.className} ${isLit ? 'is-lit' : 'is-dim'}`}
                  key={light.status}
                >
                  <div className="status-mark">{light.mark}</div>
                  <div>
                    <span className="status-pill-badge">{light.label}</span>
                    {isLit && station ? (
                      <>
                        <div className="station-name">{station.name}</div>
                        <span className="station-code">{station.code}</span>
                        {station.subtitle && <div className="status-subtitle">{station.subtitle}</div>}
                      </>
                    ) : (
                      <div className="status-subtitle">{isLit ? 'Active' : '—'}</div>
                    )}
                  </div>
                </div>
              )
            })
          ) : (
            <div className="status-card status-empty">
              <div className="status-subtitle">No station data yet</div>
            </div>
          )}
        </section>

        <section className="diagnostics-row">
          <aside className="diagnostics-panel">
            <div className="panel-header">
              <span>System Diagnostics</span>
              <span className={`sensor-badge ${diagnostics?.sensorConnected ? 'connected' : ''}`}>
                {diagnostics?.sensorConnected ? '● Live sensor' : '○ No sensor connected'}
              </span>
            </div>
            <div className="diagnostic-row">
              <span>Line Speed</span>
              <strong className="no-sensor">{diagnostics?.lineSpeed ?? 'No sensor connected'}</strong>
            </div>
            <div className="diagnostic-row">
              <span>Conveyor Status</span>
              <strong className={diagnostics?.conveyorStatus === 'RUNNING' ? 'running' : ''}>
                {diagnostics?.conveyorStatus ?? '-'}
              </strong>
            </div>
            <div className="diagnostic-row">
              <span>Last Decision</span>
              <strong>{diagnostics?.lastDecision ?? '-'}</strong>
            </div>
            <div className="diagnostic-row">
              <span>Production Mode</span>
              <strong className="no-sensor">{diagnostics?.productionMode ?? 'No sensor connected'}</strong>
            </div>
          </aside>
        </section>

        <section className="summary-row">
          <article className="summary-card summary-large">
            <div className="summary-label">TOTAL INSPECTED</div>
            <div className="summary-value">{(summary?.totalInspected ?? 0).toLocaleString()}</div>
            <div className="summary-note">frames this session</div>
          </article>

          <article className="summary-card summary-medium">
            <div className="summary-label">DEFECTIVE ITEMS</div>
            <div className="summary-value defect-value">{(summary?.defectiveItems ?? 0).toLocaleString()}</div>
            <div className="summary-note">rejected + on-hold</div>
          </article>

          <article className="summary-card summary-large summary-pass">
            <div className="summary-label">TOTAL PASSED</div>
            <div className="summary-value passed-value">{(summary?.totalPassed ?? 0).toLocaleString()}</div>
            <div className="summary-note">approved &amp; shipped</div>
          </article>
        </section>

        <section className="action-grid">
          <article className="action-panel">
            <div className="panel-heading">
              <span>AI RECOMMENDED ACTION &amp; AUTHORIZATION</span>
              {recommendation && (
                <span className={`badge ${recommendation.priority === 'HIGH' ? 'high-priority' : 'medium-priority'}`}>
                  {recommendation.priority} PRIORITY
                </span>
              )}
            </div>

            {recommendation ? (
              <>
                <div className="action-note">{recommendation.summary}</div>
                <div className="confidence-row">
                  <span>Model confidence</span>
                  <strong>{recommendation.modelConfidence}%</strong>
                </div>
                <div className="recommendation-block">
                  <div className="recommendation-heading">RECOMMENDED ACTION</div>
                  <p>{recommendation.action}</p>
                  <div className="recommendation-meta">
                    <span>Component: {recommendation.component}</span>
                    <span>Station: {recommendation.station}</span>
                  </div>
                </div>
              </>
            ) : (
              <div className="action-note">No recommendation yet — not enough defect data</div>
            )}
          </article>

          <aside className="rootcause-panel">
            <div className="panel-heading small-heading">
              <span>ROOT CAUSE ANALYSIS</span>
            </div>

            {rootCauses.length > 0 ? (
              <>
                <div className="analysis-card">
                  <div className="analysis-title">AI INFERENCE — PRIMARY ROOT CAUSE</div>
                  <p>
                    {rootCauses[0].name} at station {rootCauses[0].stationCode} accounts for{' '}
                    {rootCauses[0].share}% of all defects ({rootCauses[0].defectCount} total)
                  </p>
                </div>
                <div className="rootcause-list">
                  {rootCauses.map(cause => (
                    <div className={`root-item ${cause.level}`} key={cause.stationCode}>
                      <div>
                        <strong>{cause.name}</strong>
                        <small>Station {cause.stationCode}</small>
                      </div>
                      <span>{cause.defectCount} defects</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="analysis-card">
                <p>No defect data yet</p>
              </div>
            )}
          </aside>
        </section>
      </main>
    </>
  )
}

export default Status

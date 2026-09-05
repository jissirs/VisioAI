import './HomePage.css'
import Header from '../components/Header'
import Card from '../components/Cards'
import { useCallback, useEffect, useRef, useState } from 'react'
import { dashboardApi, inspectionsApi } from '../api/endpoints'

const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/tiff', 'image/bmp']

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function HomePage() {
  // All values default to 0 until the real values arrive from /api/dashboard
  // via setStats below.
  const [stats, setStats] = useState({
    totalInspected: 0,
    defectsFound: 0,
    defectRate: '0%',
    yieldRate: '0%',
    yieldTrend: null,
    criticalAlerts: 0,
    criticalBreakdown: { high: 0, med: 0 },
    liveDetections: 0,
    liveItems: [],
    severityBreakdown: { critical: 0, high: 0, medium: 0, low: 0 },
    defectTypeFrequency: { Scratch: 0, Crack: 0, Dent: 0, Void: 0, Delamination: 0, Contamination: 0 },
    yieldHistory: [], // yield rate over time — empty until /api/dashboard returns real data
  })

  const severityTotal = Object.values(stats.severityBreakdown).reduce((a, b) => a + b, 0)
  const severityPercent = (n) => (severityTotal > 0 ? Math.round((n / severityTotal) * 100) : 0)

  const defectTypeEntries = Object.entries(stats.defectTypeFrequency)
  const maxTypeFrequency = Math.max(...defectTypeEntries.map(([, v]) => v), 0)
  const hasTypeData = maxTypeFrequency > 0

  const yieldHistory = stats.yieldHistory || []
  const hasTrendData = yieldHistory.length >= 2
  const trendMin = hasTrendData ? Math.min(...yieldHistory) : 0
  const trendMax = hasTrendData ? Math.max(...yieldHistory) : 1
  const trendRange = trendMax - trendMin || 1
  const trendPoints = hasTrendData
    ? yieldHistory
        .map((v, i) => {
          const x = (i / (yieldHistory.length - 1)) * 300
          const y = 95 - ((v - trendMin) / trendRange) * 85
          return `${x},${y}`
        })
        .join(' ')
    : ''

  const fileInputRef = useRef(null)
  const [uploadedFile, setUploadedFile] = useState(null) // { name, size, type, previewUrl }
  const [isDragging, setIsDragging] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadResult, setUploadResult] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [paused, setPaused] = useState(false)

  // Real webcam feed for the "LIVE VIDEO" panel — whatever camera the
  // browser can actually access, not a canned video file or a fake label.
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const [cameraStatus, setCameraStatus] = useState('requesting') // requesting | live | unavailable
  const [videoRes, setVideoRes] = useState(null)
  const [cameraLabel, setCameraLabel] = useState(null)

  useEffect(() => {
    let cancelled = false

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus('unavailable')
      return
    }

    navigator.mediaDevices
      .getUserMedia({ video: { width: 1920, height: 1080 }, audio: false })
      .then(stream => {
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop())
          return
        }
        streamRef.current = stream
        const track = stream.getVideoTracks()[0]
        const settings = track?.getSettings?.()
        setVideoRes(settings?.width && settings?.height ? `${settings.width}×${settings.height}` : null)
        // track.label is the browser's real device name (e.g. "HD Webcam C270") —
        // only populated once permission is granted, per the MediaDevices spec.
        setCameraLabel(track?.label || null)
        setCameraStatus('live')
      })
      .catch(() => {
        if (!cancelled) setCameraStatus('unavailable')
      })

    return () => {
      cancelled = true
      streamRef.current?.getTracks().forEach(t => t.stop())
      streamRef.current = null
    }
  }, [])

  // The <video> element only mounts once cameraStatus flips to 'live' (see
  // JSX below), so the ref doesn't exist yet inside the getUserMedia().then()
  // above — attach the stream here instead, once the element is actually there.
  useEffect(() => {
    if (cameraStatus === 'live' && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current
      videoRef.current.play().catch(() => {})
    }
  }, [cameraStatus])

  // PAUSE freezes the actual camera feed, not just the dashboard polling
  useEffect(() => {
    const video = videoRef.current
    if (!video || cameraStatus !== 'live') return
    if (paused) video.pause()
    else video.play().catch(() => {})
  }, [paused, cameraStatus])

  const [scanning, setScanning] = useState(false)
  const capturingRef = useRef(false)

  // Always revoke the previous object URL to avoid leaking memory when the
  // file changes or is removed.
  useEffect(() => {
    return () => {
      if (uploadedFile?.previewUrl) URL.revokeObjectURL(uploadedFile.previewUrl)
    }
  }, [uploadedFile])

  const loadDashboard = useCallback(async () => {
    try {
      const data = await dashboardApi.get()
      setStats(prev => ({ ...prev, ...data }))
      setLoadError('')
    } catch (err) {
      // Don't overwrite existing data with an empty state — just show a banner
      setLoadError(err.message)
    }
  }, [])

  const captureFrame = () =>
    new Promise((resolve, reject) => {
      const video = videoRef.current
      if (!video || video.videoWidth === 0) return reject(new Error('Video not ready'))
      const canvas = document.createElement('canvas')
      canvas.width = video.videoWidth
      canvas.height = video.videoHeight
      canvas.getContext('2d').drawImage(video, 0, 0)
      canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Capture failed'))), 'image/jpeg', 0.85)
    })

  // Grab a real frame from the live camera and run it through the same
  // /inspections/upload pipeline as a manual upload, so the "Live Video"
  // table reflects actual camera detections instead of stale seed data.
  useEffect(() => {
    if (cameraStatus !== 'live' || paused) return

    const scan = async () => {
      if (capturingRef.current) return
      capturingRef.current = true
      setScanning(true)
      try {
        const blob = await captureFrame()
        const file = new File([blob], `cam-03-${Date.now()}.jpg`, { type: 'image/jpeg' })
        // No stationCode override — the Backend assigns a real station,
        // since "LINE" is the reserved diagnostics-only row, not a station.
        await inspectionsApi.upload(file, { source: 'camera' })
        await loadDashboard()
      } catch {
        // A single missed frame isn't worth surfacing as an error banner
      } finally {
        capturingRef.current = false
        setScanning(false)
      }
    }

    const timer = setInterval(scan, 10000)
    return () => clearInterval(timer)
  }, [cameraStatus, paused, loadDashboard])

  const handleFiles = async (fileList) => {
    const file = fileList && fileList[0]
    if (!file) return
    setUploadError('')
    setUploadResult(null)

    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setUploadError('Only PNG, JPG, TIFF, and BMP files are supported')
      return
    }

    if (uploadedFile?.previewUrl) URL.revokeObjectURL(uploadedFile.previewUrl)
    setUploadedFile({
      name: file.name,
      size: file.size,
      type: file.type,
      previewUrl: URL.createObjectURL(file),
    })

    // Send the file to the Backend for inspection, then refresh stats
    // so the dashboard reflects the new result immediately.
    setUploading(true)
    try {
      const { inspection } = await inspectionsApi.upload(file)
      setUploadResult(inspection)
      await loadDashboard()
    } catch (err) {
      setUploadError(err.message)
    } finally {
      setUploading(false)
    }
  }

  const handleRemoveFile = () => {
    if (uploadedFile?.previewUrl) URL.revokeObjectURL(uploadedFile.previewUrl)
    setUploadedFile(null)
    setUploadError('')
    setUploadResult(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setIsDragging(false)
    handleFiles(e.dataTransfer.files)
  }

  useEffect(() => {
    loadDashboard()
    // Refetch every 30s so the numbers on screen stay close to real-time.
    // PAUSE stops the polling so a detection can be inspected without the
    // table shifting underneath.
    if (paused) return
    const timer = setInterval(loadDashboard, 30000)
    return () => clearInterval(timer)
  }, [loadDashboard, paused])

  return (
    <>
      <Header />
      <div className="dashboard-shell">
        {loadError && (
          <div className="dashboard-banner" role="alert">
            Failed to load data: {loadError}
          </div>
        )}

        <div className="dashboard-cards">
          <Card title="TOTAL INSPECTED" value={stats.totalInspected} note="frames this session" />

          <Card title="DEFECTS FOUND" value={stats.defectsFound} note={`${stats.defectRate} defect rate`} />

          <Card title="YIELD RATE" value={stats.yieldRate} note={stats.yieldTrend || 'No comparison data yet'} />

          <Card title="CRITICAL ALERTS" value={stats.criticalAlerts} note={`High: ${stats.criticalBreakdown?.high} · Med: ${stats.criticalBreakdown?.med}`} />
        </div>

        <div className="dashboard-main-grid">
        <section className="live-panel card">
          <div className="panel-header">
            <strong>
              LIVE VIDEO — {cameraStatus === 'requesting' ? 'Requesting camera…' : cameraLabel || 'No camera'}
            </strong>
            <div>
              <span className="meta">{stats.liveDetections} detections</span>
              <button type="button" onClick={() => setPaused(p => !p)}>
                {paused ? 'RESUME' : 'PAUSE'}
              </button>
            </div>
          </div>

          <div className={`live-stage ${cameraStatus}`}>
            {cameraStatus === 'live' && (
              <video ref={videoRef} className="live-video" autoPlay playsInline muted />
            )}
            {cameraStatus === 'requesting' && (
              <div className="camera-placeholder">Requesting camera access…</div>
            )}
            {cameraStatus === 'unavailable' && (
              <div className="camera-placeholder">No camera available — showing simulated feed</div>
            )}

            {cameraStatus === 'live' && !paused && <div className="live-badge">REC</div>}
            {paused && <div className="live-badge paused">PAUSED</div>}
            {scanning && <div className="live-badge scanning">SCANNING</div>}
            <div className="video-info">{videoRes ? `${videoRes}` : cameraStatus === 'live' ? '' : '1920×1080'}</div>
            {stats.liveItems.slice(0, 2).map(item => (
              <div key={item.id} className={`overlay-tag ${item.severity?.toLowerCase()}`}>
                {item.type} · {item.conf}%
              </div>
            ))}
          </div>

          <div className="data-table">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Type</th>
                  <th>Severity</th>
                  <th>Conf</th>
                  <th>Area (px)</th>
                  <th>Coord (X, Y)</th>
                </tr>
              </thead>
              <tbody>
                {(stats.liveItems && stats.liveItems.length > 0) ? (
                  stats.liveItems.map(item => (
                    <tr key={item.id}>
                      <td>{item.id}</td>
                      <td>{item.type}</td>
                      <td className={`status ${item.severity.toLowerCase()}`}>{item.severity}</td>
                      <td>{item.conf}</td>
                      <td>{item.area}</td>
                      <td>{item.coord}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="empty-state">No detections yet</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="side-panel">
          <div className="upload-card card">
            <div className="card-title">
              <strong>UPLOAD IMAGE</strong>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_IMAGE_TYPES.join(',')}
              style={{ display: 'none' }}
              onChange={e => handleFiles(e.target.files)}
            />

            {uploadedFile ? (
              <div className="upload-preview">
                <img src={uploadedFile.previewUrl} alt={uploadedFile.name} className="upload-preview-img" />
                <div className="upload-preview-meta">
                  <span className="upload-preview-name">{uploadedFile.name}</span>
                  <span className="upload-preview-size">{formatFileSize(uploadedFile.size)}</span>
                </div>
                {uploading && <div className="upload-status">Analyzing image…</div>}
                {uploadResult && (
                  <div className={`upload-status ${uploadResult.result === 'DEFECT' ? 'is-defect' : 'is-pass'}`}>
                    {uploadResult.result === 'DEFECT'
                      ? `Found ${uploadResult.defects.length} defect(s) — ${uploadResult.defects
                          .map(d => `${d.type} (${d.confidence}%)`)
                          .join(', ')}`
                      : 'No defects found'}
                  </div>
                )}
                <button type="button" className="upload-remove" onClick={handleRemoveFile}>Remove file</button>
              </div>
            ) : (
              <div
                className={`upload-drop ${isDragging ? 'dragging' : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={e => { e.preventDefault(); setIsDragging(true) }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                role="button"
                tabIndex={0}
              >
                <span>Drag & Drop Image</span>
                <small>or click to browse</small>
              </div>
            )}

            {uploadError && <div className="upload-error">{uploadError}</div>}
            <div className="upload-hints">PNG · JPG · TIFF · BMP</div>
          </div>

          <div className="breakdown-card card">
            <div className="card-title">
              <strong>SESSION SEVERITY BREAKDOWN</strong>
            </div>

            <div className="breakdown-list">
              <div className="breakdown-item critical">
                <span>Critical</span>
                <small>{stats.severityBreakdown.critical} ({severityPercent(stats.severityBreakdown.critical)}%)</small>
                <div className="breakdown-bar"><span style={{ width: `${severityPercent(stats.severityBreakdown.critical)}%` }} /></div>
              </div>
              <div className="breakdown-item high">
                <span>High</span>
                <small>{stats.severityBreakdown.high} ({severityPercent(stats.severityBreakdown.high)}%)</small>
                <div className="breakdown-bar"><span style={{ width: `${severityPercent(stats.severityBreakdown.high)}%` }} /></div>
              </div>
              <div className="breakdown-item medium">
                <span>Medium</span>
                <small>{stats.severityBreakdown.medium} ({severityPercent(stats.severityBreakdown.medium)}%)</small>
                <div className="breakdown-bar"><span style={{ width: `${severityPercent(stats.severityBreakdown.medium)}%` }} /></div>
              </div>
              <div className="breakdown-item low">
                <span>Low</span>
                <small>{stats.severityBreakdown.low} ({severityPercent(stats.severityBreakdown.low)}%)</small>
                <div className="breakdown-bar"><span style={{ width: `${severityPercent(stats.severityBreakdown.low)}%` }} /></div>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <div className="dashboard-bottom-row">
        <section className="chart-card card">
          <div className="card-title">
            <strong>DEFECT TYPE FREQUENCY</strong>
          </div>
          <div className="chart-body">
            {hasTypeData ? (
              <div className="bar-list">
                {defectTypeEntries.map(([type, count]) => (
                  <div className="bar-item" key={type}>
                    <div className="bar" style={{ height: `${Math.max(6, (count / maxTypeFrequency) * 142)}px` }} />
                    <label>{type}</label>
                  </div>
                ))}
              </div>
            ) : (
              <div className="chart-empty">No defect data yet</div>
            )}
          </div>
        </section>

        <section className="chart-card card">
          <div className="card-title">
            <strong>YIELD RATE TREND</strong>
          </div>
          <div className="trend-chart">
            <div className="trend-lines" />
            {hasTrendData ? (
              <svg className="trend-svg" viewBox="0 0 300 100" preserveAspectRatio="none">
                <defs>
                  <linearGradient id="yieldGradient" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#22c55e" />
                    <stop offset="100%" stopColor="#3b82f6" />
                  </linearGradient>
                </defs>
                <polyline
                  points={trendPoints}
                  fill="none"
                  stroke="url(#yieldGradient)"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <div className="chart-empty">No trend data yet</div>
            )}
          </div>
        </section>
      </div>
      </div>
    </>
  )
}

export default HomePage

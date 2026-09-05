import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import './AIControls.css'
import Header from '../components/Header'
import { aiApi } from '../api/endpoints'

const DIST_COLORS = ['#fb7185', '#fb923c', '#c084fc', '#60a5fa', '#f43f5e', '#f59e0b', '#34d399']

// The four switches on the Feedback Loop card -> the config keys they write
const TOGGLES = [
  ['collectLabels', 'COLLECT CORRECTED LABELS FOR RETRAINING'],
  ['autoSaveHighConfidence', 'AUTO-SAVE HIGH-CONFIDENCE CORRECTIONS'],
  ['notifyOnDrift', 'NOTIFY ON MODEL DRIFT DETECTION'],
  ['weightedSampling', 'WEIGHTED SAMPLING BY DEFECT RARITY'],
]

function ConfBar({ value }) {
  return (
    <div className="conf-bar ai-conf-bar">
      <div className="conf-fill" style={{ width: `${value}%` }} />
    </div>
  )
}

function formatTimestamp(iso) {
  if (!iso) return 'never'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'never'
  return d.toLocaleString('en-GB', {
    day: '2-digit', month: '2-digit', year: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

export default function AIControls() {
  const navigate = useNavigate()
  const [tab, setTab] = useState('queue')
  const [config, setConfig] = useState(null)
  const [metrics, setMetrics] = useState({ modelAccuracy: '0%', aiCorrections: 0, trainingQueue: 0, correctionRate: '0%' })
  const [rows, setRows] = useState([])
  const [distribution, setDistribution] = useState({ frequency: [], delta: [] })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [retraining, setRetraining] = useState(false)

  const load = useCallback(async () => {
    try {
      const [configRes, feedbackRes, distRes] = await Promise.all([
        aiApi.getConfig(),
        aiApi.listFeedback(),
        aiApi.distribution(),
      ])
      setConfig(configRes.config)
      setMetrics(configRes.metrics)
      setRows(feedbackRes.items || [])
      setDistribution(distRes)
      setError('')
    } catch (err) {
      setError(err.message)
    }
  }, [])

  useEffect(() => {
    load()
    // Same reasoning as Status/DefectLog — this page loaded once and then
    // sat frozen no matter what happened on the line afterward.
    const timer = setInterval(load, 30000)
    return () => clearInterval(timer)
  }, [load])

  const patchConfig = async patch => {
    // Optimistic update so the switch/slider responds immediately
    const previous = config
    setConfig(c => ({ ...c, ...patch }))
    setSaving(true)
    setError('')
    try {
      const { config: saved } = await aiApi.updateConfig(patch)
      setConfig(saved)
    } catch (err) {
      setConfig(previous) // roll back on failure
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleRetrain = async () => {
    setRetraining(true)
    setError('')
    setNotice('')
    try {
      const res = await aiApi.retrain()
      setNotice(res.message)
      setTimeout(() => setNotice(''), 5000)
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setRetraining(false)
    }
  }

  const maxFrequency = Math.max(...distribution.frequency.map(f => f.count), 0)

  return (
    <div>
      <Header />
      <main className="ai-page">
        {error && <div className="ai-banner error" role="alert">{error}</div>}
        {notice && <div className="ai-banner success" role="status">{notice}</div>}

        <section className="ai-header">
          <div className="ai-title">
            <h2>AI MODEL CONTROL PANEL</h2>
            <div className="ai-meta">
              MODEL: <strong>{config?.modelVersion ?? '-'}</strong> &nbsp;
              LAST RETRAINED: {formatTimestamp(config?.lastRetrainedAt)} &nbsp;
              TRAINING SAMPLES: <strong>{config?.trainingSamples ?? 0}</strong>
            </div>
          </div>

          <div className="ai-metrics">
            <div className="metric">
              <div className="metric-title">MODEL ACCURACY</div>
              <div className="metric-value">{metrics.modelAccuracy}</div>
            </div>
            <div className="metric">
              <div className="metric-title">AI CORRECTIONS</div>
              <div className="metric-value">{metrics.aiCorrections}</div>
            </div>
            <div className="metric">
              <div className="metric-title">TRAINING QUEUE</div>
              <div className="metric-value">{metrics.trainingQueue}</div>
            </div>
            <div className="metric">
              <div className="metric-title">CORRECTION RATE</div>
              <div className="metric-value">{metrics.correctionRate}</div>
            </div>
          </div>

          <nav className="ai-tabs">
            <button className={`tab ${tab === 'queue' ? 'active' : ''}`} onClick={() => setTab('queue')}>HUMAN FEEDBACK QUEUE</button>
            <button className={`tab ${tab === 'config' ? 'active' : ''}`} onClick={() => setTab('config')}>MODEL CONFIG</button>
            <button className={`tab ${tab === 'dist' ? 'active' : ''}`} onClick={() => setTab('dist')}>DEFECT DISTRIBUTION</button>
            <div className="ai-actions">
              <button
                className="trigger"
                onClick={handleRetrain}
                disabled={retraining || metrics.trainingQueue === 0}
              >
                {retraining ? 'RETRAINING…' : `TRIGGER RETRAIN (${metrics.trainingQueue} samples)`}
              </button>
            </div>
          </nav>
        </section>

        {tab === 'queue' && (
          <section className="ai-table-wrap">
            <table className="ai-table" cellSpacing={0}>
              <thead>
                <tr>
                  <th>TIMESTAMP</th>
                  <th>BOARD</th>
                  <th>IMAGE</th>
                  <th>AI PREDICTION</th>
                  <th>HUMAN CORRECTION</th>
                  <th>CORRECTED BY</th>
                  <th>CONF.</th>
                  <th>TRAINING</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="ai-empty">No human corrections recorded yet</td>
                  </tr>
                ) : rows.map(r => (
                  <tr key={r.id}>
                    <td>{formatTimestamp(r.createdAt)}</td>
                    <td className="mono">{r.boardId}</td>
                    <td>
                      {r.imageUrl
                        ? (
                          <img
                            src={r.imageUrl}
                            alt={`Board ${r.boardId}`}
                            className="thumb"
                            onError={e => {
                              e.target.style.display = 'none'
                              e.target.nextSibling.style.display = ''
                            }}
                          />
                        )
                        : null}
                      <span className="ai-no-img" style={{ display: r.imageUrl ? 'none' : '' }}>—</span>
                    </td>
                    <td>
                      <span className="prediction">{r.aiPrediction}</span>
                      <div className="small">{r.confidence}% conf.</div>
                    </td>
                    <td><span className="human">{r.humanCorrection}</span></td>
                    <td>{r.correctedBy || '-'}</td>
                    <td>
                      <ConfBar value={r.confidence} />
                      <div className="conf-num">{r.confidence}%</div>
                    </td>
                    <td>
                      <span className={`status ${r.trainingStatus === 'SAVED' ? 'saved' : 'queue'}`}>
                        {r.trainingStatus}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {tab === 'config' && !config && (
          <section className="model-config">
            <p className="help">{error ? 'Could not load model config.' : 'Loading model config…'}</p>
          </section>
        )}

        {tab === 'config' && config && (
          <section className="model-config">
            <div className="config-grid">
              <div className="config-card">
                <h3>INFERENCE THRESHOLDS</h3>

                <div className="threshold">
                  <div className="label">
                    MIN CONFIDENCE THRESHOLD <span className="value">{config.minConfidence}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={config.minConfidence}
                    disabled={saving}
                    onChange={e => setConfig(c => ({ ...c, minConfidence: Number(e.target.value) }))}
                    onMouseUp={e => patchConfig({ minConfidence: Number(e.target.value) })}
                    onTouchEnd={e => patchConfig({ minConfidence: Number(e.target.value) })}
                    onKeyUp={e => patchConfig({ minConfidence: Number(e.target.value) })}
                  />
                  <p className="help">Detections below this threshold are flagged for human review.</p>
                </div>

                <div className="threshold">
                  <div className="label">
                    AUTO-APPROVE THRESHOLD <span className="value">{config.autoApproveThreshold}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={config.autoApproveThreshold}
                    disabled={saving}
                    onChange={e => setConfig(c => ({ ...c, autoApproveThreshold: Number(e.target.value) }))}
                    onMouseUp={e => patchConfig({ autoApproveThreshold: Number(e.target.value) })}
                    onTouchEnd={e => patchConfig({ autoApproveThreshold: Number(e.target.value) })}
                    onKeyUp={e => patchConfig({ autoApproveThreshold: Number(e.target.value) })}
                  />
                  <p className="help">Detections above this threshold are auto-confirmed without human review.</p>
                </div>
              </div>

              <div className="config-card">
                <h3>FEEDBACK LOOP SETTINGS</h3>
                {TOGGLES.map(([key, label]) => (
                  <div className="toggle-row" key={key}>
                    <div>{label}</div>
                    <button
                      type="button"
                      className={`switch ${config[key] ? 'on' : ''}`}
                      aria-pressed={config[key]}
                      aria-label={label}
                      disabled={saving}
                      onClick={() => patchConfig({ [key]: !config[key] })}
                    />
                  </div>
                ))}
              </div>

              <div className="config-card">
                <h3>MODEL VERSION</h3>
                <ul className="versions">
                  <li className="version active">
                    {config.modelVersion}
                    <span className="meta">
                      {formatTimestamp(config.lastRetrainedAt)} • {config.trainingSamples} samples
                    </span>
                    <span className="model-badge">ACTIVE</span>
                  </li>
                </ul>
              </div>
            </div>
          </section>
        )}

        {tab === 'dist' && (
          <section className="defect-distribution">
            <div className="dist-grid">
              <div className="dist-card">
                <h3>DEFECT TYPE FREQUENCY</h3>
                {distribution.frequency.length === 0 ? (
                  <p className="help">No defect data yet</p>
                ) : (
                  <div className="dist-list">
                    {distribution.frequency.map((item, i) => (
                      <button
                        type="button"
                        className="dist-row dist-row-clickable"
                        key={item.type}
                        onClick={() => navigate(`/defect-log?type=${encodeURIComponent(item.type)}`)}
                        title={`View ${item.type} defects in the Defect Log`}
                      >
                        <div className="dist-label">{item.type}</div>
                        <div className="dist-bar-wrap">
                          <div
                            className="dist-bar"
                            style={{
                              width: maxFrequency > 0 ? `${(item.count / maxFrequency) * 100}%` : '0%',
                              background: DIST_COLORS[i % DIST_COLORS.length],
                            }}
                          />
                        </div>
                        <div className="dist-count">{item.count}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="dist-card">
                <h3>AI vs HUMAN CORRECTION DELTA</h3>
                {distribution.delta.length === 0 ? (
                  <p className="help">No correction data yet</p>
                ) : (
                  <>
                    <div className="delta-list">
                      {distribution.delta.map(d => (
                        <div className="delta-row" key={d.type}>
                          <div>{d.type}</div>
                          <div className="delta-meta">
                            AI:{d.ai} HUM:{d.human}{' '}
                            <span className={`delta-num ${d.delta > 0 ? 'positive' : d.delta < 0 ? 'negative' : ''}`}>
                              {d.delta > 0 ? `+${d.delta}` : d.delta}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="help small">+N = human added more labels • -N = AI over-detected</p>
                  </>
                )}
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
